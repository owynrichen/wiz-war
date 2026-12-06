// Shader warm-up (wiz-war-8ew.47). A material whose shader hasn't been built stalls the frame it first draws in,
// so the first fireball or dart froze the board for a moment. Once the table is set up, and the browser is idle, this
// builds the shaders of everything on the board (some of it not in view yet), the models likely to arrive
// (forms, items), the effects' models and the plain
// materials effects are made of, against the board's own lights and fog. compileAsync uses
// KHR_parallel_shader_compile where the browser has it, so the build itself doesn't stall either.
import { useGLTF } from '@react-three/drei';
import { extendGltf } from './gltfDecode';
import { useLoader, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useLayoutEffect, useState } from 'react';
import * as THREE from 'three';
import { patch as patchFocus, uniforms as focusUniforms } from './focusShader';
import { FX_SHEETS, fxUrl, keepSheet } from './Fx3D';
import { holdLightBudget, settleLightBudget } from './LightBudget';
import { capTextures, shareTextures } from './textureBudget';
import { applyMetalEnvironment, metalEnvironment, preparePiece } from './modelPrep';

const FX_MODELS = ['fx-fireball', 'fx-fire-dart', 'fx-flask', 'fx-shard', 'fx-rocks', 'fx-coin', 'fx-feather', 'fx-link', 'fx-ghost', 'fx-vines', 'fx-pain-orb', 'fx-mallet', 'fx-fly'];

const idle = (f: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 200));

let scratch: THREE.WebGLRenderTarget | null = null;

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

/** Plain materials in the shapes effects use (sprites, additive and see-through meshes, lit debris). */
function effectMaterials(): THREE.Object3D {
  const g = new THREE.Group();
  const tex = new THREE.Texture();
  const box = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  const mats: THREE.Material[] = [];
  for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide])
    for (const map of [null, tex]) {
      mats.push(new THREE.MeshBasicMaterial({ map, side, transparent: true, depthWrite: false }));
      mats.push(new THREE.MeshBasicMaterial({ map, side, toneMapped: false }));
      // additive glows (SpellFx's add()): see-through and not tone mapped
      mats.push(new THREE.MeshBasicMaterial({ map, side, transparent: true, depthWrite: false, toneMapped: false }));
      mats.push(new THREE.MeshStandardMaterial({ map, side, transparent: true }));
      mats.push(new THREE.MeshStandardMaterial({ map, side }));
    }
  for (const m of mats) g.add(new THREE.Mesh(box, m));
  // instanced additive motes (SpellFx Motes)
  for (const side of [THREE.FrontSide, THREE.DoubleSide]) g.add(new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ side, transparent: true, depthWrite: false, toneMapped: false }), 1));
  g.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })));
  g.add(new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })));
  g.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })));
  g.add(new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false })));
  g.add(new THREE.Points(box, new THREE.PointsMaterial({ map: tex, transparent: true, depthWrite: false })));
  return g;
}

/** Uploads a piece's textures to the GPU one per idle slice, so they don't all land in the frame that first draws it. */
function uploadTextures(gl: THREE.WebGLRenderer, root: THREE.Object3D, done: () => void, progress?: (f: number) => void) {
  const texs = new Set<THREE.Texture>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const mat of Array.isArray(m) ? m : m ? [m] : []) for (const v of Object.values(mat)) if (v instanceof THREE.Texture && !(v as THREE.CubeTexture).isCubeTexture) texs.add(v);
  });
  const list = [...texs];
  const n = list.length;
  const next = () => {
    progress?.(n ? 1 - list.length / n : 1);
    const t = list.shift();
    if (!t) return done();
    gl.initTexture(t);
    idle(next);
  };
  next();
}

/** Keeps every shader program the board has built (wiz-war-eer). three.js deletes a program once no material uses
 * it, so an effect disposing its materials threw its shaders away and the next one (a fireball after a fireball)
 * linked them again, one or two 50 to 150 ms links per effect. A few hundred programs is a little GPU memory. */
export function ProgramPin() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const pinned = new WeakSet<object>();
    const pin = () => {
      for (const p of (gl.info.programs ?? []) as unknown as { usedTimes: number }[])
        if (!pinned.has(p)) {
          pinned.add(p);
          p.usedTimes++;
        }
    };
    const id = setInterval(pin, 250);
    return () => clearInterval(id);
  }, [gl]);
  return null;
}

// models still loading through three's default manager (useGLTF uses it): the start-up prep waits for them
let loading = 0;
{
  const m = THREE.DefaultLoadingManager;
  const start = m.itemStart.bind(m);
  const end = m.itemEnd.bind(m);
  const error = m.itemError.bind(m);
  m.itemStart = (u) => (loading++, start(u));
  m.itemEnd = (u) => ((loading = Math.max(0, loading - 1)), end(u));
  m.itemError = (u) => ((loading = Math.max(0, loading - 1)), error(u));
}

/** Longest the board stays veiled while its shaders build and textures upload (a slow GPU then just draws). */
const PREPARE_MAX_MS = 12000;

/** Start-up (wiz-war-av3): before the board's first visible frame, build its shaders with compileAsync (parallel where
 * KHR_parallel_shader_compile exists) and upload its textures one per idle slice, so the first frames don't link
 * dozens of programs and upload every texture at once (1 to 4.5 s frames). Frames run as usual (the camera frames the
 * board, pieces update), but nothing is drawn until the last, hidden frame; onReady then lifts the veil. */
export function StartupPrep({ ready, painted, onReady, onProgress }: { ready: boolean; painted: boolean; onReady: () => void; onProgress?: (f: number) => void }) {
  const { gl, camera, scene } = useThree();
  const [render] = useState(() => gl.render);
  useLayoutEffect(() => {
    holdLightBudget();
    // what render does besides drawing: world matrices, so clicks and the camera work under the veil
    gl.render = (sc, cam) => {
      if (sc.matrixWorldAutoUpdate) sc.updateMatrixWorld();
      if (cam.parent === null && cam.matrixWorldAutoUpdate) cam.updateMatrixWorld();
    };
    return () => void (gl.render = render);
  }, [gl, render]);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const finish = () => {
      if (!live) return;
      live = false;
      gl.render = render;
      settleLightBudget();
      onReady();
    };
    const cap = setTimeout(finish, PREPARE_MAX_MS);
    const prepare = () => {
      // every piece has run frames by now (lights on, materials settled): fix the light count, which is built into
      // every lit shader
      settleLightBudget();
      onProgress?.(0.1);
      void compileFor(gl, scene, camera, scene, painted)
        .catch(() => {})
        .finally(() =>
          uploadTextures(
            gl,
            scene,
            () => {
              if (!live) return;
              // the next frame draws, still under the veil, and builds what compileAsync can't reach (shadow-map depth
              // materials, the Look's passes) before the board is shown
              gl.render = render;
              requestAnimationFrame(() => requestAnimationFrame(() => idle(finish)));
            },
            (f) => onProgress?.(0.4 + 0.6 * f),
          ),
        );
    };
    // wait for the board's pieces and the table dressing to finish mounting (their models resolve one by one): the
    // scene is ready once its object count holds still for a few checks
    let last = -1;
    let still = 0;
    const settle = () => {
      if (!live) return;
      let n = 0;
      scene.traverse(() => void n++);
      still = n === last ? still + 1 : 0;
      last = n;
      // and nothing still loading (the table dressing's artifact piles came in just after the veil lifted)
      if (still >= 2 && loading === 0) prepare();
      else setTimeout(() => idle(settle), 200);
    };
    idle(settle);
    return () => {
      live = false;
      clearTimeout(cap);
    };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** An effect sheet put on the GPU (and kept there) in idle time, so the first effect that uses it doesn't upload it. */
function WarmSheet({ url, done }: { url: string; done: () => void }) {
  const texture = useLoader(THREE.TextureLoader, url);
  const gl = useThree((s) => s.gl);
  useEffect(() => void idle(() => (keepSheet(gl, texture), done())), [gl, texture]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function WarmModel({ url, painted, done }: { url: string; painted: boolean; done: () => void }) {
  const { scene } = useGLTF(url, false, false, extendGltf);
  const { gl, camera, scene: board } = useThree();
  useEffect(
    () =>
      void idle(() => {
        // prepared as the board prepares it (shadows, team colour, metal reflections), so the shaders match
        // and with the board's texture cap and sharing applied first (Gltf does the same), so the textures uploaded
        // here are the very objects the board draws: before, the board swapped in capped or shared copies and
        // uploaded them again on first draw (40 to 100 ms frames)
        capTextures(scene);
        shareTextures(scene);
        const piece = preparePiece(scene);
        applyMetalEnvironment(piece, metalEnvironment(gl));
        void compileFor(gl, piece, camera, board, painted)
          .catch(() => {})
          .finally(() => uploadTextures(gl, piece, done));
      }),
    [scene, gl, camera, board], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return null;
}

/** Mount once the table is set up (ready); models: the match's likely arrivals (forms, items), as URLs. */
/** onSettled: called once every model has been compiled and uploaded (the board's loading is over). */
export function ShaderWarmup({ ready, painted, models, onSettled }: { ready: boolean; painted: boolean; models: string[]; onSettled?: () => void }) {
  const { gl, camera, scene } = useThree();
  const [go, setGo] = useState(false);
  // one model at a time (fetch, parse, compile, textures), each in idle time, rather than all of them at once
  const [count, setCount] = useState(1);
  useEffect(() => {
    if (!ready || go) return;
    idle(() => {
      const extra = effectMaterials();
      // everything on the board, in view or not, then the effect materials (not added to the board)
      void compileFor(gl, scene, camera, scene, painted)
        .then(() => compileFor(gl, extra, camera, scene, painted))
        .catch(() => {})
        .finally(() => setGo(true));
    });
  }, [ready, go, gl, camera, scene, painted]);
  // the effect sheets first (small, and every effect uses some), then the models
  const sheets = FX_SHEETS.map((id) => fxUrl(id)).filter((u): u is string => !!u);
  const urls = [...sheets, ...new Set([...models, ...FX_MODELS.map((id) => fxUrl(id))])].filter((u): u is string => !!u);
  const settled = go && count > urls.length;
  useEffect(() => {
    if (settled) onSettled?.();
  }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!go || settled) return null;
  return (
    <Suspense fallback={null}>
      {urls.slice(0, count).map((u, i) => {
        const done = () => i === count - 1 && idle(() => setCount((n) => Math.max(n, i + 2)));
        return i < sheets.length ? <WarmSheet key={u} url={u} done={done} /> : <WarmModel key={u} url={u} painted={painted} done={done} />;
      })}
    </Suspense>
  );
}
