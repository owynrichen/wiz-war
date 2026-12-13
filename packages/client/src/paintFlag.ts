// The painterly look's eager part (wiz-war-8ew.48): the modes, the chosen look (Settings > Graphics > Look, or
// ?paint= for the page), and the crisp layer that skips the paint filter. Kept apart from PaintPass so the pass
// itself (its shaders) loads only when a look is on.
import type { Object3D } from 'three';
import { PAINT_LOOKS } from './settings';

export const PAINT_MODES = PAINT_LOOKS;
export type PaintMode = (typeof PAINT_MODES)[number];
export const PAINT_CRISP_LAYER = 2;
/** Objects (in-scene labels) a mounted PaintPass moves onto the crisp layer, and back to layer 0 when it goes. */
export const crispObjects = new Set<Object3D>();
/** The look to draw at this quality: low quality is always off. */
export const paintFor = (look: PaintMode, low: boolean): PaintMode => (low ? 'off' : look);
/** A Look is being drawn (the scene goes through the paint pass's render target): late shader builds target it. */
export const paintLive: { on: boolean } = { on: false };
/**
 * Hybrid's tuning (wiz-war-sie0): 'crisp' (wiz-war-4zxb: DPR-scaled brush, native resolution on small canvases), or
 * 'cheap' (half resolution, radius 3: the pre-crisp cost) once the frame-rate watch saw sustained slow frames with
 * Hybrid on. Uniforms and render-target sizes only, never a shader recompile.
 */
export const paintTuning: { cheap: boolean; soft: boolean } = { cheap: false, soft: false };
// soft: software GL, where Hybrid is drawn as Paper (PaintPass), so the cheap tuning saves nothing
