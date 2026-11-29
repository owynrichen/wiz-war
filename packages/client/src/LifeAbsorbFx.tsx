// Share Life and Absorb Spell (wiz-war-txh.9.15): two-wizard effects built from the approved painted jet
// (fx-water-stream), shockwave and bolt sheets. Each has a few versions (fxVariants.ts) for the Library to
// compare. Share Life: life essence flows between the two wizards while both hearts beat. Absorb Spell: the
// incoming spell bends and spirals into the card the absorbing wizard holds up, and is swallowed in a flash.
// Reduced motion holds a still frame; low quality drops the second ribbon, most sparks and the lights.
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { artFor, artUrl } from '@wizwar/engine';
import { FX_SLOW, fxQuality, fxUrl, glow, moment, rand, randomDir, reducedMotion, shake, Sprites, useSheet } from './Fx3D';
import { BoltStrip, Rings, Ribbon, STREAM_ROWS } from './FxProjectiles';

type Vec = [number, number, number];
const UP = new THREE.Vector3(0, 1, 0);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const low = () => fxQuality.low;

/** The art these effects need; without it the simple version in SpellFx.tsx plays. */
export const LIFE_ABSORB_ART = ['fx-water-stream', 'fx-shockwave', 'fx-lightning'];
export const lifeAbsorbReady = () => LIFE_ABSORB_ART.every((id) => !!fxUrl(id));

/** The effect's own 0→1 clock (slowed by ?fxslow; held still with reduced motion). */
function useClock(secs: number, hold: number) {
  const start = useRef<number | null>(null);
  return (elapsed: number) => {
    start.current ??= elapsed;
    return reducedMotion ? hold : Math.min(1, (elapsed - start.current) / (secs * FX_SLOW));
  };
}

/** A heartbeat: a strong thump then a softer one, every `period` (in effect time), from `from`. */
function beat(t: number, period: number, from = 0) {
  if (t < from) return 0;
  const p = ((t - from) / period) % 1;
  const g = (c: number, w: number) => Math.exp(-(((p - c) / w) ** 2));
  return Math.max(g(0.04, 0.05), 0.65 * g(0.24, 0.05));
}
/** Which beat (0, 1, ...) `t` is in, to fire a ripple once per thump. */
const beatIndex = (t: number, period: number, from = 0) => (t < from ? -1 : Math.floor((t - from) / period));

/** A soft heart of light, drawn once (white, tinted). */
let heartTex: THREE.Texture | null = null;
function heart(): THREE.Texture {
  if (heartTex) return heartTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const shape = (s: number) => {
    g.beginPath();
    g.moveTo(32, 50 * s + 32 * (1 - s));
    g.bezierCurveTo(32 - 30 * s, 34 * s + 32 * (1 - s) - 4 * s, 32 - 22 * s, 8 * s + 32 * (1 - s), 32, 20 * s + 32 * (1 - s));
    g.bezierCurveTo(32 + 22 * s, 8 * s + 32 * (1 - s), 32 + 30 * s, 34 * s + 32 * (1 - s) - 4 * s, 32, 50 * s + 32 * (1 - s));
    g.fill();
  };
  g.shadowColor = '#fff';
  g.shadowBlur = 10;
  g.fillStyle = 'rgba(255,255,255,0.35)';
  shape(1.15);
  g.shadowBlur = 4;
  g.fillStyle = 'rgba(255,255,255,0.95)';
  shape(0.8);
  heartTex = new THREE.CanvasTexture(c);
  heartTex.colorSpace = THREE.SRGBColorSpace;
  return heartTex;
}

/** An arc between two points, lifted in the middle. */
function arc(a: THREE.Vector3, b: THREE.Vector3, lift: number) {
  return (u: number, out = new THREE.Vector3()) =>
    out
      .copy(a)
      .lerp(b, u)
      .addScaledVector(UP, Math.sin(Math.PI * u) * lift);
}

/** A glow that beats like a heart over a wizard, with a ripple of light on each thump. */
function Heartbeat({
  at,
  color,
  from,
  period,
  t,
  sprites,
  wave,
  k = 1,
}: {
  at: THREE.Vector3;
  color: string;
  from: number;
  period: number;
  t: { current: number };
  sprites: Sprites;
  wave: ReturnType<typeof useSheet>;
  k?: number;
}) {
  const ref = useRef<THREE.Sprite>(null);
  const light = useRef<THREE.PointLight>(null);
  const last = useRef(-1);
  const mat = useMemo(() => new THREE.SpriteMaterial({ map: glow('white').texture, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(() => {
    const tt = t.current;
    const on = tt >= from ? Math.min(1, (tt - from) / 0.05) * Math.min(1, (1 - tt) / 0.15) : 0;
    const b = reducedMotion ? 0.5 : beat(tt, period, from);
    mat.opacity = on * k * (0.35 + 0.65 * b);
    ref.current?.scale.setScalar(0.28 + 0.3 * b);
    if (light.current) light.current.intensity = low() ? 0 : on * k * 3 * b;
    const i = beatIndex(tt, period, from);
    if (!reducedMotion && i > last.current && tt < 0.92) {
      last.current = i;
      sprites.add(wave, { at: at.clone(), size: [0.12, 0.55], life: 0.35, additive: true, color, opacity: 0.7 * k });
    }
  });
  return (
    <>
      <sprite ref={ref} position={at} material={mat} renderOrder={3} />
      <pointLight ref={light} position={[at.x, at.y + 0.2, at.z]} color={color} intensity={0} distance={1.6} decay={1.6} />
    </>
  );
}

function useStream() {
  const jet = useLoader(THREE.TextureLoader, fxUrl('fx-water-stream')!);
  useMemo(() => (jet.colorSpace = THREE.SRGBColorSpace), [jet]);
  return jet;
}

function useParts() {
  const sprites = useMemo(() => new Sprites(), []);
  useEffect(() => () => sprites.dispose(), [sprites]);
  return sprites;
}

// ---------------------------------------------------------------------------------------- Share Life

const LIFE_RED = '#ff4d5e';
const LIFE_GOLD = '#ffd36b';
const LIFE_PALE = '#fff1c9';
const PERIOD = 0.22;

/**
 * Share Life. `stream`: a ribbon of red-gold essence pours from caster to target, heartbeats pushing pulses of
 * light along it both ways. `hearts`: hearts of light ride a faint ribbon, red one way and gold the other.
 * `braid`: two ribbons, red and gold, twist around each other as they flow in opposite directions.
 */
export function ShareLife({ at, to, variant, secs }: { at: Vec; to: Vec; variant: string; secs: number }) {
  const jet = useStream();
  const wave = useSheet('fx-shockwave', 16);
  const camera = useThree((s) => s.camera);
  const sprites = useParts();
  const A = useMemo(() => new THREE.Vector3(...at), [at]);
  const B = useMemo(() => new THREE.Vector3(...to), [to]);
  const dist = A.distanceTo(B);
  const path = useMemo(() => arc(A, B, Math.min(0.45, dist * 0.18)), [A, B, dist]);
  const side = useMemo(() => new THREE.Vector3().crossVectors(B.clone().sub(A).normalize(), UP).normalize(), [A, B]);
  const ribbons = useMemo(
    () =>
      variant === 'stream'
        ? [new Ribbon(jet, LIFE_RED, 40, true), new Ribbon(jet, LIFE_GOLD, 40, true)]
        : variant === 'hearts'
          ? [new Ribbon(jet, LIFE_RED, 32, true)]
          : [new Ribbon(jet, LIFE_RED, 48, true), new Ribbon(jet, LIFE_GOLD, 48, true)],
    [jet, variant],
  );
  useEffect(() => () => ribbons.forEach((r) => r.dispose()), [ribbons]);
  const N = low() ? 4 : 8;
  const hearts = useRef<(THREE.Sprite | null)[]>([]);
  const heartMats = useMemo(
    () =>
      Array.from(
        { length: N },
        (_, i) => new THREE.SpriteMaterial({ map: heart(), color: i % 2 ? LIFE_GOLD : LIFE_RED, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      ),
    [N],
  );
  useEffect(() => () => heartMats.forEach((m) => m.dispose()), [heartMats]);
  const clock = useClock(secs, 0.6);
  const t = useRef(0);
  const st = useRef({ row: 0, lastRow: 0, last: 0, arrived: false });
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock: c }, d) => {
    const tt = (t.current = clock(c.elapsedTime));
    const dt = Math.min(d, 0.05) / FX_SLOW;
    sprites.update(dt);
    const s = st.current;
    if (!reducedMotion && tt - s.lastRow > 0.03) {
      s.lastRow = tt;
      s.row = (s.row + 1) % STREAM_ROWS;
    }
    // the essence reaches out from the caster, flows, then drains away toward the target
    const head = reducedMotion ? 1 : smooth(0.08, 0.38, tt);
    const tail = reducedMotion ? 0 : smooth(0.78, 0.97, tt);
    const fade = Math.min(1, (1 - tt) / 0.1, tt / 0.06);
    const scroll = tt * secs * FX_SLOW * (reducedMotion ? 0 : 1);
    // pulses pushed along by each heartbeat: one from the caster, one from the target, crossing
    const bulge = (u: number) => {
      const pa = ((tt - 0.08) % PERIOD) / PERIOD;
      const pb = ((tt - 0.08 + PERIOD / 2) % PERIOD) / PERIOD;
      return 1 + 0.7 * Math.exp(-(((u - pa) / 0.07) ** 2)) + 0.5 * Math.exp(-(((u - (1 - pb)) / 0.07) ** 2));
    };
    const ends = (u: number) => 0.45 + 0.55 * Math.sin(Math.PI * clamp01(u)) ** 0.5;
    if (variant === 'stream') {
      ribbons[0].place(path, tail, head, 0.26, camera, s.row, scroll * 0.9, 0.75 * fade, (u) => ends(u) * bulge(u));
      ribbons[1].place(path, tail, head, 0.12, camera, (s.row + 3) % STREAM_ROWS, scroll * 1.4, low() ? 0 : 0.9 * fade, (u) => ends(u) * bulge(u));
    } else if (variant === 'hearts') {
      ribbons[0].place(path, tail, head, 0.1, camera, s.row, scroll * 0.6, 0.35 * fade, ends);
      for (let i = 0; i < N; i++) {
        const sp = hearts.current[i];
        if (!sp) continue;
        const back = i % 2 === 1;
        const u = ((((tt - 0.12) * 1.6 + i / N) % 1) + 1) % 1;
        const uu = back ? 1 - u : u;
        const on = tt > 0.12 + (i / N) * 0.3 && uu >= tail && uu <= head;
        sp.visible = on || reducedMotion;
        path(uu, tmp)
          .addScaledVector(side, (back ? 1 : -1) * 0.05 * Math.sin(Math.PI * uu))
          .addScaledVector(UP, Math.sin(uu * 20 + i) * 0.02);
        sp.position.copy(tmp);
        const b = reducedMotion ? 0.5 : beat(tt, PERIOD, 0.08);
        sp.scale.setScalar((0.1 + 0.05 * b) * Math.min(1, Math.sin(Math.PI * uu) * 3 + 0.3));
        heartMats[i].opacity = fade;
      }
    } else {
      // the braid: each strand coils around the arc, in opposite directions
      for (let k = 0; k < 2; k++) {
        const ph = k * Math.PI + tt * 9 * (reducedMotion ? 0 : 1);
        const strand = (u: number, out = new THREE.Vector3()) => {
          const r = 0.07 * Math.sin(Math.PI * u) ** 0.7;
          const a = u * Math.PI * 5 + ph;
          return path(u, out)
            .addScaledVector(side, Math.cos(a) * r)
            .addScaledVector(UP, Math.sin(a) * r);
        };
        const h = k ? 1 - tail : head;
        const tl = k ? 1 - head : tail;
        ribbons[k].place(strand, tl, h, 0.11, camera, (s.row + k * 4) % STREAM_ROWS, (k ? -1 : 1) * scroll * 1.1, 0.95 * fade, (u) => ends(u) * bulge(k ? 1 - u : u));
      }
    }
    // sparks drift off the flow; a burst of warmth where it reaches the target
    if (!reducedMotion && tt - s.last > (low() ? 0.06 : 0.025) && head > tail) {
      s.last = tt;
      const p = path(rand(tail, head), new THREE.Vector3()).add(randomDir().multiplyScalar(0.05));
      sprites.add(glow('white'), {
        at: p,
        vel: new THREE.Vector3(rand(-0.1, 0.1), rand(0.15, 0.35), rand(-0.1, 0.1)),
        drag: 1,
        size: [0.05, 0.015],
        life: rand(0.3, 0.6),
        additive: true,
        color: Math.random() < 0.5 ? LIFE_GOLD : LIFE_RED,
      });
    }
    if (!s.arrived && head >= 0.999) {
      s.arrived = true;
      moment('share-life', 'impact');
      if (!reducedMotion) sprites.add(glow('white'), { at: B.clone(), size: [0.2, 0.6], life: 0.4, additive: true, color: LIFE_PALE, opacity: 0.8 });
    }
  });
  return (
    <group>
      <primitive object={sprites.group} />
      {ribbons.map((r, i) => (
        <primitive key={i} object={r.mesh} />
      ))}
      {variant === 'hearts' && heartMats.map((m, i) => <sprite key={i} ref={(s) => (hearts.current[i] = s)} material={m} renderOrder={3} visible={false} />)}
      <Heartbeat at={A} color={LIFE_RED} from={0.02} period={PERIOD} t={t} sprites={sprites} wave={wave} />
      <Heartbeat at={B} color={LIFE_GOLD} from={0.3} period={PERIOD} t={t} sprites={sprites} wave={wave} k={0.9} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------- Absorb Spell

/** The card held up to catch the spell: the painted card back, glowing at its edge. */
function useCardBack() {
  const a = artFor('token', 'card-back');
  const url = a?.image ? artUrl(a.image, a) : '/assets/cards/icons/back-card.webp';
  const tex = useLoader(THREE.TextureLoader, url);
  useMemo(() => (tex.colorSpace = THREE.SRGBColorSpace), [tex]);
  return tex;
}

/**
 * Absorb Spell. The spell leaves its caster (`to`) heading for the absorbing wizard (`at`), then bends and
 * spirals into the card they hold up, and is swallowed in a flash; the card glows calmly after. `whirlpool`:
 * a turbulent painted stream coiling in like water down a drain. `bolt`: crackling lightning that bends and
 * coils in. `funnel`: the spell breaks into streaks drawn into a spinning funnel of rings before the card.
 */
export function Absorb({ at, to, color, variant, secs }: { at: Vec; to: Vec; color: string; variant: string; secs: number }) {
  const jet = useStream();
  const wave = useSheet('fx-shockwave', 16);
  const boltSheet = useSheet('fx-lightning', 16);
  const back = useCardBack();
  const camera = useThree((s) => s.camera);
  const sprites = useParts();
  const pale = useMemo(() => '#' + new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.6).getHexString(), [color]);
  const A = useMemo(() => new THREE.Vector3(...at), [at]);
  const B = useMemo(() => new THREE.Vector3(...to), [to]);
  const dir = useMemo(() => B.clone().sub(A).setY(0).normalize(), [A, B]);
  // held up at arm's length toward the attacker, a little above the middle
  const H = useMemo(
    () =>
      A.clone()
        .addScaledVector(dir, 0.17)
        .add(new THREE.Vector3(0, 0.1, 0)),
    [A, dir],
  );
  const axis = useMemo(() => H.clone().sub(B).normalize(), [H, B]);
  const n1 = useMemo(() => new THREE.Vector3().crossVectors(axis, UP).normalize(), [axis]);
  const n2 = useMemo(() => new THREE.Vector3().crossVectors(n1, axis).normalize(), [n1, axis]);
  const dist = B.distanceTo(H);
  const R = Math.min(0.3, dist * 0.16);
  const coils = variant === 'bolt' ? 2.5 : 3;
  const whirl = useRef(0);
  /** The spell's path, `lane` for streaks that each take their own coil. */
  const path = (u: number, out = new THREE.Vector3(), lane = 0, rr = 1) => {
    out
      .copy(B)
      .lerp(H, u)
      .addScaledVector(UP, Math.sin(Math.PI * u) * Math.min(0.35, dist * 0.12));
    // straight at first, then a cone of coils narrowing into the card, like water down a drain
    const w = clamp01((u - 0.45) / 0.55);
    const r = R * rr * smooth(0, 0.3, w) * (1 - w) ** 0.8;
    const a = w * coils * Math.PI * 2 + whirl.current + lane;
    return out.addScaledVector(n1, Math.cos(a) * r).addScaledVector(n2, Math.sin(a) * r);
  };
  const ribbons = useMemo(() => (variant === 'whirlpool' ? [new Ribbon(jet, color, 56, true), new Ribbon(jet, pale, 56, true)] : []), [jet, color, pale, variant]);
  useEffect(() => () => ribbons.forEach((r) => r.dispose()), [ribbons]);
  const strips = useMemo(() => (variant === 'bolt' ? Array.from({ length: 10 }, (_, i) => new BoltStrip(boltSheet, i % 2 ? '#ffffff' : color, i % 2 ? 0.14 : 0.24)) : []), [boltSheet, color, variant]);
  useEffect(() => () => strips.forEach((s) => s.dispose()), [strips]);
  const rings = useMemo(() => new Rings(wave), [wave]);
  useEffect(() => () => rings.dispose(), [rings]);
  // the funnel's streaks: one instanced draw
  const NS = low() ? 24 : 60;
  const streakGeo = useMemo(() => new THREE.BoxGeometry(0.008, 0.008, 0.07), []);
  const streakMat = useMemo(() => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [color]);
  useEffect(
    () => () => {
      streakGeo.dispose();
      streakMat.dispose();
    },
    [streakGeo, streakMat],
  );
  const streakRef = useRef<THREE.InstancedMesh>(null);
  const cardRef = useRef<THREE.Group>(null);
  const cardGlow = useRef<THREE.Sprite>(null);
  const light = useRef<THREE.PointLight>(null);
  const glowMat = useMemo(() => new THREE.SpriteMaterial({ map: glow('white').texture, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [color]);
  useEffect(() => () => glowMat.dispose(), [glowMat]);
  const clock = useClock(secs, 0.55);
  const st = useRef({ row: 0, lastRow: 0, last: 0, flick: 0, swallowed: false, lastRing: 0 });
  const tmp = useMemo(() => ({ p: new THREE.Vector3(), q: new THREE.Vector3(), m: new THREE.Matrix4(), quat: new THREE.Quaternion(), s: new THREE.Vector3(), z: new THREE.Vector3(0, 0, 1) }), []);
  const SWALLOW = 0.8;
  useFrame(({ clock: c }, d) => {
    const tt = clock(c.elapsedTime);
    const dt = Math.min(d, 0.05) / FX_SLOW;
    sprites.update(dt);
    rings.update(dt);
    const s = st.current;
    whirl.current = reducedMotion ? 0 : -tt * secs * FX_SLOW * 7;
    if (!reducedMotion && tt - s.lastRow > 0.03) {
      s.lastRow = tt;
      s.row = (s.row + 1) % STREAM_ROWS;
    }
    // the card: raised, waits, swallows, settles calm, fades
    const raise = smooth(0, 0.14, tt);
    const gulp = Math.exp(-(((tt - SWALLOW) / 0.04) ** 2));
    const g = cardRef.current;
    if (g) {
      g.position.copy(H);
      g.lookAt(B.x, H.y, B.z);
      g.scale.setScalar(raise * (1 + 0.35 * gulp) * Math.min(1, (1 - tt) / 0.12));
    }
    const calm = tt > SWALLOW ? 0.6 * Math.exp(-(tt - SWALLOW) * 4) : 0.25 + 0.35 * smooth(0.2, SWALLOW, tt);
    glowMat.opacity = Math.min(1, (calm + 1.4 * gulp) * raise);
    cardGlow.current?.scale.setScalar(0.3 + 0.5 * gulp + 0.1 * Math.sin(tt * 40) * (tt < SWALLOW ? 1 : 0));
    // the spell: its head races from its caster, bends and coils into the card; its tail follows it in
    const head = reducedMotion ? 1 : smooth(0.05, 0.4, tt);
    const tail = reducedMotion ? 0.3 : smooth(0.48, SWALLOW, tt);
    const live = (reducedMotion || tt < SWALLOW + 0.02) && head > tail;
    const scroll = tt * secs * FX_SLOW * 2.4 * (reducedMotion ? 0 : 1);
    // full and turbulent in flight, drawn thin as it coils in
    const thin = (u: number) => (0.25 + 0.75 * (1 - smooth(0.4, 0.75, u))) * (0.6 + 0.4 * Math.sin(Math.PI * clamp01(u * 1.4)));
    if (variant === 'whirlpool') {
      ribbons[0].place(path, tail, head, 0.3, camera, s.row, scroll, live ? 1 : 0, thin);
      ribbons[1].place(path, tail, head, 0.09, camera, (s.row + 3) % STREAM_ROWS, scroll * 1.3, live && !low() ? 0.6 : 0, thin);
    }
    if (variant === 'bolt') {
      if (!reducedMotion && tt - s.flick > 0.045) {
        s.flick = tt;
        strips.forEach((b) => b.flick());
      }
      const n = strips.length / 2;
      for (let i = 0; i < strips.length; i++) {
        const k = i >> 1;
        const u0 = tail + ((head - tail) * k) / n;
        const u1 = tail + ((head - tail) * (k + 1)) / n;
        const strobe = reducedMotion ? 1 : [1, 0.5, 1, 0.8, 0.4, 1][Math.floor(tt * 60 + i) % 6];
        strips[i].place(path(u0, tmp.p), path(u1, tmp.q), camera, live ? strobe * (i % 2 ? 0.8 : 1) : 0);
      }
    }
    if (variant === 'funnel') {
      const m = streakRef.current;
      if (m) {
        for (let i = 0; i < NS; i++) {
          const k = (i * 0.618) % 1;
          // each streak leaves the caster in turn and is pulled in along its own coil
          const u = clamp01((tt - 0.04 - k * 0.4) / 0.45);
          const on = u > 0 && u < 1 && (reducedMotion || tt < SWALLOW + 0.03);
          path(u, tmp.p, i * 2.4, 0.6 + k * 0.9);
          path(Math.min(1, u + 0.01), tmp.q, i * 2.4, 0.6 + k * 0.9);
          tmp.quat.setFromUnitVectors(tmp.z, tmp.q.sub(tmp.p).normalize());
          tmp.s.set(1, 1, on ? 0.6 + 1.4 * Math.sin(Math.PI * u) : 0.0001);
          m.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.quat, on ? tmp.s : tmp.s.setScalar(0.0001)));
        }
        m.instanceMatrix.needsUpdate = true;
      }
      streakMat.opacity = Math.min(1, raise * 1.2);
    }
    if (variant !== 'bolt') {
      // rings spinning down into the card, like a whirlpool seen from above
      if (!reducedMotion && tt > 0.12 && tt < SWALLOW && tt - s.lastRing > (low() ? 0.12 : 0.06)) {
        s.lastRing = tt;
        rings.add({ at: H.clone().addScaledVector(axis, -0.22), normal: axis, size: [0.7, 0.08], life: 0.35, color, opacity: variant === 'funnel' ? 0.9 : 0.45 });
      }
    }
    // turbulence thrown off the stream, sucked back in
    if (!reducedMotion && variant !== 'funnel' && live && tt - s.last > (low() ? 0.07 : 0.03)) {
      s.last = tt;
      const u = rand(tail, head);
      const p = path(u, new THREE.Vector3());
      const toCard = H.clone().sub(p).multiplyScalar(1.2);
      sprites.add(glow('white'), {
        at: p.add(randomDir().multiplyScalar(0.04)),
        vel: toCard.add(randomDir().multiplyScalar(0.3)),
        drag: 0.5,
        size: [0.06, 0.01],
        life: rand(0.25, 0.45),
        additive: true,
        color: Math.random() < 0.5 ? color : pale,
      });
    }
    // swallowed: a flash from the card, a ripple, and the card glows calm
    if (!s.swallowed && tt >= SWALLOW) {
      s.swallowed = true;
      moment('absorb', 'impact');
      if (!reducedMotion) {
        sprites.add(wave, { at: H.clone(), size: [0.1, 0.8], life: 0.4, additive: true, color: pale });
        sprites.add(glow('white'), { at: H.clone(), size: [0.5, 0.15], life: 0.3, additive: true, color: '#ffffff' });
        for (let k = 0; k < (low() ? 5 : 14); k++) {
          const v = randomDir().multiplyScalar(rand(0.4, 1));
          sprites.add(glow('white'), { at: H.clone(), vel: v, drag: 2, size: [0.05, 0.01], life: rand(0.25, 0.5), additive: true, color: pale });
        }
      }
      shake(0.03, 0.2);
    }
    if (light.current) {
      light.current.position.copy(H).addScaledVector(dir, 0.15);
      light.current.intensity = low() ? 0 : 1.2 * calm * raise + 10 * gulp;
    }
  });
  return (
    <group>
      <primitive object={sprites.group} />
      <primitive object={rings.group} />
      {ribbons.map((r, i) => (
        <primitive key={i} object={r.mesh} />
      ))}
      {strips.map((b, i) => (
        <primitive key={i} object={b.mesh} />
      ))}
      {variant === 'funnel' && <instancedMesh ref={streakRef} args={[streakGeo, streakMat, NS]} frustumCulled={false} renderOrder={2} />}
      <group ref={cardRef} scale={0}>
        {/* tipped back so it reads from the usual camera height */}
        <mesh rotation={[-0.55, 0, 0.12]} renderOrder={3}>
          <planeGeometry args={[0.16, 0.23]} />
          <meshBasicMaterial map={back} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      </group>
      <sprite ref={cardGlow} position={H} material={glowMat} renderOrder={2} />
      <pointLight ref={light} color={color} intensity={0} distance={2} decay={1.6} />
    </group>
  );
}
