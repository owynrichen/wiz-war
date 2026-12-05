// The 2D board as a camera (wiz-war-830.7.5.5.1): it fills the stage's width and pans and zooms like the 3D view.
// Wheel or pinch zooms, a drag pans (the shared click-versus-drag rule, so clicks on squares still land),
// Shift+arrows pan, +/- or R/F zoom, 0 resets. On your turn the view follows your wizard and keeps the legal targets
// in sight; reduced motion snaps instead of gliding. The controls render in the game's Camera panel. The tutorial's
// focus (wiz-war-y5k) zooms and pans to what the guide is talking about, and back after unless the player moved it.
import { boundKey, keyAction } from './keymap';
import type { GameView } from '@wizwar/engine';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CELL } from './Board';
import { onTutorialFocus } from './cameraBus';
import { t } from './i18n';
import { isDrag } from './pointerGesture';
import { useReducedMotion } from './ui';

export interface Cam2D {
  /** the view's centre, in board units (CELL per square) */
  cx: number;
  cy: number;
  /** the visible width, in board units */
  span: number;
}

const PAD = 8;
const MIN_SPAN = CELL * 4;

/** The board's extent with its frame. */
export function boardBox(view: GameView) {
  return { w: view.board.width * CELL + 2 * PAD, h: view.board.height * CELL + 2 * PAD };
}

/** Keep the view on the board: zoom within limits, and the centre where no more than the margin shows past an edge
 * (an axis wider than the board is centred on it). `aspect` is the container's height / width. */
export function clampCam(c: Cam2D, box: { w: number; h: number }, aspect: number): Cam2D {
  const maxSpan = Math.max(box.w, box.h / aspect);
  const span = Math.min(maxSpan, Math.max(MIN_SPAN, c.span));
  const axis = (v: number, visible: number, size: number) => (visible >= size ? size / 2 - PAD : Math.min(size - PAD - visible / 2, Math.max(-PAD + visible / 2, v)));
  return { span, cx: axis(c.cx, span, box.w), cy: axis(c.cy, span * aspect, box.h) };
}

/** The default framing: the board fills the view, with no empty margin: its whole width on a wide screen (panning
 * up and down), its whole height on a tall one (panning sideways), centred on `focus` (a square). */
export function fillWidth(box: { w: number; h: number }, aspect: number, focus: { x: number; y: number } | null): Cam2D {
  const at = (v: number | undefined, size: number) => (v === undefined ? size / 2 - PAD : (v + 0.5) * CELL);
  return clampCam({ span: Math.min(box.w, box.h / aspect), cx: at(focus?.x, box.w), cy: at(focus?.y, box.h) }, box, aspect);
}

/** Move (and zoom out if it must) so every point (board units) is inside the inner 80 % of the view's clear part:
 * `inset` is how much of the view's height the turn panel covers at the top and the hand at the bottom (fractions). */
export function frameAll(c: Cam2D, pts: { x: number; y: number }[], box: { w: number; h: number }, aspect: number, inset = { top: 0, bottom: 0 }): Cam2D {
  if (!pts.length) return c;
  const clear = Math.max(0.3, 1 - inset.top - inset.bottom);
  // the clear band's centre sits this far (in view heights) below the view's centre
  const shift = (inset.top - inset.bottom) / 2;
  const minX = Math.min(...pts.map((p) => p.x)) - CELL / 2;
  const maxX = Math.max(...pts.map((p) => p.x)) + CELL / 2;
  const minY = Math.min(...pts.map((p) => p.y)) - CELL / 2;
  const maxY = Math.max(...pts.map((p) => p.y)) + CELL / 2;
  const inner = 0.8;
  let span = c.span;
  span = Math.max(span, (maxX - minX) / inner, (maxY - minY) / inner / aspect / clear);
  const halfW = (span * inner) / 2;
  const halfH = (span * aspect * clear * inner) / 2;
  let { cx } = c;
  let mid = c.cy + shift * span * aspect;
  if (minX < cx - halfW) cx = minX + halfW;
  if (maxX > cx + halfW) cx = maxX - halfW;
  if (minY < mid - halfH) mid = minY + halfH;
  if (maxY > mid + halfH) mid = maxY - halfH;
  return clampCam({ cx, cy: mid - shift * span * aspect, span }, box, aspect);
}

/** Board-unit centres of highlighted targets that are squares or wizards (others are near them anyway). */
function targetPoints(view: GameView, highlights: Set<string>) {
  const out: { x: number; y: number }[] = [];
  for (const id of highlights) {
    if (id.startsWith('sq:')) {
      const [x, y] = id.slice(3).split(',').map(Number);
      out.push({ x: (x + 0.5) * CELL, y: (y + 0.5) * CELL });
    } else if (id.startsWith('wz:')) {
      const p = view.players.find((q) => q.id === id.slice(3));
      if (p) out.push({ x: (p.pos.x + 0.5) * CELL, y: (p.pos.y + 0.5) * CELL });
    }
  }
  return out;
}

/** How much of the board view the turn panel (top) and the hand of cards (bottom) cover, as fractions of its height. */
function coveredEdges(el: HTMLElement | null): { top: number; bottom: number } {
  if (!el) return { top: 0, bottom: 0 };
  const r = el.getBoundingClientRect();
  const prompt = document.querySelector('.stage .game-prompt')?.getBoundingClientRect();
  const cards = [...document.querySelectorAll('.stage .hand .card')].map((c) => c.getBoundingClientRect().top);
  const h = Math.max(1, r.height);
  return {
    top: prompt ? Math.min(0.5, Math.max(0, prompt.bottom - r.top) / h) : 0,
    bottom: cards.length ? Math.min(0.5, Math.max(0, r.bottom - Math.min(...cards)) / h) : 0,
  };
}

export function Board2DView({
  view,
  me,
  myTurn,
  highlights,
  controlsSlot,
  children,
}: {
  view: GameView;
  me: string | null;
  myTurn: boolean;
  highlights: Set<string>;
  /** where the camera controls go (the game's Camera panel) */
  controlsSlot: HTMLElement | null;
  /** draws the board for a viewBox */
  children: (viewBox: string) => ReactNode;
}) {
  const box = useMemo(() => boardBox(view), [view.board.width, view.board.height]); // eslint-disable-line react-hooks/exhaustive-deps
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1, h: 1 });
  const aspect = size.h / Math.max(1, size.w);
  const reduced = useReducedMotion();
  const mine = view.players.find((p) => p.id === me);
  const focus = mine?.alive ? mine.pos : null;
  const [cam, setCamState] = useState<Cam2D | null>(null);
  const camRef = useRef<Cam2D | null>(null);
  const anim = useRef<number | null>(null);
  const [announce, setAnnounce] = useState('');

  // Moves (drags, glides) write the svg's viewBox directly, without re-rendering the board each frame; React state
  // catches up when the move settles.
  const commit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draw = useCallback(
    (c: Cam2D, settle: boolean) => {
      camRef.current = c;
      const svg = wrap.current?.querySelector('svg.board');
      svg?.setAttribute('viewBox', `${c.cx - c.span / 2} ${c.cy - (c.span * aspect) / 2} ${c.span} ${c.span * aspect}`);
      wrap.current?.setAttribute('data-cam', `${Math.round(c.cx)},${Math.round(c.cy)},${Math.round(c.span)}`);
      if (commit.current) clearTimeout(commit.current);
      if (settle) setCamState(c);
      else commit.current = setTimeout(() => setCamState(camRef.current), 150);
    },
    [aspect],
  );
  const setCam = useCallback(
    (next: Cam2D | ((c: Cam2D) => Cam2D), glide = false) => {
      const from = camRef.current;
      const raw = typeof next === 'function' ? (from ? next(from) : null) : next;
      if (!raw) return;
      const to = clampCam(raw, box, aspect);
      if (anim.current !== null) cancelAnimationFrame(anim.current);
      anim.current = null;
      if (!glide || reduced || !from) return draw(to, !from);
      const t0 = performance.now();
      const step = (now: number) => {
        // the first frame's timestamp can be from before t0: never ease backwards past the start
        const k = Math.min(1, Math.max(0, (now - t0) / 320));
        const e = 1 - (1 - k) ** 3;
        draw({ cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, span: from.span + (to.span - from.span) * e }, k >= 1);
        anim.current = k < 1 ? requestAnimationFrame(step) : null;
      };
      anim.current = requestAnimationFrame(step);
    },
    [box, aspect, reduced, draw],
  );
  useEffect(
    () => () => {
      if (commit.current) clearTimeout(commit.current);
    },
    [],
  );
  useEffect(() => () => void (anim.current !== null && cancelAnimationFrame(anim.current)), []);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth || 1, h: el.clientHeight || 1 });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // first framing, and again (kept on the board) when the stage changes size
  useEffect(() => {
    if (size.w <= 1) return;
    setCam(camRef.current ?? fillWidth(box, aspect, focus));
  }, [size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = useCallback(() => {
    setCam(fillWidth(box, aspect, focus), true);
    setAnnounce(t('camera.announceReset'));
  }, [box, aspect, focus, setCam]);
  const zoom = useCallback(
    (k: number, at?: { x: number; y: number }) =>
      setCam((c) => {
        const span = c.span * k;
        if (!at) return { ...c, span };
        // keep the point under the pointer (board units) where it is
        return { span, cx: at.x + (c.cx - at.x) * (span / c.span), cy: at.y + (c.cy - at.y) * (span / c.span) };
      }),
    [setCam],
  );

  // the tutorial's focus: frame its squares and the wizard; back to the view it left when it's cleared, unless the
  // player has moved the board since
  const tut = useRef<{ key: string; pts: { x: number; y: number }[]; saved: Cam2D | null; set: Cam2D | null } | null>(null);
  const frameTutorial = useCallback(() => {
    const f = tut.current;
    const c = camRef.current;
    if (!f || f.set || !c || !f.pts.length || size.w <= 1) return;
    const next = clampCam(frameAll({ ...c, span: Math.min(c.span, CELL * 6) }, f.pts, box, aspect, coveredEdges(wrap.current)), box, aspect);
    if (!(next.span > 0)) return;
    f.set = next;
    setCam(next, true);
  }, [box, aspect, setCam, size.w]);
  useEffect(
    () =>
      onTutorialFocus((f) => {
        const cur = tut.current;
        if (!f) {
          tut.current = null;
          const c = camRef.current;
          if (cur?.saved && cur.set && c && Math.abs(c.cx - cur.set.cx) + Math.abs(c.cy - cur.set.cy) + Math.abs(c.span - cur.set.span) < 2) setCam(cur.saved, true);
          return;
        }
        const pts = f.squares.map((q) => ({ x: (q.x + 0.5) * CELL, y: (q.y + 0.5) * CELL }));
        const me = view.players.find((p) => p.id === f.player && p.alive)?.pos;
        if (me && pts.length) pts.push({ x: (me.x + 0.5) * CELL, y: (me.y + 0.5) * CELL });
        tut.current = { key: f.key, pts, saved: cur?.saved ?? camRef.current, set: null };
        frameTutorial();
      }),
    [frameTutorial], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => frameTutorial(), [cam === null, frameTutorial]); // eslint-disable-line react-hooks/exhaustive-deps

  // follow on your turn: your wizard and the legal targets stay in sight (and the tutorial's focus)
  const hlKey = [...highlights].sort().join('|');
  useEffect(() => {
    if (!myTurn || !camRef.current) return;
    const pts = targetPoints(view, highlights);
    if (tut.current) pts.push(...tut.current.pts);
    if (focus) pts.push({ x: (focus.x + 0.5) * CELL, y: (focus.y + 0.5) * CELL });
    const next = frameAll(camRef.current, pts, box, aspect, coveredEdges(wrap.current));
    const c = camRef.current;
    if (Math.abs(next.cx - c.cx) + Math.abs(next.cy - c.cy) + Math.abs(next.span - c.span) > 1) setCam(next, true);
  }, [myTurn, view.turn.number, focus?.x, focus?.y, hlKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // board units at a client point
  const toBoard = (clientX: number, clientY: number) => {
    const el = wrap.current;
    const c = camRef.current;
    if (!el || !c) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return { x: c.cx + ((clientX - r.left) / r.width - 0.5) * c.span, y: c.cy + ((clientY - r.top) / r.height - 0.5) * c.span * aspect };
  };

  // wheel zoom (not passive: the page must not scroll)
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(Math.exp(e.deltaY * 0.0015), toBoard(e.clientX, e.clientY));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // drag to pan, two fingers to pinch; a drag drops the click that follows it
  const press = useRef<{ pointers: Map<number, { x: number; y: number }>; dragged: boolean; start: { x: number; y: number; type: string } | null; pinch: number | null }>({
    pointers: new Map(),
    dragged: false,
    start: null,
    pinch: null,
  });
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const p = press.current;
    p.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (p.pointers.size === 1) {
      p.dragged = false;
      p.start = { x: e.clientX, y: e.clientY, type: e.pointerType };
    } else p.dragged = true;
    const move = (ev: PointerEvent) => {
      const last = p.pointers.get(ev.pointerId);
      if (!last) return;
      if (!p.dragged && p.start && !isDrag(ev.clientX - p.start.x, ev.clientY - p.start.y, p.start.type)) return;
      p.dragged = true;
      const pts = [...p.pointers.entries()];
      if (pts.length >= 2) {
        const other = pts.find(([id]) => id !== ev.pointerId)?.[1];
        if (other) {
          const d = Math.hypot(ev.clientX - other.x, ev.clientY - other.y);
          if (p.pinch) zoom(p.pinch / Math.max(1, d), toBoard((ev.clientX + other.x) / 2, (ev.clientY + other.y) / 2));
          p.pinch = d;
        }
      } else {
        const el = wrap.current;
        const c = camRef.current;
        if (el && c) {
          const k = c.span / Math.max(1, el.clientWidth);
          setCam({ ...c, cx: c.cx - (ev.clientX - last.x) * k, cy: c.cy - (ev.clientY - last.y) * k });
        }
      }
      p.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    };
    const up = (ev: PointerEvent) => {
      if (!p.pointers.delete(ev.pointerId)) return;
      p.pinch = null;
      if (p.pointers.size) return;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      // the click (if any) follows pointer-up; after it, forget the drag
      setTimeout(() => (p.dragged = false), 0);
    };
    if (p.pointers.size === 1) {
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', up, true);
      window.addEventListener('pointercancel', up, true);
    }
  };

  // keyboard: Shift+arrows pan, +/- (or R/F) zoom, 0 resets (arrows alone move the wizard)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)))) return;
      // the bindings from Settings → Controls (keymap.ts)
      const act = keyAction(e.key);
      const pan = act && { moveLeft: [-1, 0], moveRight: [1, 0], moveUp: [0, -1], moveDown: [0, 1] }[act as string];
      if (pan && e.shiftKey) {
        e.preventDefault();
        setCam((c) => ({ ...c, cx: c.cx + pan[0] * CELL, cy: c.cy + pan[1] * CELL }), true);
      } else if (e.shiftKey && e.key.length !== 1) return;
      else if (act === 'zoomIn') zoom(1 / 1.25);
      else if (act === 'zoomOut') zoom(1.25);
      else if (act === 'cameraReset') reset();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setCam, zoom, reset]);

  // between renders the latest view lives in camRef (drags and glides write the svg directly)
  const c = camRef.current ?? cam ?? fillWidth(box, aspect, focus);
  const viewBox = `${c.cx - c.span / 2} ${c.cy - (c.span * aspect) / 2} ${c.span} ${c.span * aspect}`;
  const controls = (
    <div className="camera-bar camera-bar-2d" role="group" aria-label={t('camera.label')}>
      <button className="chip" onClick={() => zoom(1 / 1.25)}>
        {t('camera2d.zoomIn')}
      </button>
      <button className="chip" onClick={() => zoom(1.25)}>
        {t('camera2d.zoomOut')}
      </button>
      <button className="chip" onClick={() => setCam({ ...c, span: Infinity }, true)}>
        {t('camera2d.wholeBoard')}
      </button>
      <button className="chip" onClick={reset} title={t('camera.resetKey', { shortcut: boundKey('cameraReset') })}>
        {t('camera.reset')}
      </button>
      <span className="muted small">{t('camera2d.keys')}</span>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
  return (
    <div
      ref={wrap}
      className="board2d-view"
      data-cam={`${Math.round(c.cx)},${Math.round(c.cy)},${Math.round(c.span)}`}
      onPointerDown={onPointerDown}
      onClickCapture={(e) => {
        if (press.current.dragged) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      {children(viewBox)}
      {controlsSlot && createPortal(controls, controlsSlot)}
    </div>
  );
}
