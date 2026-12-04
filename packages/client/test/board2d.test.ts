import { describe, expect, it } from 'vitest';
import { clampCam, fillWidth, frameAll } from '../src/Board2DView';

const box = { w: 20 * 64 + 16, h: 20 * 64 + 16 };

describe('2D board camera (wiz-war-830.7.5.5.1)', () => {
  it('fills the width by default, centred on the focus vertically and kept on the board', () => {
    const c = fillWidth(box, 0.56, { x: 2, y: 1 });
    expect(c.span).toBe(box.w);
    // near the top edge: clamped so no more than the frame shows above
    expect(c.cy - (c.span * 0.56) / 2).toBeCloseTo(-8);
    // a tall screen: the whole height, panning sideways (no empty margin)
    const tall = fillWidth(box, 2, { x: 18, y: 5 });
    expect(tall.span * 2).toBeCloseTo(box.h);
    expect(tall.cx + tall.span / 2).toBeCloseTo(box.w - 8);
  });

  it('never loses the board: zoom limits and edge clamps', () => {
    const far = clampCam({ cx: 99999, cy: -99999, span: 10 }, box, 0.5);
    expect(far.span).toBe(64 * 4);
    expect(far.cx + far.span / 2).toBeLessThanOrEqual(box.w - 8 + 1e-6);
    expect(far.cy - (far.span * 0.5) / 2).toBeGreaterThanOrEqual(-8 - 1e-6);
    const out = clampCam({ cx: 0, cy: 0, span: 1e9 }, box, 0.5);
    expect(out.span).toBe(Math.max(box.w, box.h / 0.5));
    expect(out.cy).toBe(box.h / 2 - 8);
  });

  it('frames every point (the wizard and the targets), zooming out if it must', () => {
    const start = { cx: 300, cy: 300, span: 400 };
    const pts = [
      { x: 100, y: 100 },
      { x: 1100, y: 900 },
    ];
    const c = frameAll(start, pts, box, 0.6);
    for (const p of pts) {
      expect(Math.abs(p.x - c.cx)).toBeLessThanOrEqual(c.span / 2);
      expect(Math.abs(p.y - c.cy)).toBeLessThanOrEqual((c.span * 0.6) / 2);
    }
    expect(frameAll(start, [], box, 0.6)).toBe(start);
  });
});

describe('2D board camera framing under the HUD', () => {
  it('keeps the points out from under the turn panel and the hand', () => {
    const start = { cx: 640, cy: 300, span: 1300 };
    const foe = { x: 160, y: 300 + (1300 * 0.55) / 2 - 20 }; // near the view's bottom edge, under the hand
    const c = frameAll(start, [foe], box, 0.55, { top: 0.15, bottom: 0.25 });
    const viewH = c.span * 0.55;
    const clearBottom = c.cy + viewH / 2 - 0.25 * viewH;
    expect(foe.y).toBeLessThanOrEqual(clearBottom);
  });
});
