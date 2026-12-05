// Effects toolkit (specs/003-special-effects, wiz-war-txh.1): painted flipbook sprites (sheets rendered by
// tools/blender/fx_*.py), small effect meshes, a light flash and a camera shake, and the effects built from
// them. Every effect is one component that runs its own timeline in useFrame and calls `done` when finished.
// Named moments (start, impact, end) go through `fxEvents`, for sound to hook into later (wiz-war-3e3.3).
import { useGLTF } from '@react-three/drei';
import { extendGltf } from './gltfDecode';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { artFor, artUrl } from '@wizwar/engine';
import { projectileSounds } from './sfx';
import { shareTexture } from './textureBudget';

export { shareTexture };

export const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** URL of an effects asset (flipbook sheet or mesh) once it has one, else null (the old effect plays). */
export function fxUrl(id: string): string | null {
  const a = artFor('fx', id);
  const path = a?.model ?? a?.image;
  return path ? artUrl(path, a) : null;
}

/**
 * Effects detail, set by the 3D board from the quality tier and the Graphics settings (settings.ts): `low` gives fewer
 * particles, no camera shake and no extra lights; `sheets` off drops the painted flipbook sheets; `particles` scales
 * particle counts; `shake` off stops camera shakes and nudges.
 */
export const fxQuality = { low: false, sheets: true, particles: 1, shake: true };
/** A particle count scaled by the particle density (at least `min`). */
export const particles = (n: number, min = 1) => Math.max(min, Math.round(n * fxQuality.particles));
/** Slow motion for reviewing effects: add ?fxslow=4 to the URL to play them four times slower. */
export const FX_SLOW = typeof location !== 'undefined' ? Math.max(1, Number(new URLSearchParams(location.search).get('fxslow')) || 1) : 1;

type FxMoment = 'start' | 'impact' | 'end';
/** Named effect moments, for sound (and tests) to listen to. */
export const fxEvents = new EventTarget();
const fxDebug = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug3d');
export function moment(effect: string, what: FxMoment) {
  fxEvents.dispatchEvent(new CustomEvent(what, { detail: { effect } }));
  // ?debug3d: the effect moments so far, for screenshot and e2e scripts to wait on (tools/readme-shots.mjs)
  if (fxDebug) ((window as unknown as { __wizwarFx?: { effect: string; what: FxMoment; t: number }[] }).__wizwarFx ??= []).push({ effect, what, t: performance.now() });
}

// ---------------------------------------------------------------------------------------- camera shake

const shakes: { amp: number; until: number; length: number }[] = [];
/** Shake the camera (amplitude in squares, for `seconds`); skipped with reduced motion or low power. */
export function shake(amp: number, seconds: number) {
  if (reducedMotion || fxQuality.low || !fxQuality.shake) return;
  const now = performance.now() / 1000;
  shakes.push({ amp, until: now + seconds, length: seconds });
}

/** Applies shakes to the camera; mount once inside the canvas, after the camera controls. */
export function CameraShake() {
  const camera = useThree((s) => s.camera);
  const last = useRef(new THREE.Vector3());
  useFrame(() => {
    // undo last frame's offset first, so the controls keep their own idea of the camera
    camera.position.sub(last.current);
    last.current.set(0, 0, 0);
    const now = performance.now() / 1000;
    for (let i = shakes.length - 1; i >= 0; i--) if (shakes[i].until < now) shakes.splice(i, 1);
    let a = 0;
    for (const s of shakes) a = Math.max(a, s.amp * ((s.until - now) / s.length) ** 2);
    if (a > 0) {
      last.current.set((Math.random() - 0.5) * 2 * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * 2 * a);
      camera.position.add(last.current);
    }
    // default priority: a positive one would take over rendering from react-three-fiber (a blank canvas);
    // the camera controls update at a lower priority, so this still runs after them
  });
  return null;
}

// ---------------------------------------------------------------------------------------- light flashes

const flashes: { pos: THREE.Vector3; color: THREE.Color; peak: number; start: number; secs: number }[] = [];
/** Light up the board around `at` for a moment (an impact): `peak` intensity, dying away over `secs`. Drawn by
 * two lights kept in the scene (FxFlash), so flashes never change the light count (which would recompile every
 * material). Skipped with reduced motion or low power. */
export function flash(at: [number, number, number] | THREE.Vector3, color: string, peak = 10, secs = 0.35) {
  if (reducedMotion || fxQuality.low) return;
  const pos = Array.isArray(at) ? new THREE.Vector3(...at) : at.clone();
  flashes.push({ pos: pos.add(new THREE.Vector3(0, 0.3, 0)), color: new THREE.Color(color), peak, start: performance.now() / 1000, secs: secs * FX_SLOW });
}

/** The lights that draw flashes; mount once inside the canvas. */
export function FxFlash() {
  const a = useRef<THREE.PointLight>(null);
  const b = useRef<THREE.PointLight>(null);
  useFrame(() => {
    const now = performance.now() / 1000;
    for (let i = flashes.length - 1; i >= 0; i--) if (now - flashes[i].start > flashes[i].secs) flashes.splice(i, 1);
    const live = flashes.map((f) => ({ f, k: f.peak * Math.exp((-(now - f.start) / f.secs) * 4) })).sort((x, y) => y.k - x.k);
    [a.current, b.current].forEach((l, i) => {
      if (!l) return;
      const it = live[i];
      l.intensity = it ? it.k : 0;
      if (it) {
        l.position.copy(it.f.pos);
        l.color.copy(it.f.color);
      }
    });
  });
  return (
    <>
      <pointLight ref={a} intensity={0} distance={4} decay={1.6} />
      <pointLight ref={b} intensity={0} distance={4} decay={1.6} />
    </>
  );
}

// ---------------------------------------------------------------------------------------- flipbook sprites

/** A painted flipbook sheet: frames in a grid, read left to right, top to bottom. */
export interface Sheet {
  texture: THREE.Texture;
  cols: number;
  rows: number;
  frames: number;
}

/** Puts an effect sheet on the GPU and keeps it there. Effects draw clones of a sheet (each with its own frame
 * offset) and dispose them when done; three.js frees the GPU copy once its last user is disposed, so every fireball
 * uploaded its sheets again (14 to 26 ms each, several in a frame: wiz-war-5d9). The sheet itself, never disposed,
 * holds the copy for its clones. */
export function keepSheet(gl: THREE.WebGLRenderer, texture: THREE.Texture) {
  if (kept.has(texture)) return;
  kept.add(texture);
  texture.colorSpace = THREE.SRGBColorSpace;
  gl.initTexture(texture);
}
const kept = new WeakSet<THREE.Texture>();

export function useSheet(id: string, frames = 15, cols = 4, rows = 4): Sheet {
  const texture = useLoader(THREE.TextureLoader, fxUrl(id)!);
  const gl = useThree((s) => s.gl);
  useMemo(() => keepSheet(gl, texture), [gl, texture]);
  return { texture, cols, rows, frames };
}

/** One sprite of a particle: where it is, how it moves and grows, which sheet it plays. */
interface Particle {
  sprite: THREE.Sprite;
  sheet: Sheet;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  gravity: number;
  drag: number;
  size: [number, number];
  life: number;
  age: number;
  /** frames of the sheet to play over the particle's life: [first, last] */
  span: [number, number];
  opacity: number;
  /** seconds to fade in from clear */
  fadeIn: number;
}

/** A pool of flipbook sprites driven by the effect's timeline. */
export class Sprites {
  readonly group = new THREE.Group();
  private parts: Particle[] = [];

  /** `color` tints the sheet (multiplies it): the white sheets (splash, shockwave, spark) take any colour. */
  add(
    sheet: Sheet,
    o: {
      at: THREE.Vector3;
      vel?: THREE.Vector3;
      gravity?: number;
      drag?: number;
      size: [number, number];
      life: number;
      additive: boolean;
      span?: [number, number];
      opacity?: number;
      spin?: number;
      delay?: number;
      fadeIn?: number;
      color?: string;
    },
  ) {
    const map = shareTexture(sheet.texture); // shares the image; only its offset differs
    map.repeat.set(1 / sheet.cols, 1 / sheet.rows);
    const mat = new THREE.SpriteMaterial({
      map,
      transparent: true,
      depthWrite: false,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      rotation: o.spin ?? Math.random() * Math.PI * 2,
      toneMapped: !o.additive,
    });
    if (o.color) mat.color.set(o.color);
    const sprite = new THREE.Sprite(mat);
    // smoke draws over fire: it swallows the flames as they die down, instead of the flames shining through it
    sprite.renderOrder = o.additive ? 2 : 3;
    sprite.visible = !o.delay;
    // placed at once: a sprite added after this frame's update would otherwise be drawn for one frame at the
    // effect's origin (the floor) at full size, flickering as a flame on the ground
    const span = o.span ?? [0, sheet.frames - 1];
    sprite.position.copy(o.at);
    sprite.scale.setScalar(o.size[0]);
    map.offset.set((span[0] % sheet.cols) / sheet.cols, 1 - (Math.floor(span[0] / sheet.cols) + 1) / sheet.rows);
    mat.opacity = o.fadeIn ? 0 : (o.opacity ?? 1);
    this.group.add(sprite);
    this.parts.push({
      sprite,
      sheet,
      pos: o.at.clone(),
      vel: o.vel?.clone() ?? new THREE.Vector3(),
      gravity: o.gravity ?? 0,
      drag: o.drag ?? 0,
      size: o.size,
      life: o.life,
      age: -(o.delay ?? 0),
      span: o.span ?? [0, sheet.frames - 1],
      opacity: o.opacity ?? 1,
      fadeIn: o.fadeIn ?? 0,
    });
  }

  update(dt: number) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      if (p.age < 0) continue; // not started yet (delayed)
      p.sprite.visible = true;
      const t = Math.min(1, p.age / p.life);
      if (t >= 1) {
        this.group.remove(p.sprite);
        (p.sprite.material.map as THREE.Texture).dispose();
        p.sprite.material.dispose();
        this.parts.splice(i, 1);
        continue;
      }
      p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.sprite.position.copy(p.pos);
      p.sprite.scale.setScalar(p.size[0] + (p.size[1] - p.size[0]) * Math.sqrt(t));
      const f = Math.min(p.sheet.frames - 1, Math.round(p.span[0] + (p.span[1] - p.span[0]) * t));
      const map = p.sprite.material.map!;
      map.offset.set((f % p.sheet.cols) / p.sheet.cols, 1 - (Math.floor(f / p.sheet.cols) + 1) / p.sheet.rows);
      p.sprite.material.opacity = p.opacity * (p.fadeIn > 0 ? Math.min(1, p.age / p.fadeIn) : 1);
    }
  }

  get empty() {
    return this.parts.length === 0;
  }

  dispose() {
    for (const p of this.parts) {
      (p.sprite.material.map as THREE.Texture).dispose();
      p.sprite.material.dispose();
    }
    this.parts = [];
  }
}

/** A soft round glow, drawn once (sparks and embers): fiery, or white for tinting (`glow('white')`). */
const glowSheets: Record<string, Sheet> = {};
export function glow(kind: 'fire' | 'white' = 'fire'): Sheet {
  if (glowSheets[kind]) return glowSheets[kind];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  const stops = kind === 'fire' ? ['rgba(255,250,220,1)', 'rgba(255,190,90,0.9)', 'rgba(255,90,10,0)'] : ['rgba(255,255,255,1)', 'rgba(235,240,255,0.85)', 'rgba(200,210,255,0)'];
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.3, stops[1]);
  grad.addColorStop(1, stops[2]);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  glowSheets[kind] = { texture, cols: 1, rows: 1, frames: 1 };
  return glowSheets[kind];
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const randomDir = () => new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();

// ---------------------------------------------------------------------------------------- Fireball

type Vec = [number, number, number];

/**
 * Fireball (wiz-war-txh.1, the sample effect): the caster's hand flares; a molten ball of flame with a
 * streaming smoke trail arcs to the target; it bursts in a painted fireball that lights the pieces and board
 * around it, throws sparks, shakes the camera, and leaves smoke curling up and away.
 */
export function Fireball({ from, to, done }: { from: Vec; to: Vec; done: () => void }) {
  const fire = useSheet('fx-fire-burst');
  const smoke = useSheet('fx-smoke-puff');
  const core = useGLTF(fxUrl('fx-fireball')!, false, false, extendGltf).scene;
  const ball = useMemo(() => {
    const o = core.clone();
    o.traverse((n) => {
      const m = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m) m.toneMapped = false;
    });
    return o;
  }, [core]);
  const sprites = useMemo(() => new Sprites(), []);
  useEffect(() => () => sprites.dispose(), [sprites]);
  const coreRef = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  const state = useRef({ t: 0, lastPuff: 0, impact: false, ended: false });

  const a = useMemo(() => new THREE.Vector3(...from), [from]);
  const b = useMemo(() => new THREE.Vector3(...to), [to]);
  const dist = a.distanceTo(b);
  const CHARGE = reducedMotion ? 0 : 0.25;
  const TRAVEL = reducedMotion ? 0 : THREE.MathUtils.clamp(dist / 7, 0.35, 0.9);
  const AFTER = 1.6;
  const low = fxQuality.low;
  const GLOW = low ? 0 : 0.7;
  const LIFT = new THREE.Vector3(0, 0.3, 0);
  const at = (u: number) =>
    a
      .clone()
      .lerp(b, u)
      .add(new THREE.Vector3(0, Math.sin(Math.PI * u) * Math.min(1.2, dist * 0.18), 0));

  useEffect(() => moment('fireball', 'start'), []);
  useEffect(() => projectileSounds('fire', from, to, CHARGE * FX_SLOW, TRAVEL * FX_SLOW), []); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05) / FX_SLOW;
    const s = state.current;
    s.t += dt;
    sprites.update(dt);
    const l = light.current;
    // 1. charge: flame gathers at the caster's hand
    if (s.t < CHARGE) {
      if (s.t - s.lastPuff > 0.05) {
        s.lastPuff = s.t;
        sprites.add(fire, { at: a.clone().add(randomDir().multiplyScalar(0.06)), size: [0.1, 0.3], life: 0.3, additive: true, span: [3, 8] });
      }
      if (l) {
        // a soft glow only: a bright light this low pools on the floor and reads as fire on the ground
        l.position.copy(a).add(LIFT);
        l.intensity = GLOW * (s.t / CHARGE);
      }
    }
    // 2. travel: the core arcs over, trailing fire and smoke
    const u = (s.t - CHARGE) / Math.max(TRAVEL, 1e-3);
    if (u >= 0 && u < 1 && TRAVEL > 0) {
      const p = at(u);
      const ahead = at(Math.min(1, u + 0.02));
      if (coreRef.current) {
        coreRef.current.visible = true;
        coreRef.current.position.copy(p);
        // lookAt turns the model's +Z toward where it's heading; its flame tongues stream back along -Z
        coreRef.current.lookAt(ahead);
        coreRef.current.scale.setScalar(1 + 0.08 * Math.sin(s.t * 40));
      }
      if (s.t - s.lastPuff > (low ? 0.07 : 0.035)) {
        s.lastPuff = s.t;
        sprites.add(fire, { at: p.clone().add(randomDir().multiplyScalar(0.04)), size: [0.32, 0.18], life: 0.25, additive: true, span: [4, 10] });
        sprites.add(smoke, { at: p.clone(), vel: new THREE.Vector3(0, 0.35, 0), drag: 1.5, size: [0.12, 0.4], life: 0.7, additive: false, span: [2, 14], opacity: 0.7, delay: 0.06, fadeIn: 0.1 });
      }
      if (l) {
        l.position.copy(p).add(LIFT);
        l.intensity = GLOW * (1 + 0.6 * u);
      }
    }
    // 3. impact
    if (!s.impact && s.t >= CHARGE + TRAVEL) {
      s.impact = true;
      moment('fireball', 'impact');
      if (coreRef.current) coreRef.current.visible = false;
      const c = b.clone();
      sprites.add(fire, { at: c, size: [0.4, 1.5], life: 0.75, additive: true });
      sprites.add(fire, { at: c.clone().add(new THREE.Vector3(0.1, 0.1, 0)), size: [0.3, 1.1], life: 0.6, additive: true, span: [1, 14] });
      for (let k = 0; k < (low ? 2 : 4); k++)
        // the smoke rolls out of the burst as it peaks, and covers the dying flames
        sprites.add(smoke, {
          at: c.clone().add(randomDir().multiplyScalar(0.15)),
          vel: new THREE.Vector3(rand(-0.2, 0.2), rand(0.35, 0.6), rand(-0.2, 0.2)),
          drag: 0.8,
          size: [0.6, 1.3],
          life: rand(1.2, 1.6),
          additive: false,
          span: [4, 14],
          opacity: 0.85,
          delay: rand(0.22, 0.32),
          fadeIn: 0.25,
        });
      const sparks = glow();
      for (let k = 0; k < (low ? 10 : 26); k++) {
        const d = randomDir();
        d.y = Math.abs(d.y) + 0.2;
        sprites.add(sparks, { at: c.clone(), vel: d.multiplyScalar(rand(1.5, 3.2)), gravity: 4, drag: 1.2, size: [0.07, 0.02], life: rand(0.4, 0.8), additive: true });
      }
      shake(0.09, 0.35);
    }
    if (s.impact && l) {
      const k = s.t - (CHARGE + TRAVEL);
      l.position.copy(b).add(new THREE.Vector3(0, 0.3, 0));
      l.intensity = low ? 0 : 22 * Math.exp(-k * 5);
    }
    if (!s.ended && s.t >= CHARGE + TRAVEL + AFTER && sprites.empty) {
      s.ended = true;
      moment('fireball', 'end');
      done();
    }
  });
  return (
    <group>
      <primitive object={sprites.group} />
      <group ref={coreRef} visible={false}>
        <primitive object={ball} />
      </group>
      <pointLight ref={light} color="#ff8a2a" intensity={0} distance={4} decay={1.6} />
    </group>
  );
}

/** The meshes of an effects model (fx-shard, fx-rocks), each with its node transform baked in (the optimised
 * files keep geometry quantised and scale it back on the node). Suspends while loading. */
export function useFxGeometries(id: string): THREE.BufferGeometry[] {
  const scene = useGLTF(fxUrl(id)!, false, false, extendGltf).scene;
  return useMemo(() => {
    const out: THREE.BufferGeometry[] = [];
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) out.push((o as THREE.Mesh).geometry.clone().applyMatrix4(o.matrixWorld));
    });
    return out;
  }, [scene]);
}

/** Starts loading the fire effects' assets, so the first fireball doesn't wait for them. */
export const FX_SHEETS = [
  'fx-fire-burst',
  'fx-smoke-puff',
  'fx-splash',
  'fx-water-stream',
  'fx-lightning',
  'fx-shockwave',
  'fx-runes',
  'fx-hex',
  'fx-shatter',
  'fx-vortex',
  'fx-fog',
  'fx-wave',
  'fx-gravity',
  'fx-glue',
  'fx-wind',
  'fx-door',
  'fx-slash',
  'fx-foam',
];

export function preloadFx() {
  for (const id of FX_SHEETS) {
    const u = fxUrl(id);
    if (u) useLoader.preload(THREE.TextureLoader, u);
  }
  for (const id of ['fx-fireball', 'fx-fire-dart', 'fx-flask', 'fx-shard', 'fx-rocks', 'fx-coin', 'fx-feather', 'fx-link', 'fx-ghost', 'fx-vines', 'fx-pain-orb', 'fx-mallet', 'fx-fly']) {
    const m = fxUrl(id);
    if (m) useGLTF.preload(m, false, false, extendGltf);
  }
}
