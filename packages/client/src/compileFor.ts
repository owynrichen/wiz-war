// Building shaders off the frame (wiz-war-8ew.47, wiz-war-tk7o): what ShaderWarmup and late arrivals share.
import * as THREE from 'three';
import { patch as patchFocus, uniforms as focusUniforms } from './focusShader';
import { paintLive } from './paintFlag';

let scratch: THREE.WebGLRenderTarget | null = null;
/** The board's start-up prep has finished (set by StartupPrep). */
export const startup = { done: false };

/** compileAsync for where the board is drawn: the Look draws the scene into a render target (linear, no tone
 * mapping), which takes a different shader from the canvas's, so warming for the canvas built the wrong ones. */
export function compileFor(gl: THREE.WebGLRenderer, obj: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene, painted: boolean) {
  // with the focus falloff on, FocusLight patches materials a few frames after they arrive: patch them now, so the
  // shaders built here are the ones drawn
  if (focusUniforms.uFocusMode.value > 0)
    obj.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) patchFocus(x);
    });
  if (!painted) return gl.compileAsync(obj, camera, scene);
  const prev = gl.getRenderTarget();
  // the programs are chosen (and their builds started) synchronously, so the target only needs to be set for the call
  gl.setRenderTarget((scratch ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType })));
  try {
    return gl.compileAsync(obj, camera, scene);
  } finally {
    gl.setRenderTarget(prev);
  }
}

/**
 * A piece that arrives after start-up (a model loading mid-match, the table's artifact piles after the prep's 12 s
 * cap, a model's fade-in copies): its shaders are built with compileAsync and it stays hidden until they're ready,
 * rather than linking every program in the frame that first draws it (0.6 s and 9.4 s Board3D frames in play on
 * +665, wiz-war-tk7o). Returns a cancel for unmount.
 */
export function showWhenCompiled(gl: THREE.WebGLRenderer, obj: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene, onReady?: () => void): () => void {
  // before the board's start-up prep, StartupPrep builds everything once the light count is fixed
  if (!startup.done) return () => {};
  let live = true;
  obj.visible = false;
  compileFor(gl, obj, camera, scene, paintLive.on)
    .catch(() => {})
    .finally(() => {
      if (!live) return;
      obj.visible = true;
      onReady?.();
    });
  return () => {
    if (live) obj.visible = true;
    live = false;
  };
}
