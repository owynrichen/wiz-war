// The 3D board's camera (wiz-war-7cc.5, wiz-war-8ew.44): presets that frame the board with every play area, panning
// with bounds, per-player views, and instant replay of key battle moments in slow motion.

import { patternBackground } from './teamPatterns';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import type { GameEvent, GameView } from '@wizwar/engine';
import { colorHex } from './Board';
import { CameraSlot, onFocusPlayer, onTutorialFocus, setProjector, setTablePoints, tablePointsOf } from './cameraBus';
import { pilePlacement } from './pileLayout';
import {
  ANGLE_DIR,
  angleDiff,
  cinematicPose,
  clampPitch,
  clampTarget,
  eyePose,
  facingYaw,
  fitPose,
  FP_PITCH,
  panBounds,
  playerDir,
  playerPoints,
  tablePoints,
  TOP_DIR,
  type FramePlayer,
  type Pose,
  type V3,
} from './cameraFraming';
import { reducedMotion } from './Fx3D';
import { gesture, isDrag } from './pointerGesture';
import { showSelfTarget } from './selfTarget';
import { formatNumber, t } from './i18n';
import { ANIM_SPEED, getSetting, setSetting, useSetting } from './settings';
import { boundKey, keyAction, keyPair, type KeyAction } from './keymap';
import { keyMoment, type KeyMoment } from './keyMoments';
import { setListener, setTimeScale } from './audio';
import { uxEvent } from './telemetry';
import { listenerSync } from './audio/spatial';

export type CameraPreset = 'top' | 'angle' | 'follow' | 'first';
const PRESETS: CameraPreset[] = ['top', 'angle', 'follow', 'first'];
const VIEW_KEYS: KeyAction[] = ['viewTop', 'viewAngle', 'viewFollow', 'viewFirst'];
export type CameraMode = { kind: 'preset'; preset: CameraPreset } | { kind: 'player'; id: string };
const CAMERA_KEY = 'wizwar.camera';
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
  const change = cur
    .clone()
    .sub(to)
    .clampLength(0, maxSpeed * smoothTime);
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

/** First person: whose figure the camera is inside (Board3D hides it), and how far round walls fade. */
export const firstPerson: { hide: string | null } = { hide: null };
/** Distance from the eye inside which faded materials dissolve (0: off). */
export const nearFade = { value: 0 };
const CLIP_CHUNK = '#include <clipping_planes_fragment>';
const NEAR_FADE_HEAD = 'uniform float uNearFade;\n';
const NEAR_FADE_GLSL = [
  '',
  'if (uNearFade > 0.0) {',
  '  float nf = clamp((length(vViewPosition) - uNearFade * 0.35) / (uNearFade * 0.65), 0.0, 1.0);',
  '  if (nf < 1.0 && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > nf) discard;',
  '}',
].join('\n');
const patched = new WeakSet<THREE.Material>();
/** Lets a lit material dissolve (dithered) close to the camera, so walls don't block the first-person view. */
export function fadeNearCamera(m: THREE.Material) {
  if (patched.has(m) || !('roughness' in m || 'shininess' in m)) return;
  patched.add(m);
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.uniforms.uNearFade = nearFade;
    sh.fragmentShader = NEAR_FADE_HEAD + sh.fragmentShader.replace(CLIP_CHUNK, CLIP_CHUNK + NEAR_FADE_GLSL);
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|nearFade`;
  m.needsUpdate = true;
}

/** Scales the scene clock: every animation and effect driven by it plays slower while this is below 1. */
export const timeScale = { v: 1 };
export { ANIM_SPEED } from './settings';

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
function modePose(mode: CameraMode, view: GameView, aspect: number, focus: { x: number; y: number } | null, inset: Inset = [0, 0], fpId: string | null = null): Pose {
  const players = framePlayers(view);
  if (mode.kind === 'preset' && mode.preset === 'first') {
    const p = view.players.find((x) => x.id === fpId);
    if (p?.pos) {
      const yaw = facingYaw(p.pos, null, opponentsOf(view, p.id));
      return eyePose([p.pos.x + 0.5, 0, p.pos.y + 0.5], yaw, FP_PITCH);
    }
  }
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

const opponentsOf = (view: GameView, id: string) => view.players.filter((p) => p.id !== id && p.alive && p.pos).map((p) => p.pos!);

/** Whose eyes the first-person view looks through: your wizard, or (spectating, or once you're out) the active one. */
function firstPersonId(view: GameView, me: string | null): string | null {
  const mine = view.players.find((p) => p.id === me && p.alive);
  if (mine) return mine.id;
  const active = view.players[view.turn.active];
  return active?.alive ? active.id : (view.players.find((p) => p.alive)?.id ?? null);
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
  /** targets lit for the card being played; with `onTargetSelf`, picks yourself where your figure is hidden */
  highlights?: ReadonlySet<string>;
  onTargetSelf?: () => void;
  /** where each wizard is drawn right now (mid-glide) */
  livePos: (pid: string) => THREE.Vector3 | null | undefined;
  /** the table slots of a player's play area (Board3D's layout), for tests */
  slots: (pid: string) => V3[];
}

/** Camera state for the 3D board: `bar` is the DOM control strip, `rig` goes inside the Canvas. */
export function useCamera({ view, me, livePos, slots, highlights, onTargetSelf }: CameraArgs): { bar: ReactNode; rig: ReactNode; initial: Pose } {
  const [mode, setModeState] = useState<CameraMode>(() => {
    // the Graphics "starting view" setting, or the view used last
    const start = getSetting('graphics.cameraView');
    const p = start === 'last' ? localStorage.getItem(CAMERA_KEY) : start;
    return { kind: 'preset', preset: p === 'top' || p === 'follow' || p === 'first' ? p : 'angle' };
  });
  const [announce, setAnnounce] = useState('');
  const [reset, setReset] = useState(0);
  const [moment, setMoment] = useState<KeyMoment | null>(null);
  const [replay, setReplay] = useState<KeyMoment | null>(null);
  const [autoSetting, setAuto] = useSetting('graphics.autoReplay');
  const auto = !reducedMotion && autoSetting;
  const playerLabel = (id: string) => {
    const p = view.players.find((x) => x.id === id);
    return p ? t('camera.playerView', { name: p.name, colour: t(`colour.${p.color}`) }) : '';
  };
  const setMode = (m: CameraMode) => {
    if (m.kind === 'preset') localStorage.setItem(CAMERA_KEY, m.preset);
    uxEvent('wizwar.ux.camera', { 'wizwar.camera.mode': m.kind === 'preset' ? m.preset : 'player' });
    sessionStorage.removeItem(POSE_KEY);
    setModeState(m);
    setReplay(null);
    setReset((n) => n + 1);
    setAnnounce(t('camera.announce', { view: m.kind === 'player' ? playerLabel(m.id) : t(`camera.${m.preset}`) }));
  };
  const setPreset = (p: CameraPreset) => setMode({ kind: 'preset', preset: p });
  const focusOn = (id: string) => setMode({ kind: 'player', id });
  useEffect(() => onFocusPlayer(focusOn));
  // where the tutorial's table things are (wiz-war-y5k): piles, play areas, life dials
  const tableView = useRef(view);
  tableView.current = view;
  useEffect(() => {
    setTablePoints((f) => {
      const v = tableView.current;
      if (f.kind === 'pile') return [pilePlacement(v.board, Object.values(v.board.homes))[f.pile]];
      const s = slots(f.player);
      return f.kind === 'lifeDial' ? s.slice(0, 1) : s;
    });
    return () => setTablePoints(null);
  }, [slots]);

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
  const fpId = firstPersonId(view, me);
  const [initial] = useState<Pose>(() => {
    const saved = sessionStorage.getItem(POSE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved) as Pose;
      } catch {
        // fall through to the preset
      }
    }
    return modePose(mode, view, innerWidth / Math.max(1, innerHeight), focus, [0, 0], fpId);
  });

  const preset = mode.kind === 'preset' ? mode.preset : null;
  const slot = useContext(CameraSlot);
  const brief = useSetting('accessibility.srVerbosity')[0] === 'brief';
  const controlsBar = (
    <div className="camera-bar" role="group" aria-label={t('camera.label')}>
      {PRESETS.map((p, i) => (
        <button
          key={p}
          className={`chip ${preset === p ? 'on' : ''}`}
          aria-pressed={preset === p}
          onClick={() => setPreset(p)}
          title={t('camera.viewKey', { view: t(`camera.${p}`), shortcut: boundKey(VIEW_KEYS[i]) })}
        >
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
            title={i < 5 ? t('camera.viewKey', { view: playerLabel(p.id), shortcut: formatNumber(i + 5) }) : playerLabel(p.id)}
            onClick={() => focusOn(p.id)}
          >
            <span className="swatch" style={patternBackground(p.color, colorHex(p.color))} />
            {p.name}
          </button>
        );
      })}
      <button className="chip" onClick={resetView} title={t('camera.resetKey', { shortcut: boundKey('cameraReset') })}>
        {t('camera.reset')}
      </button>
      <button className="chip" onClick={startReplay} disabled={!moment || !!replay} title={t('camera.replayKey', { shortcut: boundKey('replay') })}>
        {t('camera.replay')}
      </button>
      <label className="small camera-auto" title={reducedMotion ? t('camera.autoReduced') : undefined}>
        <input type="checkbox" checked={auto} disabled={reducedMotion} onChange={(e) => setAuto(e.target.checked)} />
        {t('camera.autoReplay')}
      </label>
      <span className="muted small" title={t('camera.dragHint', { rotate: keyPair('rotateLeft', 'rotateRight') })}>
        {t('camera.keys', {
          rotate: keyPair('rotateLeft', 'rotateRight'),
          zoom: keyPair('zoomIn', 'zoomOut'),
          views: VIEW_KEYS.map((a) => boundKey(a)).join('/'),
          reset: boundKey('cameraReset'),
          replay: boundKey('replay'),
        })}
      </span>
      {/* Settings → Accessibility "screen reader detail: brief" leaves view changes unannounced */}
      <span className="sr-only" aria-live={brief ? 'off' : 'polite'}>
        {announce}
      </span>
    </div>
  );
  const bar = (
    <>
      {slot ? createPortal(controlsBar, slot) : controlsBar}
      {onTargetSelf && showSelfTarget(preset === 'first', !!replay, me, highlights ?? new Set()) && (
        <button
          className="chip primary self-target"
          aria-label={t('camera.targetSelfLabel')}
          onClick={() => {
            // a look-around drag that ends on the button is not a click
            if (!gesture.dragged) onTargetSelf();
          }}
        >
          <span className="self-target-ring" aria-hidden="true" />
          {t('camera.targetSelf')}
        </button>
      )}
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
      fpId={fpId}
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
  fpId,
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
  fpId: string | null;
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
  const get3 = useThree((s) => s.get);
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
  const first = mode.kind === 'preset' && mode.preset === 'first';
  // first person: the figure's facing (from its last step), the player's look offsets, and the eased yaw
  const fp = useRef({ step: null as { dx: number; dy: number } | null, at: null as { id: string; x: number; y: number } | null, look: 0, pitch: FP_PITCH, yaw: null as number | null, entering: true });
  const fpPos = view.players.find((p) => p.id === fpId)?.pos ?? null;
  useEffect(() => {
    const f = fp.current;
    if (!fpId || !fpPos) return;
    const prev = f.at;
    if (prev && prev.id === fpId) {
      const dx = fpPos.x - prev.x;
      const dy = fpPos.y - prev.y;
      // a walk (not a teleport) sets the facing; looking around resets to face the way the wizard walks
      if ((dx || dy) && Math.abs(dx) + Math.abs(dy) <= 2) {
        f.step = { dx, dy };
        f.look = 0;
      }
    } else f.step = null;
    f.at = { id: fpId, x: fpPos.x, y: fpPos.y };
  }, [fpId, fpPos?.x, fpPos?.y]); // eslint-disable-line react-hooks/exhaustive-deps
  const fpGoal = (): Pose | null => {
    if (!fpId || !fpPos) return null;
    const live = livePos(fpId) ?? new THREE.Vector3(fpPos.x + 0.5, 0, fpPos.y + 0.5);
    const yaw = facingYaw(fpPos, fp.current.step, opponentsOf(view, fpId)) + fp.current.look;
    return eyePose([live.x, 0, live.z], yaw, fp.current.pitch);
  };
  const bounds = useMemo(() => panBounds(view.board, 4), [view.board.width, view.board.height]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = useRef({ mode, replay, view, fpId });
  state.current = { mode, replay, view, fpId };

  // the scene clock runs slower during a replay's slow motion (every clip and effect reads it)
  useEffect(() => {
    const orig = clock.getDelta.bind(clock);
    clock.getDelta = () => {
      const before = clock.elapsedTime;
      const d = orig();
      // the Gameplay animation speed setting runs the whole scene faster
      const k = timeScale.v * ANIM_SPEED[getSetting('gameplay.animSpeed')];
      if (k === 1) return d;
      clock.elapsedTime = before + d * k;
      return d * k;
    };
    return () => {
      clock.getDelta = orig;
      timeScale.v = 1;
      setTimeScale(1);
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
      /** the tutorial focus being held (its step key), null when none */
      tutorialFocus: () => tutorial.current?.key ?? null,
      get gliding() {
        const m = state.current.mode;
        return !!goal.current || (m.kind === 'preset' && m.preset === 'first' && fp.current.entering);
      },
      /** first person: whose eyes, the look angles, and whose figure is hidden */
      firstPerson: () => {
        const id = state.current.fpId;
        return { id, pitch: fp.current.pitch, look: fp.current.look, hidden: firstPerson.hide, drawn: (id && livePos(id)?.toArray()) || null };
      },
      bounds,
      /** centres of every card and dial in every play area, by player */
      playAreas: () => Object.fromEntries(state.current.view.players.map((p) => [p.id, slots(p.id)])),
      /** where the deck and discard pile sit on the table */
      boardSize: () => ({ width: state.current.view.board.width, height: state.current.view.board.height }),
      piles: () => pilePlacement(state.current.view.board, Object.values(state.current.view.board.homes)),
      /** a table point on the canvas, as fractions of its size (tools/rules-shots.mjs places its markers with it) */
      project: (p: [number, number, number]) => {
        const v = new THREE.Vector3(...p).project(camera);
        return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
      },
      timeScale: () => timeScale.v,
      /** the pose the current view wants */
      pose: () => modePose(state.current.mode, state.current.view, camera.aspect, null, handInset(gl.domElement), state.current.fpId),
      inset: () => handInset(gl.domElement),
      /** start a replay of a made-up attack between the first two wizards (e2e/camera.mjs); `secs` runs it longer, so
       * that only Skip can end it however slowly the test's clicks arrive */
      testReplay: (secs?: number) => {
        replaySecs.current = secs ?? null;
        const v = state.current.view;
        const [a, b] = v.players;
        const m = keyMoment(v, [{ seq: 1e9, turn: v.turn.number, type: 'damage', playerId: b.id, text: '' }]);
        if (m) onTest.current({ ...m, casterId: a.id, targetId: b.id });
      },
      wizard: (pid: string) => {
        const p = state.current.view.players.find((x) => x.id === pid)?.pos;
        return p ? [p.x + 0.5, 0, p.y + 0.5] : null;
      },
      /** a creature's body (Bestial Forces): it stands in its square's corner (Board3D Creatures) */
      creature: (id: string) => {
        const c = state.current.view.creatures?.find((x) => x.id === id);
        return c ? [c.pos.x + 0.72, 0.25, c.pos.y + 0.72] : null;
      },
    };
    (window as unknown as { __wizwar3d: unknown }).__wizwar3d = { camera, controls, gl, cam, r3f: get3, gesture, ...(q.has('perf') ? { scene, lights, setSetting } : {}) };
  }, [camera, controls, gl, scene, bounds, slots, get3]);

  // a grab with the mouse or a finger hands the camera to the player until they pick a view again
  useEffect(() => {
    if (!controls) return;
    // a press only takes the camera once it becomes a drag (the pointer rule below); the wheel takes it at once
    const grab = () => {
      if (gesture.down && !gesture.dragged) return;
      takeCamera.current();
    };
    controls.addEventListener('start', grab);
    return () => controls.removeEventListener('start', grab);
  }, [controls]);
  const takeCamera = useRef(() => {});
  takeCamera.current = () => {
    userMoved.current = true;
    // the player took the camera: the tutorial's focus lets go and won't move it back
    tutorial.current = null;
    if (!state.current.replay) goal.current = null;
  };

  // The tutorial's focus (wiz-war-y5k): glide to frame what the guide is talking about (and the wizard), and back to
  // the view it left when the step ends; the player grabbing the camera or choosing a view ends it with no return.
  // Not in the views that track a wizard (follow, first person) or during a replay. Reduced motion cuts.
  const tutorial = useRef<{ key: string; saved: Goal | null } | null>(null);
  useEffect(
    () =>
      onTutorialFocus((f) => {
        const st = state.current;
        const m = st.mode;
        if (!f) {
          const cur = tutorial.current;
          tutorial.current = null;
          if (!cur) return;
          if (cur.saved) goal.current = { pos: cur.saved.pos.clone(), target: cur.saved.target.clone() };
          else setGoal(modePose(m, st.view, camera.aspect, null, handInset(gl.domElement)));
          return;
        }
        if (!controls || st.replay || (m.kind === 'preset' && (m.preset === 'follow' || m.preset === 'first'))) return;
        const pts: V3[] = [];
        for (const q of f.squares) pts.push([q.x + 0.15, 0, q.y + 0.15], [q.x + 0.85, 0.6, q.y + 0.85]);
        for (const tp of f.table) pts.push(...tablePointsOf(tp));
        const me = st.view.players.find((p) => p.id === f.player && p.alive)?.pos;
        if (me && pts.length) pts.push([me.x + 0.5, 0, me.y + 0.5]);
        if (!pts.length) return;
        const prev = tutorial.current;
        const saved = prev ? prev.saved : userMoved.current ? { pos: camera.position.clone(), target: controls.target.clone() } : null;
        tutorial.current = { key: f.key, saved };
        const dir = camera.position.clone().sub(controls.target).normalize();
        const pose = fitPose(pts, [dir.x, dir.y, dir.z], FOV, camera.aspect, 0.15, ...handInset(gl.domElement));
        // never closer than a few squares: the picture keeps some of the board round it
        const off = new THREE.Vector3(...pose.pos).sub(new THREE.Vector3(...pose.target));
        if (off.length() < 9) off.setLength(9);
        setGoal({ target: pose.target, pos: new THREE.Vector3(...pose.target).add(off).toArray() as V3 });
      }),
    [controls], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // world points to the screen, for the tutorial's rings in 3D
  useEffect(() => {
    const v = new THREE.Vector3();
    setProjector((pts) => {
      const r = gl.domElement.getBoundingClientRect();
      camera.updateMatrixWorld();
      return pts.map((p) => {
        v.set(...p).project(camera);
        return v.z > 1 || v.z < -1 ? null : { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      });
    });
    return () => setProjector(null);
  }, [camera, gl]);

  const setGoal = (p: Pose) => {
    goal.current = toVec(p);
    setMaxDist(Math.max(26, goal.current.pos.distanceTo(goal.current.target) * 1.3));
  };

  // a view change (or Reset) glides to that view's pose
  const modeKey = mode.kind === 'player' ? `p:${mode.id}` : mode.preset;
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current && sessionStorage.getItem(POSE_KEY)) {
      firstRun.current = false;
      userMoved.current = true;
      return;
    }
    firstRun.current = false;
    userMoved.current = false;
    tutorial.current = null;
    if (mode.kind === 'preset' && mode.preset === 'first') {
      Object.assign(fp.current, { look: 0, pitch: FP_PITCH, entering: true });
      goal.current = null;
      return;
    }
    setGoal(modePose(mode, view, aspect, following ? focus : null, handInset(gl.domElement)));
  }, [modeKey, reset]); // eslint-disable-line react-hooks/exhaustive-deps

  // re-frame when the viewport changes shape, cards are played, or the viewed wizard moves, unless the player
  // has taken the camera
  const players = framePlayers(view);
  const frameKey = `${view.board.width}x${view.board.height}|${players.map((p) => `${p.id}:${p.cards}:${mode.kind === 'player' && mode.id === p.id ? `${p.pos?.x},${p.pos?.y}` : ''}`).join('|')}`;
  useEffect(() => {
    if (userMoved.current || following || first || replay || tutorial.current) return;
    setGoal(modePose(mode, view, aspect, null, handInset(gl.domElement)));
  }, [aspect.toFixed(2), frameKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // replay: a cinematic angle on caster -> target, the moment's effects re-played in slow motion, then back
  const onTest = useRef(onTestReplay);
  onTest.current = onTestReplay;
  const onDone = useRef(onReplayDone);
  onDone.current = onReplayDone;
  const replaySecs = useRef<number | null>(null);
  useEffect(() => {
    if (!replay || !controls) return;
    const saved = { pos: camera.position.clone(), target: controls.target.clone() };
    const ends = momentEnds(replay, livePos);
    if (ends) setGoal(cinematicPose(ends.from, ends.to, FOV, aspect, ...handInset(gl.domElement)));
    const start = setTimeout(
      () => {
        timeScale.v = REPLAY_SLOW;
        setTimeScale(REPLAY_SLOW);
        replayBus.dispatchEvent(new CustomEvent('replay', { detail: replay }));
      },
      reducedMotion ? 0 : REPLAY_LEAD * 1000,
    );
    const end = setTimeout(() => onDone.current(), (REPLAY_LEAD + (replaySecs.current ?? REPLAY_SECS)) * 1000);
    return () => {
      replaySecs.current = null;
      clearTimeout(start);
      clearTimeout(end);
      timeScale.v = 1;
      setTimeScale(1);
      // back to the view it left: re-framed for whatever changed meanwhile, unless the player had taken the camera
      if (userMoved.current || following || first) goal.current = saved;
      else setGoal(modePose(state.current.mode, state.current.view, camera.aspect, null, handInset(gl.domElement)));
    };
  }, [replay, controls]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || !controls || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = controls.target;
      const offset = camera.position.clone().sub(target);
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      // the bindings from Settings → Controls (keymap.ts)
      const act = keyAction(e.key);
      const m = state.current.mode;
      if (m.kind === 'preset' && m.preset === 'first' && !state.current.replay && !e.shiftKey && (act === 'rotateLeft' || act === 'rotateRight')) {
        e.preventDefault();
        fp.current.look += ((act === 'rotateLeft' ? 1 : -1) * Math.PI) / 8;
        return;
      }
      // Shift + the move keys pan (the move keys alone move the wizard)
      const pan: Partial<Record<KeyAction, [number, number]>> = { moveUp: [0, 1], moveDown: [0, -1], moveLeft: [-1, 0], moveRight: [1, 0] };
      const panBy = act && pan[act];
      if (e.shiftKey && panBy) {
        e.preventDefault();
        const fwd = new THREE.Vector3(-offset.x, 0, -offset.z);
        if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
        fwd.normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const step = fwd.multiplyScalar(panBy[1]).add(right.multiplyScalar(panBy[0]));
        const want = clampTarget(target.clone().add(step).toArray() as V3, bounds);
        const move = new THREE.Vector3(...want).sub(target);
        userMoved.current = true;
        goal.current = { pos: camera.position.clone().add(move), target: target.clone().add(move) };
        return;
      }
      if (e.shiftKey) return;
      const views: Partial<Record<KeyAction, CameraPreset>> = { viewTop: PRESETS[0], viewAngle: PRESETS[1], viewFollow: PRESETS[2], viewFirst: PRESETS[3] };
      if (act === 'rotateLeft' || act === 'rotateRight') offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), ((act === 'rotateLeft' ? 1 : -1) * Math.PI) / 12);
      else if (act === 'zoomIn' || act === 'zoomOut') offset.multiplyScalar(act === 'zoomIn' ? 0.85 : 1.18);
      else if (act && views[act]) return onPreset(views[act]);
      else if (key >= '5' && key <= '9' && key.length === 1) return onPlayer(Number(key) - 5);
      else if (act === 'cameraReset') return onReset();
      else if (act === 'replay') return onReplay();
      else if (key === 'Escape' && state.current.replay) return onDone.current();
      else return;
      if (m.kind === 'preset' && m.preset === 'first' && !state.current.replay) return;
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
  // positional board sounds hear from the camera (cheap: only passed on when the camera moved)
  const syncListener = useMemo(() => listenerSync(setListener), []);
  useFrame(() => syncListener(camera.matrixWorld.elements));
  useEffect(() => () => setListener(null), []);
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
        if (!userMoved.current && !following && !first && !replay && !tutorial.current) setGoal(modePose(mode, view, aspect, null, inset));
      }
    }
    if (now - lastSave.current > 1000 && userMoved.current && !replay) {
      lastSave.current = now;
      sessionStorage.setItem(POSE_KEY, JSON.stringify({ pos: camera.position.toArray(), target: t0.toArray() }));
    }
    // hold still while a pointer is pressed and not yet dragging, so the click lands where it was aimed
    if (gesture.down && !gesture.dragged) return;
    const fpOn = first && !replay;
    firstPerson.hide = fpOn ? fpId : null;
    nearFade.value = fpOn ? 1.1 : 0;
    camera.near = fpOn ? 0.05 : 0.1;
    if (!fpOn) fp.current.entering = true;
    if (fpOn) {
      const want = fpGoal();
      if (!want) return;
      goal.current = null;
      const f = fp.current;
      // ease the turn (a cut with reduced motion); the figure's own glide carries the camera square to square
      const wantYaw = Math.atan2(want.target[0] - want.pos[0], want.target[2] - want.pos[2]);
      f.yaw = f.yaw === null || reducedMotion ? wantYaw : f.yaw + angleDiff(f.yaw, wantYaw) * Math.min(1, dt * 10);
      const pose = eyePose([want.pos[0], 0, want.pos[2]], f.yaw, f.pitch);
      const pos = new THREE.Vector3(...pose.pos);
      const tgt = new THREE.Vector3(...pose.target);
      if (f.entering && !reducedMotion) {
        smoothDamp(camera.position, pos, vPos.current, 0.3, CAMERA_SPEED * 3, dt);
        smoothDamp(controls.target, tgt, vTarget.current, 0.3, CAMERA_SPEED * 3, dt);
        if (camera.position.distanceTo(pos) < 0.03) f.entering = false;
      } else {
        camera.position.copy(pos);
        controls.target.copy(tgt);
        f.entering = false;
      }
      camera.lookAt(controls.target);
      camera.updateProjectionMatrix();
      return;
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
  // The click-versus-drag rule for every view (pointerGesture.ts). A press holds the camera still (no glide,
  // no follow), so the board under the pointer at pointer-up is what was under it at pointer-down and the click
  // lands; a press that stays under the threshold undoes any orbit or pan OrbitControls began, and is a click.
  // Past the threshold (or with a second finger) it is a drag: orbit/pan, or in first person a look around.
  const fpLook = first && !replay;
  const fpLookRef = useRef(fpLook);
  fpLookRef.current = fpLook;
  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let start: { x: number; y: number; type: string; pos: THREE.Vector3; target: THREE.Vector3 | null } | null = null;
    let last: { x: number; y: number } | null = null;
    // where the mouse last rested with no button held (a press the browser reports only as a move starts there)
    let hoverOnCanvas = false;
    let hoverAt: { x: number; y: number } | null = null;
    const becomeDrag = () => {
      gesture.dragged = true;
      if (!fpLookRef.current) takeCamera.current();
    };
    const down = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      gesture.down = true;
      if (pointers.size > 1) return becomeDrag();
      gesture.dragged = false;
      start = { x: e.clientX, y: e.clientY, type: e.pointerType, pos: camera.position.clone(), target: controls?.target.clone() ?? null };
      last = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      // a mouse press or release the browser sent as a chorded move (no pointerdown/up, seen in headless Chrome
      // after an interrupted click): start or end the gesture from the button state
      if (e.pointerType === 'mouse') {
        if (!start && e.buttons & 1 && (e.target === el || hoverOnCanvas)) {
          // the press happened where the pointer last rested (on the canvas): start there, then take this move
          down(hoverAt ? ({ pointerId: e.pointerId, clientX: hoverAt.x, clientY: hoverAt.y, pointerType: e.pointerType } as PointerEvent) : e);
        } else if (start && !e.buttons && pointers.has(e.pointerId)) return up(e);
        if (!e.buttons) {
          hoverOnCanvas = e.target === el;
          hoverAt = { x: e.clientX, y: e.clientY };
        }
      }
      if (!start || !last || !pointers.has(e.pointerId)) return;
      if (!gesture.dragged) {
        if (!isDrag(e.clientX - start.x, e.clientY - start.y, start.type)) return;
        becomeDrag();
      }
      if (fpLookRef.current && pointers.size === 1 && (e.buttons & 1 || e.pointerType !== 'mouse')) {
        // first-person look sensitivity and invert (Graphics settings)
        const k = 0.005 * getSetting('graphics.lookSensitivity');
        fp.current.look -= (e.clientX - last.x) * k;
        fp.current.pitch = clampPitch(fp.current.pitch - (e.clientY - last.y) * k * (getSetting('graphics.invertLook') ? -1 : 1));
      }
      last = { x: e.clientX, y: e.clientY };
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (start && !gesture.dragged && controls && !fpLookRef.current && start.target) {
        // a click: put back the little orbit or pan the press began (and drop its damping)
        const damping = (controls as unknown as { enableDamping: boolean }).enableDamping;
        (controls as unknown as { enableDamping: boolean }).enableDamping = false;
        controls.update();
        camera.position.copy(start.pos);
        controls.target.copy(start.target);
        controls.update();
        (controls as unknown as { enableDamping: boolean }).enableDamping = damping;
        camera.updateMatrixWorld();
      }
      if (pointers.size) return;
      start = null;
      last = null;
      gesture.down = false;
      // the click (if any) follows pointer-up; after it, forget the drag
      setTimeout(() => (gesture.dragged = false), 0);
    };
    el.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      el.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      gesture.down = false;
      gesture.dragged = false;
    };
  }, [gl, camera, controls]);
  useEffect(
    () => () => {
      firstPerson.hide = null;
      nearFade.value = 0;
    },
    [],
  );

  const [dragSpeed] = useSetting('controls.dragSpeed');
  const leftPans = useSetting('controls.leftDrag')[0] === 'pan';
  return (
    <OrbitControls
      makeDefault
      enabled={!first || !!replay}
      target={initial.target}
      maxPolarAngle={Math.PI / 2.3}
      minDistance={4}
      maxDistance={maxDist}
      enableDamping={!reducedMotion}
      // pan along the table, not up into the air; right-drag, shift-drag and two-finger drag pan (or, with Settings →
      // Controls "left drag: pan", left and one-finger drags pan and the others rotate)
      screenSpacePanning={false}
      rotateSpeed={dragSpeed}
      panSpeed={dragSpeed}
      mouseButtons={leftPans ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE } : undefined}
      touches={leftPans ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE } : undefined}
    />
  );
}
