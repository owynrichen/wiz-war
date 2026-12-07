// Top-down renders of the 3D models for the 2D board (wiz-war-8ew.31.2). The 2D view draws every modelled
// piece as an image of its model seen from straight above, rendered here in the browser, so 2D and 3D always
// match: player colours, wizard looks and forms, crack stages, caster colours, door and portal states.
// One offscreen renderer, renders queued one at a time in priority order (the pieces players act on before
// walls), returned as PNG blobs that topDownCache keeps per piece and state, in memory and across sessions.
// Loaded lazily (it brings three.js), only once the 2D board has a modelled piece to draw that isn't cached.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { meshoptDecoder } from './gltfDecode';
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

const loader = new GLTFLoader().setMeshoptDecoder(meshoptDecoder as unknown as typeof MeshoptDecoder);
const scenes = new Map<string, Promise<GLTF>>();
let renderer: THREE.WebGLRenderer | null = null;
/** the materials made for the last render, freed after the next one */
const made: THREE.Material[] = [];

function load(url: string): Promise<GLTF> {
  let p = scenes.get(url);
  if (!p) {
    p = loader.loadAsync(url);
    scenes.set(url, p);
  }
  return p;
}

/** Every render uses the bottom-left `size` square of one drawing buffer, which only ever grows: resizing it
 * reallocates it (seconds each under software GL), and the board asks for several sizes. */
function getRenderer(size: number): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }
  const side = Math.max(size, renderer.domElement.width);
  if (renderer.domElement.width !== side || renderer.domElement.height !== side) renderer.setSize(side, side, false);
  renderer.setViewport(0, 0, size, size);
  return renderer;
}

/** The lighting of the 3D board, from above: a warm key light a little to the front so forms read. */
function lights(): THREE.Object3D[] {
  const key = new THREE.DirectionalLight(0xfff1dc, 2.4);
  key.position.set(-1, 6, 3);
  return [new THREE.HemisphereLight(0xdfe6ff, 0x3a2e24, 1.3), key];
}

async function render(req: TopDownRequest): Promise<Blob> {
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
  // the viewport is the buffer's bottom-left corner
  const out = document.createElement('canvas');
  out.width = out.height = size;
  out.getContext('2d')!.drawImage(r.domElement, 0, r.domElement.height - size, size, size, 0, 0, size, size);
  const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, 'image/png'));
  // free the materials preparePiece made for the copy before this one (marked with userData.base; the rest are
  // shared). Not this copy's yet: a material's shader program is deleted with its last user, and the next piece
  // mostly needs the same programs (compiling them again takes seconds under software GL)
  for (const m of made) m.dispose();
  made.length = 0;
  object.traverse((n) => {
    const mats = (n as THREE.Mesh).material;
    for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) if (m.userData.base) made.push(m);
  });
  if (!blob) throw new Error('top-down render failed');
  return blob;
}

interface Job {
  req: TopDownRequest;
  priority: number;
  ok: (b: Blob) => void;
  fail: (e: unknown) => void;
}
const jobs: Job[] = [];
let running = false;
// for the visual regression test (e2e/visual.mjs): screenshots wait until no render is queued or running
(globalThis as { wizwarTopDownBusy?: () => boolean }).wizwarTopDownBusy = () => running || jobs.length > 0;

/** Resolve in the browser's next idle period (at most a second away), and not within QUIET_MS of the player's last
 * click, tap or key: an action's reply and its board update come in that window. */
export const QUIET_MS = 800;
let lastInput = -Infinity;
if (typeof addEventListener === 'function') for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => (lastInput = performance.now()), { capture: true, passive: true });
export async function idle(): Promise<void> {
  for (;;) {
    await new Promise<void>((ok) => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(() => ok(), { timeout: 1000 });
      else setTimeout(ok, 0);
    });
    const wait = lastInput + QUIET_MS - performance.now();
    if (wait <= 0) return;
    await new Promise((ok) => setTimeout(ok, wait));
  }
}

// On a phone the renderer's own WebGL context (with a copy of every model's textures) is freed once the queue has been
// empty a while: iOS drops the board's context when GPU memory runs short (wiz-war-c16). Elsewhere it's kept, as
// making it again recompiles every shader (seconds under software GL).
const RELEASE_MS = 5000;
const releaseIdle = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && typeof screen !== 'undefined' && Math.min(screen.width, screen.height) < 600;
let release: ReturnType<typeof setTimeout> | null = null;
function releaseRenderer() {
  release = null;
  if (running || !renderer) return;
  for (const m of made) m.dispose();
  made.length = 0;
  renderer.dispose();
  renderer.forceContextLoss();
  renderer = null;
}

async function pump() {
  if (running) return;
  if (release) clearTimeout(release);
  release = null;
  running = true;
  while (jobs.length) {
    // lowest priority number first; among equals, the oldest request
    let best = 0;
    for (let i = 1; i < jobs.length; i++) if (jobs[i].priority < jobs[best].priority) best = i;
    const job = jobs.splice(best, 1)[0];
    // each render blocks the main thread for 50-200 ms on a phone: run it when the page is idle, so a click, a
    // server state or a frame waiting on the board never queues behind one (wiz-war-35n)
    await idle();
    await render(job.req).then(job.ok, job.fail);
  }
  running = false;
  if (releaseIdle) release = setTimeout(releaseRenderer, RELEASE_MS);
}

/** Render the piece seen from above as a PNG; renders run one at a time, lowest `priority` first. */
export function renderTopDown(req: TopDownRequest, priority = 0): Promise<Blob> {
  return new Promise((ok, fail) => {
    // fetch the model now, so downloads overlap the renders queued ahead of this one
    load(req.url).catch(() => undefined);
    jobs.push({ req, priority, ok, fail });
    void pump();
  });
}
