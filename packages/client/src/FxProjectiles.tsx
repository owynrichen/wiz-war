// Projectile effects (specs/003-special-effects, wiz-war-txh.2), in the style of the Fireball (Fx3D.tsx):
// Waterbolt, Fire Darts, Lightning Bolt, Zot!, Mental Force and Acid Bath. Each winds up on the caster, travels
// (a modelled core or a painted bolt) and hits with painted flipbooks, sparks, a light flash and, for the
// heavier ones, a short camera shake. Assets come from tools/blender/fx_fire.py, fx_water.py and fx_lightning.py.
// Reduced motion: no wind-up or travel (the hit plays at the target) and no flicker; low power: fewer particles,
// no lights and no shakes.
import { useGLTF } from '@react-three/drei';
import { extendGltf } from './gltfDecode';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { flash, FX_SLOW, fxQuality, fxUrl, glow, keepSheet, shareTexture, moment, rand, randomDir, reducedMotion, shake, Sprites, useFxGeometries, useSheet, type Sheet } from './Fx3D';
import type { ProjectileEffect } from './fxArt';
import { projectileSounds, type ProjectileFamily } from './sfx';

type Vec = [number, number, number];
const WATER = '#6cc8ff';
const ACID = '#9cff5a';
const BOLT = '#a9d8ff';
const ZOT = '#ffe27a';
const MIND = '#c77dff';

/** A modelled effect core (unlit look: its emission isn't tone mapped). */
function useCore(id: string) {
  const scene = useGLTF(fxUrl(id)!, false, false, extendGltf).scene;
  return useMemo(() => {
    const o = scene.clone();
    o.traverse((n) => {
      const m = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m) m.toneMapped = false;
    });
    return o;
  }, [scene]);
}

/** Shared timeline state for a projectile: wind-up, travel along an arc, impact, then the aftermath. */
function useFlight(from: Vec, to: Vec, o: { charge: number; speed: number; min: number; max: number; arc: number; arcMax: number; sound: ProjectileFamily }) {
  const a = useMemo(() => new THREE.Vector3(...from), [from]);
  const b = useMemo(() => new THREE.Vector3(...to), [to]);
  const dist = a.distanceTo(b);
  const CHARGE = reducedMotion ? 0 : o.charge;
  const TRAVEL = reducedMotion ? 0 : THREE.MathUtils.clamp(dist / o.speed, o.min, o.max);
  const h = Math.min(o.arcMax, dist * o.arc);
  const at = (u: number, side = 0) => {
    const p = a.clone().lerp(b, u);
    p.y += Math.sin(Math.PI * u) * h;
    if (side) {
      // a sideways bow (for darts that fan out and converge)
      const d = b.clone().sub(a);
      p.add(new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(Math.sin(Math.PI * u) * side));
    }
    return p;
  };
  // its sounds, positioned and timed on the same wind-up, travel and impact (FX_SLOW stretches the timeline)
  useEffect(() => projectileSounds(o.sound, from, to, CHARGE * FX_SLOW, TRAVEL * FX_SLOW), []); // eslint-disable-line react-hooks/exhaustive-deps
  return { a, b, dist, CHARGE, TRAVEL, at };
}

/** Plays the flipbook frame `f` of `sheet` on a texture cloned from it. */
export function setFrame(map: THREE.Texture, sheet: Sheet, f: number) {
  map.offset.set((f % sheet.cols) / sheet.cols, 1 - (Math.floor(f / sheet.cols) + 1) / sheet.rows);
}

/**
 * A painted bolt (fx-lightning) stretched between two points, turned about its length to face the camera and
 * flickering between the sheet's sixteen bolts.
 */
export class BoltStrip {
  readonly mesh: THREE.Mesh;
  private map: THREE.Texture;
  private frame = 0;
  constructor(
    private sheet: Sheet,
    color: string,
    private height: number,
  ) {
    this.map = shareTexture(sheet.texture);
    this.map.repeat.set(1 / sheet.cols, 1 / sheet.rows);
    const mat = new THREE.MeshBasicMaterial({ map: this.map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.flick();
  }
  flick() {
    this.frame = (this.frame + 1 + Math.floor(Math.random() * (this.sheet.frames - 1))) % this.sheet.frames;
    setFrame(this.map, this.sheet, this.frame);
  }
  place(a: THREE.Vector3, b: THREE.Vector3, camera: THREE.Camera, opacity: number) {
    const x = b.clone().sub(a);
    const len = x.length();
    if (len < 1e-4) return;
    x.divideScalar(len);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const z = camera.position.clone().sub(mid);
    z.addScaledVector(x, -z.dot(x)).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    this.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    this.mesh.position.copy(mid);
    this.mesh.scale.set(len, this.height, 1);
    this.mesh.visible = opacity > 0;
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
  }
  dispose() {
    this.map.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
  }
}

/** A flat flipbook (shockwave rings) with a fixed orientation, for rings that face along the flight or lie on the floor. */
export class Rings {
  readonly group = new THREE.Group();
  private parts: { mesh: THREE.Mesh; map: THREE.Texture; age: number; life: number; size: [number, number]; opacity: number }[] = [];
  constructor(private sheet: Sheet) {}
  add(o: { at: THREE.Vector3; normal: THREE.Vector3; size: [number, number]; life: number; color: string; opacity?: number }) {
    const map = shareTexture(this.sheet.texture);
    map.repeat.set(1 / this.sheet.cols, 1 / this.sheet.rows);
    setFrame(map, this.sheet, 0);
    const mat = new THREE.MeshBasicMaterial({
      map,
      color: o.color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      opacity: o.opacity ?? 1,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.renderOrder = 2;
    mesh.position.copy(o.at);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), o.normal.clone().normalize());
    mesh.scale.setScalar(o.size[0]);
    this.group.add(mesh);
    this.parts.push({ mesh, map, age: 0, life: o.life, size: o.size, opacity: o.opacity ?? 1 });
  }
  update(dt: number) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        this.group.remove(p.mesh);
        this.free(p);
        this.parts.splice(i, 1);
        continue;
      }
      p.mesh.scale.setScalar(p.size[0] + (p.size[1] - p.size[0]) * Math.sqrt(t));
      setFrame(p.map, this.sheet, Math.min(this.sheet.frames - 1, Math.round(t * (this.sheet.frames - 1))));
    }
  }
  private free(p: { mesh: THREE.Mesh; map: THREE.Texture }) {
    p.map.dispose();
    (p.mesh.material as THREE.Material).dispose();
    p.mesh.geometry.dispose();
  }
  get empty() {
    return this.parts.length === 0;
  }
  dispose() {
    for (const p of this.parts) this.free(p);
    this.parts = [];
  }
}

function useSprites() {
  const sprites = useMemo(() => new Sprites(), []);
  useEffect(() => () => sprites.dispose(), [sprites]);
  return sprites;
}

/** Sparks or droplets thrown out from `at`. */
function spray(sprites: Sprites, at: THREE.Vector3, n: number, o: { color?: string; speed: [number, number]; gravity: number; size: [number, number]; life: [number, number]; white?: boolean }) {
  const sheet = glow(o.white ? 'white' : 'fire');
  for (let k = 0; k < n; k++) {
    const d = randomDir();
    d.y = Math.abs(d.y) + 0.2;
    sprites.add(sheet, { at: at.clone(), vel: d.multiplyScalar(rand(...o.speed)), gravity: o.gravity, drag: 1.2, size: o.size, life: rand(...o.life), additive: true, color: o.color });
  }
}

/** Ends the effect once its time is up and its particles are gone. */
function useEnd(name: string, done: () => void) {
  const ended = useRef(false);
  useEffect(() => moment(name, 'start'), [name]);
  return (ready: boolean) => {
    if (ended.current || !ready) return;
    ended.current = true;
    moment(name, 'end');
    done();
  };
}

const step = (dtRaw: number) => Math.min(dtRaw, 0.05) / FX_SLOW;
const low = () => fxQuality.low;

// ---------------------------------------------------------------------------------------- Waterbolt and Acid Bath

export const STREAM_ROWS = 8;

/**
 * A painted jet of liquid (fx-water-stream: rows of a tileable jet) along a path of points, as a ribbon turned
 * about the path to face the camera; the texture repeats along it and scrolls, so the liquid flows. `additive`
 * draws it as light (life essence, a swallowed spell) instead of liquid.
 */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private map: THREE.Texture;
  private pos: Float32Array;
  private uv: Float32Array;
  constructor(
    texture: THREE.Texture,
    color: string,
    private segs: number,
    additive = false,
  ) {
    this.map = shareTexture(texture);
    this.map.wrapS = THREE.RepeatWrapping;
    this.map.repeat.set(1, 1 / STREAM_ROWS);
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array((segs + 1) * 2 * 3);
    this.uv = new Float32Array((segs + 1) * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < segs; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    const mat = new THREE.MeshBasicMaterial({
      map: this.map,
      color,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      ...(additive ? { blending: THREE.AdditiveBlending } : {}),
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }
  /** Lays the ribbon along `path` from u0 to u1 (0..1), `width` wide, showing frame `row`, scrolled by `scroll`;
   * `shape(u)` scales the width along it (default: narrower where it leaves the hand). */
  place(path: (u: number) => THREE.Vector3, u0: number, u1: number, width: number, camera: THREE.Camera, row: number, scroll: number, opacity: number, shape?: (u: number) => number) {
    this.mesh.visible = u1 > u0 && opacity > 0;
    if (!this.mesh.visible) return;
    const n = this.segs;
    let along = 0;
    let prev = path(u0);
    let prevSide: THREE.Vector3 | null = null;
    for (let i = 0; i <= n; i++) {
      const u = u0 + ((u1 - u0) * i) / n;
      const p = path(u);
      const tangent = path(Math.min(1, u + 0.01))
        .sub(path(Math.max(0, u - 0.01)))
        .normalize();
      const side = new THREE.Vector3().crossVectors(tangent, camera.position.clone().sub(p)).normalize();
      // keep the ribbon's edge from flipping where the path turns toward the camera (a coil): that pinches it
      // into a point. Hold the side it had, easing toward the camera-facing one.
      if (prevSide) {
        if (side.dot(prevSide) < 0) side.negate();
        side.lerp(prevSide, 0.5).normalize();
      }
      prevSide = side;
      // a little narrower where it leaves the hand, fuller where it lands
      const w = width * (shape ? shape(u) : 0.55 + 0.45 * Math.min(1, (u - u0) / 0.3));
      along += p.distanceTo(prev);
      prev = p;
      for (const [k, sgn] of [
        [0, 1],
        [1, -1],
      ] as const) {
        const v = p.clone().addScaledVector(side, (sgn * w) / 2);
        this.pos.set([v.x, v.y, v.z], (2 * i + k) * 3);
        // the tile is four times as long as it is tall
        this.uv.set([along / (width * 4), k], (2 * i + k) * 2);
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.uv.needsUpdate = true;
    this.map.offset.set(-scroll, 1 - (row + 1) / STREAM_ROWS);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
  }
  dispose() {
    this.map.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
  }
}

const LIQUID = {
  water: { name: 'waterbolt', color: WATER, light: '#5ec8ff', pale: '#bfe8ff', fumes: 0 },
  acid: { name: 'acid-bath', color: ACID, light: ACID, pale: '#d4ff9a', fumes: 1 },
} as const;

/**
 * Waterbolt and Acid Bath: liquid gathers at the hand (Acid Bath: a flask is drawn and tipped), then a jet of
 * it gushes out to the target like a fire hose, turbulent and spraying, and keeps pouring for a moment, the
 * target drenched in heavy splashes; then the tail of the jet runs out after it. Acid fumes thickly.
 */
function LiquidStream({ from, to, done, kind }: { from: Vec; to: Vec; done: () => void; kind: keyof typeof LIQUID }) {
  const L = LIQUID[kind];
  const splash = useSheet('fx-splash', 16);
  const smoke = useSheet('fx-smoke-puff');
  const jet = useLoader(THREE.TextureLoader, fxUrl('fx-water-stream')!);
  const gl = useThree((st) => st.gl);
  useMemo(() => keepSheet(gl, jet), [gl, jet]);
  const flask = useCore('fx-flask');
  const camera = useThree((st) => st.camera);
  const sprites = useSprites();
  const ribbons = useMemo(() => [new Ribbon(jet, L.color, 32), new Ribbon(jet, L.pale, 32)], [jet, L]);
  useEffect(() => () => ribbons.forEach((r) => r.dispose()), [ribbons]);
  const flaskRef = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  const f = useFlight(from, to, { charge: kind === 'acid' ? 0.3 : 0.22, speed: 9, min: 0.22, max: 0.55, arc: 0.12, arcMax: 0.5, sound: 'water' });
  const POUR = reducedMotion ? 0 : 0.55;
  const RUNOUT = reducedMotion ? 0 : 0.25;
  const HIT = f.CHARGE + f.TRAVEL;
  const dir = useMemo(() => f.b.clone().sub(f.a).setY(0).normalize(), [f.a, f.b]);
  // Acid Bath pours from the mouth of the flask held at the hand
  const mouth = useMemo(
    () =>
      kind === 'acid'
        ? f.a
            .clone()
            .add(dir.clone().multiplyScalar(0.1))
            .add(new THREE.Vector3(0, 0.08, 0))
        : f.a.clone(),
    [kind, f.a, dir],
  );
  const path = (u: number) => {
    const p = mouth.clone().lerp(f.b, u);
    p.y += Math.sin(Math.PI * u) * Math.min(0.5, f.dist * 0.12);
    return p;
  };
  const s = useRef({ t: 0, last: 0, lastHit: 0, row: 0, lastRow: 0, impact: false });
  const end = useEnd(L.name, done);
  const fumes = (at: THREE.Vector3, n: number, big: boolean) => {
    for (let k = 0; k < n; k++)
      sprites.add(smoke, {
        at: at.clone().add(randomDir().multiplyScalar(big ? 0.2 : 0.1)),
        vel: new THREE.Vector3(rand(-0.15, 0.15), rand(0.25, 0.5), rand(-0.15, 0.15)),
        drag: 0.6,
        size: big ? [0.5, 1.3] : [0.3, 0.8],
        life: rand(1.6, 2.4),
        additive: false,
        span: [3, 14],
        opacity: 0.65,
        delay: rand(0, 0.25),
        fadeIn: 0.25,
        color: '#a8e05a',
      });
  };
  useFrame((_, d) => {
    const dt = step(d);
    const st = s.current;
    st.t += dt;
    sprites.update(dt);
    if (st.t - st.lastRow > 0.07) {
      st.lastRow = st.t;
      st.row = (st.row + 1) % STREAM_ROWS;
    }
    // 1. wind-up: liquid swirls at the hand (or the flask is drawn and tipped toward the target)
    if (st.t < f.CHARGE && st.t - st.last > 0.05) {
      st.last = st.t;
      sprites.add(splash, {
        spin: rand(-0.15, 0.15),
        at: mouth.clone().add(randomDir().multiplyScalar(0.05)),
        size: [0.08, 0.22],
        life: 0.25,
        additive: false,
        span: [1, 7],
        color: L.color,
        opacity: 0.8,
      });
    }
    if (flaskRef.current) {
      const g = flaskRef.current;
      const on = kind === 'acid' && !reducedMotion && st.t < HIT + POUR + RUNOUT + 0.15;
      g.visible = on;
      if (on) {
        const tip = Math.min(1, st.t / Math.max(f.CHARGE, 1e-3));
        g.position.copy(f.a).add(new THREE.Vector3(0, 0.05, 0));
        // upright, then tipped over toward the target so its mouth points down the stream
        const axis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
        g.quaternion.setFromAxisAngle(axis, tip * 1.9);
        g.scale.setScalar(Math.min(1, st.t / 0.12) * 1.3);
      }
    }
    // 2. the jet: its head gushes out to the target, pours, then its tail runs out after it
    const head = THREE.MathUtils.clamp((st.t - f.CHARGE) / Math.max(f.TRAVEL, 1e-3), 0, 1);
    const tail = THREE.MathUtils.clamp((st.t - HIT - POUR) / Math.max(RUNOUT, 1e-3), 0, 1);
    const flowing = !reducedMotion && st.t >= f.CHARGE && tail < 1;
    const scroll = st.t * 2.2;
    ribbons[0].place(path, tail, head, 0.2, camera, st.row, scroll, flowing ? 0.95 : 0);
    ribbons[1].place(path, tail, head, 0.34, camera, (st.row + 3) % STREAM_ROWS, scroll * 1.3, flowing && !low() ? 0.4 : 0);
    if (flowing && st.t - st.last > (low() ? 0.06 : 0.03)) {
      st.last = st.t;
      // spray thrown off the jet, and drops falling from it
      const p = path(rand(tail, head));
      sprites.add(splash, {
        spin: rand(-0.15, 0.15),
        at: p.clone().add(randomDir().multiplyScalar(0.05)),
        size: [0.18, 0.3],
        life: 0.35,
        additive: false,
        span: [4, 12],
        color: L.color,
        opacity: 0.6,
      });
      spray(sprites, p, low() ? 1 : 2, { color: L.color, speed: [0.2, 0.7], gravity: 4, size: [0.05, 0.025], life: [0.3, 0.55], white: true });
    }
    if (light.current && !low()) {
      light.current.position.copy(path(head)).add(new THREE.Vector3(0, 0.2, 0));
      light.current.intensity = flowing ? 1.2 : 0;
    }
    // 3. impact: a heavy splash as the jet arrives, then more while it keeps pouring
    if (!st.impact && st.t >= HIT) {
      st.impact = true;
      st.lastHit = st.t;
      moment(L.name, 'impact');
      sprites.add(splash, { spin: rand(-0.15, 0.15), at: f.b.clone(), size: [0.6, 1.5], life: 0.9, additive: false, color: L.color });
      sprites.add(splash, {
        spin: rand(-0.15, 0.15),
        at: f.b.clone().add(new THREE.Vector3(0.08, 0.05, 0)),
        size: [0.4, 1.1],
        life: 0.75,
        additive: false,
        span: [1, 15],
        color: L.pale,
        opacity: 0.8,
      });
      spray(sprites, f.b, low() ? 6 : 18, { color: L.color, speed: [1.2, 2.8], gravity: 6, size: [0.08, 0.03], life: [0.45, 0.8], white: true });
      if (L.fumes) fumes(f.b, low() ? 3 : 7, true);
      shake(0.06, 0.3);
    }
    if (st.impact && !reducedMotion && st.t < HIT + POUR && st.t - st.lastHit > (low() ? 0.2 : 0.11)) {
      st.lastHit = st.t;
      sprites.add(splash, {
        spin: rand(-0.15, 0.15),
        at: f.b.clone().add(randomDir().multiplyScalar(0.08)),
        size: [0.35, 0.9],
        life: 0.6,
        additive: false,
        span: [1, 13],
        color: L.color,
        opacity: 0.85,
      });
      spray(sprites, f.b, low() ? 2 : 5, { color: L.color, speed: [0.9, 2], gravity: 6, size: [0.07, 0.03], life: [0.35, 0.6], white: true });
      if (L.fumes) fumes(f.b, 1, false);
    }
    if (st.impact && light.current) {
      light.current.position.copy(f.b).add(new THREE.Vector3(0, 0.3, 0));
      const k = st.t - HIT;
      light.current.intensity = low() ? 0 : 12 * (k < POUR ? 0.6 + 0.4 * Math.exp(-k * 6) : Math.exp(-(k - POUR) * 5));
    }
    end(st.impact && st.t >= HIT + POUR + RUNOUT + 1 && sprites.empty);
  });
  return (
    <group>
      <primitive object={sprites.group} />
      {ribbons.map((r, i) => (
        <primitive key={i} object={r.mesh} />
      ))}
      <group ref={flaskRef} visible={false}>
        <primitive object={flask} />
      </group>
      <pointLight ref={light} color={L.light} intensity={0} distance={4} decay={1.6} />
    </group>
  );
}

const Waterbolt = (p: { from: Vec; to: Vec; done: () => void }) => <LiquidStream {...p} kind="water" />;
const AcidBath = (p: { from: Vec; to: Vec; done: () => void }) => <LiquidStream {...p} kind="acid" />;

// ---------------------------------------------------------------------------------------- Fire Darts

const DARTS = 3;

/** Fire Darts: three slim darts of flame fan out from the hand trailing embers, and pop in small fire bursts one after another. */
function FireDarts({ from, to, done }: { from: Vec; to: Vec; done: () => void }) {
  const fire = useSheet('fx-fire-burst');
  const dart = useCore('fx-fire-dart');
  const darts = useMemo(() => Array.from({ length: DARTS }, () => dart.clone()), [dart]);
  const sprites = useSprites();
  const refs = useRef<(THREE.Group | null)[]>([]);
  const light = useRef<THREE.PointLight>(null);
  const f = useFlight(from, to, { charge: 0.18, speed: 10, min: 0.25, max: 0.6, arc: 0.08, arcMax: 0.4, sound: 'fire' });
  const GAP = reducedMotion ? 0 : 0.1;
  const SIDE = [-0.3, 0, 0.3];
  const LIFT = [0, 0.18, 0.05];
  const s = useRef({ t: 0, last: 0, hits: 0, lastHit: -1 });
  const end = useEnd('fire-darts', done);
  useFrame((_, d) => {
    const dt = step(d);
    const st = s.current;
    st.t += dt;
    sprites.update(dt);
    if (st.t < f.CHARGE && st.t - st.last > 0.06) {
      st.last = st.t;
      sprites.add(fire, { at: f.a.clone().add(randomDir().multiplyScalar(0.05)), size: [0.06, 0.18], life: 0.25, additive: true, span: [3, 8] });
    }
    const trail = st.t - st.last > (low() ? 0.06 : 0.03);
    if (trail) st.last = st.t;
    for (let i = 0; i < DARTS; i++) {
      const u = (st.t - f.CHARGE - i * GAP) / Math.max(f.TRAVEL, 1e-3);
      const g = refs.current[i];
      if (u >= 0 && u < 1 && f.TRAVEL > 0) {
        const p = f.at(u, SIDE[i]).add(new THREE.Vector3(0, Math.sin(Math.PI * u) * LIFT[i], 0));
        if (g) {
          g.visible = true;
          g.position.copy(p);
          g.lookAt(f.at(Math.min(1, u + 0.02), SIDE[i]).add(new THREE.Vector3(0, Math.sin(Math.PI * Math.min(1, u + 0.02)) * LIFT[i], 0)));
        }
        if (trail) {
          sprites.add(fire, { at: p.clone(), size: [0.14, 0.06], life: 0.18, additive: true, span: [5, 11] });
          // embers drift up off the trail
          sprites.add(glow(), { at: p.clone(), vel: new THREE.Vector3(rand(-0.2, 0.2), rand(0.2, 0.5), rand(-0.2, 0.2)), drag: 1, size: [0.04, 0.01], life: rand(0.3, 0.6), additive: true });
        }
      } else if (g) g.visible = false;
      if (u >= 1 && st.hits <= i) {
        st.hits = i + 1;
        st.lastHit = st.t;
        moment('fire-darts', 'impact');
        const c = f.b.clone().add(new THREE.Vector3(rand(-0.08, 0.08), rand(0, 0.12), rand(-0.08, 0.08)));
        sprites.add(fire, { at: c, size: [0.2, 0.6], life: 0.45, additive: true, span: [1, 14] });
        spray(sprites, c, low() ? 3 : 7, { speed: [1, 2], gravity: 4, size: [0.05, 0.015], life: [0.3, 0.5] });
        if (i === DARTS - 1) shake(0.04, 0.2);
      }
    }
    if (light.current) {
      light.current.position.copy(f.b).add(new THREE.Vector3(0, 0.3, 0));
      light.current.intensity = low() || st.lastHit < 0 ? 0 : 8 * Math.exp(-(st.t - st.lastHit) * 7);
    }
    end(st.hits === DARTS && st.t >= st.lastHit + 0.6 && sprites.empty);
  });
  return (
    <group>
      <primitive object={sprites.group} />
      {darts.map((o, i) => (
        <group key={i} ref={(g) => (refs.current[i] = g)} visible={false}>
          <primitive object={o} />
        </group>
      ))}
      <pointLight ref={light} color="#ff8a2a" intensity={0} distance={3} decay={1.6} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------- Lightning Bolt

/** Lightning Bolt: sparks crackle at the hand, then a jagged painted bolt snaps to the target, flickering, with a flash that lights the board and a burst of sparks. */
function LightningBolt({ from, to, done }: { from: Vec; to: Vec; done: () => void }) {
  const boltSheet = useSheet('fx-lightning', 16);
  const wave = useSheet('fx-shockwave', 16);
  const camera = useThree((st) => st.camera);
  const sprites = useSprites();
  const strips = useMemo(() => [new BoltStrip(boltSheet, '#ffffff', 0.7), new BoltStrip(boltSheet, BOLT, 0.9)], [boltSheet]);
  useEffect(() => () => strips.forEach((b) => b.dispose()), [strips]);
  const light = useRef<THREE.PointLight>(null);
  const f = useFlight(from, to, { charge: 0.2, speed: 1e9, min: 0, max: 0, arc: 0, arcMax: 0, sound: 'lightning' });
  const STRIKE = 0.45;
  const s = useRef({ t: 0, last: 0, flick: 0, impact: false });
  const end = useEnd('lightning-bolt', done);
  useFrame((_, d) => {
    const dt = step(d);
    const st = s.current;
    st.t += dt;
    sprites.update(dt);
    if (st.t < f.CHARGE && st.t - st.last > 0.04) {
      st.last = st.t;
      sprites.add(glow('white'), { at: f.a.clone().add(randomDir().multiplyScalar(0.08)), size: [0.08, 0.02], life: 0.12, additive: true, color: BOLT });
    }
    const k = (st.t - f.CHARGE) / STRIKE;
    if (k >= 0 && !st.impact) {
      st.impact = true;
      moment('lightning-bolt', 'impact');
      sprites.add(wave, { at: f.b.clone(), size: [0.2, 0.9], life: 0.4, additive: true, color: BOLT });
      sprites.add(wave, { at: f.a.clone(), size: [0.1, 0.4], life: 0.25, additive: true, color: BOLT, opacity: 0.7 });
      spray(sprites, f.b, low() ? 8 : 22, { color: BOLT, speed: [1.5, 3.2], gravity: 4, size: [0.06, 0.015], life: [0.3, 0.6], white: true });
      shake(0.07, 0.25);
    }
    if (k >= 0) {
      if (!reducedMotion && st.t - st.flick > 0.05) {
        st.flick = st.t;
        strips.forEach((b) => b.flick());
      }
      // strobes, then fades; with reduced motion it simply fades
      const strobe = reducedMotion ? 1 : [1, 0.35, 1, 0.8, 0.3, 1][Math.floor(st.t * 20) % 6];
      const fade = k < 0.6 ? 1 : Math.max(0, 1 - (k - 0.6) / 0.4);
      strips[0].place(f.a, f.b, camera, strobe * fade);
      strips[1].place(f.a, f.b, camera, low() ? 0 : 0.5 * strobe * fade);
      if (light.current) {
        light.current.position
          .copy(f.a)
          .lerp(f.b, 0.6)
          .add(new THREE.Vector3(0, 0.5, 0));
        light.current.intensity = low() ? 0 : (reducedMotion ? 10 : 26 * strobe) * fade;
      }
    }
    end(k >= 1 && sprites.empty);
  });
  return (
    <group>
      <primitive object={sprites.group} />
      {strips.map((b, i) => (
        <primitive key={i} object={b.mesh} />
      ))}
      <pointLight ref={light} color="#bfe3ff" intensity={0} distance={6} decay={1.4} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------- Zot!

/** Zot!: a spark darts to the target trailing a short crackle of gold lightning, and pops. */
function Zot({ from, to, done }: { from: Vec; to: Vec; done: () => void }) {
  const boltSheet = useSheet('fx-lightning', 16);
  const wave = useSheet('fx-shockwave', 16);
  const camera = useThree((st) => st.camera);
  const sprites = useSprites();
  const strip = useMemo(() => new BoltStrip(boltSheet, ZOT, 0.3), [boltSheet]);
  useEffect(() => () => strip.dispose(), [strip]);
  const light = useRef<THREE.PointLight>(null);
  const f = useFlight(from, to, { charge: 0.1, speed: 14, min: 0.2, max: 0.4, arc: 0.05, arcMax: 0.25, sound: 'lightning' });
  const s = useRef({ t: 0, last: 0, impact: false });
  const end = useEnd('zot', done);
  useFrame((_, d) => {
    const dt = step(d);
    const st = s.current;
    st.t += dt;
    sprites.update(dt);
    const u = (st.t - f.CHARGE) / Math.max(f.TRAVEL, 1e-3);
    if (u >= 0 && u < 1 && f.TRAVEL > 0) {
      const p = f.at(u);
      if (st.t - st.last > 0.04) {
        st.last = st.t;
        strip.flick();
        sprites.add(glow('white'), { at: p.clone(), size: [0.16, 0.05], life: 0.12, additive: true, color: ZOT });
      }
      strip.place(f.at(Math.max(0, u - 0.3)), p, camera, 1);
      if (light.current && !low()) {
        light.current.position.copy(p);
        light.current.intensity = 1.2;
      }
    } else strip.mesh.visible = false;
    if (!st.impact && st.t >= f.CHARGE + f.TRAVEL) {
      st.impact = true;
      moment('zot', 'impact');
      sprites.add(wave, { at: f.b.clone(), size: [0.1, 0.5], life: 0.3, additive: true, color: ZOT });
      spray(sprites, f.b, low() ? 4 : 10, { color: ZOT, speed: [1, 2.2], gravity: 4, size: [0.05, 0.015], life: [0.25, 0.45], white: true });
    }
    if (st.impact && light.current) {
      light.current.position.copy(f.b).add(new THREE.Vector3(0, 0.3, 0));
      light.current.intensity = low() ? 0 : 6 * Math.exp(-(st.t - f.CHARGE - f.TRAVEL) * 8);
    }
    end(st.impact && st.t >= f.CHARGE + f.TRAVEL + 0.4 && sprites.empty);
  });
  return (
    <group>
      <primitive object={sprites.group} />
      <primitive object={strip.mesh} />
      <pointLight ref={light} color={ZOT} intensity={0} distance={3} decay={1.6} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------- Mental Force

/** Mental Force: ripples of force pulse out from the caster's head toward the target, which is struck by a ring of force that slams out across the floor. */
function MentalForce({ from, to, done }: { from: Vec; to: Vec; done: () => void }) {
  const wave = useSheet('fx-shockwave', 16);
  const sprites = useSprites();
  const rings = useMemo(() => new Rings(wave), [wave]);
  useEffect(() => () => rings.dispose(), [rings]);
  const light = useRef<THREE.PointLight>(null);
  const f = useFlight(from, to, { charge: 0.2, speed: 9, min: 0.3, max: 0.6, arc: 0, arcMax: 0, sound: 'lightning' });
  const dir = useMemo(() => f.b.clone().sub(f.a).normalize(), [f.a, f.b]);
  const s = useRef({ t: 0, last: -1, impact: false });
  const end = useEnd('mental-force', done);
  useFrame((_, d) => {
    const dt = step(d);
    const st = s.current;
    st.t += dt;
    sprites.update(dt);
    rings.update(dt);
    if (st.t < f.CHARGE && st.last < 0) {
      st.last = st.t;
      sprites.add(wave, { at: f.a.clone().add(new THREE.Vector3(0, 0.15, 0)), size: [0.1, 0.45], life: 0.3, additive: true, color: MIND, opacity: 0.8 });
    }
    const u = (st.t - f.CHARGE) / Math.max(f.TRAVEL, 1e-3);
    if (u >= 0 && u < 1 && f.TRAVEL > 0 && st.t - st.last > (low() ? 0.1 : 0.06)) {
      st.last = st.t;
      rings.add({ at: f.at(u), normal: dir, size: [0.25, 0.85], life: 0.4, color: MIND, opacity: 0.9 });
      sprites.add(glow('white'), { at: f.at(u), size: [0.22, 0.08], life: 0.2, additive: true, color: MIND });
    }
    if (!st.impact && st.t >= f.CHARGE + f.TRAVEL) {
      st.impact = true;
      moment('mental-force', 'impact');
      sprites.add(wave, { at: f.b.clone(), size: [0.3, 1.4], life: 0.5, additive: true, color: MIND });
      rings.add({ at: new THREE.Vector3(f.b.x, 0.03, f.b.z), normal: new THREE.Vector3(0, 1, 0), size: [0.3, 2], life: 0.6, color: MIND });
      spray(sprites, f.b, low() ? 4 : 10, { color: MIND, speed: [1, 2], gravity: 2, size: [0.05, 0.015], life: [0.3, 0.5], white: true });
      shake(0.08, 0.3);
    }
    if (light.current) {
      light.current.position.copy(f.b).add(new THREE.Vector3(0, 0.3, 0));
      light.current.intensity = low() || !st.impact ? 0 : 14 * Math.exp(-(st.t - f.CHARGE - f.TRAVEL) * 5);
    }
    end(st.impact && st.t >= f.CHARGE + f.TRAVEL + 0.6 && sprites.empty && rings.empty);
  });
  return (
    <group>
      <primitive object={sprites.group} />
      <primitive object={rings.group} />
      <pointLight ref={light} color={MIND} intensity={0} distance={4} decay={1.6} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------- Globe of Pain

const PAIN = '#ff5a3a';
const PAIN_GOLD = '#ffcf5a';

/** A thorned orb built in code, for when the painted one (fx-pain-orb) has no art yet. */
function useOrbStandIn() {
  return useMemo(() => {
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.065, 2), new THREE.MeshBasicMaterial({ color: PAIN_GOLD, toneMapped: false }));
    g.add(core);
    const thorn = new THREE.ConeGeometry(0.014, 0.05, 4).translate(0, 0.075, 0);
    const mat = new THREE.MeshBasicMaterial({ color: PAIN, toneMapped: false });
    const dirs = new THREE.IcosahedronGeometry(1, 1).getAttribute('position');
    const seen = new Set<string>();
    for (let i = 0; i < dirs.count; i++) {
      const d = new THREE.Vector3().fromBufferAttribute(dirs, i).normalize();
      const key = d
        .toArray()
        .map((x) => x.toFixed(2))
        .join();
      if (seen.has(key)) continue;
      seen.add(key);
      const m = new THREE.Mesh(thorn, mat);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      g.add(m);
    }
    return g;
  }, []);
}
function OrbArt() {
  return <primitive object={useCore('fx-pain-orb')} />;
}
function OrbStandIn() {
  return <primitive object={useOrbStandIn()} />;
}

/** The thorny shards a Globe of Pain bursts into: one instanced draw, thrown out and falling. */
function useThornBurst(n: number) {
  const [shard] = useFxGeometries('fx-shard');
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(shard, new THREE.MeshBasicMaterial({ color: PAIN_GOLD, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }), n);
    m.frustumCulled = false;
    m.visible = false;
    return m;
  }, [shard, n]);
  useEffect(() => () => (mesh.material as THREE.Material).dispose(), [mesh]);
  const vel = useMemo(
    () =>
      Array.from({ length: n }, () =>
        randomDir()
          .multiplyScalar(rand(1.2, 2.6))
          .add(new THREE.Vector3(0, 0.8, 0)),
      ),
    [n],
  );
  const spin = useMemo(() => Array.from({ length: n }, () => randomDir()), [n]);
  const tmp = useMemo(() => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), m: new THREE.Matrix4() }), []);
  /** Places the shards `k` seconds after the burst at `at`. */
  const place = (at: THREE.Vector3, k: number) => {
    mesh.visible = k >= 0 && k < 0.9;
    if (!mesh.visible) return;
    for (let i = 0; i < n; i++) {
      tmp.p
        .copy(at)
        .addScaledVector(vel[i], k)
        .add(new THREE.Vector3(0, -3 * k * k, 0));
      tmp.p.y = Math.max(0.02, tmp.p.y);
      tmp.q.setFromAxisAngle(spin[i], k * 14 + i);
      tmp.s.setScalar(1.6 * (1 - k / 0.9));
      mesh.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q, tmp.s));
    }
    mesh.instanceMatrix.needsUpdate = true;
    (mesh.material as THREE.MeshBasicMaterial).opacity = 1 - k / 0.9;
  };
  return { mesh, place };
}

/**
 * Globe of Pain: a crackling golden sphere bristling with thorns gathers in the caster's hand, is launched and
 * rolls through the air to the target, spinning and spitting sparks, then bursts into thorny shards with a red
 * flash of pain, a shockwave and a shake.
 */
function GlobeOfPain({ from, to, done }: { from: Vec; to: Vec; done: () => void }) {
  const boltSheet = useSheet('fx-lightning', 16);
  const wave = useSheet('fx-shockwave', 16);
  const shatter = useSheet('fx-shatter', 16);
  const camera = useThree((st) => st.camera);
  const sprites = useSprites();
  const crackles = useMemo(() => [new BoltStrip(boltSheet, PAIN_GOLD, 0.12), new BoltStrip(boltSheet, PAIN, 0.1)], [boltSheet]);
  useEffect(() => () => crackles.forEach((b) => b.dispose()), [crackles]);
  const burst = useThornBurst(low() ? 10 : 22);
  const orb = useRef<THREE.Group>(null);
  const f = useFlight(from, to, { charge: 0.35, speed: 5, min: 0.35, max: 0.8, arc: 0.12, arcMax: 0.5, sound: 'fire' });
  const s = useRef({ t: 0, last: 0, flick: 0, impact: false, hitAt: 0 });
  const end = useEnd('globe-of-pain', done);
  const hasArt = !!fxUrl('fx-pain-orb');
  useFrame((_, d) => {
    const dt = step(d);
    const st = s.current;
    st.t += dt;
    sprites.update(dt);
    const g = orb.current;
    // 1. it gathers in the hand, growing, sparks drawn in to it
    const u = (st.t - f.CHARGE) / Math.max(f.TRAVEL, 1e-3);
    const flying = u >= 0 && u < 1 && f.TRAVEL > 0;
    const pos = st.t < f.CHARGE ? f.a.clone().add(new THREE.Vector3(0, 0.08, 0)) : flying ? f.at(u) : f.b.clone();
    if (st.t < f.CHARGE && st.t - st.last > 0.04) {
      st.last = st.t;
      const off = randomDir().multiplyScalar(0.25);
      sprites.add(glow('white'), { at: pos.clone().add(off), vel: off.multiplyScalar(-3), size: [0.05, 0.01], life: 0.1, additive: true, color: PAIN_GOLD });
    }
    if (g) {
      g.visible = !st.impact && !reducedMotion;
      g.position.copy(pos);
      const grow = st.t < f.CHARGE ? st.t / f.CHARGE : 1;
      g.scale.setScalar(grow * (1 + 0.08 * Math.sin(st.t * 50)));
      g.rotation.x += dt * 9;
      g.rotation.y += dt * 6;
    }
    // crackles of pain arcing over its surface
    if (!reducedMotion && st.t - st.flick > 0.05) {
      st.flick = st.t;
      crackles.forEach((b) => b.flick());
    }
    crackles.forEach((b, i) => {
      const a = pos.clone().add(randomDir().multiplyScalar(0.07));
      const c = pos.clone().add(randomDir().multiplyScalar(0.11 + i * 0.03));
      b.place(a, c, camera, !st.impact && !reducedMotion && (flying || st.t < f.CHARGE) ? 0.9 : 0);
    });
    // 2. in flight: a trail of hot sparks and a few thorns shed
    if (flying && st.t - st.last > (low() ? 0.05 : 0.025)) {
      st.last = st.t;
      sprites.add(glow('white'), {
        at: pos.clone().add(randomDir().multiplyScalar(0.05)),
        vel: randomDir().multiplyScalar(0.3),
        drag: 1.5,
        size: [0.09, 0.02],
        life: rand(0.2, 0.4),
        additive: true,
        color: Math.random() < 0.5 ? PAIN : PAIN_GOLD,
      });
    }
    // 3. impact
    if (!st.impact && st.t >= f.CHARGE + f.TRAVEL) {
      st.impact = true;
      st.hitAt = st.t;
      moment('globe-of-pain', 'impact');
      sprites.add(shatter, { at: f.b.clone(), size: [0.5, 1.4], life: 0.55, additive: true, color: PAIN_GOLD });
      sprites.add(wave, { at: f.b.clone(), size: [0.3, 1.5], life: 0.5, additive: true, color: PAIN });
      sprites.add(glow('white'), { at: f.b.clone(), size: [0.9, 0.3], life: 0.35, additive: true, color: PAIN });
      spray(sprites, f.b, low() ? 8 : 20, { color: PAIN_GOLD, speed: [1.2, 2.8], gravity: 4, size: [0.06, 0.015], life: [0.3, 0.6], white: true });
      flash(f.b, PAIN, 16, 0.45);
      shake(0.08, 0.35);
    }
    burst.place(f.b, st.impact ? st.t - st.hitAt : -1);
    end(st.impact && st.t >= st.hitAt + 1 && sprites.empty);
  });
  return (
    <group>
      <primitive object={sprites.group} />
      <primitive object={burst.mesh} />
      {crackles.map((b, i) => (
        <primitive key={i} object={b.mesh} />
      ))}
      <group ref={orb} visible={false}>
        {hasArt ? <OrbArt /> : <OrbStandIn />}
      </group>
    </group>
  );
}

const VIEWS: Record<ProjectileEffect, (p: { from: Vec; to: Vec; done: () => void }) => React.JSX.Element> = {
  waterbolt: Waterbolt,
  'fire-darts': FireDarts,
  'lightning-bolt': LightningBolt,
  zot: Zot,
  'mental-force': MentalForce,
  'acid-bath': AcidBath,
  'globe-of-pain': GlobeOfPain,
};

/** Plays one projectile effect (mount inside Suspense: it loads its flipbooks and meshes). */
export function Projectile({ effect, from, to, done }: { effect: ProjectileEffect; from: Vec; to: Vec; done: () => void }) {
  const View = VIEWS[effect];
  return <View from={from} to={to} done={done} />;
}
