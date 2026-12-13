// Frame-time and FPS samples from the 3D board (wiz-war-ydz), tagged with the quality tier. Nothing is measured
// with telemetry off; a hidden tab (no frames) or a long stall (tab switch) isn't counted.
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { noteFrame, resizing } from './diagnostics';
import { pace } from './FramePacer';
import { count, deviceContext, type Attrs, histogram, telemetryEnabled, telemetryReady, warn } from './telemetry';

/** Frame samples carry the quality tier and the look drawn (wiz-war-sie0), both low-cardinality: Hybrid's tuning
 * (crisp, or cheap after a slow-frame fallback) rides on the look as 'hybrid-cheap'. */
export function FrameStats({ tier, paint }: { tier: 'low' | 'high'; paint: string }) {
  const on = useRef(telemetryEnabled());
  const second = useRef({ start: 0, frames: 0 });
  // problem reports (wiz-war-3e3.16): long frames, and a fresh render to read the canvas from for the screenshot
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const w = window as { __wizwarRender3d?: () => void };
    const f = () => gl.render(scene, camera);
    w.__wizwarRender3d = f;
    return () => {
      if (w.__wizwarRender3d === f) delete w.__wizwarRender3d;
    };
  }, [gl, scene, camera]);
  useFrame((_, delta) => {
    // a quiet board draws at the idle rate on purpose (FramePacer): its frames say nothing about the device
    // and nor do frames while the window is resized (the canvas and its buffers are rebuilt, wiz-war-fzqp)
    if (pace.idle || resizing()) return;
    if (delta > 0.05 && delta <= 1) noteFrame(delta * 1000);
    if (!on.current || !telemetryReady() || delta <= 0 || delta > 1) return;
    histogram('wizwar.client.frame.duration', delta, { 'wizwar.quality.tier': tier, 'wizwar.paint': paint });
    const s = second.current;
    const t = performance.now();
    if (!s.start) s.start = t;
    s.frames++;
    if (t - s.start >= 1000) {
      histogram('wizwar.client.fps', (s.frames * 1000) / (t - s.start), { 'wizwar.quality.tier': tier, 'wizwar.paint': paint });
      s.start = t;
      s.frames = 0;
    }
  });
  return null;
}

/** The board dropped to low quality on its own (the frame rate sagged), or ('paint') Hybrid fell back to its cheap
 * tuning first. */
export function qualityDowngraded(reason: 'decline' | 'fallback' | 'paint') {
  if (reason === 'paint') {
    count('wizwar.client.quality.downgrades', 1, { 'wizwar.reason': reason });
    warn('wizwar.client.quality.downgrade', 'Hybrid look dropped to its cheaper tuning', { 'wizwar.reason': reason });
    return;
  }
  count('wizwar.client.quality.downgrades', 1, { 'wizwar.reason': reason });
  warn('wizwar.client.quality.downgrade', '3D quality dropped to low', { 'wizwar.reason': reason });
}

/** What a lost context is reported with: the device class and browser, the quality tier, the render pixel ratio and
 * the drawing buffer, and the GPU objects alive at the time (wiz-war-c16). */
export interface LostContext {
  tier: 'low' | 'high';
  dpr: number;
  buffer: string;
  textures: number;
  geometries: number;
  /** seconds since the canvas was made */
  uptime: number;
}

/** The GPU context was lost (the board shows the 2D fallback until it's restored); absorbs wiz-war-gz1. */
export function webglContextLost(c?: LostContext) {
  let dev: Attrs = {};
  try {
    dev = deviceContext();
  } catch {
    // no navigator or screen (tests)
  }
  const cls = { 'wizwar.device.class': String(dev['wizwar.device.class'] ?? 'unknown') };
  count('wizwar.client.webgl.context_lost', 1, cls);
  const extra: Attrs = c
    ? {
        'wizwar.quality.tier': c.tier,
        'wizwar.render.dpr': c.dpr,
        'wizwar.render.buffer': c.buffer,
        'wizwar.gpu.textures': c.textures,
        'wizwar.gpu.geometries': c.geometries,
        'wizwar.uptime_s': c.uptime,
      }
    : {};
  warn('wizwar.client.webgl.fallback', 'WebGL context lost; showing the 2D board', { 'wizwar.reason': 'context_lost', ...dev, ...cls, ...extra });
}

/** The browser gave the GPU context back: the 3D board is shown again. */
export function webglContextRestored() {
  count('wizwar.client.webgl.context_restored');
  warn('wizwar.client.webgl.restored', 'WebGL context restored; back to the 3D board', {});
}

/** WebGL couldn't start (the board shows the 2D fallback). */
export function webglFailed(why: string) {
  warn('wizwar.client.webgl.fallback', 'WebGL failed; showing the 2D board', { 'wizwar.reason': 'start_failed', 'exception.message': why });
}
