// Render on demand (wiz-war-gg6): the 3D canvas runs with frameloop="never" and this drives it. While something is
// happening (input, a game update, the camera moving, a sector turning, anything calling wake()) it draws every
// display frame, up to the Graphics frame-rate cap; a quiet board only keeps its ambient motion (breathing, bobbing
// treasures, torches) going at IDLE_FPS, which frees the GPU and the main thread on phones.
import { useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { noteError, noteResize, RESIZE_QUIET_MS } from './diagnostics';

/** Frames per second drawn while the board is quiet. */
export const IDLE_FPS = 30;
/** How long input keeps the board at the full frame rate. */
const INPUT_MS = 2500;
/** How long a game update keeps it there (moves, effects and projectiles play out from the update). */
export const UPDATE_MS = 4000;

/**
 * Shared pacing state: `idle` is true while the board draws at IDLE_FPS (FrameStats skips those frames). `scene` is
 * the scene clock in seconds (carried on across restarts), `sceneAt` when it was read (performance.now()):
 * e2e/frame-timing.mjs checks the clock keeps wall time at any display rate.
 */
export const pace = { busyUntil: 0, idle: false, why: '', scene: 0, sceneAt: 0 };

/** Keep the board at the full frame rate for `ms` from now. */
export function wake(ms = INPUT_MS, why = 'wake') {
  const until = performance.now() + ms;
  if (until > pace.busyUntil) {
    pace.busyUntil = until;
    pace.why = why;
  }
}

const INPUTS = ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'touchstart', 'touchmove'] as const;

/** Whether the camera moved visibly (float drift from a settled ease doesn't count). */
function moved(a: THREE.Matrix4, b: THREE.Matrix4) {
  for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i] - b.elements[i]) > 1e-4) return true;
  return false;
}

/**
 * True while the window is being resized and for RESIZE_QUIET_MS after (wiz-war-fzqp): the board turns its frame-rate
 * watch off meanwhile (resize frames run long on any device). Changes state twice a burst of resizes, not per event.
 */
export function useResizing() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let h: ReturnType<typeof setTimeout> | undefined;
    const resized = () => {
      noteResize();
      setOn(true);
      clearTimeout(h);
      h = setTimeout(() => {
        setOn(false);
        // draw the settled size at the full rate for a moment
        wake(500, 'resize');
      }, RESIZE_QUIET_MS);
    };
    addEventListener('resize', resized, { passive: true });
    visualViewport?.addEventListener('resize', resized, { passive: true });
    return () => {
      clearTimeout(h);
      removeEventListener('resize', resized);
      visualViewport?.removeEventListener('resize', resized);
    };
  }, []);
  return on;
}

/**
 * One display frame of pacing: draws (and returns true) when the frame is due. The scene is advanced with no
 * timestamp, so r3f takes the step from its own clock in seconds (scaled by the animation speed and slow motion in
 * Camera3D) - passing rAF's millisecond time made every clip and effect run a thousand times too fast between
 * skipped frames and ignored the speed setting (wiz-war-klv). Animations therefore take the same wall time at any
 * display rate. r3f stops its clock for frameloop="never" (it expects timestamps), so the ticker keeps it running.
 */
export function makeTicker(fps: number, clock: THREE.Clock, advance: () => void, onIdle?: (idle: boolean) => void) {
  let last = 0;
  const step = fps > 0 ? 1000 / fps : 0;
  const idleStep = 1000 / IDLE_FPS;
  return (now: number) => {
    const idle = now > pace.busyUntil;
    if (idle !== pace.idle) {
      pace.idle = idle;
      onIdle?.(idle);
    }
    // a little slack, so a 60 Hz display capped at 60 doesn't skip every other frame
    if (now - last < Math.max(step, idle ? idleStep : 0) - 2) return false;
    last = now;
    if (!clock.running) clock.start();
    advance();
    return true;
  };
}

export function FramePacer({ fps, onIdle }: { fps: number; onIdle?: (idle: boolean) => void }) {
  const advance = useThree((s) => s.advance);
  const camera = useThree((s) => s.camera);
  const clock = useThree((s) => s.clock);
  useEffect(() => {
    const input = (e: Event) => wake(INPUT_MS, e.type);
    for (const e of INPUTS) window.addEventListener(e, input, { passive: true, capture: true });
    wake(UPDATE_MS, 'mount');
    (window as { __wizwarPace?: typeof pace }).__wizwarPace = pace;
    let raf = 0;
    const seen = new THREE.Matrix4();
    let offset = pace.scene;
    let at = 0;
    const pacer = makeTicker(
      fps,
      clock,
      () => {
        // stamped when the clock is read, at the frame's start: a frame that takes seconds to draw (shaders compiled
        // on first use under software GL) shows its time in the next frame's step, not this one's (wiz-war-dt57)
        const readAt = performance.now();
        advance(undefined as unknown as number);
        // the clock is zeroed when restarted: pace.scene carries on from where it was
        if (clock.elapsedTime < at) offset += at;
        at = clock.elapsedTime;
        pace.scene = offset + at;
        pace.sceneAt = readAt;
      },
      (idle) => onIdle?.(idle),
    );
    let failed = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      // a frame that throws (a resize mid-draw, a bad effect) is reported and skipped: the loop keeps going, so the
      // board recovers on the next frame instead of stopping for good (wiz-war-fzqp)
      try {
        if (!pacer(now)) return;
      } catch (e) {
        if (failed++ % 600 === 0) {
          noteError(`3D frame failed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
          console.error(e);
        }
        return;
      }
      // a camera still easing (after a drag, a follow, a framing move) counts as busy
      if (moved(camera.matrixWorld, seen)) {
        seen.copy(camera.matrixWorld);
        wake(500, 'camera');
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      for (const e of INPUTS) window.removeEventListener(e, input, { capture: true });
    };
  }, [advance, camera, clock, fps, onIdle]);
  return null;
}
