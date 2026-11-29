// The 3D board's camera (wiz-war-7cc.5, wiz-war-8ew.44): presets that frame the board with every play area, panning
// with bounds, per-player views, and instant replay of key battle moments in slow motion.

import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import type { GameEvent, GameView } from '@wizwar/engine';
import { colorHex } from './Board';
import { onFocusPlayer } from './cameraBus';
import { ANGLE_DIR, cinematicPose, clampTarget, fitPose, panBounds, playerDir, playerPoints, tablePoints, TOP_DIR, type FramePlayer, type Pose, type V3 } from './cameraFraming';
import { reducedMotion } from './Fx3D';
import { t } from './i18n';
import { keyMoment, type KeyMoment } from './keyMoments';

export type CameraPreset = 'top' | 'angle' | 'follow';
export type CameraMode = { kind: 'preset'; preset: CameraPreset } | { kind: 'player'; id: string };
const CAMERA_KEY = 'wizwar.camera';
const AUTO_KEY = 'wizwar.autoReplay';
const POSE_KEY = 'wizwar.cameraPose';
/** Fastest the camera may travel, in squares per second. */
const CAMERA_SPEED = 7;
const FOV = 45;
/** Replay speed (fraction of real time) and how long a replay runs, in real seconds. */
export const REPLAY_SLOW = 0.35;
const REPLAY_LEAD = 0.7;
const REPLAY_SECS = 4.5;

/**
 * Critically damped spring toward `to` (the "SmoothDamp" used by game cameras): `v` carries velocity between
 * frames, so motion eases in and out with no sudden starts; speed is capped at `maxSpeed`.
 */
export function smoothDamp(cur: THREE.Vector3, to: THREE.Vector3, v: THREE.Vector3, smoothTime: number, maxSpeed: number, dt: number) {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur.clone().sub(to).clampLength(0, maxSpeed * smoothTime);
  const temp = v.clone().addScaledVector(change, omega).multiplyScalar(dt);
  v.sub(temp.clone().multiplyScalar(omega)).multiplyScalar(exp);
  const target = cur.clone().sub(change);
  const out = target.clone().add(change.add(temp).multiplyScalar(exp));
  // don't overshoot
  if (to.clone().sub(cur).dot(out.clone().sub(to)) > 0) {
    out.copy(to);
    v.set(0, 0, 0);
  }
  cur.copy(out);
}

/** Scales the scene clock: every animation and effect driven by it plays slower while this is below 1. */
export const timeScale = { v: 1 };

const replayBus = new EventTarget();
/** Effects re-play a moment's events when asked (Board3D's Effects listens). */
type Unsubscribe = () => void;
export function onReplayFx(fn: (view: GameView, events: GameEvent[]) => void): Unsubscribe {
  const h = (e: Event) => {
    const m = (e as CustomEvent<KeyMoment>).detail;
    fn(m.view, m.events);
  };
  replayBus.addEventListener('replay', h);
  return () => replayBus.removeEventListener('replay', h);
}

const toVec = (p: Pose) => ({ pos: new THREE.Vector3(...p.pos), target: new THREE.Vector3(...p.target) });
type Goal = { pos: THREE.Vector3; target: THREE.Vector3 };

function framePlayers(view: GameView): FramePlayer[] {
  return view.players.map((p) => ({
    id: p.id,
    home: view.board.homes[p.id] ?? null,
    pos: p.alive ? (p.pos ?? null) : null,
    cards: p.items.length + view.effects.filter((e) => e.casterId === p.id).length,
  }));
}

/** The pose for a mode (Follow's first pose too; after that Follow tracks the wizard). */
function modePose(mode: CameraMode, view: GameView, aspect: number, focus: { x: number; y: number } | null, inset: Inset = [0, 0]): Pose {
  const players = framePlayers(view);
  if (mode.kind === 'player') {
    const p = players.find((x) => x.id === mode.id);
    if (p) return fitPose(playerPoints(view.board, p), playerDir(view.board, p.home), FOV, aspect, 0.08, ...inset);
  }
  if (mode.kind === 'preset' && mode.preset === 'follow' && focus) {
    const tgt: V3 = [focus.x + 0.5, 0, focus.y + 0.5];
    return { pos: [tgt[0], 6, tgt[2] + 5], target: tgt };
  }
  const dir = mode.kind === 'preset' && mode.preset === 'top' ? TOP_DIR : ANGLE_DIR;
  return fitPose(tablePoints(view.board, players), dir, FOV, aspect, 0.06, ...inset);
}

type Inset = [bottom: number, top: number];
/** How much of the canvas's height the hand of cards covers at the bottom (the hand fans over the 3D board) and
 * the camera bar at the top. */
function handInset(canvas: HTMLElement): Inset {
  const c = canvas.getBoundingClientRect();
  // the cards fan up out of the hand row, so measure the cards themselves (only those across the canvas)
  const tops = [...document.querySelectorAll('.view3d .hand-row .card')]
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.right > c.left && r.left < c.right && r.top < c.bottom)
    .map((r) => r.top);
  const bar = canvas.closest('.board3d')?.querySelector('.camera-bar');
  const cover = tops.length ? Math.max(0, c.bottom - Math.max(Math.min(...tops), c.top)) : 0;
  const head = bar ? Math.max(0, bar.getBoundingClientRect().bottom - c.top) : 0;
  return [Math.min(0.4, cover / Math.max(1, c.height)), Math.min(0.2, head / Math.max(1, c.height))];
}

/** Where a moment's two ends are on the board. */
function momentEnds(m: KeyMoment, live: (pid: string) => THREE.Vector3 | null | undefined): { from: V3; to: V3 } | null {
  const at = (pid: string | null): V3 | null => {
    if (!pid) return null;
    const l = live(pid);
    if (l) return [l.x, 0, l.z];
    const p = m.view.players.find((x) => x.id === pid)?.pos;
    return p ? [p.x + 0.5, 0, p.y + 0.5] : null;
  };
  const from = at(m.casterId);
  const to = at(m.targetId) ?? (m.targetPos ? ([m.targetPos.x + 0.5, 0, m.targetPos.y + 0.5] as V3) : null);
  if (from && to) return { from, to };
  const one = from ?? to;
  return one ? { from: one, to: [one[0] + 0.01, 0, one[2] + 0.01] } : null;
}

interface CameraArgs {
  view: GameView;
  me: string | null;
  /** where each wizard is drawn right now (mid-glide) */
  livePos: (pid: string) => THREE.Vector3 | null | undefined;
  /** the table slots of a player's play area (Board3D's layout), for tests */
  slots: (pid: string) => V3[];
}

/** Camera state for the 3D board: `bar` is the DOM control strip, `rig` goes inside the Canvas. */
export function useCamera({ view, me, livePos, slots }: CameraArgs): { bar: ReactNode; rig: ReactNode; initial: Pose } {
  const [mode, setModeState] = useState<CameraMode>(() => {
    const p = localStorage.getItem(CAMERA_KEY);
    return { kind: 'preset', preset: p === 'top' || p === 'follow' ? p : 'angle' };
  });
  const [announce, setAnnounce] = useState('');
  const [reset, setReset] = useState(0);
  const [moment, setMoment] = useState<KeyMoment | null>(null);
  const [replay, setReplay] = useState<KeyMoment | null>(null);
  const [auto, setAuto] = useState(() => !reducedMotion && localStorage.getItem(AUTO_KEY) === '1');
  const playerLabel = (id: string) => {
    const p = view.players.find((x) => x.id === id);
    return p ? t('camera.playerView', { name: p.name, colour: t(`colour.${p.color}`) }) : '';
  };
  const setMode = (m: CameraMode) => {
    if (m.kind === 'preset') localStorage.setItem(CAMERA_KEY, m.preset);
    sessionStorage.removeItem(POSE_KEY);
    setModeState(m);
    setReplay(null);
    setReset((n) => n + 1);
    setAnnounce(t('camera.announce', { view: m.kind === 'player' ? playerLabel(m.id) : t(`camera.${m.preset}`) }));
  };
  const setPreset = (p: CameraPreset) => setMode({ kind: 'preset', preset: p });
  const focusOn = (id: string) => setMode({ kind: 'player', id });
  useEffect(() => onFocusPlayer(focusOn));

  // key moments from the log; joining or reloading doesn't count the events already there
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  const autoRef = useRef(auto);
  autoRef.current = auto;
  useEffect(() => {
    const last = view.log.length ? view.log[view.log.length - 1].seq : -1;
    // the replay viewer can step backwards
    if (last < lastSeq.current) lastSeq.current = last;
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = last;
    const m = keyMoment(view, fresh);
    if (!m) return;
    setMoment(m);
    if (!(autoRef.current && m.big && !reducedMotion)) return;
    // let the live effects play first
    const timer = setTimeout(() => setReplay((cur) => cur ?? m), 1800);
    return () => clearTimeout(timer);
  }, [view]);

  const startReplay = () => {
    if (!moment) return;
    setReplay(moment);
    setAnnounce(t('camera.replayStarted'));
  };
  const endReplay = () => {
    setReplay(null);
    setAnnounce(t('camera.replayEnded'));
  };
  const resetView = () => {
    sessionStorage.removeItem(POSE_KEY);
    setReplay(null);
    setReset((n) => n + 1);
    setAnnounce(t('camera.announceReset'));
  };

  const activeP = view.players[view.turn.active];
  const focusP = activeP?.alive ? activeP : view.players.find((p) => p.id === me);
  const focus = focusP?.pos ?? null;
  const [initial] = useState<Pose>(() => {
    const saved = sessionStorage.getItem(POSE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved) as Pose;
      } catch {
        // fall through to the preset
      }
    }
    return modePose(mode, view, innerWidth / Math.max(1, innerHeight), focus);
  });

  const preset = mode.kind === 'preset' ? mode.preset : null;
  const bar = (
    <>
      <div className="camera-bar" role="group" aria-label={t('camera.label')}>
        {(['top', 'angle', 'follow'] as const).map((p, i) => (
          <button key={p} className={`chip ${preset === p ? 'on' : ''}`} aria-pressed={preset === p} onClick={() => setPreset(p)} title={t('camera.viewKey', { view: t(`camera.${p}`), n: i + 1 })}>
            {t(`camera.${p}`)}
          </button>
        ))}
        {view.players.map((p, i) => {
          const on = mode.kind === 'player' && mode.id === p.id;
          return (
            <button
              key={p.id}
              className={`chip camera-player ${on ? 'on' : ''}`}
              aria-pressed={on}
              aria-label={playerLabel(p.id)}
              title={i < 6 ? t('camera.viewKey', { view: playerLabel(p.id), n: i + 4 }) : playerLabel(p.id)}
              onClick={() => focusOn(p.id)}
            >
              <span className="swatch" style={{ background: colorHex(p.color) }} />
              {p.name}
            </button>
          );
        })}
        <button className="chip" onClick={resetView} title={t('camera.resetKey')}>
          {t('camera.reset')}
        </button>
        <button className="chip" onClick={startReplay} disabled={!moment || !!replay} title={t('camera.replayKey')}>
          {t('camera.replay')}
        </button>
        <label className="small camera-auto" title={reducedMotion ? t('camera.autoReduced') : undefined}>
          <input
            type="checkbox"
            checked={auto}
            disabled={reducedMotion}
            onChange={(e) => {
              localStorage.setItem(AUTO_KEY, e.target.checked ? '1' : '0');
              setAuto(e.target.checked);
            }}
          />
          {t('camera.autoReplay')}
        </label>
        <span className="muted small" title={t('camera.dragHint')}>
          {t('camera.keys')}
        </span>
        <span className="sr-only" aria-live="polite">
          {announce}
        </span>
      </div>
      {replay && (
        <div className="replay-banner" role="status">
          <span>{t('camera.replaying', { speed: REPLAY_SLOW })}</span>
          <button className="chip" onClick={endReplay}>
            {t('camera.skip')}
          </button>
        </div>
      )}
    </>
  );
  const rig = (
    <CameraRig
      mode={mode}
      view={view}
      focus={focus}
      focusId={focusP?.id ?? null}
      reset={reset}
      replay={replay}
      livePos={livePos}
      slots={slots}
      initial={initial}
      onPreset={setPreset}
      onPlayer={(i) => view.players[i] && focusOn(view.players[i].id)}
      onReset={resetView}
      onReplay={startReplay}
      onReplayDone={endReplay}
      onTestReplay={(m) => {
        setMoment(m);
        setReplay(m);
      }}
    />
  );
  return { bar, rig, initial };
}

/** Glides the camera to the chosen view (instantly with reduced motion), pans within bounds, runs replays, and
 * handles keyboard camera control. */
function CameraRig({
  mode,
  view,
  focus,
  focusId,
  reset,
  replay,
  livePos,
  slots,
  initial,
  onPreset,
  onPlayer,
  onReset,
  onReplay,
  onReplayDone,
  onTestReplay,
}: {
  mode: CameraMode;
  view: GameView;
  focus: { x: number; y: number } | null;
  focusId: string | null;
  reset: number;
  replay: KeyMoment | null;
  livePos: (pid: string) => THREE.Vector3 | null | undefined;
  slots: (pid: string) => V3[];
  initial: Pose;
  onPreset: (p: CameraPreset) => void;
  onPlayer: (index: number) => void;
  onReset: () => void;
  onReplay: () => void;
  onReplayDone: () => void;
  onTestReplay: (m: KeyMoment) => void;
}) {
  const { camera, controls, gl, scene, size, clock } = useThree() as unknown as {
    camera: THREE.PerspectiveCamera;
    controls: (THREE.EventDispatcher<{ start: object }> & { target: THREE.Vector3; update: () => void; maxDistance: number }) | null;
    gl: THREE.WebGLRenderer;
    scene: THREE.Scene;
    size: { width: number; height: number };
    clock: THREE.Clock;
  };
  const aspect = size.width / Math.max(1, size.height);
  const goal = useRef<Goal | null>(null);
  const [maxDist, setMaxDist] = useState(() => Math.max(26, new THREE.Vector3(...initial.pos).distanceTo(new THREE.Vector3(...initial.target)) * 1.3));
  const userMoved = useRef(false);
  const following = mode.kind === 'preset' && mode.preset === 'follow';
  const bounds = useMemo(() => panBounds(view.board, 4), [view.board.width, view.board.height]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = useRef({ mode, replay, view });
  state.current = { mode, replay, view };

  // the scene clock runs slower during a replay's slow motion (every clip and effect reads it)
  useEffect(() => {
    const orig = clock.getDelta.bind(clock);
    clock.getDelta = () => {
      const before = clock.elapsedTime;
      const d = orig();
      if (timeScale.v === 1) return d;
      clock.elapsedTime = before + d * timeScale.v;
      return d * timeScale.v;
    };
    return () => {
      clock.getDelta = orig;
      timeScale.v = 1;
    };
  }, [clock]);

  // ?debug3d exposes the camera so tests can sample its motion frame by frame; ?perf adds a light count (e2e/perf3d.mjs)
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (!q.has('debug3d') && !q.has('perf')) return;
    const lights = () => {
      let n = 0;
      scene.traverseVisible((o) => {
        if ((o as THREE.Light).isLight) n++;
      });
      return n;
    };
    const cam = {
      get mode() {
        return state.current.mode;
      },
      get replaying() {
        return !!state.current.replay;
      },
      get gliding() {
        return !!goal.current;
      },
      bounds,
      /** centres of every card and dial in every play area, by player */
      playAreas: () => Object.fromEntries(state.current.view.players.map((p) => [p.id, slots(p.id)])),
      timeScale: () => timeScale.v,
      /** the pose the current view wants */
      pose: () => modePose(state.current.mode, state.current.view, camera.aspect, null, handInset(gl.domElement)),
      inset: () => handInset(gl.domElement),
      /** start a replay of a made-up attack between the first two wizards (e2e/camera.mjs) */
      testReplay: () => {
        const v = state.current.view;
        const [a, b] = v.players;
        const m = keyMoment(v, [{ seq: 1e9, turn: v.turn.number, type: 'damage', playerId: b.id, text: '' }]);
        if (m) onTest.current({ ...m, casterId: a.id, targetId: b.id });
      },
      wizard: (pid: string) => {
        const p = state.current.view.players.find((x) => x.id === pid)?.pos;
        return p ? [p.x + 0.5, 0, p.y + 0.5] : null;
      },
    };
    (window as unknown as { __wizwar3d: unknown }).__wizwar3d = { camera, controls, gl, cam, ...(q.has('perf') ? { scene, lights } : {}) };
  }, [camera, controls, gl, scene, bounds, slots]);

  // a grab with the mouse or a finger hands the camera to the player until they pick a view again
  useEffect(() => {
    if (!controls) return;
    const grab = () => {
      userMoved.current = true;
      if (!state.current.replay) goal.current = null;
    };
    controls.addEventListener('start', grab);
    return () => controls.removeEventListener('start', grab);
  }, [controls]);

  const setGoal = (p: Pose) => {
    goal.current = toVec(p);
    setMaxDist(Math.max(26, goal.current.pos.distanceTo(goal.current.target) * 1.3));
  };

  // a view change (or Reset) glides to that view's pose
  const modeKey = mode.kind === 'player' ? `p:${mode.id}` : mode.preset;
  const first = useRef(true);
  useEffect(() => {
    if (first.current && sessionStorage.getItem(POSE_KEY)) {
      first.current = false;
      userMoved.current = true;
      return;
    }
    first.current = false;
    userMoved.current = false;
    setGoal(modePose(mode, view, aspect, following ? focus : null, handInset(gl.domElement)));
  }, [modeKey, reset]); // eslint-disable-line react-hooks/exhaustive-deps

  // re-frame when the viewport changes shape, cards are played, or the viewed wizard moves, unless the player
  // has taken the camera
  const players = framePlayers(view);
  const frameKey = `${view.board.width}x${view.board.height}|${players.map((p) => `${p.id}:${p.cards}:${mode.kind === 'player' && mode.id === p.id ? `${p.pos?.x},${p.pos?.y}` : ''}`).join('|')}`;
  useEffect(() => {
    if (userMoved.current || following || replay) return;
    setGoal(modePose(mode, view, aspect, null, handInset(gl.domElement)));
  }, [aspect.toFixed(2), frameKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // replay: a cinematic angle on caster -> target, the moment's effects re-played in slow motion, then back
  const onTest = useRef(onTestReplay);
  onTest.current = onTestReplay;
  const onDone = useRef(onReplayDone);
  onDone.current = onReplayDone;
  useEffect(() => {
    if (!replay || !controls) return;
    const saved = { pos: camera.position.clone(), target: controls.target.clone() };
    const ends = momentEnds(replay, livePos);
    if (ends) setGoal(cinematicPose(ends.from, ends.to, FOV, aspect, ...handInset(gl.domElement)));
    const start = setTimeout(() => {
      timeScale.v = REPLAY_SLOW;
      replayBus.dispatchEvent(new CustomEvent('replay', { detail: replay }));
    }, reducedMotion ? 0 : REPLAY_LEAD * 1000);
    const end = setTimeout(() => onDone.current(), (REPLAY_LEAD + REPLAY_SECS) * 1000);
    return () => {
      clearTimeout(start);
      clearTimeout(end);
      timeScale.v = 1;
      goal.current = saved;
    };
  }, [replay, controls]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || !controls || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = controls.target;
      const offset = camera.position.clone().sub(target);
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      // Shift + arrows / WASD pan (plain arrows and WASD move the wizard)
      const pan: Record<string, [number, number]> = { ArrowUp: [0, 1], w: [0, 1], ArrowDown: [0, -1], s: [0, -1], ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0] };
      if (e.shiftKey && pan[key]) {
        e.preventDefault();
        const fwd = new THREE.Vector3(-offset.x, 0, -offset.z);
        if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
        fwd.normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const step = fwd.multiplyScalar(pan[key][1]).add(right.multiplyScalar(pan[key][0]));
        const want = clampTarget(target.clone().add(step).toArray() as V3, bounds);
        const move = new THREE.Vector3(...want).sub(target);
        userMoved.current = true;
        goal.current = { pos: camera.position.clone().add(move), target: target.clone().add(move) };
        return;
      }
      if (e.shiftKey) return;
      if (key === 'q' || key === 'e') offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), ((key === 'q' ? 1 : -1) * Math.PI) / 12);
      else if (key === 'r' || key === 'f') offset.multiplyScalar(key === 'r' ? 0.85 : 1.18);
      else if (key === '1' || key === '2' || key === '3') return onPreset((['top', 'angle', 'follow'] as const)[Number(key) - 1]);
      else if (key >= '4' && key <= '9' && key.length === 1) return onPlayer(Number(key) - 4);
      else if (key === '0') return onReset();
      else if (key === 'p') return onReplay();
      else if (key === 'Escape' && state.current.replay) return onDone.current();
      else return;
      if (offset.length() < 4 || offset.length() > controls.maxDistance) return;
      userMoved.current = true;
      goal.current = null;
      camera.position.copy(target.clone().add(offset));
      controls.update();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [camera, controls, bounds, onPreset, onPlayer, onReset, onReplay]);

  // save the pose for this session (throttled), so a reload keeps where the player put the camera
  const lastSave = useRef(0);
  // velocities carried between frames, so moves ease in and out instead of starting at full speed
  const vTarget = useRef(new THREE.Vector3());
  const vPos = useRef(new THREE.Vector3());
  const lastT = useRef(performance.now());
  // the hand of cards and the camera bar change size (cards drawn, window wrapped): re-frame to keep clear of them
  const lastInset = useRef<Inset>(handInset(gl.domElement));
  const lastInsetCheck = useRef(0);
  useFrame(() => {
    // the camera runs on real time, even while a replay slows the scene; a long frame (tab switch, GC pause)
    // must not turn into one big camera jump
    const now = performance.now();
    const dt = Math.min((now - lastT.current) / 1000, 1 / 20);
    lastT.current = now;
    if (!controls) return;
    // keep the board in view: the target can't leave the table
    const t0 = controls.target;
    const c = clampTarget([t0.x, t0.y, t0.z], bounds);
    if (c[0] !== t0.x || c[2] !== t0.z) {
      const move = new THREE.Vector3(c[0] - t0.x, 0, c[2] - t0.z);
      t0.add(move);
      camera.position.add(move);
    }
    // the fog stays behind the far side of the table, however far out the view is
    const dist = camera.position.distanceTo(t0);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = Math.max(26, dist + 3);
      scene.fog.far = Math.max(48, dist + 25);
    }
    if (now - lastInsetCheck.current > 500) {
      lastInsetCheck.current = now;
      const inset = handInset(gl.domElement);
      if (Math.abs(inset[0] - lastInset.current[0]) + Math.abs(inset[1] - lastInset.current[1]) > 0.02) {
        lastInset.current = inset;
        if (!userMoved.current && !following && !replay) setGoal(modePose(mode, view, aspect, null, inset));
      }
    }
    if (now - lastSave.current > 1000 && userMoved.current && !replay) {
      lastSave.current = now;
      sessionStorage.setItem(POSE_KEY, JSON.stringify({ pos: camera.position.toArray(), target: t0.toArray() }));
    }
    if (following && focus && !replay) {
      // track the figure as drawn (mid-glide), keeping whatever angle and zoom the player has set
      const live = (focusId && livePos(focusId)) || new THREE.Vector3(focus.x + 0.5, 0, focus.y + 0.5);
      const want = new THREE.Vector3(live.x, 0, live.z);
      if (goal.current) {
        goal.current.pos.add(want.clone().sub(goal.current.target));
        goal.current.target.copy(want);
      } else {
        const before = controls.target.clone();
        if (reducedMotion) controls.target.copy(want);
        else smoothDamp(controls.target, want, vTarget.current, 0.35, CAMERA_SPEED, dt);
        camera.position.add(controls.target.clone().sub(before));
        controls.update();
        return;
      }
    }
    const g = goal.current;
    if (!g) return;
    if (reducedMotion) {
      camera.position.copy(g.pos);
      controls.target.copy(g.target);
    } else {
      smoothDamp(camera.position, g.pos, vPos.current, 0.4, CAMERA_SPEED * 3, dt);
      smoothDamp(controls.target, g.target, vTarget.current, 0.4, CAMERA_SPEED * 3, dt);
    }
    controls.update();
    if (camera.position.distanceTo(g.pos) < 0.02 && controls.target.distanceTo(g.target) < 0.02) goal.current = null;
  });
  return (
    <OrbitControls
      makeDefault
      target={initial.target}
      maxPolarAngle={Math.PI / 2.3}
      minDistance={4}
      maxDistance={maxDist}
      enableDamping={!reducedMotion}
      // pan along the table, not up into the air; right-drag, shift-drag and two-finger drag pan
      screenSpacePanning={false}
    />
  );
}
