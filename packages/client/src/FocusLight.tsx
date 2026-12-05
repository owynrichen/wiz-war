// Focus on the play area (wiz-war-8ew.50, prototype): beyond the board, play areas, life dials and card piles the
// table and its props either fall off into darkness under a soft pool of warm light (spotlight) or fade out to the
// scene background (vignette). No extra lights: every lit/basic material in the scene gets a world-position
// rounded-rectangle falloff injected with onBeforeCompile, sharing one set of uniforms, so switching mode is free.
// ?focus=spotlight|vignette|off picks the mode; low quality starts off unless the URL asks for one.
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { GameView } from '@wizwar/engine';
import { tablePoints } from './cameraFraming';
import { focusTune, patch, uniforms } from './focusShader';
import { t } from './i18n';
import { getSetting } from './settings';

export type FocusMode = 'off' | 'spotlight' | 'vignette' | 'vignette-layer';
const ALL: FocusMode[] = ['off', 'spotlight', 'vignette', 'vignette-layer'];
const MODE_ID: Record<FocusMode, number> = { off: 0, spotlight: 1, vignette: 2, 'vignette-layer': 3 };

const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('focus') : null;
const asked = ALL.includes(param as FocusMode) ? (param as FocusMode) : null;
/** The Graphics setting (settings.ts), or the URL's for this page; 'default' follows DEFAULT_FOCUS. */
const chosen = (): FocusMode | null => {
  const s = getSetting('graphics.focus');
  return s === 'default' ? null : s;
};
/** The default (Owyn, wiz-war-8ew.50): the table fades to transparent over the page's painted background. */
const DEFAULT_FOCUS: FocusMode = 'vignette-layer';
/**
 * vignette-layer needs an alpha canvas, which is fixed when the canvas is made, so it is only on offer when it is
 * the starting mode (the default, or asked for).
 */
export const focusAlpha = (chosen() ?? DEFAULT_FOCUS) === 'vignette-layer';
export const FOCUS_MODES: FocusMode[] = focusAlpha ? ALL : ALL.slice(0, 3);

/**
 * The starting mode: the URL's (?focus=off turns it off), else the default. Low quality keeps an opaque canvas, so
 * vignette-layer falls back to the colour vignette there.
 */
export function initialFocus(low = false): FocusMode {
  const m = chosen() ?? DEFAULT_FOCUS;
  return m === 'vignette-layer' && low ? 'vignette' : m;
}

/** Hand size the bounds allow for, so the focus doesn't creep each time a card is played. */
const ROOM_CARDS = 6;

/** The play-area rectangle on the table (x/z centre and half size) from the camera framing points. */
export function focusRect(view: Pick<GameView, 'board' | 'players'>) {
  const players = view.players.map((p) => ({ id: p.id, home: view.board.homes[p.id] ?? null, pos: null, cards: ROOM_CARDS }));
  const pts = tablePoints(view.board, players);
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[2]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 };
}

/** Applies the focus falloff to the whole scene; render inside the Canvas. */
export function FocusLight({ view, mode }: { view: Pick<GameView, 'board' | 'players'>; mode: FocusMode }) {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  // the layer mode clears to transparent and drops the scene background (restored when leaving it)
  useEffect(() => {
    if (mode !== 'vignette-layer') return;
    const bg = scene.background;
    scene.background = null;
    gl.setClearAlpha(0);
    return () => {
      scene.background = bg;
      gl.setClearAlpha(1);
    };
  }, [mode, scene, gl]);
  const rect = useMemo(() => focusRect(view), [view.board, view.players.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    uniforms.uFocusMode.value = MODE_ID[mode];
    uniforms.uFocusCenter.value.set(rect.cx, rect.cz);
    // a little margin by default so the rounded corners never clip a pile or dial (?focusStart moves it)
    uniforms.uFocusHalf.value.set(Math.max(0.5, rect.hx + focusTune.start), Math.max(0.5, rect.hz + focusTune.start));
    if (scene.background instanceof THREE.Color) uniforms.uFocusBg.value.copy(scene.background);
    (window as unknown as { __wizwarFocus?: FocusMode }).__wizwarFocus = mode;
  }, [mode, rect, scene]);
  // new props and pieces arrive as models load: catch them before the frame that first draws them (every few frames
  // drew a new piece unpatched first, building two shaders for it: wiz-war-eer)
  useFrame(() => {
    if (mode === 'off') return;
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const x of Array.isArray(m) ? m : [m]) patch(x);
    });
  });
  return null;
}

/** Temporary dev toggle (the settings menu comes later): cycles off, spotlight, vignette. */
export function FocusToggle({ mode, onChange }: { mode: FocusMode; onChange: (m: FocusMode) => void }) {
  if (!asked) return null;
  const next = FOCUS_MODES[(FOCUS_MODES.indexOf(mode) + 1) % FOCUS_MODES.length];
  return (
    <button type="button" className="focus-toggle" onClick={() => onChange(next)} aria-label={t('board.focusToggle', { mode: t(`board.focus.${mode}`) })}>
      {t('board.focus.label', { mode: t(`board.focus.${mode}`) })}
    </button>
  );
}
