// Top-down renders of the 3D models for the 2D board (wiz-war-8ew.31.2). The 2D view draws every modelled
// piece as an image of its model seen from straight above, rendered here in the browser, so 2D and 3D always
// match: player colours, wizard looks and forms, crack stages, caster colours, door and portal states.
// One offscreen renderer, renders queued one at a time, results cached as object URLs per piece and state.
// Loaded lazily (it brings three.js), only once the 2D board has a modelled piece to draw.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { resolveClip } from './animation';
import { applyLook, applyMetalEnvironment, energyLevel, metalEnvironment, preparePiece, type PieceLook } from './modelPrep';

export interface TopDownRequest extends PieceLook {
  url: string;
  /** world units across the square image, centred on the model's origin (1 = one board square) */
  extent: number;
  /** turn about the vertical axis, radians (an edge piece on a vertical edge) */
  turn?: number;
  /** lean the camera from straight down toward the model's front (+Z), radians: a raised view for upright
   * pieces whose face is what identifies them (doors, portals); 0 is straight down */
  tilt?: number;
  /** door: hinge angle, and whether its seal shows */
  swing?: number;
  sealed?: boolean;
  /** image size in pixels */
  size?: number;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const scenes = new Map<string, Promise<GLTF>>();
const images = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();
let renderer: THREE.WebGLRenderer | null = null;

function load(url: string): Promise<GLTF> {
  let p = scenes.get(url);
  if (!p) {
    p = loader.loadAsync(url);
    scenes.set(url, p);
  }
  return p;
}

function getRenderer(size: number): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }
  renderer.setSize(size, size, false);
  return renderer;
}

/** The lighting of the 3D board, from above: a warm key light a little to the front so forms read. */
function lights(): THREE.Object3D[] {
  const key = new THREE.DirectionalLight(0xfff1dc, 2.4);
  key.position.set(-1, 6, 3);
  return [new THREE.HemisphereLight(0xdfe6ff, 0x3a2e24, 1.3), key];
}

async function render(req: TopDownRequest): Promise<string> {
  const gltf = await load(req.url);
  const size = req.size ?? 256;
  const object = preparePiece(gltf.scene);
  applyLook(object, req);
  applyMetalEnvironment(object, metalEnvironment(getRenderer(size)));
  object.traverse((n) => {
    const m = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.name === 'wall-energy') Object.assign(m, energyLevel(req.stage ?? 0));
  });
  const hinge = object.getObjectByName('hinge');
  if (hinge) hinge.rotation.y = req.swing ?? 0;
  const seal = object.getObjectByName('seal');
  if (seal) seal.visible = !!req.sealed;
  // pose: the first frame of the idle clip (with the held prop's variant), so figures don't stand in T-pose
  if (gltf.animations.length) {
    const mixer = new THREE.AnimationMixer(object);
    const names = gltf.animations.map((a) => a.name);
    const idle = resolveClip(names, 'idle');
    const prop = (req.parts ?? []).find((p) => p.startsWith('prop-'))?.slice('prop-'.length);
    const clip = gltf.animations.find((a) => a.name === `${idle}@${prop}`) ?? gltf.animations.find((a) => a.name === idle);
    if (clip) {
      mixer.clipAction(clip).play();
      mixer.update(0);
    }
  }
  object.rotation.y = req.turn ?? 0;
  const scene = new THREE.Scene();
  scene.add(object, ...lights());
  const h = req.extent / 2;
  // looking straight down; screen up is -Z (board north), so a model's +Z front faces down the page. A tilt
  // leans the camera toward the front, aimed a little up the piece so it still sits on its edge line.
  const t = req.tilt ?? 0;
  const aim = new THREE.Vector3(0, t ? 0.12 : 0, 0);
  const camera = new THREE.OrthographicCamera(-h, h, h, -h, 0.1, 20);
  camera.position.copy(aim).add(new THREE.Vector3(0, Math.cos(t), Math.sin(t)).multiplyScalar(10));
  camera.up.set(0, Math.sin(t), -Math.cos(t));
  camera.lookAt(aim);
  const r = getRenderer(size);
  r.render(scene, camera);
  const blob = await new Promise<Blob | null>((ok) => r.domElement.toBlob(ok, 'image/png'));
  // free the materials preparePiece made for this copy (marked with userData.base); the rest are shared
  object.traverse((n) => {
    const mats = (n as THREE.Mesh).material;
    for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) if (m.userData.base) m.dispose();
  });
  if (!blob) throw new Error('top-down render failed');
  return URL.createObjectURL(blob);
}

/** Key for a request: the same piece in the same state is rendered once. */
export function topDownKey(req: TopDownRequest): string {
  return JSON.stringify([req.url, req.extent, req.turn ?? 0, req.tilt ?? 0, req.tint, req.glow, req.parts, req.stage ?? 0, req.swing ?? 0, !!req.sealed, req.size ?? 256]);
}

/** An image URL of the piece seen from above (rendered once per piece and state, in order). */
export function topDown(req: TopDownRequest): Promise<string> {
  const key = topDownKey(req);
  let p = images.get(key);
  if (!p) {
    p = queue.then(() => render(req));
    queue = p.catch(() => undefined);
    images.set(key, p);
  }
  return p;
}
