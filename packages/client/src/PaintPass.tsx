// Painterly rendering exploration (wiz-war-8ew.48): post-processes the 3D scene so it reads like the painted cards and
// fx flipbooks. The Look setting (Settings > Graphics, ?paint= for the page) picks the mode; loaded lazily when a look
// is on; Ctrl+Shift+P cycles the modes for this page (dev toggle).
// One uber shader per pass with the mode as a uniform, so switching modes never recompiles anything.
// The scene is drawn into a multisampled target (premultiplied colour, as the alpha canvas expects), filtered, and
// written to the canvas with its depth, so objects on PAINT_CRISP_LAYER can then be drawn on top unfiltered.
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { crispObjects, PAINT_CRISP_LAYER, PAINT_MODES, paintTuning, type PaintMode } from './paintFlag';

export { PAINT_MODES, type PaintMode };
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const url = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
// ?paintHalf=0|1 overrides the Kuwahara resolution (default: half)
const halfParam = url.get('paintHalf');

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const TENSOR = `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
vec3 s(float x, float y) { return min(texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb, vec3(4.0)); }
void main() {
  vec3 gx = (-s(-1.,-1.) - 2.0 * s(-1.,0.) - s(-1.,1.) + s(1.,-1.) + 2.0 * s(1.,0.) + s(1.,1.)) * 0.25;
  vec3 gy = (-s(-1.,-1.) - 2.0 * s(0.,-1.) - s(1.,-1.) + s(-1.,1.) + 2.0 * s(0.,1.) + s(1.,1.)) * 0.25;
  gl_FragColor = vec4(dot(gx, gx), dot(gy, gy), dot(gx, gy), 1.0);
}`;

// anisotropic Kuwahara with polynomial sector weights (Kyprianidis et al. 2011)
const KUWAHARA = `
#include <packing>
uniform sampler2D tSrc; uniform sampler2D tTensor; uniform sampler2D tDepth; uniform vec2 uTexel; uniform float uRadius;
uniform float uNear; uniform float uFar; uniform vec3 uFalloff; varying vec2 vUv;
const int MAXR = 6;
void main() {
  // detail-adaptive radius: full at uFalloff.x world units from the camera or nearer, shrinking with distance (exponent
  // uFalloff.y, never below uFalloff.z of it), so far walls, tokens and runes keep their edges
  float z = -perspectiveDepthToViewZ(texture2D(tDepth, vUv).x, uNear, uFar);
  float R = uRadius * (uFalloff.x > 0.0 ? clamp(pow(uFalloff.x / max(z, 0.01), uFalloff.y), uFalloff.z, 1.0) : 1.0);
  if (R < 0.75) { gl_FragColor = texture2D(tSrc, vUv); return; }
  vec3 g = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) g += texture2D(tTensor, vUv + vec2(i, j) * uTexel * 2.0).xyz;
  g /= 9.0;
  float root = sqrt(max(0.0, (g.x - g.y) * (g.x - g.y) + 4.0 * g.z * g.z));
  float l1 = 0.5 * (g.x + g.y + root), l2 = 0.5 * (g.x + g.y - root);
  vec2 t = vec2(l1 - g.x, -g.z);
  t = length(t) > 1e-6 ? normalize(t) : vec2(0.0, 1.0);
  float phi = -atan(t.y, t.x);
  float A = l1 + l2 > 1e-6 ? (l1 - l2) / (l1 + l2) : 0.0;
  float a = R * clamp(1.0 + A, 0.1, 2.0), b = R * clamp(1.0 / (1.0 + A), 0.1, 2.0);
  float c = cos(phi), sn = sin(phi);
  mat2 SR = mat2(0.5 / a, 0.0, 0.0, 0.5 / b) * mat2(c, -sn, sn, c);
  int mx = int(min(float(MAXR), sqrt(a * a * c * c + b * b * sn * sn)));
  int my = int(min(float(MAXR), sqrt(a * a * sn * sn + b * b * c * c)));
  float zeta = 2.0 / R, zc = 0.58, sz = sin(zc), eta = (zeta + cos(zc)) / (sz * sz);
  vec4 m[8]; vec3 s[8];
  for (int k = 0; k < 8; k++) { m[k] = vec4(0.0); s[k] = vec3(0.0); }
  float alpha = 0.0, aw = 0.0;
  for (int y = -MAXR; y <= MAXR; y++) {
    if (y < -my || y > my) continue;
    for (int x = -MAXR; x <= MAXR; x++) {
      if (x < -mx || x > mx) continue;
      vec2 v = SR * vec2(x, y);
      if (dot(v, v) > 0.25) continue;
      vec4 col = texture2D(tSrc, vUv + vec2(x, y) * uTexel);
      vec3 cc = min(col.rgb, vec3(4.0));
      float w[8]; float z; float sum = 0.0;
      float vxx = zeta - eta * v.x * v.x, vyy = zeta - eta * v.y * v.y;
      z = max(0.0, v.y + vxx); w[0] = z * z; z = max(0.0, -v.x + vyy); w[2] = z * z;
      z = max(0.0, -v.y + vxx); w[4] = z * z; z = max(0.0, v.x + vyy); w[6] = z * z;
      vec2 r = 0.70710678 * vec2(v.x - v.y, v.x + v.y);
      vxx = zeta - eta * r.x * r.x; vyy = zeta - eta * r.y * r.y;
      z = max(0.0, r.y + vxx); w[1] = z * z; z = max(0.0, -r.x + vyy); w[3] = z * z;
      z = max(0.0, -r.y + vxx); w[5] = z * z; z = max(0.0, r.x + vyy); w[7] = z * z;
      for (int k = 0; k < 8; k++) sum += w[k];
      float gw = exp(-3.125 * dot(v, v)) / max(sum, 1e-6);
      for (int k = 0; k < 8; k++) { float wk = w[k] * gw; m[k] += vec4(cc * wk, wk); s[k] += cc * cc * wk; }
      float ga = exp(-3.125 * dot(v, v)); alpha += col.a * ga; aw += ga;
    }
  }
  vec4 o = vec4(0.0);
  for (int k = 0; k < 8; k++) {
    if (m[k].w <= 0.0) continue;
    vec3 mu = m[k].rgb / m[k].w;
    vec3 var = abs(s[k] / m[k].w - mu * mu);
    float wk = 1.0 / (1.0 + pow(8000.0 * (var.r + var.g + var.b), 4.0));
    o += vec4(mu * wk, wk);
  }
  gl_FragColor = vec4(o.w > 0.0 ? o.rgb / o.w : texture2D(tSrc, vUv).rgb, aw > 0.0 ? alpha / aw : 1.0);
}`;

// mode: 0 off, 1 kuwahara, 2 paper, 3 toon, 4 watercolour, 5 hybrid. Works in display space (tone mapped, sRGB),
// unpremultiplied, and writes premultiplied colour plus the scene depth.
const FINAL = `
#include <packing>
uniform sampler2D tScene; uniform sampler2D tPaint; uniform sampler2D tDepth; uniform sampler2D tRamp;
uniform int uMode; uniform float uTime; uniform vec2 uTexel; uniform vec2 uRes; uniform float uNear; uniform float uFar;
uniform vec2 uPaintTexel; uniform float uHold; uniform float uSharpen; uniform vec3 uFalloff;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
vec4 disp(vec4 c) {
  vec3 rgb = c.a > 0.002 ? c.rgb / c.a : vec3(0.0);
  rgb = linearToOutputTexel(vec4(toneMapping(rgb), 1.0)).rgb;
  return vec4(rgb, c.a);
}
vec4 scene(vec2 uv) { return disp(texture2D(tScene, uv)); }
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float viewZ(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
float depthEdge(vec2 uv, float px) {
  float d = viewZ(uv);
  float e = abs(viewZ(uv + vec2(px, 0) * uTexel) - d) + abs(viewZ(uv - vec2(px, 0) * uTexel) - d)
          + abs(viewZ(uv + vec2(0, px) * uTexel) - d) + abs(viewZ(uv - vec2(0, px) * uTexel) - d);
  return smoothstep(0.04, 0.16, e / max(d, 0.5));
}
float lumEdge(vec2 uv, float px) {
  float l = lum(scene(uv).rgb);
  float e = abs(lum(scene(uv + vec2(px, 0) * uTexel).rgb) - l) + abs(lum(scene(uv + vec2(0, px) * uTexel).rgb) - l);
  return smoothstep(0.08, 0.35, e);
}
vec3 paper(vec3 col, vec2 px, float edge, float k) {
  float grain = fbm(px / 2.5);
  float weave = sin(px.x * 1.7) * sin(px.y * 1.7);
  float m = (grain - 0.5) * 0.16 + weave * 0.03;
  return col * (1.0 + m * k * (1.0 - 0.7 * edge));
}
vec4 brush(vec2 uv, vec2 px, float amt) {
  // short strokes: a smear along a slowly turning direction, by an amount that varies stroke to stroke
  float ang = 0.6 + 1.2 * noise(px / 180.0);
  vec2 dir = vec2(cos(ang), sin(ang));
  vec2 q = vec2(dot(px, dir), dot(px, vec2(-dir.y, dir.x)));
  float n = noise(vec2(q.x / 22.0, q.y / 3.0)) - 0.5;
  return scene(uv + dir * n * amt * uTexel);
}
vec3 inked(vec3 col, float ink) { return mix(col, vec3(0.16, 0.10, 0.06), ink); }
vec3 toon(vec3 col) {
  float l = lum(col);
  vec3 r = texture2D(tRamp, vec2(clamp(l, 0.0, 1.0), 0.5)).rgb;
  // luminance in four soft steps; the painted ramp only tints each band (cool shadows, warm lights)
  float q = (floor(l * 4.0) + smoothstep(0.3, 0.7, fract(l * 4.0))) / 4.0;
  return col / max(l, 0.02) * q * mix(vec3(1.0), r / max(lum(r), 0.02), 0.3);
}
void main() {
  vec2 px = vUv * uRes;
  vec2 uv = vUv;
  vec4 c;
  if (uMode == 4) {
    vec2 w = vec2(noise(px / 40.0 + uTime * 0.25), noise(px / 40.0 + 31.0 + uTime * 0.25)) - 0.5;
    uv += w * 3.0 * uTexel;
  }
  if (uMode == 1 || uMode == 5) {
    vec4 pc = texture2D(tPaint, uv);
    if (uSharpen > 0.0) {
      // light unsharp mask on the filtered image (its own pixel grid), so the strokes read crisper without halos
      vec4 n = texture2D(tPaint, uv + vec2(uPaintTexel.x, 0.0)) + texture2D(tPaint, uv - vec2(uPaintTexel.x, 0.0))
             + texture2D(tPaint, uv + vec2(0.0, uPaintTexel.y)) + texture2D(tPaint, uv - vec2(0.0, uPaintTexel.y));
      pc.rgb = max(pc.rgb + uSharpen * (pc.rgb - 0.25 * n.rgb), 0.0);
    }
    c = disp(pc);
    if (uHold > 0.0) {
      // hold edges: the unfiltered scene back in on strong contrast and depth edges, more so far away
      float far = uFalloff.x > 0.0 ? 1.0 - clamp(pow(uFalloff.x / max(viewZ(uv), 0.01), uFalloff.y), 0.0, 1.0) : 0.5;
      float e = max(lumEdge(uv, 1.0), depthEdge(uv, 1.0));
      c.rgb = mix(c.rgb, scene(uv).rgb, uHold * e * (0.35 + 0.65 * far));
    }
  }
  else if (uMode == 2) c = brush(uv, px, 5.0);
  else c = scene(uv);
  vec3 col = c.rgb;
  if (uMode == 1) col = paper(col, px, 0.0, 0.35);
  else if (uMode == 2) col = paper(col, px, lumEdge(uv, 1.0), 1.0);
  else if (uMode == 3) col = inked(toon(col), 0.85 * max(depthEdge(uv, 1.5), 0.6 * lumEdge(uv, 1.0)));
  else if (uMode == 4) {
    vec3 b = vec3(0.0);
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; b += scene(uv + vec2(cos(a), sin(a)) * 4.0 * uTexel).rgb; }
    b /= 8.0;
    float l = lum(col);
    col = mix(col, b, 0.35 * noise(px / 30.0));
    col *= 1.0 - 0.45 * smoothstep(0.03, 0.25, length(col - b));
    col *= 1.0 - (1.0 - l) * 0.3 * (fbm(px / 1.6) - 0.35);
    col = mix(col, vec3(0.94, 0.89, 0.80), 0.10 * fbm(px / 90.0));
    col = mix(vec3(lum(col)), col, 0.85);
  } else if (uMode == 5) col = inked(paper(col, px, 0.0, 0.6), 0.45 * depthEdge(uv, 1.5));
  float a = c.a;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0) * a, a);
  gl_FragDepth = texture2D(tDepth, vUv).x;
}`;

function rampTexture() {
  // a painted four-band ramp: cool plum shadow, warm umber, ochre mid, cream light, soft steps
  const stops: [number, [number, number, number]][] = [
    [0, [40, 28, 44]],
    [0.22, [92, 62, 52]],
    [0.5, [176, 140, 96]],
    [0.8, [236, 214, 170]],
    [1, [255, 246, 222]],
  ];
  const n = 64;
  const d = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    const band = Math.floor(x * 4 + 0.5) / 4;
    const t = x + (band - x) * 0.75;
    let k = 0;
    while (k < stops.length - 2 && stops[k + 1][0] < t) k++;
    const [t0, c0] = stops[k];
    const [t1, c1] = stops[k + 1];
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    for (let j = 0; j < 3; j++) d[i * 4 + j] = c0[j] + (c1[j] - c0[j]) * f;
    d[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(d, n, 1);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// GPU time of the scene and of the paint passes (EXT_disjoint_timer_query_webgl2, where the browser has it), averaged
// over the frames since the last read: what perf3d and the exploration's measurements report
type GpuTimes = { sceneMs: number; paintMs: number; frames: number } | null;
const timer = (() => {
  let gl2: WebGL2RenderingContext | null = null;
  let ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  const pending: { q: WebGLQuery; k: 'sceneMs' | 'paintMs' }[] = [];
  let sum = { sceneMs: 0, paintMs: 0, frames: 0 };
  const poll = () => {
    while (gl2 && pending.length) {
      const { q, k } = pending[0];
      if (!gl2.getQueryParameter(q, gl2.QUERY_RESULT_AVAILABLE)) break;
      if (!gl2.getParameter(ext!.GPU_DISJOINT_EXT)) sum[k] += gl2.getQueryParameter(q, gl2.QUERY_RESULT) / 1e6;
      if (k === 'paintMs') sum.frames++;
      gl2.deleteQuery(q);
      pending.shift();
    }
  };
  return {
    init(c: WebGL2RenderingContext) {
      gl2 = c;
      ext = c.getExtension('EXT_disjoint_timer_query_webgl2');
    },
    time(k: 'sceneMs' | 'paintMs', f: () => void) {
      if (!gl2 || !ext || pending.length > 40) return f();
      const q = gl2.createQuery()!;
      gl2.beginQuery(ext.TIME_ELAPSED_EXT, q);
      f();
      gl2.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push({ q, k });
      poll();
    },
    read(): GpuTimes {
      poll();
      if (!ext) return null;
      const n = Math.max(1, sum.frames);
      const r = { sceneMs: +(sum.sceneMs / n).toFixed(2), paintMs: +(sum.paintMs / n).toFixed(2), frames: sum.frames };
      sum = { sceneMs: 0, paintMs: 0, frames: 0 };
      return r;
    },
  };
})();

/**
 * Detail-adaptive tuning of the Kuwahara looks (Owyn: Hybrid blurred the board from afar). ref/exp/min: the radius
 * shrinks past `ref` world units from the camera as (ref/z)^exp, down to `min` of itself (ref 0: no falloff); hold:
 * the unfiltered scene back in on edges; sharpen: unsharp-mask amount; fullFar: past this camera distance the filter
 * runs at full resolution with `farRadius`. ?paintSharp=<name> picks one for comparison.
 */
const SHARP = {
  current: { ref: 0, exp: 1, min: 1, hold: 0, sharpen: 0, fullFar: 0, farRadius: 4 },
  depth: { ref: 8, exp: 0.8, min: 0.35, hold: 0, sharpen: 0, fullFar: 0, farRadius: 4 },
  hold: { ref: 8, exp: 0.8, min: 0.35, hold: 0.55, sharpen: 0.35, fullFar: 0, farRadius: 4 },
  full: { ref: 8, exp: 0.8, min: 0.35, hold: 0.55, sharpen: 0.35, fullFar: 14, farRadius: 2.5 },
  // Hybrid (wiz-war-4zxb): the brush radius in CSS pixels (scaled by the DPR, so capped phones aren't blurrier), run at
  // native resolution on small canvases below 1.75 DPR, a firmer edge hold and unsharp mask
  crisp: { ref: 8, exp: 0.8, min: 0.35, hold: 0.7, sharpen: 0.5, fullFar: 14, farRadius: 2.5 },
};
/** Hybrid's brush radius in CSS pixels at the full-resolution radius (?paintCss= overrides it for comparison) */
/** Hybrid runs at native resolution up to this many drawing-buffer pixels (phones, the Library stage); bigger
 * canvases stay at half resolution with the DPR-scaled radius, so the pass costs no more than before */
const NATIVE_MAX_PIXELS = 1_100_000;
const HYBRID_CSS_RADIUS = Number(url.get('paintCss')) || 2;
type SharpName = keyof typeof SHARP;
const sharpParam = url.get('paintSharp');
const tmpDir = new THREE.Vector3();

const modeIndex = (m: PaintMode) => PAINT_MODES.indexOf(m);
// the dev toggle (Ctrl+Shift+P) and scripts override the setting for this page without saving it
const state: { override: PaintMode | null; painted: number; sharp: SharpName } = { override: null, painted: 0, sharp: sharpParam && sharpParam in SHARP ? (sharpParam as SharpName) : 'full' };
declare global {
  interface Window {
    /** get: the look drawn; painted: frames drawn with a look on so far (e2e: the pass is still running) */
    __wizwarPaint?: { get: () => PaintMode; set: (m: PaintMode | null) => void; painted: () => number; gpu: () => GpuTimes; sharp: (n: string) => void };
  }
}

/** Draws the scene with the painterly `mode` (from the Look setting). The Kuwahara runs at half resolution (radius
 * 3, the cheaper tuning) unless `half` is false or ?paintHalf=0. */
export default function PaintPass({ mode: chosen, half: halfProp = true }: { mode: PaintMode; half?: boolean }) {
  const { gl: renderer } = useThree();
  // software GL (SwiftShader, llvmpipe: no GPU) can't afford the Kuwahara: those looks draw as Paper there
  const soft = useMemo(() => {
    const c = renderer.getContext();
    const info = c.getExtension('WEBGL_debug_renderer_info');
    return (paintTuning.soft = /swiftshader|llvmpipe|software/i.test(String(c.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : c.RENDERER))));
  }, [renderer]);
  const look = (): PaintMode => {
    const m = state.override ?? chosen;
    return soft && (m === 'kuwahara' || m === 'hybrid') ? 'paper' : m;
  };
  const { gl, scene, camera, raycaster } = useThree();
  const p = useMemo(() => {
    // half float keeps the scene's HDR for the tone mapping; GPUs that can't draw into it (software GL) get 8-bit
    const half = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
    const make = (opts?: THREE.RenderTargetOptions) => new THREE.WebGLRenderTarget(1, 1, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, ...opts });
    const depth = new THREE.DepthTexture(1, 1);
    const sceneRT = make({ samples: 4, depthTexture: depth });
    const tensorRT = make();
    const paintRT = make();
    const quad = (frag: string, uniforms: Record<string, THREE.IUniform>, toneMapped = false) =>
      new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: !!toneMapped, blending: THREE.NoBlending, toneMapped }),
      );
    const tensor = quad(TENSOR, { tSrc: { value: sceneRT.texture }, uTexel: { value: new THREE.Vector2() } });
    const falloff = new THREE.Vector3();
    const kuwahara = quad(KUWAHARA, {
      tSrc: { value: sceneRT.texture },
      tTensor: { value: tensorRT.texture },
      tDepth: { value: depth },
      uTexel: { value: new THREE.Vector2() },
      uRadius: { value: 4 },
      uNear: { value: 0.1 },
      uFar: { value: 100 },
      uFalloff: { value: falloff },
    });
    const final = quad(
      FINAL,
      {
        tScene: { value: sceneRT.texture },
        tPaint: { value: paintRT.texture },
        tDepth: { value: depth },
        tRamp: { value: rampTexture() },
        uMode: { value: 0 },
        uTime: { value: 0 },
        uTexel: { value: new THREE.Vector2() },
        uRes: { value: new THREE.Vector2() },
        uNear: { value: 0.1 },
        uFar: { value: 100 },
        uPaintTexel: { value: new THREE.Vector2() },
        uHold: { value: 0 },
        uSharpen: { value: 0 },
        uFalloff: { value: falloff },
      },
      true,
    );
    // the shader writes the scene's depth; GL only writes depth with the test on, so it always passes
    Object.assign(final.material, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    for (const q of [tensor, kuwahara, final]) q.frustumCulled = false;
    return { sceneRT, tensorRT, paintRT, depth, tensor, kuwahara, final, ortho };
  }, [gl]);

  useEffect(() => {
    const info = gl.info.autoReset;
    gl.info.autoReset = false; // count every pass of a frame, not just the last (perf3d reads renderer.info)
    raycaster.layers.enable(PAINT_CRISP_LAYER);
    if (gl.capabilities.isWebGL2) timer.init(gl.getContext() as WebGL2RenderingContext);
    window.__wizwarPaint = {
      get: look,
      set: (m) => void (state.override = m),
      painted: () => state.painted,
      gpu: () => timer.read(),
      sharp: (n) => void (n in SHARP && (state.sharp = n as SharpName)),
    };
    const key = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.shiftKey || e.code !== 'KeyP' || (e.target as HTMLElement)?.closest?.('input, textarea')) return;
      state.override = PAINT_MODES[(modeIndex(look()) + 1) % PAINT_MODES.length];
      console.info(`paint: ${state.override}`);
    };
    addEventListener('keydown', key);
    // compile the three programs off the first frame (in parallel where the browser can), so a switch never stalls
    const s = new THREE.Scene();
    s.add(p.tensor, p.kuwahara, p.final);
    const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback : (f: () => void) => setTimeout(f, 50);
    let live = true;
    idle(() => live && void gl.compileAsync(s, p.ortho).catch(() => {}));
    return () => {
      live = false;
      gl.info.autoReset = info;
      for (const o of crispObjects) o.layers.set(0);
      removeEventListener('keydown', key);
      delete window.__wizwarPaint;
      for (const rt of [p.sceneRT, p.tensorRT, p.paintRT]) rt.dispose();
      for (const q of [p.tensor, p.kuwahara, p.final]) {
        q.geometry.dispose();
        (q.material as THREE.Material).dispose();
      }
    };
  }, [gl, raycaster, p]);

  useFrame(({ clock }) => {
    if (gl.info.autoReset === false) gl.info.reset();
    const mode = modeIndex(look());
    for (const o of crispObjects) o.layers.set(PAINT_CRISP_LAYER);
    if (mode <= 0) {
      gl.setRenderTarget(null);
      const mask = camera.layers.mask;
      camera.layers.enable(PAINT_CRISP_LAYER);
      timer.time('sceneMs', () => gl.render(scene, camera));
      camera.layers.mask = mask;
      timer.time('paintMs', () => {});
      return;
    }
    const buf = gl.getDrawingBufferSize(new THREE.Vector2());
    const w = buf.x,
      h = buf.y;
    if (p.sceneRT.width !== w || p.sceneRT.height !== h) p.sceneRT.setSize(w, h);
    const half = halfParam !== null ? halfParam === '1' : halfProp;
    state.painted++;
    // scene without the crisp layer
    const layers = camera.layers.mask;
    camera.layers.disable(PAINT_CRISP_LAYER);
    gl.setRenderTarget(p.sceneRT);
    timer.time('sceneMs', () => gl.render(scene, camera));
    camera.layers.mask = layers;
    timer.time('paintMs', () => post(mode, w, h, half, clock.elapsedTime));
    // the crisp layer, drawn unfiltered over the painted scene, hidden where the scene is in front
    const auto = gl.autoClear;
    gl.autoClear = false;
    camera.layers.set(PAINT_CRISP_LAYER);
    const bg = scene.background;
    scene.background = null;
    gl.render(scene, camera);
    scene.background = bg;
    camera.layers.mask = layers;
    gl.autoClear = auto;
  }, 1);

  function post(mode: number, w: number, h: number, halfWanted: boolean, time: number) {
    // Hybrid uses the crisp tuning unless ?paintSharp= picked one; Kuwahara keeps the chosen (default full) one
    const hybridCrisp = mode === 5 && !sharpParam && !paintTuning.cheap;
    const sh = SHARP[hybridCrisp ? 'crisp' : state.sharp];
    const dpr = gl.getPixelRatio();
    const cam = camera as THREE.PerspectiveCamera;
    // how far the camera is from the board (along its view to the table plane): zoomed out, the filter runs at full
    // resolution with a smaller radius, since half resolution is much of the blur at a distance
    const dir = cam.getWorldDirection(tmpDir);
    const dist = dir.y < -0.05 ? cam.position.y / -dir.y : cam.position.length();
    const zoomedOut = sh.fullFar > 0 && dist > sh.fullFar;
    // Hybrid: native resolution only on small canvases (zoom doesn't matter: its radius is already small), else half
    const half = hybridCrisp && halfParam === null ? dpr >= 1.75 || w * h > NATIVE_MAX_PIXELS : halfWanted && !zoomedOut;
    const kw = half ? Math.ceil(w / 2) : w,
      kh = half ? Math.ceil(h / 2) : h;
    if (mode === 1 || mode === 5) {
      if (p.tensorRT.width !== kw || p.tensorRT.height !== kh) {
        p.tensorRT.setSize(kw, kh);
        p.paintRT.setSize(kw, kh);
      }
      // half resolution: taps two scene pixels apart, radius 3 (in those taps); full: radius 4, one pixel apart
      const step = half ? 2 : 1;
      (p.tensor.material as THREE.ShaderMaterial).uniforms.uTexel.value.set(step / w, step / h);
      gl.setRenderTarget(p.tensorRT);
      gl.render(p.tensor, p.ortho);
      const ku = (p.kuwahara.material as THREE.ShaderMaterial).uniforms;
      ku.uTexel.value.set(step / w, step / h);
      ku.uRadius.value = hybridCrisp ? Math.min(4, (HYBRID_CSS_RADIUS * dpr) / step) : half ? 3 : zoomedOut ? sh.farRadius : 4;
      ku.uNear.value = cam.near;
      ku.uFar.value = cam.far;
      ku.uFalloff.value.set(sh.ref, sh.exp, sh.min);
      gl.setRenderTarget(p.paintRT);
      gl.render(p.kuwahara, p.ortho);
    }
    const u = (p.final.material as THREE.ShaderMaterial).uniforms;
    u.uMode.value = mode;
    u.uTime.value = reducedMotion ? 0 : time;
    u.uTexel.value.set(1 / w, 1 / h);
    u.uRes.value.set(w, h);
    u.uPaintTexel.value.set(half ? 2 / w : 1 / w, half ? 2 / h : 1 / h);
    u.uHold.value = sh.hold;
    u.uSharpen.value = sh.sharpen;
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    gl.setRenderTarget(null);
    gl.clear(true, true, true);
    const auto = gl.autoClear;
    gl.autoClear = false;
    gl.render(p.final, p.ortho);
    gl.autoClear = auto;
  }
  return null;
}
