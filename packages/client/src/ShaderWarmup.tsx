// Shader warm-up (wiz-war-8ew.47). A material whose shader hasn't been built stalls the frame it first draws in,
// so the first fireball or dart froze the board for a moment. Once the table is set up, and the browser is idle, this
// builds the shaders of everything on the board (some of it not in view yet), the models likely to arrive
// (forms, items), the effects' models and the plain
// materials effects are made of, against the board's own lights and fog. compileAsync uses
// KHR_parallel_shader_compile where the browser has it, so the build itself doesn't stall either.
import { useGLTF } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { Suspense, useEffect, useState } from 'react';
import * as THREE from 'three';
import { fxUrl } from './Fx3D';
import { applyMetalEnvironment, metalEnvironment, preparePiece } from './modelPrep';

const FX_MODELS = ['fx-fireball', 'fx-fire-dart', 'fx-flask', 'fx-shard', 'fx-rocks', 'fx-coin', 'fx-feather', 'fx-link', 'fx-ghost', 'fx-vines', 'fx-pain-orb', 'fx-mallet', 'fx-fly'];

const idle = (f: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 200));

/** Plain materials in the shapes effects use (sprites, additive and see-through meshes, lit debris). */
function effectMaterials(): THREE.Object3D {
  const g = new THREE.Group();
  const tex = new THREE.Texture();
  const box = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  const mats: THREE.Material[] = [];
  for (const side of [THREE.FrontSide, THREE.DoubleSide])
    for (const map of [null, tex]) {
      mats.push(new THREE.MeshBasicMaterial({ map, side, transparent: true, depthWrite: false }));
      mats.push(new THREE.MeshBasicMaterial({ map, side, toneMapped: false }));
      mats.push(new THREE.MeshStandardMaterial({ map, side, transparent: true }));
      mats.push(new THREE.MeshStandardMaterial({ map, side }));
    }
  for (const m of mats) g.add(new THREE.Mesh(box, m));
  g.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })));
  g.add(new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })));
  g.add(new THREE.Points(box, new THREE.PointsMaterial({ map: tex, transparent: true, depthWrite: false })));
  return g;
}

/** Uploads a piece's textures to the GPU one per idle slice, so they don't all land in the frame that first draws it. */
function uploadTextures(gl: THREE.WebGLRenderer, root: THREE.Object3D, done: () => void) {
  const texs = new Set<THREE.Texture>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const mat of Array.isArray(m) ? m : m ? [m] : [])
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture && !(v as THREE.CubeTexture).isCubeTexture) texs.add(v);
  });
  const list = [...texs];
  const next = () => {
    const t = list.shift();
    if (!t) return done();
    gl.initTexture(t);
    idle(next);
  };
  next();
}

function WarmModel({ url, done }: { url: string; done: () => void }) {
  const { scene } = useGLTF(url, false, true);
  const { gl, camera, scene: board } = useThree();
  useEffect(
    () =>
      void idle(() => {
        // prepared as the board prepares it (shadows, team colour, metal reflections), so the shaders match
        const piece = preparePiece(scene);
        applyMetalEnvironment(piece, metalEnvironment(gl));
        void gl
          .compileAsync(piece, camera, board)
          .catch(() => {})
          .finally(() => uploadTextures(gl, piece, done));
      }),
    [scene, gl, camera, board], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return null;
}

/** Mount once the table is set up (ready); models: the match's likely arrivals (forms, items), as URLs. */
/** onSettled: called once every model has been compiled and uploaded (the board's loading is over). */
export function ShaderWarmup({ ready, models, onSettled }: { ready: boolean; models: string[]; onSettled?: () => void }) {
  const { gl, camera, scene } = useThree();
  const [go, setGo] = useState(false);
  // one model at a time (fetch, parse, compile, textures), each in idle time, rather than all of them at once
  const [count, setCount] = useState(1);
  useEffect(() => {
    if (!ready || go) return;
    idle(() => {
      const extra = effectMaterials();
      // everything on the board, in view or not, then the effect materials (not added to the board)
      void gl
        .compileAsync(scene, camera)
        .then(() => gl.compileAsync(extra, camera, scene))
        .catch(() => {})
        .finally(() => setGo(true));
    });
  }, [ready, go, gl, camera, scene]);
  const urls = [...new Set([...models, ...FX_MODELS.map((id) => fxUrl(id))])].filter((u): u is string => !!u);
  const settled = go && count > urls.length;
  useEffect(() => {
    if (settled) onSettled?.();
  }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!go || settled) return null;
  return (
    <Suspense fallback={null}>
      {urls
        .slice(0, count)
        .map((u, i) => (
          <WarmModel key={u} url={u} done={() => i === count - 1 && idle(() => setCount((n) => Math.max(n, i + 2)))} />
        ))}
    </Suspense>
  );
}
