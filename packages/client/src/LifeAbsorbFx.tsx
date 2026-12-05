// Share Life, Absorb Spell and Backlash (wiz-war-txh.9.15, .17): two-wizard effects built from the approved
// painted jet (fx-water-stream), shockwave and rune sheets. Share Life: braided red and gold streams of life
// flow both ways between the two wizards while both hearts beat. Absorb Spell: the incoming spell bends and
// whirls into the card the absorbing wizard holds up, and is swallowed in a flash. Backlash: the spell rebounds
// off a flash of mirror runes in front of the caster and streaks back into its own caster.
// Reduced motion holds a still frame; low quality drops the second ribbon, most sparks and the lights.
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { artFor, artUrl } from '@wizwar/engine';
import { iconUrl } from './cardRender';
import { flash, FX_SLOW, fxQuality, fxUrl, glow, moment, rand, randomDir, reducedMotion, shake, shareTexture, Sprites, useSheet } from './Fx3D';
import { Rings, Ribbon, STREAM_ROWS } from './FxProjectiles';

type Vec = [number, number, number];
const UP = new THREE.Vector3(0, 1, 0);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const low = () => fxQuality.low;

/** The art these effects need; without it the simple version in SpellFx.tsx plays. */
export const LIFE_ABSORB_ART = ['fx-water-stream', 'fx-shockwave', 'fx-runes'];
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
  const last = useRef(-1);
  const mat = useMemo(() => new THREE.SpriteMaterial({ map: glow('white').texture, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(() => {
    const tt = t.current;
    const on = tt >= from ? Math.min(1, (tt - from) / 0.05) * Math.min(1, (1 - tt) / 0.15) : 0;
    const b = reducedMotion ? 0.5 : beat(tt, period, from);
    mat.opacity = on * k * (0.35 + 0.65 * b);
    ref.current?.scale.setScalar(0.28 + 0.3 * b);
    const i = beatIndex(tt, period, from);
    if (!reducedMotion && i > last.current && tt < 0.92) {
      last.current = i;
      sprites.add(wave, { at: at.clone(), size: [0.12, 0.55], life: 0.35, additive: true, color, opacity: 0.7 * k });
      flash(at, color, 2.5 * k, 0.2);
    }
  });
  return <sprite ref={ref} position={at} material={mat} renderOrder={3} />;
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

/** Share Life: two ribbons of life, red and gold, twist around each other as they flow in opposite directions
 * between the wizards, heartbeats pushing pulses along them; both wizards' hearts beat. */
export function ShareLife({ at, to, secs }: { at: Vec; to: Vec; secs: number }) {
  const jet = useStream();
  const wave = useSheet('fx-shockwave', 16);
  const camera = useThree((s) => s.camera);
  const sprites = useParts();
  const A = useMemo(() => new THREE.Vector3(...at), [at]);
  const B = useMemo(() => new THREE.Vector3(...to), [to]);
  const dist = A.distanceTo(B);
  const path = useMemo(() => arc(A, B, Math.min(0.45, dist * 0.18)), [A, B, dist]);
  const side = useMemo(() => new THREE.Vector3().crossVectors(B.clone().sub(A).normalize(), UP).normalize(), [A, B]);
  const ribbons = useMemo(() => [new Ribbon(jet, LIFE_RED, 48, true), new Ribbon(jet, LIFE_GOLD, 48, true)], [jet]);
  useEffect(() => () => ribbons.forEach((r) => r.dispose()), [ribbons]);
  const clock = useClock(secs, 0.6);
  const t = useRef(0);
  const st = useRef({ row: 0, lastRow: 0, last: 0, arrived: false });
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
    {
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
      <Heartbeat at={A} color={LIFE_RED} from={0.02} period={PERIOD} t={t} sprites={sprites} wave={wave} />
      <Heartbeat at={B} color={LIFE_GOLD} from={0.3} period={PERIOD} t={t} sprites={sprites} wave={wave} k={0.9} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------- Absorb Spell

/** The card held up to catch the spell: the painted card back, glowing at its edge. */
export function useCardBack() {
  const a = artFor('token', 'card-back');
  const url = a?.image ? artUrl(a.image, a) : iconUrl('back-card');
  const tex = useLoader(THREE.TextureLoader, url);
  useMemo(() => (tex.colorSpace = THREE.SRGBColorSpace), [tex]);
  return tex;
}

/** A pale version of a colour (the bright core of a stream). */
const paler = (color: string) => '#' + new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.6).getHexString();

/**
 * Absorb Spell: the spell leaves its caster (`to`) heading for the absorbing wizard (`at`), then bends and
 * whirls into the card they hold up like water down a drain, and is swallowed in a flash; the card glows calmly
 * after.
 */
export function Absorb({ at, to, color, secs }: { at: Vec; to: Vec; color: string; secs: number }) {
  const jet = useStream();
  const wave = useSheet('fx-shockwave', 16);
  const back = useCardBack();
  const camera = useThree((s) => s.camera);
  const sprites = useParts();
  const pale = useMemo(() => paler(color), [color]);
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
  const whirl = useRef(0);
  /** The spell's path: straight at first, then a cone of coils narrowing into the card. The coil eases in
   * gently, so the stream bends into it rather than kinking. */
  const path = (u: number, out = new THREE.Vector3()) => {
    out
      .copy(B)
      .lerp(H, u)
      .addScaledVector(UP, Math.sin(Math.PI * u) * Math.min(0.35, dist * 0.12));
    const w = clamp01((u - 0.4) / 0.6);
    const r = R * smooth(0, 0.45, w) * (1 - w) ** 0.8;
    const a = w * w * 3 * Math.PI * 2 + whirl.current;
    return out.addScaledVector(n1, Math.cos(a) * r).addScaledVector(n2, Math.sin(a) * r);
  };
  const ribbons = useMemo(() => [new Ribbon(jet, color, 64, true), new Ribbon(jet, pale, 64, true)], [jet, color, pale]);
  useEffect(() => () => ribbons.forEach((r) => r.dispose()), [ribbons]);
  const rings = useMemo(() => new Rings(wave), [wave]);
  useEffect(() => () => rings.dispose(), [rings]);
  const cardRef = useRef<THREE.Group>(null);
  const cardGlow = useRef<THREE.Sprite>(null);
  const glowMat = useMemo(() => new THREE.SpriteMaterial({ map: glow('white').texture, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [color]);
  useEffect(() => () => glowMat.dispose(), [glowMat]);
  const clock = useClock(secs, 0.55);
  const st = useRef({ row: 0, lastRow: 0, last: 0, swallowed: false, lastRing: 0 });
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
    // the spell: its head races from its caster, bends and whirls into the card; its tail follows it in
    const head = reducedMotion ? 1 : smooth(0.05, 0.4, tt);
    const tail = reducedMotion ? 0.3 : smooth(0.48, SWALLOW, tt);
    const live = (reducedMotion || tt < SWALLOW + 0.02) && head > tail;
    const scroll = tt * secs * FX_SLOW * 2.4 * (reducedMotion ? 0 : 1);
    // full and turbulent in flight, narrowing smoothly before the coil starts
    const thin = (u: number) => (0.3 + 0.7 * (1 - smooth(0.25, 0.6, u))) * (0.6 + 0.4 * Math.sin(Math.PI * clamp01(u * 1.4)));
    ribbons[0].place(path, tail, head, 0.3, camera, s.row, scroll, live ? 1 : 0, thin);
    ribbons[1].place(path, tail, head, 0.09, camera, (s.row + 3) % STREAM_ROWS, scroll * 1.3, live && !low() ? 0.6 : 0, thin);
    // rings spinning down into the card, like a whirlpool seen from above
    if (!reducedMotion && tt > 0.12 && tt < SWALLOW && tt - s.lastRing > (low() ? 0.12 : 0.06)) {
      s.lastRing = tt;
      rings.add({ at: H.clone().addScaledVector(axis, -0.22), normal: axis, size: [0.7, 0.08], life: 0.35, color, opacity: 0.45 });
    }
    // turbulence thrown off the stream, sucked back in
    if (!reducedMotion && live && tt - s.last > (low() ? 0.07 : 0.03)) {
      s.last = tt;
      const p = path(rand(tail, head), new THREE.Vector3());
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
        for (let k = 0; k < (low() ? 5 : 14); k++)
          sprites.add(glow('white'), { at: H.clone(), vel: randomDir().multiplyScalar(rand(0.4, 1)), drag: 2, size: [0.05, 0.01], life: rand(0.25, 0.5), additive: true, color: pale });
      }
      flash(H, color, 10, 0.35);
      shake(0.03, 0.2);
    }
  });
  return (
    <group>
      <primitive object={sprites.group} />
      <primitive object={rings.group} />
      {ribbons.map((r, i) => (
        <primitive key={i} object={r.mesh} />
      ))}
      <group ref={cardRef} scale={0}>
        {/* tipped back so it reads from the usual camera height */}
        <mesh rotation={[-0.55, 0, 0.12]} renderOrder={3}>
          <planeGeometry args={[0.16, 0.23]} />
          <meshBasicMaterial map={back} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      </group>
      <sprite ref={cardGlow} position={H} material={glowMat} renderOrder={2} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------- Backlash

/**
 * Backlash: the countered spell streams from its caster (`to`) at the backlashing wizard (`at`), strikes a
 * flash of mirror runes standing in front of them, rebounds and streaks back along its path into its own
 * caster, who is struck in a burst of light.
 */
export function Backlash({ at, to, color, secs }: { at: Vec; to: Vec; color: string; secs: number }) {
  const jet = useStream();
  const wave = useSheet('fx-shockwave', 16);
  const runes = useSheet('fx-runes', 16);
  const camera = useThree((s) => s.camera);
  const sprites = useParts();
  const pale = useMemo(() => paler(color), [color]);
  const A = useMemo(() => new THREE.Vector3(...at), [at]);
  const B = useMemo(() => new THREE.Vector3(...to), [to]);
  const dir = useMemo(() => B.clone().sub(A).setY(0).normalize(), [A, B]);
  // the mirror stands a step in front of the wizard, facing the attacker
  const M = useMemo(
    () =>
      A.clone()
        .addScaledVector(dir, 0.28)
        .add(new THREE.Vector3(0, 0.05, 0)),
    [A, dir],
  );
  const dist = B.distanceTo(M);
  const lift = Math.min(0.3, dist * 0.1);
  const side = useMemo(() => new THREE.Vector3().crossVectors(dir, UP).normalize(), [dir]);
  // in along a low arc, back out along a higher one swinging to the side, so the two paths read apart
  const inPath = (u: number, out = new THREE.Vector3()) =>
    out
      .copy(B)
      .lerp(M, u)
      .addScaledVector(UP, Math.sin(Math.PI * u) * lift);
  const outPath = (u: number, out = new THREE.Vector3()) =>
    out
      .copy(M)
      .lerp(B, u)
      .addScaledVector(UP, Math.sin(Math.PI * u) * lift * 2)
      .addScaledVector(side, Math.sin(Math.PI * u) * 0.18);
  const ribbons = useMemo(() => [new Ribbon(jet, color, 40, true), new Ribbon(jet, color, 40, true), new Ribbon(jet, pale, 40, true)], [jet, color, pale]);
  useEffect(() => () => ribbons.forEach((r) => r.dispose()), [ribbons]);
  const mirrorMap = useMemo(() => {
    const m = shareTexture(runes.texture);
    m.repeat.set(1 / runes.cols, 1 / runes.rows);
    const cell = 8; // the ward circle
    m.offset.set((cell % runes.cols) / runes.cols, 1 - (Math.floor(cell / runes.cols) + 1) / runes.rows);
    return m;
  }, [runes]);
  const mirrorMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: mirrorMap, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }),
    [mirrorMap, color],
  );
  useEffect(
    () => () => {
      mirrorMap.dispose();
      mirrorMat.dispose();
    },
    [mirrorMap, mirrorMat],
  );
  const mirror = useRef<THREE.Group>(null);
  const clock = useClock(secs, 0.4);
  const st = useRef({ row: 0, lastRow: 0, last: 0, struck: false, hit: false });
  const STRIKE = 0.3;
  const HIT = 0.62;
  useFrame(({ clock: c }, d) => {
    const tt = clock(c.elapsedTime);
    const dt = Math.min(d, 0.05) / FX_SLOW;
    sprites.update(dt);
    const s = st.current;
    if (!reducedMotion && tt - s.lastRow > 0.03) {
      s.lastRow = tt;
      s.row = (s.row + 1) % STREAM_ROWS;
    }
    const scroll = tt * secs * FX_SLOW * 2.6 * (reducedMotion ? 0 : 1);
    // in: the head races to the mirror; the tail follows it in and is turned back
    const inHead = reducedMotion ? 1 : smooth(0.02, STRIKE, tt);
    const inTail = reducedMotion ? 1 : smooth(STRIKE + 0.05, 0.55, tt);
    // out: from the mirror back to its caster, the tail running out after the hit
    const outHead = reducedMotion ? 1 : smooth(STRIKE, HIT, tt);
    const outTail = reducedMotion ? 0 : smooth(HIT + 0.05, 0.9, tt);
    const taper = (u: number) => 0.5 + 0.5 * Math.sin(Math.PI * clamp01(u)) ** 0.5;
    ribbons[0].place(inPath, inTail, inHead, 0.22, camera, s.row, scroll, inHead > inTail ? 0.9 : 0, taper);
    ribbons[1].place(outPath, outTail, outHead, 0.26, camera, (s.row + 4) % STREAM_ROWS, scroll * 1.2, outHead > outTail ? 1 : 0, taper);
    ribbons[2].place(outPath, outTail, outHead, 0.08, camera, (s.row + 2) % STREAM_ROWS, scroll * 1.5, outHead > outTail && !low() ? 0.8 : 0, taper);
    // the mirror: flashes up as the spell strikes, ripples, fades
    const m = mirror.current;
    if (m) {
      m.position.copy(M);
      m.lookAt(B.x, M.y, B.z);
      const up = smooth(STRIKE - 0.12, STRIKE, tt);
      const hitK = Math.exp(-(((tt - STRIKE) / 0.05) ** 2));
      m.scale.setScalar(0.32 * up * (1 + 0.25 * hitK));
      m.rotation.z += reducedMotion ? 0 : dt * 2;
      mirrorMat.opacity = up * Math.min(1, (0.85 - tt) / 0.2) * (0.6 + 0.4 * hitK) + 0.6 * hitK;
    }
    if (!s.struck && tt >= STRIKE) {
      s.struck = true;
      if (!reducedMotion) {
        sprites.add(wave, { at: M.clone(), size: [0.15, 0.9], life: 0.35, additive: true, color: pale });
        for (let k = 0; k < (low() ? 5 : 14); k++)
          sprites.add(glow('white'), {
            at: M.clone(),
            vel: randomDir().add(dir.clone().multiplyScalar(1.2)).multiplyScalar(rand(0.5, 1.2)),
            drag: 2,
            size: [0.05, 0.01],
            life: rand(0.2, 0.45),
            additive: true,
            color: pale,
          });
      }
      flash(M, color, 9, 0.3);
      shake(0.025, 0.15);
    }
    // sparks streaming off the rebound
    if (!reducedMotion && outHead > outTail && tt - s.last > (low() ? 0.07 : 0.03)) {
      s.last = tt;
      const p = outPath(rand(outTail, outHead));
      sprites.add(glow('white'), { at: p, vel: randomDir().multiplyScalar(0.3), drag: 1, size: [0.05, 0.01], life: rand(0.25, 0.45), additive: true, color: Math.random() < 0.5 ? color : pale });
    }
    // the hit on its own caster
    if (!s.hit && tt >= HIT) {
      s.hit = true;
      moment('backlash', 'impact');
      if (!reducedMotion) {
        sprites.add(wave, { at: B.clone(), size: [0.2, 1.1], life: 0.45, additive: true, color });
        sprites.add(glow('white'), { at: B.clone(), size: [0.6, 0.2], life: 0.35, additive: true, color: '#ffffff' });
        for (let k = 0; k < (low() ? 6 : 18); k++) {
          const v = randomDir();
          v.y = Math.abs(v.y) + 0.2;
          sprites.add(glow('white'), { at: B.clone(), vel: v.multiplyScalar(rand(1, 2.2)), gravity: 4, drag: 1.2, size: [0.06, 0.015], life: rand(0.3, 0.6), additive: true, color: pale });
        }
      }
      flash(B, color, 12, 0.4);
      shake(0.05, 0.25);
    }
  });
  return (
    <group>
      <primitive object={sprites.group} />
      {ribbons.map((r, i) => (
        <primitive key={i} object={r.mesh} />
      ))}
      <group ref={mirror} scale={0}>
        <mesh geometry={PLANE} material={mirrorMat} renderOrder={3} />
      </group>
    </group>
  );
}
const PLANE = new THREE.PlaneGeometry(2, 2);
