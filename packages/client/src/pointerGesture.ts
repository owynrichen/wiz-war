// One click-versus-drag rule for the 3D board (wiz-war-8ew.45): a press that moves less than the threshold is a
// click (it reaches the board, and any tiny orbit or pan it caused is undone); past the threshold, or with two
// fingers, it is a drag (orbit, pan or first-person look) and the click that follows is dropped.

import { getSetting } from './settings';

/** Movement allowed in a click, in CSS pixels; fingers and pens wobble more than a mouse. */
export const DRAG_PX = 6;
/** Settings → Controls "tap tolerance": how much more (or less) a press may wander and still be a click. */
export const TAP_SCALE = { small: 0.5, normal: 1, large: 2 } as const;
export const dragThreshold = (pointerType: string, tolerance: keyof typeof TAP_SCALE = getSetting('controls.tapTolerance')) =>
  (pointerType === 'touch' ? DRAG_PX * 2 : pointerType === 'pen' ? DRAG_PX * 1.5 : DRAG_PX) * TAP_SCALE[tolerance];
export const isDrag = (dx: number, dy: number, pointerType: string) => Math.hypot(dx, dy) > dragThreshold(pointerType);

/** The press on the 3D canvas right now: `down` while a pointer is held, `dragged` once it has become a drag. */
export const gesture = { down: false, dragged: false };
