// Spell effects for casting and countering, area spells, clouds and auras, and walls (specs/003-special-effects;
// wiz-war-txh.3, .4, .5, .6). Built from a few shared layers - a painted-look rune circle (drawn once on a canvas
// and tinted), a soft glow, shells, instanced motes, a spectral chain, rising spikes, a square outline and the
// approved flipbook sheets - so each effect costs a handful of draw calls and shares its geometry. Which effect
// plays where comes from spellFxData.ts. With reduced motion each holds a still frame briefly; on low quality
// motes thin out and the flipbook layers and camera shake are skipped.
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { flash, FX_SLOW, fxQuality, fxUrl, glow, moment, particles, reducedMotion, shake, shareTexture, Sprites, useFxGeometries, useSheet } from './Fx3D';
import { Delayed } from './FeedbackFx';
import { GRIMOIRE_GOLD, GRIMOIRE_OLIVE, RUNE, schoolCell, type SpellEffect } from './spellFxData';
import { Absorb, Backlash, lifeAbsorbReady, ShareLife, useCardBack } from './LifeAbsorbFx';
import { DiseaseAura, SlowDeathAura } from './AuraFx';
import { Ribbon, STREAM_ROWS } from './FxProjectiles';

type Vec = [number, number, number];
export type SpellFx = { id: number; kind: 'spell'; effect: SpellEffect; at: Vec; to?: Vec; color: string; delay?: number; yaw?: number; size?: number; scale?: number };

/** How long each effect plays, in seconds. */
export const SPELL_SECS: Record<SpellEffect, number> = {
  cast: 1.1,
  mark: 0.9,
  shield: 0.9,
  'full-shield': 1.2,
  ward: 1.3,
  negate: 0.9,
  'anti-anti': 1.3,
  absorb: 1.6,
  backlash: 1.6,
  dispel: 1.4,
  shatter: 0.9,
  'fools-gold': 1.2,
  featherweight: 1.8,
  boost: 1.0,
  add: 1.1,
  meditate: 1.8,
  'psychic-storm': 1.8,
  'globe-of-pain': 1.3,
  gravity: 1.5,
  'rotate-sector': 1.8,
  'stone-spikes': 1.1,
  disease: 1.6,
  'slow-death': 1.8,
  'pain-link': 1.8,
  'share-life': 2.0,
  'dust-cloud': 1.6,
  fog: 2.2,
  flood: 2.0,
  'mist-body': 1.5,
  windrider: 1.2,
  invisible: 1.3,
  astral: 1.6,
  'mad-dash': 0.9,
  'fire-cloak': 1.4,
  'wall-of-fire': 1.2,
  'wall-rise': 1.2,
  'wall-smash': 1.2,
  'create-door': 1.3,
  'seal-door': 1.2,
  'pick-lock': 0.9,
  'pass-wall': 1.1,
  'stone-block': 1.0,
  vines: 1.4,
  thorns: 1.4,
  glue: 1.1,
  'trap-set': 0.9,
  solvent: 1.4,
  'ka-bong': 1.3,
  powerthrust: 1.0,
  'brain-burn': 1.2,
  yoink: 1.3,
  'thought-steal': 1.5,
  swap: 1.2,
  'heave-ho': 1.3,
  'drop-object': 1.1,
  'stone-dead': 1.8,
  homunculus: 1.8,
  'around-the-corner': 1.2,
  'rock-throw': 1.2,
  boomstone: 1.4,
  tacks: 1.1,
  wizardblade: 0.9,
  bloodshard: 1.4,
  'gem-pulse': 1.1,
  'null-powder': 1.1,
  'sector-slide': 1.6,
  'lair-swirl': 1.6,
  'seam-close': 1.4,
  'seam-open': 1.4,
  'wave-ring': 1.5,
  'shadow-veil': 1.5,
  'hasp-decal': 1.3,
  'spectral-chain': 1.5,
  'mirror-flash': 1.2,
  'face-flash': 1.1,
  'speed-trail': 0.9,
  'foe-tint': 1.4,
};

// ---------------------------------------------------------------------------------------- shared pieces

/** Geometries shared by every spell effect. */
const G = {
  mote: new THREE.SphereGeometry(0.03, 6, 4),
  shard: new THREE.TetrahedronGeometry(0.05),
  coin: new THREE.CylinderGeometry(0.045, 0.045, 0.012, 10),
  feather: new THREE.PlaneGeometry(0.05, 0.14),
  streak: new THREE.BoxGeometry(0.012, 0.012, 0.3),
  link: new THREE.TorusGeometry(0.05, 0.012, 5, 12),
  spike: new THREE.ConeGeometry(0.06, 0.42, 5),
  leaf: new THREE.OctahedronGeometry(0.04),
  plane: new THREE.PlaneGeometry(2, 2),
  disc: new THREE.CircleGeometry(1, 40),
  ring: new THREE.RingGeometry(0.86, 1, 48),
  // four segments, turned 45°: a square frame whose corners reach radius 1
  square: new THREE.RingGeometry(0.94, 1, 4, 1, Math.PI / 4),
  dome: new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
  shell: new THREE.SphereGeometry(1, 24, 16),
  ghost: new THREE.CapsuleGeometry(0.13, 0.32, 4, 10),
  gem: new THREE.OctahedronGeometry(0.05, 0),
  item: new THREE.BoxGeometry(0.07, 0.07, 0.07),
  star: new THREE.OctahedronGeometry(0.035, 0).scale(1, 1, 0.35),
  // Ka-Bong!'s mallet until fx-mallet has art: a handle along Y with a fat head across its top
  mallet: (() => {
    const handle = new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6).translate(0, 0.1, 0).toNonIndexed();
    const head = new THREE.CylinderGeometry(0.045, 0.045, 0.13, 10)
      .rotateZ(Math.PI / 2)
      .translate(0, 0.22, 0)
      .toNonIndexed();
    const pos = new Float32Array([...(handle.getAttribute('position').array as Float32Array), ...(head.getAttribute('position').array as Float32Array)]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  })(),
  beam: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0),
  stoneShell: new THREE.CylinderGeometry(0.17, 0.2, 1, 10, 1, true).translate(0, 0.5, 0),
};

/** A rune circle, drawn once (white, tinted per effect): two rings, a band of glyphs and a star. */
let runeTex: THREE.Texture | null = null;
function runes(): THREE.Texture {
  if (runeTex) return runeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.translate(128, 128);
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  g.shadowColor = '#fff';
  g.shadowBlur = 6;
  const circle = (r: number, w: number) => {
    g.lineWidth = w;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  };
  circle(122, 4);
  circle(98, 2.5);
  circle(54, 2);
  // a band of glyphs between the rings: little strokes, hooks and dots
  let seed = 7;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  g.lineWidth = 2.5;
  for (let i = 0; i < 18; i++) {
    g.save();
    g.rotate((i / 18) * Math.PI * 2);
    g.translate(0, -110);
    g.beginPath();
    const k = Math.floor(rnd() * 4);
    const strokes: number[] = [[-5, -5, 0, 6, 5, -5], [0, -6, 0, 6], [], [-5, 6, 0, -6, 5, 6]][k];
    if (k === 2) g.arc(0, 0, 5, 0, Math.PI * 1.4);
    for (let j = 0; j < strokes.length; j += 2) (j ? g.lineTo : g.moveTo).call(g, strokes[j], strokes[j + 1]);
    if (k === 1) {
      g.moveTo(-5, 0);
      g.lineTo(5, 0);
    }
    g.stroke();
    g.restore();
  }
  // a seven-pointed star joining the inner ring
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i <= 7; i++) {
    const a = ((i * 3) / 7) * Math.PI * 2 - Math.PI / 2;
    const [x, y] = [Math.cos(a) * 96, Math.sin(a) * 96];
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.stroke();
  runeTex = new THREE.CanvasTexture(c);
  runeTex.colorSpace = THREE.SRGBColorSpace;
  return runeTex;
}

/** A glowing rim: bright where a shell turns away from the camera, nearly clear face-on (bubbles, domes, ghosts). */
function rimMaterial(color: string) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float opacity; varying vec3 vN; varying vec3 vV;
      void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float a = opacity * (0.1 + 0.9 * pow(f, 2.2)); gl_FragColor = vec4(color * a, a);
      #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}
type Faded = THREE.Material & { opacity: number; uniforms?: Record<string, THREE.IUniform> };
const setOpacity = (m: Faded, k: number) => {
  if (m.uniforms) m.uniforms.opacity.value = k;
  else m.opacity = k;
};

/** An effect's clock: every layer reads the same 0→1 time. Reduced motion holds `hold`. */
interface Clock {
  secs: number;
  start: number | null;
  hold: number;
}
function tOf(c: Clock, elapsed: number) {
  c.start ??= elapsed;
  return reducedMotion ? c.hold : Math.min(1, (elapsed - c.start) / (c.secs * FX_SLOW));
}
/** Fade in over `a`, out over the last `b`. */
const env = (t: number, a = 0.12, b = 0.35) => Math.max(0, Math.min(1, t / a, (1 - t) / b));
const ease = (t: number) => 1 - (1 - t) ** 3;
const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const lerp = THREE.MathUtils.lerp;
const add = (c: string, k = 1) => ({ color: c, transparent: true, depthWrite: false, toneMapped: false, opacity: k, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
const count = (n: number) => Math.max(2, Math.round(n * (fxQuality.low ? 0.45 : 1) * fxQuality.particles));

function useT(c: Clock, fn: (t: number) => void) {
  useFrame(({ clock }) => fn(tOf(c, clock.elapsedTime)));
}

type RuneProps = { c: Clock; at: Vec; r: number; color: string; spin?: number; grow?: [number, number]; fade?: (t: number) => number; upright?: boolean; yaw?: number; k?: number; cell?: number };

/** A rune circle lying on the floor (or standing, `upright`), turning, scaling in and fading: the painted
 * circle `cell` of fx-runes once it has art, else one drawn on a canvas. */
function Runes(p: RuneProps) {
  return fxUrl('fx-runes') ? <PaintedRunes {...p} /> : <RunesView {...p} map={runes()} />;
}
function PaintedRunes(p: RuneProps) {
  const sheet = useSheet('fx-runes', 16);
  const cell = p.cell ?? schoolCell(p.color);
  const map = useMemo(() => {
    const m = shareTexture(sheet.texture);
    m.repeat.set(1 / sheet.cols, 1 / sheet.rows);
    m.offset.set((cell % sheet.cols) / sheet.cols, 1 - (Math.floor(cell / sheet.cols) + 1) / sheet.rows);
    return m;
  }, [sheet, cell]);
  useEffect(() => () => map.dispose(), [map]);
  return <RunesView {...p} map={map} />;
}
function RunesView({ c, at, r, color, spin = 0.6, grow = [0.6, 1], fade = env, upright, yaw = 0, k = 1, map }: RuneProps & { map: THREE.Texture }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ ...add(color), map }), [color, map]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    m.scale.setScalar(r * lerp(grow[0], grow[1], ease(Math.min(1, t * 2.5))));
    m.rotation.z = spin * t * Math.PI;
    mat.opacity = k * fade(t);
  });
  return (
    <group position={at} rotation={[0, yaw, 0]}>
      <mesh ref={ref} geometry={G.plane} material={mat} rotation={upright ? [0, 0, 0] : [-Math.PI / 2, 0, 0]} renderOrder={2} />
    </group>
  );
}

/** A painted flipbook lying on the floor (the Psychic Storm's vortex), looping at `fps`, turning and growing. */
function FloorFlip({
  c,
  at,
  sheet: id,
  r,
  color,
  fps = 18,
  spin = 0,
  grow = [1, 1],
  fade = env,
  k = 1,
  normal,
  upright,
  yaw = 0,
  once,
}: {
  c: Clock;
  at: Vec;
  sheet: string;
  r: number;
  color: string;
  fps?: number;
  spin?: number;
  grow?: [number, number];
  fade?: (t: number) => number;
  k?: number;
  normal?: boolean;
  upright?: boolean;
  yaw?: number;
  once?: boolean;
}) {
  const sheet = useSheet(id, 16);
  const ref = useRef<THREE.Mesh>(null);
  const map = useMemo(() => {
    const m = shareTexture(sheet.texture);
    m.repeat.set(1 / sheet.cols, 1 / sheet.rows);
    return m;
  }, [sheet]);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ ...add(color), map, ...(normal ? { blending: THREE.NormalBlending } : {}) }), [color, map, normal]);
  useEffect(
    () => () => {
      map.dispose();
      mat.dispose();
    },
    [map, mat],
  );
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    // loops at `fps`, or (`once`) plays through once over the effect
    const f = once ? Math.min(sheet.frames - 1, Math.floor((reducedMotion ? c.hold : t) * sheet.frames)) : reducedMotion ? 0 : Math.floor(t * c.secs * fps) % sheet.frames;
    map.offset.set((f % sheet.cols) / sheet.cols, 1 - (Math.floor(f / sheet.cols) + 1) / sheet.rows);
    m.scale.setScalar(r * lerp(grow[0], grow[1], ease(Math.min(1, t * 2))));
    m.rotation.z = spin * t * Math.PI;
    mat.opacity = k * fade(t);
  });
  return (
    <group position={at} rotation={[0, yaw, 0]}>
      <mesh ref={ref} geometry={G.plane} material={mat} rotation={upright ? [0, 0, 0] : [-Math.PI / 2, 0, 0]} renderOrder={2} />
    </group>
  );
}

/** How often the hex lattice repeats around and up a dome and a bubble. */
const HEX_DOME: [number, number] = [6, 2];
const HEX_BUBBLE: [number, number] = [8, 4];

/** A shield's surface: a glowing rim with the painted hexagonal lattice (fx-hex) shimmering across it. */
function hexMaterial(color: string, map: THREE.Texture, rep: [number, number]) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 1 }, map: { value: map }, frame: { value: 0 }, rep: { value: new THREE.Vector2(...rep) } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float opacity; uniform sampler2D map; uniform float frame; uniform vec2 rep; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main() {
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        vec2 cell = vec2(mod(frame, 4.0), 3.0 - floor(frame / 4.0));
        vec2 uv = (cell + clamp(fract(vUv * rep), 0.002, 0.998)) / 4.0;
        float hex = texture2D(map, uv).r;
        float a = opacity * (0.05 + 0.6 * pow(f, 2.2) + hex * (0.9 + 0.6 * f));
        gl_FragColor = vec4(color * a, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}
function HexShell({
  c,
  at,
  color,
  geo,
  scale,
  alpha,
  rep,
  sy = 1,
}: {
  c: Clock;
  at: Vec;
  color: string;
  geo: THREE.BufferGeometry;
  scale: (t: number) => number;
  alpha: (t: number) => number;
  rep: [number, number];
  sy?: number;
}) {
  const sheet = useSheet('fx-hex', 16);
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => hexMaterial(color, sheet.texture, rep), [color, sheet, rep]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const s = scale(t);
    ref.current?.scale.set(s, s * sy, s);
    mat.uniforms.opacity.value = Math.min(1, alpha(t) * 2);
    mat.uniforms.frame.value = reducedMotion ? 0 : Math.floor(t * c.secs * 22) % 16;
  });
  return <mesh ref={ref} position={at} geometry={geo} material={mat} renderOrder={2} />;
}
/** A shield dome or bubble: hex-shimmering once it has art, else a plain glowing shell. */
function Shield(p: { c: Clock; at: Vec; color: string; geo: THREE.BufferGeometry; scale: (t: number) => number; alpha: (t: number) => number; rep: [number, number] }) {
  return fxUrl('fx-hex') ? <HexShell {...p} /> : <Shell {...p} />;
}

type MoteProps = { c: Clock; at?: Vec; n: number; color: string; path: Path; lit?: boolean; normal?: boolean; alpha?: (t: number) => number };
/** Instanced pieces of an effects model (`art`, its `part`-th mesh, turned by `turn`) once it has art, else
 * `fallback` (glass shards, coins, feathers, chain links, sprigs). */
function FxMotes({ art, part = 0, turn, fallback, ...p }: MoteProps & { art: string; part?: number; turn?: THREE.Euler; fallback: THREE.BufferGeometry }) {
  return fxUrl(art) ? <ArtMotes art={art} part={part} turn={turn} fallback={fallback} {...p} /> : <Motes {...p} geo={fallback} />;
}
function ArtMotes({ art, part = 0, turn, fallback, ...p }: MoteProps & { art: string; part?: number; turn?: THREE.Euler; fallback: THREE.BufferGeometry }) {
  const geos = useFxGeometries(art);
  const geo = useMemo(() => {
    const g0 = geos[part] ?? geos[0];
    if (!g0) return fallback;
    return turn ? g0.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(turn)) : g0;
  }, [geos, part, turn, fallback]);
  return <Motes {...p} geo={geo} />;
}
/** Glass shards bursting out (the painted shard mesh once it has art). */
const Shards = (p: MoteProps & { at: Vec }) => <FxMotes art="fx-shard" fallback={G.shard} {...p} />;
// the exporter turns Blender's Y (the long axis of a link or feather) into -Z: stand them back along Y
const ALONG_Y = new THREE.Euler(-Math.PI / 2, 0, 0);

/** Broken stone chunks (fx-rocks once it has art: its chunks shared out between a few instanced draws). */
function Rocks(p: { c: Clock; at: Vec; n: number; color: string; path: Path }) {
  return fxUrl('fx-rocks') ? <MeshRocks {...p} /> : <Motes {...p} geo={G.shard} lit alpha={() => 1} />;
}
function MeshRocks({ path, n, ...p }: { c: Clock; at: Vec; n: number; color: string; path: Path }) {
  const geos = useFxGeometries('fx-rocks').slice(0, 2);
  // each draw takes every other rock of the burst, so the chunks mix
  return (
    <>
      {geos.map((geo, j) => (
        <Motes key={j} {...p} n={Math.ceil(n / geos.length)} geo={geo} lit alpha={() => 1} path={(i, N, t, k, pp, q, s) => path(i * geos.length + j, N * geos.length, t, k, pp, q, s)} />
      ))}
    </>
  );
}

/** A soft glow (a hand charging, a flash). */
function Glow({ c, at, color, size, curve = (t) => env(t) }: { c: Clock; at: Vec; color: string; size: number; curve?: (t: number) => number }) {
  const ref = useRef<THREE.Sprite>(null);
  const mat = useMemo(() => new THREE.SpriteMaterial({ map: glow('white').texture, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const k = curve(t);
    mat.opacity = Math.min(1, k);
    ref.current?.scale.setScalar(size * (0.5 + 0.5 * k));
  });
  return <sprite ref={ref} position={at} material={mat} renderOrder={3} />;
}

/** A shell (sphere or dome): `scale(t)` and `alpha(t)` drive it. */
function Shell({
  c,
  at,
  color,
  geo = G.shell,
  scale,
  alpha,
  normal,
  sy = 1,
}: {
  c: Clock;
  at: Vec;
  color: string;
  geo?: THREE.BufferGeometry;
  scale: (t: number) => number;
  alpha: (t: number) => number;
  normal?: boolean;
  sy?: number;
}) {
  const flat = geo === G.disc;
  const rim = !normal && (geo === G.shell || geo === G.dome);
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo<Faded>(() => (rim ? rimMaterial(color) : new THREE.MeshBasicMaterial({ ...add(color), ...(normal ? { blending: THREE.NormalBlending } : {}) })), [color, normal, rim]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const s = scale(t);
    ref.current?.scale.set(s, s * sy, s);
    // the rim is thin: it takes more strength to read as clearly as a flat fill
    setOpacity(mat, rim ? Math.min(1, alpha(t) * 2.4) : alpha(t));
  });
  return <mesh ref={ref} position={at} rotation={flat ? [-Math.PI / 2, 0, 0] : [0, 0, 0]} geometry={geo} material={mat} renderOrder={2} />;
}

/** Places mote `i` of `n` at time t: sets its position, rotation and scale (all relative to the layer). */
type Path = (i: number, n: number, t: number, k: number, p: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3) => void;

/** Many small pieces in one draw call. */
function Motes({
  c,
  at = [0, 0, 0],
  n,
  color,
  path,
  geo = G.mote,
  lit,
  normal,
  alpha = env,
  material,
}: {
  c: Clock;
  at?: Vec;
  n: number;
  color: string;
  path: Path;
  geo?: THREE.BufferGeometry;
  lit?: boolean;
  normal?: boolean;
  alpha?: (t: number) => number;
  material?: THREE.Material & { opacity: number };
}) {
  const N = count(n);
  const ref = useRef<THREE.InstancedMesh>(null);
  const tmp = useMemo(() => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), m: new THREE.Matrix4() }), []);
  const seeds = useMemo(() => Array.from({ length: N }, (_, i) => Math.abs(Math.sin(i * 12.9898 + N * 78.233) * 43758.5453) % 1), [N]);
  const mat = useMemo(
    () =>
      lit
        ? new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: color === '#ffca28' ? 0.8 : 0, transparent: true, side: THREE.DoubleSide })
        : new THREE.MeshBasicMaterial({ ...add(color), side: THREE.FrontSide, ...(normal ? { blending: THREE.NormalBlending } : {}) }),
    [color, lit, normal],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  const drawn = material ?? mat;
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    for (let i = 0; i < N; i++) {
      tmp.p.set(0, 0, 0);
      tmp.q.identity();
      tmp.s.set(1, 1, 1);
      path(i, N, t, seeds[i], tmp.p, tmp.q, tmp.s);
      if (tmp.s.x <= 0) tmp.s.setScalar(1e-4);
      m.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q, tmp.s));
    }
    m.instanceMatrix.needsUpdate = true;
    drawn.opacity = alpha(t);
  });
  return <instancedMesh ref={ref} args={[geo, drawn, N]} position={at} frustumCulled={false} renderOrder={2} />;
}

/** Flipbook sprites from an approved sheet, each starting at its own moment (fraction of the effect). */
interface Puff {
  t0: number;
  at: Vec;
  vel?: Vec;
  size: [number, number];
  life: number;
  additive: boolean;
  span?: [number, number];
  opacity?: number;
  gravity?: number;
  drag?: number;
  color?: string;
  fadeIn?: number;
  /** turn of the sprite (default: random); 0 keeps upright sheets (waves, fog banks) upright */
  spin?: number;
}
const SHEET_FRAMES: Record<string, number> = { 'fx-splash': 16, 'fx-lightning': 16, 'fx-shockwave': 16, 'fx-shatter': 16, 'fx-vortex': 16 };
function SheetPuffs({ c, sheet: id, puffs, frames }: { c: Clock; sheet: string; puffs: Puff[]; frames?: number }) {
  const sheet = useSheet(id, frames ?? SHEET_FRAMES[id] ?? 15);
  const sprites = useMemo(() => new Sprites(), []);
  useEffect(() => () => sprites.dispose(), [sprites]);
  const next = useRef(0);
  const list = useMemo(() => [...puffs].sort((a, b) => a.t0 - b.t0), [puffs]);
  useFrame(({ clock }, dt) => {
    const t = tOf(c, clock.elapsedTime);
    while (next.current < list.length && list[next.current].t0 <= t) {
      const p = list[next.current++];
      sprites.add(sheet, { ...p, at: new THREE.Vector3(...p.at), vel: p.vel ? new THREE.Vector3(...p.vel) : undefined });
    }
    sprites.update(Math.min(dt, 0.05) / FX_SLOW);
  });
  return <primitive object={sprites.group} />;
}
/** Painted flipbook layers play only with their art, without reduced motion, and not on low quality. */
const sheetOn = (id: string) => !reducedMotion && !fxQuality.low && fxQuality.sheets && !!fxUrl(id);
function Sheet(props: { c: Clock; sheet: string; puffs: Puff[]; frames?: number }) {
  if (!sheetOn(props.sheet)) return null;
  return (
    <Suspense fallback={null}>
      <SheetPuffs {...props} />
    </Suspense>
  );
}

/** Calls `fn` once when the effect reaches `at`. */
function At({ c, at, fn }: { c: Clock; at: number; fn: () => void }) {
  const fired = useRef(false);
  useT(c, (t) => {
    if (!fired.current && t >= at) {
      fired.current = true;
      fn();
    }
  });
  return null;
}

/** An impact at moment `at`: a flash of light at `pos` and, for heavy ones, a nudge of the camera. */
function Bang({ c, at, pos, color, peak = 6, secs = 0.35, nudge }: { c: Clock; at: number; pos: Vec; color: string; peak?: number; secs?: number; nudge?: number }) {
  return (
    <At
      c={c}
      at={at}
      fn={() => {
        flash(pos, color, peak, secs);
        if (nudge) shake(nudge, 0.25);
      }}
    />
  );
}

/** Anticipation: motes drawn in to `at` from all round before a burst, finishing at `until`. */
function Gather({ c, at, color, r = 0.45, until = 0.15, n = 12 }: { c: Clock; at: Vec; color: string; r?: number; until?: number; n?: number }) {
  return (
    <Motes
      c={c}
      at={at}
      n={n}
      color={color}
      alpha={(t) => (t < until ? Math.min(1, t / (until * 0.4)) : 0)}
      path={(i, N, t, k, p, _q, s) => {
        const u = Math.min(1, t / until);
        const a = (i / N) * Math.PI * 2 + u * 2;
        const d = r * (1 - u * u) * (0.7 + 0.6 * k);
        p.set(Math.cos(a) * d, Math.sin(i * 1.7) * d * 0.6, Math.sin(a) * d);
        s.setScalar(u < 1 ? 0.6 + u : 0);
      }}
    />
  );
}

/** A spectral chain of links hanging between two points, drawn out from `a` to `b`, then fading. */
function Chain({ c, a, b, color }: { c: Clock; a: Vec; b: Vec; color: string }) {
  const A = useMemo(() => new THREE.Vector3(...a), [a]);
  const B = useMemo(() => new THREE.Vector3(...b), [b]);
  const n = Math.max(6, Math.round(A.distanceTo(B) / 0.085));
  const dir = useMemo(() => B.clone().sub(A), [A, B]);
  const tan = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const roll = new THREE.Quaternion();
  const point = (u: number, t: number, out: THREE.Vector3) =>
    out
      .copy(A)
      .addScaledVector(dir, u)
      .add(new THREE.Vector3(0, -Math.sin(Math.PI * u) * 0.25 + Math.sin(u * 9 + t * 8) * 0.03, 0));
  const path: Path = (i, N, t, _k, p, q, s) => {
    const u = i / (N - 1);
    const grown = ease(Math.min(1, t / 0.35));
    point(u, t, p);
    point(Math.min(1, u + 0.01), t, tan)
      .sub(p)
      .normalize();
    q.setFromUnitVectors(up, tan);
    if (i % 2) q.multiply(roll.setFromAxisAngle(up, Math.PI / 2));
    s.setScalar(u <= grown ? 1 : 0);
  };
  return <FxMotes art="fx-link" turn={ALONG_Y} fallback={G.link} c={c} n={n} color={color} path={path} alpha={(t) => 0.55 * env(t, 0.05, 0.3)} />;
}

/** A square frame on the floor (a sector), turning a quarter and settling. */
function Outline({ c, at, half, color }: { c: Clock; at: Vec; half: number; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial(add(color)), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    m.scale.setScalar(half * Math.SQRT2);
    m.rotation.z = (Math.PI / 2) * ease(THREE.MathUtils.clamp((t - 0.2) / 0.6, 0, 1));
    mat.opacity = 0.9 * env(t, 0.1, 0.25);
  });
  return (
    <group position={at}>
      <mesh ref={ref} geometry={G.square} material={mat} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------- mote paths

const V = (x: number, y: number, z: number): Vec => [x, y, z];
const offset = (a: Vec, x: number, y: number, z: number): Vec => [a[0] + x, a[1] + y, a[2] + z];
const Y = new THREE.Vector3(0, 1, 0);
const AX = new THREE.Vector3();

/** Rising from a ring of radius r. */
const rise =
  (r: number, h: number, swirl = 1): Path =>
  (i, n, t, k, p, _q, s) => {
    const a = (i / n) * Math.PI * 2 + t * swirl * 3;
    const u = (t + k) % 1;
    p.set(Math.cos(a) * r * (1 - u * 0.4), u * h, Math.sin(a) * r * (1 - u * 0.4));
    s.setScalar(Math.sin(Math.PI * u));
  };
/** Bursting outward (shards, coins, sparks) with gravity; spun. */
const burst =
  (speed: number, gravity: number, start = 0, spin = 8): Path =>
  (i, n, t, k, p, q, s) => {
    const u = Math.max(0, (t - start) / (1 - start));
    const a = (i / n) * Math.PI * 2 + k * 1.3;
    const up = 0.3 + k * 0.9;
    const d = speed * (0.7 + k * 0.6) * u;
    p.set(Math.cos(a) * d, up * d - gravity * u * u, Math.sin(a) * d);
    q.setFromAxisAngle(AX.set(Math.cos(a * 3), 1, Math.sin(a * 2)).normalize(), u * spin + k * 6);
    s.setScalar(u > 0 ? 1 - u * 0.5 : 0);
  };
/** Spiralling from a radius in to the centre (or back out with `out`). */
const spiral =
  (r: number, h: number, out = false): Path =>
  (i, n, t, k, p, _q, s) => {
    const u = THREE.MathUtils.clamp((t - k * 0.3) / 0.7, 0, 1);
    const w = out ? u : 1 - u;
    const a = (i / n) * Math.PI * 2 + u * 5;
    p.set(Math.cos(a) * r * w, (out ? u : 1 - u) * h, Math.sin(a) * r * w);
    s.setScalar(u > 0 && u < 1 ? (out ? 1 - u : 0.5 + u) : 0);
  };
/** From a to b (relative), along an arc that waves; `spiral` coils around the path. */
const flow =
  (a: Vec, b: Vec, lift: number, coil = 0, stagger = 0.4): Path =>
  (i, n, t, k, p, _q, s) => {
    const u = THREE.MathUtils.clamp((t - (i / n) * stagger) / (1 - stagger), 0, 1);
    const ang = u * 12 + i;
    p.set(lerp(a[0], b[0], u) + Math.cos(ang) * coil * Math.sin(Math.PI * u), lerp(a[1], b[1], u) + Math.sin(Math.PI * u) * lift + Math.sin(ang) * coil * Math.sin(Math.PI * u), lerp(a[2], b[2], u));
    s.setScalar(u > 0 && u < 1 ? 1 : 0);
    void k;
  };
/** Falling and swaying (feathers, drips). */
const fall =
  (r: number, h: number, sway: number): Path =>
  (i, n, t, k, p, q, s) => {
    const u = THREE.MathUtils.clamp((t - k * 0.35) / 0.65, 0, 1);
    const a = (i / n) * Math.PI * 2;
    p.set(Math.cos(a) * r * (0.4 + k) + Math.sin(u * 9 + i) * sway, h * (1 - u), Math.sin(a) * r * (0.4 + k));
    q.setFromAxisAngle(AX.set(0, 0, 1), Math.sin(u * 9 + i) * 0.8).premultiply(new THREE.Quaternion().setFromAxisAngle(Y, a));
    s.setScalar(u > 0 && u < 1 ? 1 : 0);
  };
/** Speed lines whirling around (wind) or streaming past (a dash). */
const streaks =
  (r: number, h: number, whirl: boolean): Path =>
  (i, n, t, k, p, q, s) => {
    const u = (t * (1.5 + k) + k) % 1;
    if (whirl) {
      const a = (i / n) * Math.PI * 2 + t * 9;
      p.set(Math.cos(a) * r, 0.05 + u * h, Math.sin(a) * r);
      q.setFromAxisAngle(Y, -a);
    } else {
      p.set(lerp(r, -r, u), 0.1 + k * h, ((i % 5) - 2) * 0.09);
      q.setFromAxisAngle(Y, Math.PI / 2);
    }
    s.set(1, 1, Math.sin(Math.PI * u) * 1.2);
  };

// ---------------------------------------------------------------------------------------- the effects

/** One effect's layers. `at` is the anchor (a wizard's middle, a square, an edge's foot); `to` a second one. */
function layers(f: SpellFx, c: Clock): ReactNode {
  const { at, color } = f;
  const to = f.to ?? at;
  const floor = V(at[0], 0.04, at[2]);
  const hand = offset(at, 0, 0.12, 0);
  const rel = (v: Vec): Vec => [v[0] - at[0], v[1] - at[1], v[2] - at[2]];
  const yaw = f.yaw ?? 0;
  const along = (u: number): Vec => [at[0] + Math.cos(yaw) * u, at[1], at[2] - Math.sin(yaw) * u];
  switch (f.effect) {
    // ------------------------------------------------------------------ txh.6 casting and countering
    case 'cast':
      return (
        <>
          <Runes c={c} at={floor} r={0.42} color={color} spin={0.5} grow={[0.4, 1]} />
          <Glow c={c} at={hand} color={color} size={0.38} curve={(t) => env(t, 0.15, 0.45) * (0.8 + 0.2 * Math.sin(t * 30)) + 0.8 * Math.exp(-(((t - 0.6) / 0.06) ** 2))} />
          <Motes c={c} at={floor} n={10} color={color} path={rise(0.36, 0.7)} />
          <Bang c={c} at={0.6} pos={hand} color={color} peak={3} secs={0.3} />
        </>
      );
    case 'mark':
      return (
        <>
          <Runes c={c} at={floor} r={0.32} color={color} spin={-0.8} grow={[1.3, 0.85]} cell={RUNE.mark} />
          <Bang c={c} at={0.25} pos={floor} color={color} peak={2.5} />
          <Glow c={c} at={offset(floor, 0, 0.2, 0)} color={color} size={0.3} />
        </>
      );
    case 'shield':
      return (
        <>
          <Shield
            c={c}
            at={floor}
            geo={G.dome}
            color={color}
            rep={HEX_DOME}
            scale={(t) => 0.36 + 0.12 * ease(Math.min(1, t * 3))}
            alpha={(t) => 0.55 * (t < 0.12 ? t / 0.12 : Math.exp(-(t - 0.12) * 4))}
          />
          <Runes c={c} at={floor} r={0.48} color={color} spin={0.3} k={0.7} cell={RUNE.ward} />
          <FloorRing c={c} at={offset(floor, 0, 0.01, 0)} color={color} scale={(t) => 0.3 + ease(t) * 0.5} />
          <Bang c={c} at={0.08} pos={at} color={color} peak={5} />
          <Motes c={c} at={floor} n={10} color={color} path={(i, n, t, k, p, _q, s) => (rise(0.47, 0.5, 0)(i, n, t, k, p, _q, s), s.multiplyScalar(0.7))} />
        </>
      );
    case 'full-shield':
      return (
        <>
          <Shield c={c} at={offset(at, 0, -0.05, 0)} geo={G.shell} color={color} rep={HEX_BUBBLE} scale={(t) => 0.52 * ease(Math.min(1, t * 2.5))} alpha={(t) => 0.3 * env(t, 0.2, 0.4)} />
          <Shell c={c} at={offset(at, 0, -0.05, 0)} color="#ffffff" scale={(t) => 0.55 * ease(Math.min(1, t * 2.5))} alpha={(t) => 0.2 * Math.max(0, 1 - Math.abs(t - 0.4) * 5)} />
          <Bang c={c} at={0.38} pos={at} color={color} peak={6} />
          <Motes
            c={c}
            at={at}
            n={12}
            color={color}
            path={(i, n, t, k, p, _q, s) => (
              p.setFromSphericalCoords(0.52, Math.acos(1 - 2 * ((i + 0.5) / n)), (i * 2.4 + t * 3) % (Math.PI * 2)),
              s.setScalar(env(t) * (0.6 + 0.4 * Math.sin(t * 20 + k * 9)))
            )}
          />
        </>
      );
    case 'ward':
      return (
        <>
          <Runes c={c} at={floor} r={0.6} color={color} spin={1.4} cell={RUNE.ward} />
          <Bang c={c} at={0.2} pos={floor} color={color} peak={4} />
          <Runes c={c} at={offset(floor, 0, 0.02, 0)} r={0.34} color={color} spin={-2} k={0.8} cell={RUNE.ward} />
          <Motes
            c={c}
            at={floor}
            n={12}
            color={color}
            path={(i, n, t, k, p, _q, s) => (p.set(Math.cos((i / n) * Math.PI * 2) * 0.58, ease(t) * (0.3 + k * 0.5), Math.sin((i / n) * Math.PI * 2) * 0.58), s.setScalar(1 - t))}
          />
        </>
      );
    case 'negate':
    case 'anti-anti':
      return (
        <>
          <Gather c={c} at={hand} color={color} />
          <Glow
            c={c}
            at={hand}
            color={color}
            size={0.6}
            curve={(t) => (t < 0.15 ? t / 0.3 : Math.max(0, 1 - (t - 0.15) * 4)) + (f.effect === 'anti-anti' ? Math.max(0, 1 - Math.abs(t - 0.45) * 6) : 0)}
          />
          <Shards c={c} at={hand} n={14} color={color} path={burst(0.85, 0.5, 0.15)} />
          {f.effect === 'anti-anti' && <Shards c={c} at={hand} n={14} color="#ffffff" path={burst(0.95, 0.6, 0.45)} />}
          <Sheet
            c={c}
            sheet="fx-shatter"
            puffs={[
              { t0: 0.15, at: hand, size: [0.45, 1.05], life: 0.5, additive: true, color },
              ...(f.effect === 'anti-anti' ? [{ t0: 0.45, at: hand, size: [0.5, 1.2] as [number, number], life: 0.5, additive: true, color: '#ffffff' }] : []),
            ]}
          />
          <Bang c={c} at={0.15} pos={hand} color={color} peak={9} nudge={0.03} />
          {f.effect === 'anti-anti' && <Bang c={c} at={0.45} pos={hand} color="#ffffff" peak={10} nudge={0.035} />}
        </>
      );
    case 'absorb':
      if (f.to && lifeAbsorbReady())
        return (
          <Suspense fallback={null}>
            <Absorb at={at} to={to} color={color} secs={SPELL_SECS.absorb} />
          </Suspense>
        );
      return (
        <>
          <Motes c={c} at={at} n={16} color={color} path={flow(rel(to), [0, 0.12, 0], 0.4, 0.12)} />
          <Glow c={c} at={hand} color={color} size={0.42} curve={(t) => Math.min(1, t * 1.6) * env(t, 0.01, 0.2)} />
        </>
      );
    case 'backlash':
      if (f.to && lifeAbsorbReady())
        return (
          <Suspense fallback={null}>
            <Backlash at={at} to={to} color={color} secs={SPELL_SECS.backlash} />
          </Suspense>
        );
      return (
        <>
          <Shell c={c} at={floor} geo={G.dome} color={color} scale={() => 0.45} alpha={(t) => 0.5 * Math.max(0, 1 - t * 3)} />
          <Motes c={c} at={at} n={12} color={color} path={flow([0, 0.1, 0], rel(to), 0.2, 0.04, 0.25)} />
          <Glow c={c} at={to} color={color} size={0.5} curve={(t) => Math.max(0, 1 - Math.abs(t - 0.85) * 6)} />
          <Bang c={c} at={0.08} pos={at} color={color} peak={4} />
          <Bang c={c} at={0.85} pos={to} color={color} peak={9} nudge={0.04} />
        </>
      );
    case 'dispel':
      return (
        <>
          <Runes c={c} at={offset(floor, 0, 0.3, 0)} r={0.4} color={color} spin={1} grow={[1, 1.6]} fade={(t) => Math.max(0, 1 - t * 1.6)} cell={RUNE.dispel} />
          <Motes c={c} at={floor} n={20} color={color} path={spiral(0.45, 1.1, true)} />
          <Bang c={c} at={0.05} pos={offset(floor, 0, 0.3, 0)} color={color} peak={6} />
        </>
      );
    case 'shatter':
      return (
        <>
          <Gather c={c} at={at} color={color} />
          <Glow c={c} at={at} color={color} size={0.5} curve={(t) => (t < 0.15 ? t / 0.3 : Math.max(0, 1 - (t - 0.15) * 4))} />
          <Shards c={c} at={at} n={16} color={color} path={burst(0.8, 0.9, 0.15)} />
          <Sheet c={c} sheet="fx-shatter" puffs={[{ t0: 0.15, at, size: [0.4, 1.1], life: 0.5, additive: true, color }]} />
          <Bang c={c} at={0.15} pos={at} color={color} peak={9} nudge={0.035} />
        </>
      );
    case 'fools-gold':
      return (
        <>
          <FxMotes art="fx-coin" fallback={G.coin} c={c} at={at} n={14} color={color} lit path={burst(0.6, 1.3, 0, 14)} alpha={() => 1} />
          <Glow c={c} at={at} color={color} size={0.45} curve={(t) => Math.max(0, 1 - t * 3)} />
          <Bang c={c} at={0} pos={at} color={color} peak={6} />
        </>
      );
    case 'featherweight':
      return <FxMotes art="fx-feather" turn={ALONG_Y} fallback={G.feather} c={c} at={floor} n={10} color={color} lit path={fall(0.35, 1.2, 0.12)} alpha={(t) => env(t, 0.05, 0.2)} />;
    case 'boost':
    case 'add':
      return (
        <>
          <Motes c={c} at={hand} n={f.effect === 'add' ? 14 : 9} color={color} path={(i, n, t, k, p, _q, s) => (spiral(0.5, 0.3)(i, n, t, k, p, _q, s), (p.y -= 0.15))} />
          <Glow c={c} at={hand} color={color} size={0.4} curve={(t) => Math.max(0, 1 - Math.abs(t - 0.75) * 4)} />
          <Bang c={c} at={0.75} pos={hand} color={color} peak={4} />
          <Sheet c={c} sheet="fx-shockwave" puffs={[{ t0: 0.72, at: hand, size: [0.1, 0.6], life: 0.35, additive: true, color }]} />
          {f.effect === 'add' && <Runes c={c} at={floor} r={0.3} color={color} spin={1.5} k={0.6} />}
        </>
      );
    case 'meditate':
      return (
        <>
          <Runes c={c} at={floor} r={0.5} color={color} spin={0.15} fade={(t) => env(t, 0.3, 0.4) * (0.6 + 0.4 * Math.sin(t * 9))} cell={RUNE.meditate} />
          <Shell c={c} at={floor} geo={G.dome} color={color} scale={(t) => 0.4 + 0.05 * Math.sin(t * 9)} alpha={(t) => 0.18 * env(t, 0.3, 0.4)} sy={1.6} />
          <Motes c={c} at={floor} n={8} color={color} path={rise(0.3, 0.9, 0.2)} />
        </>
      );

    // ------------------------------------------------------------------ txh.3 area spells
    case 'psychic-storm':
      return (
        <>
          {fxUrl('fx-vortex') ? (
            <FloorFlip c={c} at={offset(floor, 0, 0.02, 0)} sheet="fx-vortex" r={2.5} color={color} spin={-0.5} grow={[0.2, 1]} k={0.9} />
          ) : (
            <Runes c={c} at={floor} r={2.4} color={color} spin={0.8} grow={[0.3, 1]} k={0.5} />
          )}
          <Motes
            c={c}
            at={floor}
            n={36}
            color={color}
            path={(i, n, t, k, p, _q, s) => {
              const a = (i / n) * Math.PI * 2 + t * (6 + k * 4);
              const r = 0.3 + ease(t) * 2.2 * (0.3 + k * 0.7);
              p.set(Math.cos(a) * r, 0.15 + k * 0.6 + Math.sin(t * 10 + i) * 0.08, Math.sin(a) * r);
              s.setScalar(1.3);
            }}
          />
          <Sheet
            c={c}
            sheet="fx-lightning"
            puffs={Array.from({ length: 7 }, (_, i) => ({
              t0: 0.15 + i * 0.1,
              at: offset(floor, Math.cos(i * 2.3) * (0.6 + (i % 3) * 0.6), 0.3, Math.sin(i * 2.3) * (0.6 + (i % 3) * 0.6)),
              size: [0.5, 0.6] as [number, number],
              life: 0.18,
              additive: true,
              color,
            }))}
          />
          <At c={c} at={0.2} fn={() => shake(0.05, 0.6)} />
          {[0.15, 0.35, 0.55, 0.75].map((t0, i) => (
            <Bang key={t0} c={c} at={t0} pos={offset(floor, Math.cos(i * 2.3) * 0.9, 0.4, Math.sin(i * 2.3) * 0.9)} color={color} peak={7} secs={0.18} />
          ))}
        </>
      );
    case 'globe-of-pain':
      return (
        <>
          <Gather c={c} at={at} color={color} r={0.7} n={16} />
          <Glow c={c} at={at} color={color} size={0.6} curve={(t) => (t < 0.15 ? t / 0.2 : Math.max(0, 1 - (t - 0.15) * 3))} />
          <Shell c={c} at={floor} color={color} scale={(t) => (t < 0.15 ? 0.01 : 0.2 + ease((t - 0.15) / 0.85) * 1.4)} alpha={(t) => (t < 0.15 ? 0 : 0.4 * (1 - t))} />
          <Shell c={c} at={floor} color="#ffffff" scale={(t) => (t < 0.2 ? 0.01 : 0.2 + ease((t - 0.2) / 0.8) * 1.4)} alpha={(t) => (t < 0.2 ? 0 : 0.18 * (1 - t))} />
          <Shards c={c} at={offset(at, 0, -0.1, 0)} n={18} color={color} path={burst(1.4, 0.2, 0.15)} />
          <FloorRing c={c} at={offset(floor, 0, 0.01, 0)} color={color} scale={(t) => (t < 0.15 ? 0.01 : 0.3 + ease((t - 0.15) / 0.85) * 1.6)} />
          <Bang c={c} at={0.15} pos={at} color={color} peak={14} secs={0.45} nudge={0.07} />
        </>
      );
    case 'gravity':
      return (
        <>
          {fxUrl('fx-gravity') ? (
            <FloorFlip c={c} at={offset(floor, 0, 0.015, 0)} sheet="fx-gravity" r={2.3} color="#ffffff" normal fps={14} spin={0.2} grow={[1.5, 1]} fade={(t) => env(t, 0.15, 0.3)} />
          ) : (
            <GravityLens c={c} at={floor} color="#1d1030" />
          )}
          <Runes c={c} at={offset(floor, 0, 0.01, 0)} r={1.8} color={color} spin={-0.3} grow={[1.4, 0.9]} k={0.55} cell={RUNE.gravity} />
          <FloorRing c={c} at={offset(floor, 0, 0.01, 0)} color={color} scale={(t) => (t < 0.55 ? 0.01 : 0.3 + (t - 0.55) * 5)} />
          <Motes
            c={c}
            at={floor}
            n={24}
            color="#b39ddb"
            path={(i, n, t, k, p, _q, s) => (p.set(Math.cos(i * 2.4) * (0.3 + k * 1.6), 1.6 * (1 - ((t * 2 + k) % 1)) ** 2, Math.sin(i * 2.4) * (0.3 + k * 1.6)), s.set(0.6, 3, 0.6))}
          />
          <At c={c} at={0.55} fn={() => shake(0.08, 0.4)} />
          <Bang c={c} at={0.55} pos={floor} color={color} peak={8} secs={0.4} />
        </>
      );
    case 'sector-slide': {
      // the two sectors' outlines glide across each other and trade places, dust grinding up along their way
      const half = f.size ?? 2.5;
      return (
        <>
          <SlideFrame c={c} from={floor} to={V(to[0], 0.04, to[2])} half={half} color={GRIMOIRE_GOLD} lift={0.02} />
          <SlideFrame c={c} from={V(to[0], 0.04, to[2])} to={floor} half={half} color={GRIMOIRE_OLIVE} lift={0.05} />
          <Motes
            c={c}
            at={floor}
            n={16}
            color={color}
            normal
            path={(i, n, t, k, p, _q, s) => {
              const u = smooth(0.15, 0.75, t);
              const side = i % 2 ? 1 : 0;
              const x = lerp(side ? rel(to)[0] : 0, side ? 0 : rel(to)[0], u);
              const z = lerp(side ? rel(to)[2] : 0, side ? 0 : rel(to)[2], u);
              p.set(x + (k * 2 - 1) * half, 0.05 + Math.abs(Math.sin(t * 20 + i)) * 0.1, z + ((i % 4) - 1.5) * half * 0.5);
              s.setScalar(1.3 * env(t));
            }}
          />
          <At c={c} at={0.15} fn={() => shake(0.05, 1)} />
        </>
      );
    }
    case 'lair-swirl':
      // two wizards are wound up in runes and swapped between two whirling streams
      return (
        <>
          <Runes c={c} at={floor} r={0.5} color={GRIMOIRE_GOLD} spin={3} grow={[0.3, 1.2]} cell={RUNE.mark} fade={(t) => env(t, 0.1, 0.3)} />
          <Runes c={c} at={V(to[0], 0.04, to[2])} r={0.5} color={GRIMOIRE_OLIVE} spin={-3} grow={[0.3, 1.2]} cell={RUNE.mark} fade={(t) => env(t, 0.1, 0.3)} />
          <Motes c={c} at={at} n={16} color={GRIMOIRE_GOLD} path={flow([0, 0, 0], rel(to), 0.25, 0.2, 0.45)} />
          <Motes c={c} at={to} n={16} color={GRIMOIRE_OLIVE} path={flow([0, 0, 0], [at[0] - to[0], at[1] - to[1], at[2] - to[2]], 0.25, -0.2, 0.45)} normal />
          <Glow c={c} at={at} color={GRIMOIRE_GOLD} size={0.6} curve={(t) => Math.max(0, 1 - Math.abs(t - 0.7) * 5)} />
          <Glow c={c} at={to} color={GRIMOIRE_GOLD} size={0.6} curve={(t) => Math.max(0, 1 - Math.abs(t - 0.7) * 5)} />
          <Bang c={c} at={0.7} pos={at} color={GRIMOIRE_GOLD} peak={6} />
          <Bang c={c} at={0.7} pos={to} color={GRIMOIRE_GOLD} peak={6} />
        </>
      );
    case 'seam-close':
    case 'seam-open': {
      // a band of runes runs along the board's edge and is drawn in (closing) or flows out (opening) at the portal
      const closing = f.effect === 'seam-close';
      return (
        <>
          <Motes
            c={c}
            at={offset(at, 0, 0.3, 0)}
            n={24}
            color={color}
            path={(i, n, t, k, p, q, s) => {
              const side = i % 2 ? 1 : -1;
              const u = THREE.MathUtils.clamp((t - k * 0.2) / 0.6, 0, 1);
              const d = side * 2.6 * (closing ? 1 - u : u);
              p.set(Math.cos(yaw) * d, Math.sin(i * 3.1) * 0.12, -Math.sin(yaw) * d);
              s.setScalar(u > 0 && u < 1 ? 1.3 : 0);
              q.identity();
            }}
          />
          <Beam
            c={c}
            a={along(-2.6)}
            b={along(2.6)}
            color={GRIMOIRE_OLIVE}
            reach={(t) => (closing ? ease(Math.min(1, t * 2)) : 1)}
            width={(t) => 0.02 * env(t, 0.1, 0.4)}
            alpha={(t) => 0.8 * env(t, 0.1, 0.35)}
            flicker
          />
          <Runes
            c={c}
            at={offset(at, 0, 0.3, 0)}
            r={0.4}
            color={GRIMOIRE_GOLD}
            upright
            yaw={yaw}
            spin={closing ? -2 : 2}
            grow={closing ? [1.4, 0.5] : [0.4, 1.4]}
            cell={RUNE.seal}
            fade={(t) => env(t, 0.1, 0.4)}
          />
          <Bang c={c} at={closing ? 0.6 : 0.1} pos={offset(at, 0, 0.3, 0)} color={closing ? GRIMOIRE_OLIVE : GRIMOIRE_GOLD} peak={closing ? 9 : 6} />
          {closing && <At c={c} at={0.6} fn={() => shake(0.05, 1)} />}
        </>
      );
    }
    case 'wave-ring':
      // a ring of water rolls out two squares from the caster, its crest shedding foam
      return (
        <>
          {[0, 0.15, 0.3].map((d) => (
            <FloorRing key={d} c={c} at={offset(floor, 0, 0.02 + d * 0.1, 0)} color={d ? GRIMOIRE_GOLD : color} scale={(t) => 0.2 + ease(Math.max(0, (t - d) / (1 - d))) * 2.2} />
          ))}
          <Shell c={c} at={offset(floor, 0, 0.02, 0)} geo={G.disc} color={color} normal scale={(t) => 0.2 + ease(t) * 2.2} alpha={(t) => 0.28 * env(t, 0.05, 0.5)} />
          <Motes
            c={c}
            at={floor}
            n={28}
            color="#e9f7f2"
            path={(i, n, t, k, p, _q, s) => {
              const a = (i / n) * Math.PI * 2;
              const r = 0.2 + ease(t) * 2.2;
              p.set(Math.cos(a) * r, 0.05 + Math.abs(Math.sin(t * 9 + i)) * 0.15, Math.sin(a) * r);
              s.setScalar(1.2 * env(t, 0.1, 0.4));
              void k;
            }}
          />
          <Bang c={c} at={0.05} pos={floor} color={color} peak={6} />
        </>
      );
    case 'shadow-veil':
      // a dark curtain unfurls up from the line and drifts, ash-like wisps rising
      return (
        <>
          <Veil c={c} at={offset(floor, 0, 0.4, 0)} yaw={yaw} />
          <Motes
            c={c}
            at={floor}
            n={14}
            color={GRIMOIRE_OLIVE}
            normal
            path={(i, n, t, k, p, _q, s) => {
              const u = (t + k) % 1;
              const x = (k * 2 - 1) * 0.5;
              p.set(Math.cos(yaw) * x, u * 0.8, -Math.sin(yaw) * x);
              s.setScalar(2 * Math.sin(Math.PI * u));
            }}
          />
        </>
      );
    case 'hasp-decal':
      return (
        <>
          <Hasp c={c} at={offset(floor, 0, 0.3, 0)} yaw={yaw} />
          <Motes c={c} at={offset(floor, 0, 0.3, 0)} n={10} color={color} path={burst(0.35, 0.3, 0.3)} />
          <Runes c={c} at={offset(floor, 0, 0.3, 0)} r={0.22} color={color} upright yaw={yaw} spin={-1} grow={[0.6, 1.4]} cell={RUNE.seal} fade={(t) => env(t, 0.1, 0.5)} />
        </>
      );
    case 'spectral-chain':
      // a ghostly chain lashes out, and the target is dragged along it toward the caster
      return (
        <>
          <Chain c={c} a={at} b={to} color={color} />
          <Glow c={c} at={hand} color={color} size={0.35} curve={(t) => Math.max(0, 1 - t * 4)} />
          <Bang c={c} at={0.3} pos={to} color={color} peak={7} nudge={0.03} />
          <Motes c={c} at={to} n={8} color={GRIMOIRE_OLIVE} normal geo={G.streak} path={flow([0, 0, 0], [at[0] - to[0], 0, at[2] - to[2]], 0.05, 0, 0.3)} />
        </>
      );
    case 'mirror-flash':
      return (
        <>
          <Mirror c={c} at={at} to={to} />
          <Bang c={c} at={0.2} pos={at} color={color} peak={9} />
          <Motes c={c} at={at} n={10} color={color} path={flow([0, 0.1, 0], rel(to), 0.1, 0.03, 0.3)} />
          <Bang c={c} at={0.8} pos={to} color={GRIMOIRE_GOLD} peak={7} nudge={0.04} />
        </>
      );
    case 'face-flash':
      return (
        <>
          <Face c={c} at={offset(at, 0, 0.35, 0)} />
          <Glow c={c} at={offset(at, 0, 0.2, 0)} color={GRIMOIRE_OLIVE} size={0.9} curve={(t) => Math.max(0, 1 - t * 2.5)} />
          <Bang c={c} at={0.1} pos={offset(at, 0, 0.2, 0)} color={GRIMOIRE_GOLD} peak={6} />
        </>
      );
    case 'speed-trail':
      return (
        <>
          <Beam
            c={c}
            a={offset(at, 0, 0.12, 0)}
            b={offset(at, -1.6, 0.12, 0)}
            color={color}
            reach={(t) => ease(Math.min(1, t * 2.5))}
            width={(t) => 0.14 * env(t, 0.1, 0.5)}
            alpha={(t) => 0.5 * env(t, 0.1, 0.5)}
          />
          <Motes c={c} at={floor} n={14} color={GRIMOIRE_GOLD} geo={G.streak} path={streaks(0.6, 0.5, false)} alpha={(t) => 0.8 * env(t)} />
          <Motes
            c={c}
            at={floor}
            n={6}
            color={GRIMOIRE_OLIVE}
            normal
            path={(i, n, t, k, p, _q, s) => {
              const u = THREE.MathUtils.clamp((t - k * 0.2) / 0.8, 0, 1);
              p.set(-u * 1.4, 0.1 + k * 0.3, (k - 0.5) * 0.3);
              s.setScalar(2 * (1 - u) * (u > 0 ? 1 : 0));
            }}
          />
          <Glow c={c} at={hand} color={color} size={0.5} curve={(t) => Math.max(0, 1 - t * 3)} />
        </>
      );
    case 'foe-tint':
      // a red cast settles on the foe and pulses before they are snatched away
      return (
        <>
          <Shell c={c} at={at} color={color} scale={(t) => 0.3 + 0.05 * Math.sin(t * 20)} alpha={(t) => 0.6 * env(t, 0.15, 0.4)} />
          <Glow c={c} at={at} color={color} size={0.9} curve={(t) => 0.8 * env(t, 0.15, 0.4)} />
          <Runes c={c} at={V(at[0], 0.04, at[2])} r={0.45} color={color} spin={2} grow={[0.5, 1]} cell={RUNE.mark} fade={(t) => env(t, 0.1, 0.4)} />
          <Motes c={c} at={floor} n={14} color={color} path={spiral(0.5, 0.8)} />
        </>
      );
    case 'rotate-sector':
      return (
        <>
          <Outline c={c} at={floor} half={f.size ?? 2.5} color={color} />
          {/* dust shaken up along the sector's edges as it grinds round */}
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={Array.from({ length: 8 }, (_, i) => {
              const h = f.size ?? 2.5;
              const side = i % 4;
              const u = ((i * 0.37) % 1) * 2 - 1;
              return {
                t0: 0.15 + (i >> 2) * 0.2,
                at: offset(floor, side < 2 ? u * h : side === 2 ? -h : h, 0.1, side < 2 ? (side === 0 ? -h : h) : u * h),
                vel: V(0, 0.2, 0),
                drag: 1,
                size: [0.4, 1] as [number, number],
                life: 1,
                additive: false,
                color: '#bfa98a',
                opacity: 0.7,
                fadeIn: 0.1,
              };
            })}
          />
          <Motes
            c={c}
            at={floor}
            n={24}
            color="#bfa98a"
            normal
            path={(i, n, t, k, p, _q, s) => {
              const h = f.size ?? 2.5;
              const side = i % 4;
              const u = (k * 2 - 1) * h;
              p.set(side < 2 ? u : side === 2 ? -h : h, 0.05 + Math.abs(Math.sin(t * 30 + i)) * 0.12, side < 2 ? (side === 0 ? -h : h) : u);
              s.setScalar(1.6 * env(t));
            }}
          />
          <At c={c} at={0.2} fn={() => shake(0.06, 1)} />
        </>
      );
    case 'stone-spikes':
      return (
        <>
          <Motes
            c={c}
            at={floor}
            n={10}
            color="#a1887f"
            normal
            alpha={(t) => 0.6 * env(t, 0.05, 0.5)}
            path={(i, n, t, k, p, _q, s) => {
              // dust trembles up from the ground first, then is thrown out as the spikes burst through
              const a = (i / n) * Math.PI * 2 + k;
              const out = t < 0.15 ? 0.25 : 0.25 + ease((t - 0.15) / 0.85) * 0.35;
              p.set(Math.cos(a) * out + Math.sin(t * 90 + i) * 0.01, 0.03 + (t < 0.15 ? Math.abs(Math.sin(t * 80 + i)) * 0.03 : ease((t - 0.15) / 0.85) * 0.25 * k), Math.sin(a) * out);
              s.setScalar(1.6 + k * 1.4);
            }}
          />
          <Bang c={c} at={0.15} pos={floor} color="#ffcc80" peak={5} nudge={0.05} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0.15, 0.18, 0.21].map((t0, i) => ({
              t0,
              at: offset(floor, Math.cos(i * 2.1) * 0.25, 0.08, Math.sin(i * 2.1) * 0.25),
              vel: V(Math.cos(i * 2.1) * 0.4, 0.2, Math.sin(i * 2.1) * 0.4),
              drag: 1.5,
              size: [0.25, 0.7] as [number, number],
              life: 0.9,
              additive: false,
              color: '#a1887f',
              opacity: 0.75,
              fadeIn: 0.05,
            }))}
          />
          <Rocks c={c} at={offset(floor, 0, 0.1, 0)} n={8} color="#8d8173" path={burst(0.6, 0.9, 0.15)} />
          <FloorRing c={c} at={offset(floor, 0, 0.01, 0)} color="#d7ccc8" scale={(t) => (t < 0.15 ? 0.01 : 0.3 + ease((t - 0.15) / 0.85) * 0.7)} />
          <Motes
            c={c}
            at={floor}
            n={8}
            color={color}
            geo={G.spike}
            lit
            alpha={() => 1}
            path={(i, n, t0, _k, p, q, s) => {
              const a = (i / n) * Math.PI * 2;
              const t = Math.max(0, (t0 - 0.15) / 0.85);
              const up = t0 < 0.15 ? 0 : t < 0.2 ? ease(t / 0.2) * 1.2 : t < 0.3 ? 1.2 - (t - 0.2) * 2 : t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1;
              p.set(Math.cos(a) * 0.36, (up - 1) * 0.21 + 0.17, Math.sin(a) * 0.36);
              q.setFromAxisAngle(AX.set(-Math.sin(a), 0, Math.cos(a)), -0.35);
              s.setScalar(Math.max(0, up));
            }}
          />
        </>
      );
    case 'disease':
      return (
        <>
          <DiseaseAura at={at} k={1.8} />
          <Motes c={c} at={floor} n={16} color={color} path={rise(0.3, 0.9, 0.4)} alpha={(t) => 0.8 * env(t)} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0, 0.2, 0.4].map((t0, i) => ({
              t0,
              at: offset(floor, Math.cos(i * 2) * 0.15, 0.15, Math.sin(i * 2) * 0.15),
              vel: V(0, 0.25, 0),
              size: [0.3, 0.6] as [number, number],
              life: 0.9,
              additive: false,
              color,
              opacity: 0.6,
              fadeIn: 0.15,
            }))}
          />
        </>
      );
    case 'slow-death':
      return (
        <>
          <SlowDeathAura at={at} k={1.6} />
          <Motes c={c} at={floor} n={14} color={color} normal path={(i, n, t, k, p, _q, s) => (rise(0.32, 1, -0.6)(i, n, t, k, p, _q, s), s.multiplyScalar(2.2))} alpha={(t) => 0.75 * env(t)} />
          <Runes c={c} at={floor} r={0.4} color="#7e57c2" spin={-0.3} k={0.6} cell={RUNE.decay} />
          <Bang c={c} at={0.1} pos={at} color="#7e57c2" peak={3} secs={0.8} />
        </>
      );
    case 'pain-link':
      return f.to ? (
        <>
          <Chain c={c} a={offset(at, 0, 0.05, 0)} b={offset(to, 0, 0.05, 0)} color={color} />
          <Bang c={c} at={0.35} pos={at} color={color} peak={4} />
          <Bang c={c} at={0.36} pos={to} color={color} peak={4} nudge={0.02} />
        </>
      ) : (
        <Runes c={c} at={floor} r={0.4} color={color} spin={-0.5} cell={RUNE.mark} />
      );
    case 'share-life':
      if (f.to && lifeAbsorbReady())
        return (
          <Suspense fallback={null}>
            <ShareLife at={at} to={to} secs={SPELL_SECS['share-life']} />
          </Suspense>
        );
      return (
        <>
          <Motes c={c} at={at} n={12} color="#69f0ae" path={flow(rel(to), [0, 0, 0], 0.35, 0.06)} />
          <Motes c={c} at={at} n={12} color="#ff8a80" path={flow([0, 0, 0], rel(to), 0.5, 0.06)} />
        </>
      );

    // ------------------------------------------------------------------ txh.5 clouds, weather, auras
    case 'dust-cloud':
      return (
        <>
          {!sheetOn('fx-smoke-puff') && (
            <Motes
              c={c}
              at={floor}
              n={16}
              color={color}
              normal
              path={(i, n, t, k, p, _q, s) => (p.set(Math.cos(i * 2.4) * ease(t) * 0.45, 0.06 + k * 0.4 * ease(t), Math.sin(i * 2.4) * ease(t) * 0.45), s.setScalar(1.5 + k * 1.5))}
              alpha={(t) => 0.35 * env(t, 0.1, 0.4)}
            />
          )}
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={Array.from({ length: 5 }, (_, i) => ({
              t0: i * 0.08,
              at: offset(floor, Math.cos(i * 1.3) * 0.1, 0.08, Math.sin(i * 1.3) * 0.1),
              vel: V(Math.cos(i * 1.3) * 0.5, 0.25, Math.sin(i * 1.3) * 0.5),
              drag: 2,
              size: [0.3, 0.8] as [number, number],
              life: 1.1,
              additive: false,
              color,
              opacity: 0.85,
              fadeIn: 0.1,
            }))}
          />
        </>
      );
    case 'fog':
      return (
        <>
          {!sheetOn('fx-smoke-puff') && !sheetOn('fx-fog') && (
            <Motes
              c={c}
              at={floor}
              n={20}
              color={color}
              normal
              path={(i, n, t, k, p, _q, s) => (p.set(Math.cos(i * 2.4) * (0.3 + ease(t) * 3 * k), 0.15 + k * 0.2, Math.sin(i * 2.4) * (0.3 + ease(t) * 3 * k)), s.setScalar(3 + k * 3))}
              alpha={(t) => 0.2 * env(t, 0.15, 0.4)}
            />
          )}
          {sheetOn('fx-fog') ? (
            <Sheet
              c={c}
              sheet="fx-fog"
              frames={16}
              puffs={Array.from({ length: 9 }, (_, i) => ({
                t0: i * 0.04,
                at: offset(floor, 0, 0.2, 0),
                vel: V(Math.cos(i * 0.7) * 1.7, 0.03, Math.sin(i * 0.7) * 1.7),
                drag: 1,
                size: [0.8, 2.4] as [number, number],
                life: 1.9,
                additive: false,
                color,
                opacity: 0.8,
                fadeIn: 0.3,
                spin: 0,
              }))}
            />
          ) : (
            <Sheet
              c={c}
              sheet="fx-smoke-puff"
              puffs={Array.from({ length: 8 }, (_, i) => ({
                t0: i * 0.05,
                at: offset(floor, 0, 0.15, 0),
                vel: V(Math.cos(i * 0.8) * 1.6, 0.05, Math.sin(i * 0.8) * 1.6),
                drag: 1,
                size: [0.5, 1.6] as [number, number],
                life: 1.8,
                additive: false,
                color,
                opacity: 0.6,
                fadeIn: 0.3,
              }))}
            />
          )}
        </>
      );
    case 'flood':
      return (
        <>
          <Shell c={c} at={offset(floor, 0, 0.02, 0)} geo={G.disc} color={color} normal scale={(t) => 0.2 + ease(t) * 3.5} alpha={(t) => 0.5 * env(t, 0.05, 0.3)} />
          <FloorRing c={c} at={offset(floor, 0, 0.04, 0)} color="#cfefff" scale={(t) => 0.2 + ease(t) * 3.5} />
          <Bang c={c} at={0.03} pos={floor} color="#5ec8ff" peak={6} secs={0.5} nudge={0.03} />
          <Sheet
            c={c}
            sheet="fx-splash"
            puffs={[0, 0.12, 0.25].map((t0, i) => ({
              t0,
              at: offset(floor, Math.cos(i * 2) * 0.2, 0.2, Math.sin(i * 2) * 0.2),
              size: [0.4, 0.9] as [number, number],
              life: 0.6,
              additive: false,
              color: '#9fd3ff',
            }))}
          />
          {/* three rings of waves rolling out after one another, overlapping, each crest breaking as it goes */}
          <Sheet
            c={c}
            sheet="fx-wave"
            frames={16}
            puffs={Array.from({ length: particles(fxQuality.low ? 10 : 24) }, (_, i) => {
              const ring = i % 3;
              const a = (i / 8) * Math.PI * 2 + ring * 0.4;
              const sp = 2.8 - ring * 0.5;
              return {
                t0: 0.03 + ring * 0.13,
                at: offset(floor, Math.cos(a) * 0.35, 0.25, Math.sin(a) * 0.35),
                vel: V(Math.cos(a) * sp, 0, Math.sin(a) * sp),
                drag: 0.8,
                size: [0.7, 1.4 - ring * 0.15] as [number, number],
                life: 1.1,
                additive: false,
                color: ring === 1 ? '#a9d8fa' : '#8fcaf5',
                opacity: 0.9,
                fadeIn: 0.05,
                spin: 0,
              };
            })}
          />
          <Sheet
            c={c}
            sheet="fx-splash"
            puffs={Array.from({ length: 6 }, (_, i) => ({
              t0: 0.15 + i * 0.07,
              at: offset(floor, Math.cos(i * 1.9) * (0.8 + i * 0.25), 0.2, Math.sin(i * 1.9) * (0.8 + i * 0.25)),
              size: [0.3, 0.7] as [number, number],
              life: 0.5,
              additive: false,
              color: '#cfe8f6',
              opacity: 0.8,
            }))}
          />
        </>
      );
    case 'mist-body':
      return (
        <>
          <Motes c={c} at={at} n={18} color={color} path={spiral(0.25, 0.6, true)} alpha={(t) => 0.7 * env(t)} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0, 0.15, 0.3].map((t0, i) => ({
              t0,
              at: offset(at, Math.cos(i * 2) * 0.1, -0.1, Math.sin(i * 2) * 0.1),
              vel: V(0, 0.3, 0),
              drag: 1,
              size: [0.4, 0.8] as [number, number],
              life: 1,
              additive: false,
              color,
              opacity: 0.7,
              fadeIn: 0.15,
            }))}
          />
        </>
      );
    case 'windrider':
      return (
        <>
          <Motes c={c} at={floor} n={14} color={color} geo={G.streak} path={streaks(0.35, 0.9, true)} alpha={(t) => 0.8 * env(t)} />
          <Sheet
            c={c}
            sheet="fx-wind"
            frames={16}
            puffs={[0, 0.2, 0.4].map((t0, i) => ({
              t0,
              at: offset(floor, Math.cos(i * 2.1) * 0.2, 0.25 + i * 0.2, Math.sin(i * 2.1) * 0.2),
              vel: V(0, 0.2, 0),
              size: [0.7, 0.9] as [number, number],
              life: 0.8,
              additive: true,
              color,
              opacity: 0.9,
              spin: i * 0.4 - 0.4,
            }))}
          />
        </>
      );
    case 'mad-dash':
      return (
        <>
          <Motes c={c} at={floor} n={12} color={color} geo={G.streak} path={streaks(0.6, 0.6, false)} alpha={(t) => 0.8 * env(t)} />
          <Sheet
            c={c}
            sheet="fx-wind"
            frames={16}
            puffs={[0, 0.25].map((t0, i) => ({
              t0,
              at: offset(floor, 0.3, 0.3 + i * 0.15, 0),
              vel: V(-1.2, 0, 0),
              drag: 1,
              size: [0.8, 1] as [number, number],
              life: 0.6,
              additive: true,
              color,
              opacity: 0.9,
              spin: 0,
            }))}
          />
        </>
      );
    case 'invisible':
      return (
        <>
          <Shell c={c} at={offset(at, 0, -0.1, 0)} color={color} sy={1.6} scale={(t) => 0.3 + 0.03 * Math.sin(t * 40)} alpha={(t) => 0.3 * Math.sin(Math.PI * t)} />
          <Motes c={c} at={floor} n={12} color={color} path={(i, n, t, k, p, _q, s) => (rise(0.25, 0.8, 0.3)(i, n, 1 - t, k, p, _q, s), s.multiplyScalar(0.7))} />
          {/* the wizard's outline ripples away like heat haze as they fade from sight */}
          <Sheet c={c} sheet="fx-shockwave" puffs={[0.15, 0.4, 0.65].map((t0) => ({ t0, at, size: [0.3, 0.9] as [number, number], life: 0.45, additive: true, color, opacity: 0.45 }))} />
        </>
      );
    case 'astral':
      return (
        <>
          <Ghost c={c} at={at} color={color} />
          <Glow c={c} at={at} color={color} size={0.4} curve={(t) => Math.max(0, 1 - t * 2.5)} />
        </>
      );
    case 'fire-cloak':
      return (
        <>
          <Motes c={c} at={floor} n={14} color={color} path={rise(0.28, 0.8, 1.2)} />
          <Bang c={c} at={0.05} pos={at} color="#ff8a2a" peak={9} secs={0.9} />
          <Sheet
            c={c}
            sheet="fx-fire-burst"
            puffs={Array.from({ length: 8 }, (_, i) => ({
              t0: i * 0.07,
              at: offset(floor, Math.cos(i * 0.8) * 0.28, 0.15 + i * 0.07, Math.sin(i * 0.8) * 0.28),
              vel: V(0, 0.4, 0),
              size: [0.15, 0.35] as [number, number],
              life: 0.5,
              additive: true,
              span: [3, 12] as [number, number],
            }))}
          />
        </>
      );

    // ------------------------------------------------------------------ txh.4 walls and board objects
    case 'wall-of-fire':
      return (
        <>
          <Motes
            c={c}
            at={floor}
            n={16}
            color={color}
            path={(i, n, t, k, p, _q, s) => {
              const u = i / (n - 1) - 0.5;
              const lit = t * 2 > i / n;
              p.set(Math.cos(yaw) * u, 0.05 + ((t * 3 + k) % 1) * 0.5, -Math.sin(yaw) * u);
              s.setScalar(lit ? 1.6 * (1 - ((t * 3 + k) % 1)) : 0);
            }}
          />
          <Bang c={c} at={0.05} pos={floor} color="#ff7a1a" peak={12} secs={0.8} nudge={0.03} />
          <Sheet
            c={c}
            sheet="fx-fire-burst"
            puffs={Array.from({ length: 7 }, (_, i) => ({
              t0: i * 0.06,
              at: offset(along((i / 6 - 0.5) * 0.95), 0, 0.15 - at[1], 0),
              vel: V(0, 0.5, 0),
              size: [0.25, 0.5] as [number, number],
              life: 0.6,
              additive: true,
              span: [2, 13] as [number, number],
            }))}
          />
        </>
      );
    case 'wall-rise':
    case 'wall-smash':
      return (
        <>
          <Motes
            c={c}
            at={floor}
            n={14}
            color={color}
            normal
            path={(i, n, t, k, p, _q, s) => {
              const u = i / (n - 1) - 0.5;
              p.set(Math.cos(yaw) * u + Math.sin(yaw) * (k - 0.5) * ease(t) * 0.5, 0.05 + ease(t) * 0.3 * k, -Math.sin(yaw) * u + Math.cos(yaw) * (k - 0.5) * ease(t) * 0.5);
              s.setScalar(2 + k * 2);
            }}
            alpha={(t) => 0.5 * env(t, 0.05, 0.6)}
          />
          {f.effect === 'wall-smash' && <Rocks c={c} at={offset(floor, 0, 0.3, 0)} n={12} color={color} path={burst(0.8, 0.9)} />}
          {f.effect === 'wall-smash' && <Bang c={c} at={0.03} pos={offset(floor, 0, 0.3, 0)} color="#ffd8a0" peak={6} />}
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[-0.35, 0, 0.35].map((u, i) => ({
              t0: i * 0.05,
              at: offset(along(u), 0, 0.12 - at[1], 0),
              vel: V(0, 0.25, 0),
              drag: 1.5,
              size: [0.3, 0.7] as [number, number],
              life: 1,
              additive: false,
              color: '#b7a58c',
              opacity: 0.75,
              fadeIn: 0.1,
            }))}
          />
          <At c={c} at={0.05} fn={() => shake(f.effect === 'wall-smash' ? 0.06 : 0.04, 0.3)} />
        </>
      );
    case 'create-door':
      return (
        <>
          <Bang c={c} at={0.6} pos={offset(floor, 0, 0.35, 0)} color={color} peak={6} />
          {fxUrl('fx-door') ? (
            <FloorFlip c={c} at={offset(floor, 0, 0.36, 0)} sheet="fx-door" r={0.4} color={color} upright yaw={yaw} once fade={(t) => env(t, 0.05, 0.15)} />
          ) : (
            <group position={offset(floor, 0, 0.3, 0)} rotation={[0, yaw, 0]}>
              <Shell c={c} at={[0, 0, 0]} geo={G.plane} color={color} scale={(t) => 0.3 * ease(Math.min(1, t * 2))} sy={1.3} alpha={(t) => 0.3 * env(t)} />
            </group>
          )}
          <Motes
            c={c}
            at={floor}
            n={14}
            color={color}
            path={(i, n, t, k, p, _q, s) => {
              const u = (i / (n - 1)) * 2 - 1;
              p.set(Math.cos(yaw) * u * 0.3, ((t * 0.8 + k) % 1) * 0.75, -Math.sin(yaw) * u * 0.3);
              s.setScalar(env(t));
            }}
          />
        </>
      );
    case 'seal-door':
      return (
        <>
          <Runes c={c} at={offset(floor, 0, 0.32, 0)} r={0.28} color={color} upright yaw={yaw} spin={1.2} grow={[1.6, 1]} cell={RUNE.seal} />
          <Glow c={c} at={offset(floor, 0, 0.32, 0)} color={color} size={0.5} curve={(t) => Math.max(0, 1 - Math.abs(t - 0.35) * 4)} />
          <Bang c={c} at={0.35} pos={offset(floor, 0, 0.32, 0)} color={color} peak={6} nudge={0.015} />
        </>
      );
    case 'pick-lock':
      return (
        <>
          <Motes
            c={c}
            at={offset(floor, 0, 0.3, 0)}
            n={12}
            color={color}
            path={(i, n, t, k, p, _q, s) => (
              p.set(Math.cos(i * 2.4) * 0.18 * (1 + t), Math.sin(i * 1.7) * 0.18 * (1 + t), Math.sin(i * 2.4) * 0.18 * (1 + t)),
              s.setScalar(1.6 * Math.abs(Math.sin(t * 14 + k * 9)) * (1 - t))
            )}
          />
          <Glow c={c} at={offset(floor, 0, 0.3, 0)} color={color} size={0.4} curve={(t) => Math.max(0, 1 - Math.abs(t - 0.6) * 5)} />
          {/* the lock's seal turns, and breaks open */}
          <Runes c={c} at={offset(floor, 0, 0.3, 0)} r={0.2} color={color} upright yaw={yaw} spin={-1.5} grow={[0.6, 1.5]} cell={RUNE.seal} fade={(t) => env(t, 0.1, 0.4)} />
        </>
      );
    case 'pass-wall':
      return (
        <group>
          {[0, 0.2, 0.4].map((d) => (
            <UprightRing key={d} c={c} at={offset(floor, 0, 0.35, 0)} yaw={yaw} color={color} delay={d} />
          ))}
          <Glow c={c} at={offset(floor, 0, 0.35, 0)} color={color} size={0.5} curve={(t) => Math.sin(Math.PI * t) * 0.8} />
          <Sheet
            c={c}
            sheet="fx-shockwave"
            puffs={[0.1, 0.35].map((t0) => ({ t0, at: offset(floor, 0, 0.35, 0), size: [0.2, 0.8] as [number, number], life: 0.4, additive: true, color, opacity: 0.7 }))}
          />
        </group>
      );
    case 'stone-block':
      return (
        <>
          <FloorRing c={c} at={offset(floor, 0, 0.01, 0)} color="#d7ccc8" scale={(t) => 0.3 + ease(t) * 0.6} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={Array.from({ length: 4 }, (_, i) => ({
              t0: 0.02,
              at: offset(floor, Math.cos(i * 1.57) * 0.35, 0.08, Math.sin(i * 1.57) * 0.35),
              vel: V(Math.cos(i * 1.57) * 0.5, 0.15, Math.sin(i * 1.57) * 0.5),
              drag: 1.5,
              size: [0.3, 0.8] as [number, number],
              life: 0.9,
              additive: false,
              color: '#a1887f',
              opacity: 0.75,
              fadeIn: 0.05,
            }))}
          />
          <Rocks c={c} at={offset(floor, 0, 0.1, 0)} n={8} color="#9e9e9e" path={burst(0.5, 0.9)} />
          <Motes
            c={c}
            at={floor}
            n={12}
            color="#a1887f"
            normal
            path={(i, n, t, k, p, _q, s) => (
              p.set(Math.cos(i * 0.52) * (0.35 + ease(t) * 0.25), 0.04 + Math.sin(Math.PI * t) * 0.15 * k, Math.sin(i * 0.52) * (0.35 + ease(t) * 0.25)),
              s.setScalar(1.8)
            )}
            alpha={(t) => 0.7 * (1 - t)}
          />
          <At c={c} at={0} fn={() => shake(0.05, 0.25)} />
        </>
      );
    case 'vines':
    case 'thorns':
      return (
        <>
          {/* the ground bursts as they break through */}
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0, 0.05].map((t0, i) => ({
              t0,
              at: offset(floor, (i - 0.5) * 0.12, 0.08, 0),
              vel: V((i - 0.5) * 0.4, 0.3, 0),
              drag: 1.5,
              size: [0.2, 0.55] as [number, number],
              life: 0.8,
              additive: false,
              color: '#8a7a5c',
              opacity: 0.7,
              fadeIn: 0.05,
            }))}
          />
          <At c={c} at={0.02} fn={() => shake(0.025, 0.2)} />
          {fxUrl('fx-vines') ? (
            <FxMotes
              art="fx-vines"
              part={f.effect === 'thorns' ? 1 : 0}
              fallback={G.leaf}
              c={c}
              at={floor}
              n={9}
              color={color}
              lit
              alpha={() => 1}
              path={(i, n, t, k, p, q, s) => {
                // sprigs burst up in a ring, leaning out, and grow into the bush; they wither back at the end
                const a = (i / n) * Math.PI * 2 + k;
                const r = i % 3 === 0 ? 0.05 : 0.16 + k * 0.08;
                const g = ease(THREE.MathUtils.clamp((t - (i % 3) * 0.08) * 2.2, 0, 1));
                p.set(Math.cos(a) * r, 0, Math.sin(a) * r);
                q.setFromAxisAngle(AX.set(-Math.sin(a), 0, Math.cos(a)), -(0.25 + k * 0.35)).multiply(new THREE.Quaternion().setFromAxisAngle(Y, a * 3));
                s.set(g, g * (1.1 + 0.6 * k), g).multiplyScalar((0.9 + k * 0.6) * (t > 0.85 ? (1 - t) / 0.15 : 1));
              }}
            />
          ) : (
            <Motes
              c={c}
              at={floor}
              n={18}
              color={color}
              geo={f.effect === 'thorns' ? G.shard : G.leaf}
              lit
              alpha={() => 1}
              path={(i, n, t, k, p, q, s) => {
                const strand = i % 3;
                const u = Math.floor(i / 3) / Math.ceil(n / 3);
                const grown = ease(Math.min(1, t * 1.6));
                const a = strand * 2.1 + u * 5;
                p.set(Math.cos(a) * 0.25 * (1 - u * 0.4), u * 0.55, Math.sin(a) * 0.25 * (1 - u * 0.4));
                q.setFromAxisAngle(Y, a + k);
                s.setScalar(u <= grown ? (t > 0.8 ? (1 - t) * 5 : 1) : 0);
              }}
            />
          )}
        </>
      );
    case 'glue':
      return (
        <>
          <Shell c={c} at={offset(floor, 0, 0.005, 0)} geo={G.disc} color={color} normal scale={(t) => 0.4 * ease(Math.min(1, t * 4))} alpha={(t) => 0.75 * env(t, 0.02, 0.3)} sy={1} />
          <Motes c={c} at={floor} n={10} color={color} lit alpha={() => 1} path={burst(0.4, 0.4)} />
          {sheetOn('fx-glue') ? (
            <Sheet c={c} sheet="fx-glue" frames={16} puffs={[{ t0: 0, at: offset(floor, 0, 0.12, 0), size: [0.8, 0.8], life: 1, additive: false, color, spin: 0 }]} />
          ) : (
            <Sheet c={c} sheet="fx-splash" puffs={[{ t0: 0, at: offset(floor, 0, 0.15, 0), size: [0.3, 0.7], life: 0.5, additive: false, color }]} />
          )}
        </>
      );
    case 'trap-set':
      return (
        <>
          <Runes c={c} at={floor} r={0.3} color={color} spin={-1} grow={[1, 0.4]} cell={RUNE.trap} />
          <Bang c={c} at={0.7} pos={floor} color={color} peak={3} />
          <Motes
            c={c}
            at={floor}
            n={8}
            color="#8a8580"
            normal
            path={(i, n, t, k, p, _q, s) => (p.set(Math.cos(i * 0.8) * 0.2 * t, 0.05 + t * 0.2, Math.sin(i * 0.8) * 0.2 * t), s.setScalar(2.5 * (1 - t)))}
            alpha={(t) => 0.6 * (1 - t)}
          />
        </>
      );
    case 'solvent':
      return (
        <>
          <Motes c={c} at={offset(floor, 0, 0.1, 0)} n={12} color={color} path={(i, n, t, k, p, _q, s) => (fall(0.2, 0.6, 0)(i, n, t, k, p, _q, s), s.set(0.7, 1.6, 0.7))} />
          <Shell c={c} at={offset(floor, 0, 0.01, 0)} geo={G.disc} color={color} normal scale={(t) => 0.35 * ease(t)} alpha={(t) => 0.5 * env(t, 0.3, 0.3)} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0.4, 0.6].map((t0) => ({
              t0,
              at: offset(floor, 0, 0.1, 0),
              vel: V(0, 0.3, 0),
              size: [0.2, 0.5] as [number, number],
              life: 0.7,
              additive: false,
              color: '#c5e1a5',
              opacity: 0.5,
              fadeIn: 0.1,
            }))}
          />
          {/* the splat played backward: whatever it touched dissolves away */}
          <Sheet c={c} sheet="fx-glue" frames={16} puffs={[{ t0: 0.1, at: offset(floor, 0, 0.12, 0), size: [0.7, 0.6], life: 1.1, additive: false, color, opacity: 0.8, span: [15, 3], spin: 0 }]} />
        </>
      );

    // ------------------------------------------------------------------ wiz-war-txh.9 pass 3: attacks, tricks, items
    case 'ka-bong': {
      // the mallet is conjured at the hand, flies end over end and slams down on the target's head
      const top = offset(rel(to), 0, 0.35, 0);
      return (
        <>
          <Glow c={c} at={hand} color={color} size={0.35} curve={(t) => Math.max(0, 1 - t * 5)} />
          <FxMotes
            art="fx-mallet"
            turn={ALONG_Y}
            fallback={G.mallet}
            c={c}
            at={hand}
            n={1}
            color="#c89a5a"
            lit
            alpha={() => 1}
            path={(i, n, t, k, p, q, s) => {
              if (t < 0.5) lob(top, 0.6, 0.05, 0.5, 9)(i, n, t, k, p, q, s);
              else {
                // the slam: from above the head, swung down hard
                const u = Math.min(1, (t - 0.5) / 0.1);
                p.set(top[0], top[1] - 0.25 * u, top[2]);
                q.setFromAxisAngle(AX.set(1, 0, 0), -1.2 + 1.9 * u);
                s.setScalar(i === 0 && t < 0.85 ? 1.2 : 0);
              }
            }}
          />
          <Bang c={c} at={0.6} pos={to} color={color} peak={10} nudge={0.06} />
          <Sheet c={c} sheet="fx-shockwave" puffs={[{ t0: 0.6, at: offset(to, 0, 0.2, 0), size: [0.2, 1], life: 0.4, additive: true, color }]} />
          {/* stars knocked loose, circling the head */}
          <Motes
            c={c}
            at={offset(to, 0, 0.35, 0)}
            n={6}
            color={color}
            geo={G.star}
            path={(i, n, t, _k, p, q, s) => {
              const a = (i / n) * Math.PI * 2 + t * 9;
              p.set(Math.cos(a) * 0.2, 0.05 * Math.sin(a * 2), Math.sin(a) * 0.2);
              q.setFromAxisAngle(Y, a * 2);
              s.setScalar(t > 0.6 ? 1.3 * Math.min(1, (t - 0.6) * 8) * Math.min(1, (1 - t) * 5) : 0);
            }}
            alpha={() => 1}
          />
          <FloorRing c={c} at={V(to[0], 0.05, to[2])} color={color} scale={(t) => (t < 0.6 ? 0.01 : 0.2 + (t - 0.6) * 2)} />
        </>
      );
    }
    case 'powerthrust':
      // force gathers in the hand, then a lance of it thrusts out to the target and shoves it back
      return (
        <>
          <Gather c={c} at={hand} color={color} until={0.2} />
          <Glow c={c} at={hand} color={color} size={0.45} curve={(t) => (t < 0.2 ? t * 5 : Math.max(0, 1 - (t - 0.2) * 4))} />
          <Beam
            c={c}
            a={hand}
            b={offset(to, 0, 0.1, 0)}
            color={color}
            reach={(t) => ease(THREE.MathUtils.clamp((t - 0.2) / 0.1, 0, 1)) * (t > 0.5 ? Math.max(0, 1 - (t - 0.5) / 0.2) : 1)}
            width={(t) => 0.05 * (t < 0.3 ? 1 : 1 + (t - 0.3))}
            alpha={(t) => Math.max(0, Math.min(1, (0.75 - t) * 4))}
          />
          <Beam
            c={c}
            a={hand}
            b={offset(to, 0, 0.1, 0)}
            color="#ffffff"
            reach={(t) => ease(THREE.MathUtils.clamp((t - 0.2) / 0.1, 0, 1)) * (t > 0.5 ? Math.max(0, 1 - (t - 0.5) / 0.2) : 1)}
            width={() => 0.018}
            alpha={(t) => Math.max(0, Math.min(1, (0.75 - t) * 4))}
          />
          {[0.3, 0.38, 0.46].map((d) => (
            <UprightRing key={d} c={c} at={offset(to, 0, 0.1, 0)} yaw={Math.atan2(to[0] - at[0], to[2] - at[2]) + Math.PI / 2} color={color} delay={d} />
          ))}
          <Bang c={c} at={0.3} pos={to} color={color} peak={10} nudge={0.06} />
          <Sheet c={c} sheet="fx-shockwave" puffs={[{ t0: 0.3, at: to, size: [0.2, 1], life: 0.4, additive: true, color }]} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0.3, 0.34].map((t0, i) => ({
              t0,
              at: V(to[0], 0.1, to[2]),
              vel: V((to[0] - at[0]) * 0.4, 0.15, (to[2] - at[2]) * 0.4),
              drag: 1.5,
              size: [0.25, 0.6] as [number, number],
              life: 0.8,
              additive: false,
              color: '#b7a58c',
              opacity: 0.6 - i * 0.2,
              fadeIn: 0.05,
            }))}
          />
        </>
      );
    case 'brain-burn': {
      // a searing beam from the caster's brow to the target's head, which smoulders and flares
      const head = offset(to, 0, 0.28, 0);
      return (
        <>
          <Glow c={c} at={offset(at, 0, 0.28, 0)} color={color} size={0.3} curve={(t) => env(t, 0.1, 0.4)} />
          <Beam
            c={c}
            a={offset(at, 0, 0.28, 0)}
            b={head}
            color={color}
            reach={(t) => ease(THREE.MathUtils.clamp((t - 0.1) / 0.12, 0, 1))}
            width={() => 0.022}
            alpha={(t) => (t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.15))}
            flicker
          />
          <Beam
            c={c}
            a={offset(at, 0, 0.28, 0)}
            b={head}
            color="#ffffff"
            reach={(t) => ease(THREE.MathUtils.clamp((t - 0.1) / 0.12, 0, 1))}
            width={() => 0.007}
            alpha={(t) => (t < 0.7 ? 1 : 0)}
            flicker
          />
          <Sheet
            c={c}
            sheet="fx-fire-burst"
            puffs={Array.from({ length: 6 }, (_, i) => ({
              t0: 0.22 + i * 0.08,
              at: offset(head, Math.cos(i * 2) * 0.04, 0, Math.sin(i * 2) * 0.04),
              vel: V(0, 0.3, 0),
              size: [0.12, 0.32] as [number, number],
              life: 0.4,
              additive: true,
              span: [2, 12] as [number, number],
            }))}
          />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0.5, 0.65].map((t0) => ({
              t0,
              at: head,
              vel: V(0, 0.35, 0),
              drag: 1,
              size: [0.15, 0.5] as [number, number],
              life: 0.9,
              additive: false,
              color: '#5a5048',
              opacity: 0.6,
              fadeIn: 0.1,
            }))}
          />
          <Bang c={c} at={0.22} pos={head} color={color} peak={8} secs={0.6} nudge={0.03} />
        </>
      );
    }
    case 'yoink': {
      // a golden tether lashes out, catches the item and snaps it back into the caster's hand
      const grip = offset(to, 0, 0.12, 0);
      const reach = (t: number) => (t < 0.35 ? ease(t / 0.35) : Math.max(0, 1 - ease((t - 0.4) / 0.35)));
      return (
        <>
          <Beam c={c} a={hand} b={grip} color={color} reach={reach} width={() => 0.012} alpha={(t) => (t < 0.78 ? 0.9 : 0)} />
          <Glow c={c} at={grip} color={color} size={0.35} curve={(t) => Math.max(0, 1 - Math.abs(t - 0.36) * 8)} />
          <Motes
            c={c}
            at={grip}
            n={1}
            color={color}
            geo={G.item}
            lit
            alpha={() => 1}
            path={(i, n, t, k, p, q, s) => lob(rel(hand).map((v, j) => v - rel(grip)[j]) as Vec, 0.15, 0.4, 0.76, 8)(i, n, t, k, p, q, s)}
          />
          <Bang c={c} at={0.36} pos={grip} color={color} peak={5} />
          <Sheet
            c={c}
            sheet="fx-shockwave"
            puffs={[
              { t0: 0.36, at: grip, size: [0.1, 0.5], life: 0.3, additive: true, color },
              { t0: 0.76, at: hand, size: [0.1, 0.45], life: 0.3, additive: true, color },
            ]}
          />
          <Bang c={c} at={0.76} pos={hand} color={color} peak={6} />
        </>
      );
    }
    case 'thought-steal': {
      // the target's thoughts, as cards, are drawn out of their head and stream into the caster's
      const from = offset(to, 0, 0.3, 0);
      const into = offset(at, 0, 0.3, 0);
      const d = rel(into).map((v, j) => v - rel(from)[j]) as Vec;
      return (
        <>
          <Glow c={c} at={from} color={color} size={0.4} curve={(t) => env(t, 0.1, 0.4) * (0.7 + 0.3 * Math.sin(t * 25))} />
          <Glow c={c} at={into} color={color} size={0.35} curve={(t) => Math.max(0, Math.min(1, (t - 0.3) * 3)) * env(t, 0.1, 0.25)} />
          <CardStream
            c={c}
            at={at}
            n={7}
            path={(i, n, t, _k, p, q, s) => {
              const u = THREE.MathUtils.clamp((t - 0.1 - i * 0.09) / 0.45, 0, 1);
              p.set(from[0] - at[0] + d[0] * u, from[1] - at[1] + d[1] * u + Math.sin(Math.PI * u) * 0.35 + Math.sin(u * 12 + i) * 0.03, from[2] - at[2] + d[2] * u);
              q.setFromEuler(new THREE.Euler(Math.sin(u * 9 + i) * 0.6, u * 6 + i, Math.sin(u * 7) * 0.4));
              s.setScalar(u > 0 && u < 1 ? 1 : 0);
            }}
          />
          {/* wisps of thought pulled out of the head, streaming over to the caster's */}
          <PaintedStream
            c={c}
            path={arcPath(from, into, 0.22)}
            color={color}
            width={0.16}
            span={(t) => [smooth(0.5, 0.8, t), smooth(0.08, 0.5, t)]}
            shape={(u) => 0.3 + 0.7 * Math.sin(Math.PI * u) ** 0.6}
          />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0.05, 0.15, 0.25].map((t0, i) => ({
              t0,
              at: offset(from, 0, 0.05, 0),
              vel: V(0, 0.12, 0),
              drag: 1,
              size: [0.12, 0.4] as [number, number],
              life: 0.8,
              additive: true,
              color,
              opacity: 0.6 - i * 0.1,
              fadeIn: 0.1,
            }))}
          />
          <Bang c={c} at={0.75} pos={into} color={color} peak={6} />
        </>
      );
    }
    case 'swap':
      // both wizards are drawn in, then burst out where the other stood, two streaks crossing between them
      return (
        <>
          <Glow c={c} at={at} color={color} size={0.6} curve={(t) => (t < 0.3 ? t / 0.3 : Math.max(0, 1 - (t - 0.3) * 6)) + Math.max(0, 1 - Math.abs(t - 0.62) * 6)} />
          <Glow c={c} at={to} color={color} size={0.6} curve={(t) => (t < 0.3 ? t / 0.3 : Math.max(0, 1 - (t - 0.3) * 6)) + Math.max(0, 1 - Math.abs(t - 0.62) * 6)} />
          {/* a whirl of runes and smoke wraps each wizard, and they cross over in two streams of light */}
          <Runes c={c} at={V(at[0], 0.04, at[2])} r={0.45} color={color} spin={3} grow={[0.3, 1.1]} cell={schoolCell(color)} fade={(t) => env(t, 0.1, 0.3)} />
          <Runes c={c} at={V(to[0], 0.04, to[2])} r={0.45} color={color} spin={-3} grow={[0.3, 1.1]} cell={schoolCell(color)} fade={(t) => env(t, 0.1, 0.3)} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={Array.from({ length: 10 }, (_, i) => {
              const end = i % 2 ? to : at;
              const a = i * 1.3;
              return {
                t0: 0.05 + (i >> 1) * 0.05,
                at: offset(end, Math.cos(a) * 0.25, -0.25, Math.sin(a) * 0.25),
                vel: V(-Math.sin(a) * 0.6, 0.25, Math.cos(a) * 0.6),
                drag: 1.2,
                size: [0.25, 0.6] as [number, number],
                life: 0.9,
                additive: false,
                color: '#cfe8f6',
                opacity: 0.6,
                fadeIn: 0.1,
              };
            })}
          />
          <PaintedStream c={c} path={arcPath(at, to, 0.4, 0.25)} color={color} width={0.14} span={(t) => [smooth(0.55, 0.75, t), smooth(0.3, 0.6, t)]} />
          <PaintedStream c={c} path={arcPath(to, at, 0.4, 0.25)} color={color} width={0.14} span={(t) => [smooth(0.55, 0.75, t), smooth(0.3, 0.6, t)]} />
          <Bang c={c} at={0.3} pos={at} color={color} peak={6} />
          <Bang c={c} at={0.62} pos={to} color={color} peak={8} nudge={0.03} />
        </>
      );
    case 'heave-ho':
      // the caster heaves; the target is flung up in a whirl of dust and slams down with a thud
      return (
        <>
          <Glow c={c} at={hand} color={color} size={0.35} curve={(t) => Math.max(0, 1 - t * 4)} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0.08, 0.7].map((t0, i) => ({
              t0,
              at: V(to[0], 0.1, to[2]),
              vel: V(0, 0.2, 0),
              drag: 1,
              size: [0.3, 0.9 + i * 0.2] as [number, number],
              life: 0.9,
              additive: false,
              color: '#b7a58c',
              opacity: 0.8,
              fadeIn: 0.05,
            }))}
          />
          <Motes
            c={c}
            at={V(to[0], 0.1, to[2])}
            n={10}
            color={color}
            geo={G.streak}
            path={(i, n, t, k, p, q, s) => {
              const u = THREE.MathUtils.clamp((t - 0.08) / 0.6, 0, 1);
              const a = (i / n) * Math.PI * 2 + u * 6;
              p.set(Math.cos(a) * 0.25, Math.sin(Math.PI * u) * 0.9 + k * 0.2, Math.sin(a) * 0.25);
              q.setFromAxisAngle(Y, -a);
              s.set(1, 1, u > 0 && u < 1 ? 0.6 : 0);
            }}
          />
          <Bang c={c} at={0.7} pos={to} color="#ffd8a0" peak={6} nudge={0.07} />
          <FloorRing c={c} at={V(to[0], 0.04, to[2])} color="#d7ccc8" scale={(t) => (t < 0.7 ? 0.01 : 0.3 + (t - 0.7) * 2.5)} />
        </>
      );
    case 'drop-object':
      // the item is knocked loose from the target's grip, tumbles and bounces away, glinting where it lands
      return (
        <>
          <Glow c={c} at={hand} color={color} size={0.4} curve={(t) => Math.max(0, 1 - t * 5)} />
          <Motes
            c={c}
            at={hand}
            n={1}
            color={color}
            geo={G.item}
            lit
            alpha={() => 1}
            path={(i, n, t, _k, p, q, s) => {
              // two bounces, each lower
              const u = Math.min(1, t / 0.7);
              const hop = u < 0.5 ? Math.sin((Math.PI * u) / 0.5) * 0.3 : Math.sin((Math.PI * (u - 0.5)) / 0.5) * 0.1;
              p.set(0.35 * u, -0.08 - 0.07 * u + hop, 0.2 * u);
              q.setFromAxisAngle(AX.set(1, 0.4, 0.2).normalize(), u * 12);
              s.setScalar(i === 0 ? 1 : 0);
            }}
          />
          <Bang c={c} at={0} pos={hand} color={color} peak={4} />
          <Sheet
            c={c}
            sheet="fx-shockwave"
            puffs={[
              { t0: 0.36, at: offset(hand, 0.18, -0.12, 0.1), size: [0.08, 0.3], life: 0.25, additive: true, color },
              { t0: 0.7, at: offset(hand, 0.35, -0.12, 0.2), size: [0.05, 0.25], life: 0.25, additive: true, color },
            ]}
          />
          <Motes
            c={c}
            at={offset(hand, 0.35, -0.1, 0.2)}
            n={6}
            color="#ffffff"
            path={(i, n, t, k, p, _q, s) => (rise(0.08, 0.25)(i, n, Math.max(0, (t - 0.7) / 0.3), k, p, _q, s), s.multiplyScalar(t > 0.7 ? 0.8 : 0))}
          />
        </>
      );
    case 'stone-dead':
      // grey stone creeps up the victim from their feet, chips flaking, and sets with a crack
      return (
        <>
          <RisingShell c={c} at={floor} color={color} />
          <Runes c={c} at={floor} r={0.35} color="#8d8173" spin={0.2} k={0.6} cell={RUNE.decay} />
          <Rocks c={c} at={offset(floor, 0, 0.3, 0)} n={8} color={color} path={burst(0.4, 0.8, 0.65)} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0.1, 0.4, 0.66].map((t0, i) => ({
              t0,
              at: offset(floor, 0, 0.1 + i * 0.15, 0),
              vel: V(0, 0.15, 0),
              drag: 1.2,
              size: [0.25, 0.6] as [number, number],
              life: 0.9,
              additive: false,
              color: '#a9a39b',
              opacity: 0.6,
              fadeIn: 0.1,
            }))}
          />
          <Bang c={c} at={0.66} pos={at} color="#e0dcd4" peak={6} nudge={0.04} />
        </>
      );
    case 'homunculus': {
      // a flask is tipped out beside the caster; green smoke pours, and a little figure rises out of it
      const spot = offset(floor, 0.35, 0, 0.1);
      return (
        <>
          <FxMotes
            art="fx-flask"
            fallback={G.item}
            c={c}
            at={hand}
            n={1}
            color="#9ccc65"
            lit
            alpha={() => 1}
            path={(i, _n, t, _k, p, q, s) => {
              p.set(0.12, 0.05, 0);
              q.setFromAxisAngle(AX.set(0, 0, 1), -1.6 * ease(Math.min(1, t / 0.25)));
              s.setScalar(i === 0 && t < 0.6 ? 1.3 : 0);
            }}
          />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={Array.from({ length: 5 }, (_, i) => ({
              t0: 0.2 + i * 0.06,
              at: offset(spot, 0, 0.1, 0),
              vel: V(0, 0.25, 0),
              drag: 1,
              size: [0.2, 0.7] as [number, number],
              life: 1.1,
              additive: false,
              color: '#8fbf5a',
              opacity: 0.75,
              fadeIn: 0.1,
            }))}
          />
          <FxMotes
            art="fx-ghost"
            fallback={G.ghost}
            c={c}
            at={spot}
            n={1}
            color="#a9c98a"
            lit
            alpha={() => 1}
            path={(i, _n, t, _k, p, q, s) => {
              const u = ease(THREE.MathUtils.clamp((t - 0.4) / 0.35, 0, 1));
              p.set(0, 0.13 * u, 0);
              q.setFromAxisAngle(Y, t * 3);
              s.setScalar(i === 0 ? 0.42 * Math.max(1e-3, u) : 0);
            }}
          />
          <Bang c={c} at={0.6} pos={spot} color={color} peak={6} />
        </>
      );
    }
    case 'around-the-corner':
      // the caster's sight bends: a ribbon of light curls out and turns a corner
      return (
        <>
          <Runes c={c} at={floor} r={0.35} color={color} spin={0.8} k={0.7} />
          <PaintedStream
            c={c}
            path={(u, out) => out.set(hand[0] + Math.sin(u * Math.PI * 0.5) * 0.7, hand[1] + 0.05 * Math.sin(u * 6), hand[2] + (1 - Math.cos(u * Math.PI * 0.5)) * 0.7)}
            color={color}
            width={0.1}
            span={(t) => [smooth(0.6, 0.95, t), smooth(0.05, 0.5, t)]}
            shape={(u) => 1 - 0.6 * u}
          />
        </>
      );
    case 'rock-throw':
      // a big rock lobbed, trailing grit, that lands with a thud and a spray of chips
      return (
        <>
          <Rocks c={c} at={hand} n={1} color={color} path={(i, n, t, k, p, q, s) => lob(rel(to), 0.55, 0.05, 0.55, 8, 3)(i, n, t, k, p, q, s)} />
          <Motes
            c={c}
            at={hand}
            n={8}
            color="#a1887f"
            normal
            path={(i, n, t, k, p, q, s) => lob(rel(to), 0.55, 0.05 + i * 0.03, 0.55 + i * 0.03, 0, 1.4 * (1 - i / n))(0, n, t, k, p, q, s)}
            alpha={() => 0.6}
          />
          <Bang c={c} at={0.55} pos={to} color="#ffd8a0" peak={6} nudge={0.06} />
          <Rocks c={c} at={V(to[0], 0.15, to[2])} n={10} color={color} path={burst(0.6, 0.8, 0.55)} />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[{ t0: 0.55, at: V(to[0], 0.1, to[2]), vel: V(0, 0.2, 0), drag: 1, size: [0.3, 0.9], life: 0.9, additive: false, color: '#b7a58c', opacity: 0.8, fadeIn: 0.05 }]}
          />
        </>
      );
    case 'boomstone':
      // a glowing stone lobbed, and a fiery blast where it lands
      return (
        <>
          <Rocks c={c} at={hand} n={1} color="#5a4030" path={(i, n, t, k, p, q, s) => lob(rel(to), 0.6, 0.05, 0.5, 10, 2)(i, n, t, k, p, q, s)} />
          <Motes c={c} at={hand} n={1} color={color} path={(i, n, t, k, p, q, s) => lob(rel(to), 0.6, 0.05, 0.5, 0, 2.4 + Math.sin(t * 60) * 0.4)(i, n, t, k, p, q, s)} />
          <Sheet
            c={c}
            sheet="fx-fire-burst"
            puffs={[
              { t0: 0.5, at: V(to[0], 0.3, to[2]), size: [0.4, 1.5], life: 0.7, additive: true },
              { t0: 0.53, at: V(to[0] + 0.1, 0.35, to[2]), size: [0.3, 1.1], life: 0.6, additive: true, span: [1, 14] },
            ]}
          />
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={[0.7, 0.75].map((t0) => ({
              t0,
              at: V(to[0], 0.3, to[2]),
              vel: V(0, 0.5, 0),
              drag: 0.8,
              size: [0.5, 1.2] as [number, number],
              life: 1.2,
              additive: false,
              opacity: 0.8,
              fadeIn: 0.2,
            }))}
          />
          <Rocks c={c} at={V(to[0], 0.2, to[2])} n={10} color="#5a4030" path={burst(1, 1, 0.5)} />
          <Bang c={c} at={0.5} pos={to} color={color} peak={18} secs={0.5} nudge={0.09} />
        </>
      );
    case 'tacks':
      // a handful of tacks flung out, scattering and glinting where they fall
      return (
        <>
          <FxMotes
            art="fx-shard"
            fallback={G.shard}
            c={c}
            at={hand}
            n={14}
            color={color}
            lit
            alpha={() => 1}
            path={(i, n, t, k, p, q, s) => {
              const u = THREE.MathUtils.clamp((t - 0.05) / 0.5, 0, 1);
              const spread = 0.35 * u;
              const a = i * 2.4;
              const d = rel(to);
              p.set(d[0] * u + Math.cos(a) * spread * k, d[1] * u - 0.35 * u * u + Math.sin(Math.PI * u) * 0.35, d[2] * u + Math.sin(a) * spread * k);
              q.setFromAxisAngle(AX.set(Math.cos(a), 1, Math.sin(a)).normalize(), u * 14);
              s.setScalar(t > 0.05 ? 0.6 : 0);
            }}
          />
          <Motes
            c={c}
            at={V(to[0], 0.04, to[2])}
            n={8}
            color="#ffffff"
            path={(i, n, t, k, p, _q, s) => (p.set(Math.cos(i * 2.4) * 0.3 * k, 0.02, Math.sin(i * 2.4) * 0.3 * k), s.setScalar(t > 0.55 ? Math.abs(Math.sin(t * 30 + i)) * 0.9 : 0))}
          />
        </>
      );
    case 'wizardblade':
      // a blade of light slashes across, sparks flying from the cut
      return (
        <>
          {sheetOn('fx-slash') ? (
            <Sheet c={c} sheet="fx-slash" frames={16} puffs={[{ t0: 0, at: offset(at, 0, 0.1, 0), size: [0.8, 0.9], life: 0.55, additive: true, color, spin: -0.4 }]} />
          ) : (
            <Crescent c={c} at={offset(at, 0, 0.1, 0)} color={color} />
          )}
          <Motes c={c} at={offset(at, 0, 0.1, 0)} n={12} color={color} path={burst(0.8, 0.8, 0.15)} />
          <Bang c={c} at={0.12} pos={at} color={color} peak={9} nudge={0.04} />
        </>
      );
    case 'bloodshard':
      // the shard drinks: red motes of life drawn from the target into the caster's hand, which glows
      return (
        <>
          {/* the crimson shard, held up and turning; life is drawn from the target into it, and it flares blood red */}
          <FxMotes
            art="fx-shard"
            fallback={G.shard}
            c={c}
            at={offset(hand, 0, 0.12, 0)}
            n={1}
            color="#c4122e"
            lit
            alpha={() => 1}
            path={(i, _n, t, _k, p, q, s) => (
              p.set(0, 0.03 * Math.sin(t * 8), 0),
              q.setFromAxisAngle(Y, t * 7),
              s.setScalar(i === 0 ? 3.2 * env(t, 0.08, 0.2) * (1 + 0.25 * Math.exp(-(((t - 0.72) / 0.05) ** 2))) : 0)
            )}
          />
          <PaintedStream
            c={c}
            path={arcPath(offset(to, 0, 0.1, 0), offset(hand, 0, 0.12, 0), 0.3)}
            color={color}
            core="#ffb3b3"
            width={0.13}
            span={(t) => [smooth(0.45, 0.75, t), smooth(0.12, 0.45, t)]}
            shape={(u) => 0.25 + 0.75 * (1 - u * 0.6)}
          />
          <Glow c={c} at={offset(hand, 0, 0.12, 0)} color={color} size={0.45} curve={(t) => Math.min(1, t * 1.5) * env(t, 0.01, 0.25) + 1.2 * Math.exp(-(((t - 0.72) / 0.05) ** 2))} />
          <Sheet c={c} sheet="fx-shatter" puffs={[{ t0: 0.72, at: offset(hand, 0, 0.12, 0), size: [0.3, 0.9], life: 0.45, additive: true, color }]} />
          <Bang c={c} at={0.72} pos={hand} color={color} peak={10} nudge={0.025} />
          <Glow c={c} at={to} color={color} size={0.35} curve={(t) => env(t, 0.05, 0.5) * 0.6} />
          <Bang c={c} at={0.2} pos={to} color={color} peak={4} secs={0.6} />
        </>
      );
    case 'gem-pulse':
      // the stone flares in the hand: a spinning gem of light, a ring of its colour, sparkles rising
      return (
        <>
          <Motes
            c={c}
            at={offset(hand, 0, 0.15, 0)}
            n={1}
            color={color}
            geo={G.gem}
            lit
            alpha={() => 1}
            path={(i, _n, t, _k, p, q, s) => (p.set(0, 0.05 * Math.sin(t * 6), 0), q.setFromAxisAngle(Y, t * 10), s.setScalar(i === 0 ? 1.4 * env(t, 0.1, 0.25) : 0))}
          />
          <Glow c={c} at={offset(hand, 0, 0.15, 0)} color={color} size={0.5} curve={(t) => env(t, 0.1, 0.3) * (0.7 + 0.3 * Math.sin(t * 20))} />
          <FloorRing c={c} at={offset(floor, 0, 0.01, 0)} color={color} scale={(t) => 0.2 + ease(t) * 0.7} />
          <Motes c={c} at={floor} n={10} color={color} path={rise(0.3, 0.8, 0.8)} />
          <Bang c={c} at={0.15} pos={hand} color={color} peak={6} />
          <Sheet c={c} sheet="fx-shockwave" puffs={[0.15, 0.45].map((t0) => ({ t0, at: offset(hand, 0, 0.15, 0), size: [0.1, 0.7] as [number, number], life: 0.4, additive: true, color }))} />
        </>
      );
    case 'null-powder':
      // a pinch of grey powder thrown: a sparkling puff that dulls whatever it touches
      return (
        <>
          <Sheet
            c={c}
            sheet="fx-smoke-puff"
            puffs={Array.from({ length: 4 }, (_, i) => ({
              t0: i * 0.05,
              at: offset(hand, Math.cos(i * 1.6) * 0.08, 0, Math.sin(i * 1.6) * 0.08),
              vel: V(Math.cos(i * 1.6) * 0.4, 0.15, Math.sin(i * 1.6) * 0.4),
              drag: 1.8,
              size: [0.2, 0.7] as [number, number],
              life: 1,
              additive: false,
              color,
              opacity: 0.75,
              fadeIn: 0.05,
            }))}
          />
          <Motes c={c} at={hand} n={14} color="#ffffff" path={(i, n, t, k, p, _q, s) => (burst(0.5, -0.1)(i, n, t, k, p, _q, s), s.multiplyScalar(0.5 * Math.abs(Math.sin(t * 25 + i))))} />
        </>
      );
  }
}

/** A flat ring on the floor spreading out (a flood's edge, a slam's shockwave). */
function FloorRing({ c, at, color, scale }: { c: Clock; at: Vec; color: string; scale: (t: number) => number }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial(add(color)), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    ref.current?.scale.setScalar(scale(t));
    mat.opacity = 0.7 * (1 - t);
  });
  return <mesh ref={ref} position={at} rotation={[-Math.PI / 2, 0, 0]} geometry={G.ring} material={mat} renderOrder={2} />;
}

/** A ripple standing across an edge (passing through a wall). */
function UprightRing({ c, at, yaw, color, delay }: { c: Clock; at: Vec; yaw: number; color: string; delay: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial(add(color)), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const u = THREE.MathUtils.clamp((t - delay) / 0.6, 0, 1);
    ref.current?.scale.setScalar(0.05 + u * 0.35);
    mat.opacity = u > 0 ? 1 - u : 0;
  });
  return (
    <group position={at} rotation={[0, yaw, 0]}>
      <mesh ref={ref} geometry={G.ring} material={mat} renderOrder={2} />
    </group>
  );
}

/** A dark lens settling over the area and pressing down (Gravity). */
function GravityLens({ c, at, color }: { c: Clock; at: Vec; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    const press = ease(Math.min(1, t / 0.55));
    m.position.y = lerp(1.8, 0.12, press);
    m.scale.set(2.2, 0.12 + (1 - press) * 0.25, 2.2);
    mat.opacity = 0.28 * env(t, 0.15, 0.3);
  });
  return (
    <group position={at}>
      <mesh ref={ref} geometry={G.shell} material={mat} renderOrder={1} />
    </group>
  );
}

/** The wizard's spirit rising out of them, translucent (Astral Projection). */
function Ghost({ c, at, color }: { c: Clock; at: Vec; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => rimMaterial(color), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    m.position.y = at[1] - 0.05 + ease(t) * 0.5;
    m.position.x = at[0] + Math.sin(t * 6) * 0.03;
    m.scale.setScalar(1 + t * 0.3);
    mat.uniforms.opacity.value = 0.9 * env(t, 0.15, 0.5);
  });
  return fxUrl('fx-ghost') ? <GhostArt refMesh={ref} at={at} mat={mat} /> : <mesh ref={ref} position={at} geometry={G.ghost} material={mat} renderOrder={2} />;
}
function GhostArt({ refMesh, at, mat }: { refMesh: React.RefObject<THREE.Mesh | null>; at: Vec; mat: THREE.Material }) {
  const [geo] = useFxGeometries('fx-ghost');
  return <mesh ref={refMesh} position={at} geometry={geo ?? G.ghost} material={mat} renderOrder={2} />;
}

/** A beam of force or light between two points, thrust out from `a` toward `b` and drawn back: `reach(t)` is
 * how far along it reaches (0..1), `width(t)` its radius, flickering if `flicker`. */
function Beam({
  c,
  a,
  b,
  color,
  reach,
  width,
  alpha,
  flicker,
}: {
  c: Clock;
  a: Vec;
  b: Vec;
  color: string;
  reach: (t: number) => number;
  width: (t: number) => number;
  alpha: (t: number) => number;
  flicker?: boolean;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial(add(color)), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  const A = useMemo(() => new THREE.Vector3(...a), [a]);
  const D = useMemo(() => new THREE.Vector3(...b).sub(A), [A, b]);
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(Y, D.clone().normalize()), [D]);
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    const k = flicker && !reducedMotion ? 0.6 + 0.4 * Math.abs(Math.sin(t * 97)) : 1;
    const w = width(t) * k;
    m.position.copy(A);
    m.quaternion.copy(q);
    m.scale.set(w, Math.max(1e-4, D.length() * reach(t)), w);
    mat.opacity = alpha(t) * k;
  });
  return <mesh ref={ref} geometry={G.beam} material={mat} renderOrder={2} />;
}

/** A blade's crescent slash at `at`, facing the camera: an arc of light sweeping round and fading (Wizardblade). */
function Crescent({ c, at, color }: { c: Clock; at: Vec; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  const geo = useMemo(() => new THREE.RingGeometry(0.28, 0.36, 32, 1, 0, Math.PI * 1.1), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial(add(color)), [color]);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  useFrame(({ camera }) => {
    ref.current?.quaternion.copy(camera.quaternion);
  });
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    // sweeps fast, then the trail thins away
    m.rotation.z = -2.6 * ease(Math.min(1, t / 0.35)) + 1.4;
    m.scale.set(1 + t * 0.3, 1 + t * 0.3, 1);
    mat.opacity = t < 0.08 ? t / 0.08 : Math.max(0, 1 - (t - 0.08) / 0.6);
  });
  return (
    <group position={at}>
      <mesh ref={ref} geometry={geo} material={mat} renderOrder={3} />
    </group>
  );
}

/** Painted cards (the card back) streaming along `path`, fluttering: Thought Steal's stolen thoughts. */
function CardStream({ c, at, n, path }: { c: Clock; at: Vec; n: number; path: Path }) {
  const back = useCardBack();
  const geo = useMemo(() => new THREE.PlaneGeometry(0.07, 0.1), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: back, side: THREE.DoubleSide, transparent: true, toneMapped: false }), [back]);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  return <Motes c={c} at={at} n={n} color="#ffffff" geo={geo} path={path} alpha={() => 1} material={mat} />;
}

/** Stone creeping up a wizard from their feet (Stone Dead): a rough shell rising, cracking at the end. */
function RisingShell({ c, at, color }: { c: Clock; at: Vec; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true, transparent: true, side: THREE.DoubleSide }), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    const up = ease(THREE.MathUtils.clamp((t - 0.1) / 0.55, 0, 1));
    m.scale.set(1 + 0.04 * Math.sin(t * 40) * (t < 0.65 ? 1 : 0), 0.62 * Math.max(1e-3, up), 1);
    mat.opacity = Math.min(1, (1 - t) / 0.15) * 0.95;
  });
  return <mesh ref={ref} position={at} geometry={G.stoneShell} material={mat} />;
}

/** A single piece flying from `a` to `b` (relative) along a lob of height `h` between t0 and t1, spinning, then
 * hidden (or, with `stay`, resting where it lands). */
const lob =
  (b: Vec, h: number, t0: number, t1: number, spin = 10, size = 1, stay = false): Path =>
  (i, _n, t, _k, p, q, s) => {
    const u = THREE.MathUtils.clamp((t - t0) / (t1 - t0), 0, 1);
    p.set(b[0] * u, b[1] * u + Math.sin(Math.PI * u) * h, b[2] * u);
    q.setFromAxisAngle(AX.set(0.3, 1, 0.5).normalize(), u * spin);
    s.setScalar(i === 0 && t >= t0 && (u < 1 || stay) ? size : 0);
  };

/** A painted stream of light (the approved fx-water-stream jet, drawn as light) along `path` (0..1, in board
 * space), its visible stretch [tail, head] given by `span(t)`: wisps of thought, life drawn out, a sight line
 * bending round a corner. A bright core runs inside a wider, softer sheath. Without the art (or on low quality, the
 * sheath) it falls back to `fallback`. */
function PaintedStream(p: {
  c: Clock;
  path: (u: number, out: THREE.Vector3) => THREE.Vector3;
  color: string;
  core?: string;
  width: number;
  span: (t: number) => [number, number];
  fade?: (t: number) => number;
  shape?: (u: number) => number;
  fallback?: ReactNode;
}) {
  if (!fxUrl('fx-water-stream')) return <>{p.fallback ?? null}</>;
  return <StreamRibbons {...p} />;
}
function StreamRibbons({
  c,
  path,
  color,
  core = '#ffffff',
  width,
  span,
  fade = () => 1,
  shape = (u) => 0.4 + 0.6 * Math.sin(Math.PI * THREE.MathUtils.clamp(u, 0, 1)) ** 0.5,
}: {
  c: Clock;
  path: (u: number, out: THREE.Vector3) => THREE.Vector3;
  color: string;
  core?: string;
  width: number;
  span: (t: number) => [number, number];
  fade?: (t: number) => number;
  shape?: (u: number) => number;
}) {
  const jet = useLoader(THREE.TextureLoader, fxUrl('fx-water-stream')!);
  useMemo(() => (jet.colorSpace = THREE.SRGBColorSpace), [jet]);
  const camera = useThree((st) => st.camera);
  const ribbons = useMemo(() => [new Ribbon(jet, color, 40, true), new Ribbon(jet, core, 40, true)], [jet, color, core]);
  useEffect(() => () => ribbons.forEach((r) => r.dispose()), [ribbons]);
  const row = useRef(0);
  // the ribbons sit in the effect's own group, so the board-space path needs no transform here
  const world = (u: number) => path(u, new THREE.Vector3());
  useT(c, (t) => {
    const [tail, head] = reducedMotion ? [0, 1] : span(t);
    const scroll = reducedMotion ? 0 : t * c.secs * 2.4;
    row.current = reducedMotion ? 0 : Math.floor(t * c.secs * 30) % STREAM_ROWS;
    const k = fade(t);
    ribbons[0].place(world, tail, head, width, camera, row.current, scroll, head > tail ? 0.9 * k : 0, shape);
    ribbons[1].place(world, tail, head, width * 0.35, camera, (row.current + 3) % STREAM_ROWS, scroll * 1.4, head > tail && !fxQuality.low ? 0.8 * k : 0, shape);
  });
  return (
    <>
      {ribbons.map((r, i) => (
        <primitive key={i} object={r.mesh} />
      ))}
    </>
  );
}
/** An arc from `a` to `b`, lifted by `lift` and bowed sideways by `bow`. */
const arcPath =
  (a: Vec, b: Vec, lift: number, bow = 0) =>
  (u: number, out: THREE.Vector3) => {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dz) || 1;
    const w = Math.sin(Math.PI * u);
    return out.set(lerp(a[0], b[0], u) - (dz / len) * bow * w, lerp(a[1], b[1], u) + lift * w, lerp(a[2], b[2], u) + (dx / len) * bow * w);
  };

// ---------------------------------------------------------------------------------------- Classic Grimoire pieces

/** A sector's outline gliding from one sector to another (Swap Sectors). */
function SlideFrame({ c, from, to, half, color, lift }: { c: Clock; from: Vec; to: Vec; half: number; color: string; lift: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial(add(color)), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const m = ref.current;
    if (!m) return;
    const u = ease(THREE.MathUtils.clamp((t - 0.15) / 0.6, 0, 1));
    m.position.set(lerp(from[0], to[0], u), from[1] + lift, lerp(from[2], to[2], u));
    m.scale.setScalar(half * Math.SQRT2);
    mat.opacity = 0.9 * env(t, 0.1, 0.25);
  });
  return <mesh ref={ref} geometry={G.square} material={mat} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} />;
}

/** A dark curtain standing on an edge, unfurling upward (Wall of Shadow). */
function Veil({ c, at, yaw }: { c: Clock; at: Vec; yaw: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#1c1b0e', transparent: true, depthWrite: false, side: THREE.DoubleSide }), []);
  const rim = useMemo(() => new THREE.MeshBasicMaterial(add(GRIMOIRE_OLIVE)), []);
  const top = useRef<THREE.Mesh>(null);
  useEffect(
    () => () => {
      mat.dispose();
      rim.dispose();
    },
    [mat, rim],
  );
  useT(c, (t) => {
    const k = ease(Math.min(1, t * 2.5));
    const h = 0.4 * k;
    ref.current?.scale.set(0.5, h, 1);
    ref.current?.position.set(at[0], at[1] - 0.4 + h, at[2]);
    top.current?.position.set(at[0], at[1] - 0.4 + h * 2, at[2]);
    mat.opacity = 0.75 * env(t, 0.1, 0.4);
    rim.opacity = 0.9 * env(t, 0.1, 0.4);
  });
  return (
    <group>
      <mesh ref={ref} geometry={G.plane} material={mat} rotation={[0, yaw, 0]} renderOrder={2} />
      <mesh ref={top} geometry={G.beam} material={rim} rotation={[0, 0, Math.PI / 2]} scale={[0.012, 1, 0.012]} renderOrder={3} />
    </group>
  );
}

/** A padlock hasp whose shackle springs open and falls away (Remove Lock). */
function Hasp({ c, at, yaw }: { c: Clock; at: Vec; yaw: number }) {
  const shackle = useRef<THREE.Mesh>(null);
  const body = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial(add(GRIMOIRE_GOLD)), []);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const open = smooth(0.25, 0.5, t);
    shackle.current?.position.set(0, 0.1 + open * 0.06 - smooth(0.6, 1, t) * 0.25, 0);
    shackle.current?.rotation.set(0, open * 1.1, 0);
    body.current?.scale.setScalar(1 - smooth(0.7, 1, t) * 0.3);
    mat.opacity = 0.9 * env(t, 0.1, 0.4);
  });
  return (
    <group position={at} rotation={[0, yaw, 0]}>
      <mesh ref={body} geometry={G.item} material={mat} scale={1} />
      <mesh ref={shackle} geometry={G.link} material={mat} scale={1.6} position={[0, 0.1, 0]} />
    </group>
  );
}

/** A pane of light standing in front of the caster, facing the attacker, flashing with a glint (Reflection). */
function Mirror({ c, at, to }: { c: Clock; at: Vec; to: Vec }) {
  const pane = useRef<THREE.Mesh>(null);
  const glint = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial(add('#fff4c8')), []);
  const edge = useMemo(() => new THREE.MeshBasicMaterial(add(GRIMOIRE_GOLD)), []);
  useEffect(
    () => () => {
      mat.dispose();
      edge.dispose();
    },
    [mat, edge],
  );
  const yaw = Math.atan2(to[0] - at[0], to[2] - at[2]);
  useT(c, (t) => {
    const k = env(t, 0.1, 0.5);
    pane.current?.scale.set(0.2 * (0.6 + ease(Math.min(1, t * 4)) * 0.4), 0.3, 1);
    glint.current?.position.set((smooth(0.1, 0.6, t) * 2 - 1) * 0.28, 0, 0.01);
    mat.opacity = 0.35 * k;
    edge.opacity = 0.95 * k;
  });
  return (
    <group position={[at[0] + Math.sin(yaw) * 0.35, at[1] + 0.05, at[2] + Math.cos(yaw) * 0.35]} rotation={[0, yaw, 0]}>
      <mesh ref={pane} geometry={G.plane} material={mat} renderOrder={2} />
      <mesh ref={glint} geometry={G.plane} material={edge} scale={[0.02, 0.32, 1]} rotation={[0, 0, 0.5]} renderOrder={3} />
    </group>
  );
}

/** A grimacing face drawn once on a canvas (Ugly): slanted eyes, a jagged mouth. */
let faceTex: THREE.Texture | null = null;
function face(): THREE.Texture {
  if (faceTex) return faceTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.arc(64, 64, 54, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.moveTo(30, 44);
  g.lineTo(52, 54);
  g.moveTo(98, 44);
  g.lineTo(76, 54);
  g.moveTo(34, 88);
  for (let i = 0; i < 7; i++) g.lineTo(34 + (i + 1) * 10, 88 + (i % 2 ? 4 : -10));
  g.stroke();
  faceTex = new THREE.CanvasTexture(cv);
  return faceTex;
}
function Face({ c, at }: { c: Clock; at: Vec }) {
  const ref = useRef<THREE.Sprite>(null);
  const mat = useMemo(() => new THREE.SpriteMaterial({ map: face(), color: GRIMOIRE_GOLD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  useT(c, (t) => {
    const pop = ease(Math.min(1, t * 5));
    const jitter = reducedMotion ? 0 : Math.sin(t * 60) * 0.02 * (1 - t);
    ref.current?.scale.setScalar(0.1 + pop * 0.5);
    ref.current?.position.set(at[0] + jitter, at[1] + t * 0.1, at[2]);
    mat.opacity = env(t, 0.08, 0.4);
  });
  return <sprite ref={ref} position={at} material={mat} renderOrder={4} />;
}

/** Plays one spell effect, after its delay; calls `done` when finished. */
function Spell({ fx, done }: { fx: SpellFx; done: () => void }) {
  const c = useMemo<Clock>(() => ({ secs: SPELL_SECS[fx.effect], start: null, hold: 0.45 }), [fx.effect]);
  const finished = useRef(false);
  useEffect(() => moment(fx.effect, 'start'), [fx.effect]);
  useFrame(({ clock }) => {
    if (finished.current) return;
    const t = tOf(c, clock.elapsedTime);
    if ((!reducedMotion && t >= 1) || (reducedMotion && clock.elapsedTime - c.start! > 1.2)) {
      finished.current = true;
      moment(fx.effect, 'end');
      done();
    }
  });
  return (
    <Suspense fallback={null}>
      <group scale={fx.scale ?? 1}>{layers(fx, c)}</group>
    </Suspense>
  );
}

export function SpellView({ fx, done }: { fx: SpellFx; done: () => void }) {
  return (
    <Delayed secs={fx.delay}>
      <Spell fx={fx} done={done} />
    </Delayed>
  );
}
