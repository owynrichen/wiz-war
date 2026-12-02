// The painterly exploration's eager part (wiz-war-8ew.48): whether ?paint is on, and the layer that skips the paint
// filter. Kept apart from PaintPass so the pass itself (its shaders) loads only when asked for.
export const PAINT_CRISP_LAYER = 2;
export const paintRequested = typeof location !== 'undefined' && new URLSearchParams(location.search).has('paint');
