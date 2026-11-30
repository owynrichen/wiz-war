// Frame-time and FPS samples from the 3D board (wiz-war-ydz), tagged with the quality tier. Nothing is measured
// with telemetry off; a hidden tab (no frames) or a long stall (tab switch) isn't counted.
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { count, histogram, telemetryEnabled, telemetryReady, warn } from './telemetry';

export function FrameStats({ tier }: { tier: 'low' | 'high' }) {
  const on = useRef(telemetryEnabled());
  const second = useRef({ start: 0, frames: 0 });
  useFrame((_, delta) => {
    if (!on.current || !telemetryReady() || delta <= 0 || delta > 1) return;
    histogram('wizwar.client.frame.duration', delta, { 'wizwar.quality.tier': tier });
    const s = second.current;
    const t = performance.now();
    if (!s.start) s.start = t;
    s.frames++;
    if (t - s.start >= 1000) {
      histogram('wizwar.client.fps', (s.frames * 1000) / (t - s.start), { 'wizwar.quality.tier': tier });
      s.start = t;
      s.frames = 0;
    }
  });
  return null;
}

/** The board dropped to low quality on its own (the frame rate sagged). */
export function qualityDowngraded(reason: 'decline' | 'fallback') {
  count('wizwar.client.quality.downgrades', 1, { 'wizwar.reason': reason });
  warn('wizwar.client.quality.downgrade', '3D quality dropped to low', { 'wizwar.reason': reason });
}

/** The GPU context was lost (the board shows the 2D fallback); absorbs wiz-war-gz1. */
export function webglContextLost() {
  count('wizwar.client.webgl.context_lost');
  warn('wizwar.client.webgl.fallback', 'WebGL context lost; showing the 2D board', { 'wizwar.reason': 'context_lost' });
}

/** WebGL couldn't start (the board shows the 2D fallback). */
export function webglFailed(why: string) {
  warn('wizwar.client.webgl.fallback', 'WebGL failed; showing the 2D board', { 'wizwar.reason': 'start_failed', 'exception.message': why });
}
