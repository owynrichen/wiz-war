// Lasting auras on a wizard (wiz-war-txh.9): Disease (a sickly green-yellow miasma billowing and lingering round
// them, flies buzzing erratically about, bubbles rising and popping) and Slow Death (red motes of life drawn out
// of them and drifting up to nothing, a withering dark shroud, their glow dimming in a slow, ticking pulse).
// Played while the effect lasts, and briefly when cast. Reduced motion holds them still; low quality thins them.
import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { GameView } from '@wizwar/engine';
import { flash, FX_SLOW, fxQuality, fxUrl, glow, rand, randomDir, reducedMotion, Sprites, useFxGeometries, useSheet } from './Fx3D';

type Vec = [number, number, number];
const MIASMA = ['#a5c04a', '#c7c94a', '#86a83c'];
const BLOOD = '#ff4a5a';

function useSprites() {
  const s = useMemo(() => new Sprites(), []);
  useEffect(() => () => s.dispose(), [s]);
  return s;
}

/** A tiny fly built in code, until fx-fly has art. */
let flyGeo: THREE.BufferGeometry | null = null;
function standInFly() {
  if (flyGeo) return flyGeo;
  const body = new THREE.SphereGeometry(0.009, 5, 4).scale(1, 1, 1.6);
  const wing = new THREE.PlaneGeometry(0.014, 0.008);
  const l = wing.clone().translate(-0.009, 0.006, -0.002);
  const r = wing.clone().translate(0.009, 0.006, -0.002);
  const parts = [body, l, r].map((g) => g.toNonIndexed());
  const n = parts.reduce((a, g) => a + g.getAttribute('position').count, 0);
  const pos = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.getAttribute('position').array as Float32Array, o);
    o += g.getAttribute('position').array.length;
  }
  flyGeo = new THREE.BufferGeometry();
  flyGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  flyGeo.computeVertexNormals();
  return flyGeo;
}

function FlyArt({ n, at }: { n: number; at: THREE.Vector3 }) {
  const [geo] = useFxGeometries('fx-fly');
  return <Flies n={n} at={at} geo={geo ?? standInFly()} />;
}

/** Flies buzzing round in erratic loops, darting in and out. One instanced draw. */
function Flies({ n, at, geo }: { n: number; at: THREE.Vector3; geo: THREE.BufferGeometry }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#16130d', side: THREE.DoubleSide }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const seeds = useMemo(() => Array.from({ length: n }, (_, i) => ({ a: rand(0, 7), b: rand(0, 7), f1: rand(2.2, 3.6) * (i % 2 ? 1 : -1), f2: rand(4, 7), r: rand(0.16, 0.3) })), [n]);
  const tmp = useMemo(() => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1), m: new THREE.Matrix4(), e: new THREE.Euler() }), []);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const t = reducedMotion ? 0 : clock.elapsedTime / FX_SLOW;
    seeds.forEach((s, i) => {
      // a wobbling loop with sudden darts (the second, faster term), never quite still
      const a = s.a + t * s.f1;
      const r = s.r * (0.8 + 0.25 * Math.sin(t * s.f2 + s.b));
      tmp.p.set(at.x + Math.cos(a) * r + 0.03 * Math.sin(t * 17 + i), at.y + 0.1 + 0.15 * Math.sin(t * 1.7 + s.b) + 0.03 * Math.sin(t * 23 + i * 3), at.z + Math.sin(a) * r);
      tmp.e.set(0, -a + (s.f1 > 0 ? 0 : Math.PI), 0);
      tmp.q.setFromEuler(tmp.e);
      // wings blur: a quick flutter in scale
      tmp.s.set(1, 1 + 0.3 * Math.sin(t * 90 + i), 1);
      m.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q, tmp.s));
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, n]} frustumCulled={false} />;
}

/** Bubbles rising from the wizard and popping. One instanced draw. */
function Bubbles({ n, at, color }: { n: number; at: THREE.Vector3; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.SphereGeometry(0.018, 8, 6), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }), [color]);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  const seeds = useMemo(() => Array.from({ length: n }, () => ({ a: rand(0, 7), r: rand(0.05, 0.22), sp: rand(0.25, 0.45), ph: Math.random(), s: rand(0.6, 1.4) })), [n]);
  const tmp = useMemo(() => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), m: new THREE.Matrix4() }), []);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const t = reducedMotion ? 0.5 : clock.elapsedTime / FX_SLOW;
    seeds.forEach((b, i) => {
      const u = (t * b.sp + b.ph) % 1;
      tmp.p.set(at.x + Math.cos(b.a + u * 2) * b.r, at.y - 0.35 + u * 0.75, at.z + Math.sin(b.a + u * 2) * b.r);
      // swell, then pop
      const pop = u > 0.9 ? 1 + (u - 0.9) * 12 : 1;
      tmp.s.setScalar(b.s * (0.4 + u) * (u > 0.97 ? 0.001 : pop));
      m.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q, tmp.s));
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, n]} frustumCulled={false} />;
}

/** Disease round the wizard at `at` (their middle). `k` scales how thick it is (the cast plays it heavier). */
export function DiseaseAura({ at, k = 1 }: { at: Vec; k?: number }) {
  const A = useMemo(() => new THREE.Vector3(...at), [at]);
  const low = fxQuality.low;
  return (
    <group>
      {fxUrl('fx-smoke-puff') && (
        <Suspense fallback={null}>
          <Miasma at={A} k={k} />
        </Suspense>
      )}
      <Bubbles n={low ? 4 : 9} at={A} color="#c6e05a" />
      {fxUrl('fx-fly') ? (
        <Suspense fallback={<Flies n={low ? 3 : 6} at={A} geo={standInFly()} />}>
          <FlyArt n={low ? 3 : 6} at={A} />
        </Suspense>
      ) : (
        <Flies n={low ? 3 : 6} at={A} geo={standInFly()} />
      )}
    </group>
  );
}

/** Green-yellow smoke billowing out low round the wizard and lingering (the approved smoke sheet, tinted). */
function Miasma({ at, k }: { at: THREE.Vector3; k: number }) {
  const smoke = useSheet('fx-smoke-puff');
  const sprites = useSprites();
  const last = useRef(-1);
  useMemo(() => {
    // a few already hanging there, so a lasting aura doesn't start from nothing
    for (let i = 0; i < 4; i++)
      sprites.add(smoke, {
        at: at.clone().add(new THREE.Vector3(rand(-0.2, 0.2), rand(-0.35, 0), rand(-0.2, 0.2))),
        size: [0.45, 0.6],
        life: 3,
        additive: false,
        span: [6, 10],
        opacity: 0.45 * k,
        color: MIASMA[i % 3],
      });
  }, [sprites, smoke, at, k]);
  useFrame(({ clock }, d) => {
    if (reducedMotion) return;
    sprites.update(Math.min(d, 0.05) / FX_SLOW);
    const t = clock.elapsedTime / FX_SLOW;
    if (t - last.current > (fxQuality.low ? 0.6 : 0.3) / k / fxQuality.particles) {
      last.current = t;
      const dir = randomDir().setY(0).normalize();
      sprites.add(smoke, {
        at: at
          .clone()
          .addScaledVector(dir, 0.1)
          .add(new THREE.Vector3(0, rand(-0.35, -0.1), 0)),
        vel: dir.multiplyScalar(0.12).add(new THREE.Vector3(0, 0.06, 0)),
        drag: 0.4,
        size: [0.3, 0.75],
        life: rand(2.2, 3.2),
        additive: false,
        span: [2, 14],
        opacity: 0.5 * Math.min(1, k),
        fadeIn: 0.5,
        color: MIASMA[Math.floor(Math.random() * 3)],
      });
    }
  });
  return <primitive object={sprites.group} />;
}

/** Slow Death on the wizard at `at`: red motes of life drawn out and dissipating upward, a withering shroud,
 * and a dim pulse that ticks slowly, like a failing heart. */
export function SlowDeathAura({ at, k = 1 }: { at: Vec; k?: number }) {
  const A = useMemo(() => new THREE.Vector3(...at), [at]);
  const sprites = useSprites();
  const shade = useRef<THREE.Sprite>(null);
  const pulse = useRef<THREE.Sprite>(null);
  const shadeMat = useMemo(() => new THREE.SpriteMaterial({ map: glow('white').texture, color: '#1a0812', transparent: true, depthWrite: false, opacity: 0.5 }), []);
  const pulseMat = useMemo(() => new THREE.SpriteMaterial({ map: glow('white').texture, color: BLOOD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), []);
  useEffect(
    () => () => {
      shadeMat.dispose();
      pulseMat.dispose();
    },
    [shadeMat, pulseMat],
  );
  const st = useRef({ last: 0, beat: -1 });
  const PERIOD = 1.4;
  useFrame(({ clock }, d) => {
    const t = clock.elapsedTime / FX_SLOW;
    sprites.update(Math.min(d, 0.05) / FX_SLOW);
    // the pulse: a weak thump every beat, a little dimmer each time it fades back
    const p = (t % PERIOD) / PERIOD;
    const b = reducedMotion ? 0.3 : Math.exp(-(((p - 0.05) / 0.05) ** 2)) + 0.5 * Math.exp(-(((p - 0.2) / 0.05) ** 2));
    pulseMat.opacity = 0.15 + 0.5 * b * k;
    pulse.current?.scale.setScalar(0.25 + 0.15 * b);
    const beat = Math.floor(t / PERIOD);
    if (!reducedMotion && beat !== st.current.beat) {
      st.current.beat = beat;
      flash(A, BLOOD, 2.5 * k, 0.4);
    }
    // the shroud breathes in as the life goes out
    shadeMat.opacity = 0.35 + 0.15 * Math.sin(t * 1.3);
    shade.current?.scale.setScalar(0.85 + 0.05 * Math.sin(t * 1.3));
    // life drawn out of the wizard: red motes leave from their chest and drift up, shrinking to nothing
    if (!reducedMotion && t - st.current.last > (fxQuality.low ? 0.18 : 0.07) / k / fxQuality.particles) {
      st.current.last = t;
      const off = randomDir().multiplyScalar(0.08);
      sprites.add(glow('white'), {
        at: A.clone()
          .add(off)
          .add(new THREE.Vector3(0, 0.05, 0)),
        vel: off.multiplyScalar(2).add(new THREE.Vector3(rand(-0.08, 0.08), rand(0.25, 0.45), rand(-0.08, 0.08))),
        drag: 0.6,
        size: [0.12, 0.01],
        life: rand(1.1, 1.8),
        additive: true,
        color: Math.random() < 0.7 ? BLOOD : '#ffb0a0',
        opacity: 1,
      });
    }
  });
  return (
    <group>
      <sprite ref={shade} position={[A.x, A.y - 0.05, A.z]} material={shadeMat} renderOrder={1} />
      <sprite ref={pulse} position={[A.x, A.y + 0.05, A.z]} material={pulseMat} renderOrder={3} />
      <primitive object={sprites.group} />
    </group>
  );
}

const lasting = (defId: string, name: string) => defId === name || defId.endsWith(`-${name}`);

/** The lasting auras on every wizard who has one; `wizardAt` places them. */
export function Auras({ view, wizardAt }: { view: GameView; wizardAt: (pid: string) => Vec | null }) {
  return (
    <>
      {view.effects.map((e) => {
        const pid = e.target?.kind === 'wizard' ? (e.target as { playerId: string }).playerId : null;
        const at = pid ? wizardAt(pid) : null;
        if (!at) return null;
        if (lasting(e.defId, 'disease')) return <DiseaseAura key={e.id} at={at} />;
        if (lasting(e.defId, 'slow-death')) return <SlowDeathAura key={e.id} at={at} />;
        return null;
      })}
    </>
  );
}
