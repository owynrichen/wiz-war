// Shader side of the table focus prototype (wiz-war-8ew.50): shared uniforms and the onBeforeCompile patch that
// adds a world-position falloff beyond the play area to any built-in material.
import * as THREE from 'three';
import { getSetting } from './settings';

// the URL parameters reach here through the settings store (settings.ts), which also holds any saved tuning
const num = (k: 'focusStart' | 'focusWidth' | 'focusCurve', d: number) => getSetting(`graphics.${k}`) ?? d;
/**
 * Fade tuning (wiz-war-8ew.50, defaults chosen by Owyn): ?focusStart= where the fade begins, in squares past the
 * play area (0: right at its edge; negative starts inside), ?focusWidth= how many squares it takes (10),
 * ?focusCurve= its ease exponent (1.8; above 1 keeps the props partly visible deeper into the band).
 */
export const focusTune = { start: num('focusStart', 0), width: Math.max(0.1, num('focusWidth', 10)), curve: Math.max(0.1, num('focusCurve', 1.8)) };

export const uniforms = {
  uFocusMode: { value: 0 },
  uFocusCurve: { value: focusTune.curve },
  uFocusCenter: { value: new THREE.Vector2() },
  uFocusHalf: { value: new THREE.Vector2(1, 1) },
  // corner radius, falloff width (squares), how dark the spotlight gets outside
  uFocusShape: { value: new THREE.Vector3(1.2, focusTune.width, 0.08) },
  // set from the scene background
  uFocusBg: { value: new THREE.Color() },
};

const VERT_PARS = 'varying vec2 vFocusW;\n';
const VERT = `
{
  vec4 fw = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
  fw = batchingMatrix * fw;
  #endif
  #ifdef USE_INSTANCING
  fw = instanceMatrix * fw;
  #endif
  vFocusW = (modelMatrix * fw).xz;
}
`;
const FRAG_PARS = `
varying vec2 vFocusW;
uniform int uFocusMode;
uniform float uFocusCurve;
uniform vec2 uFocusCenter;
uniform vec2 uFocusHalf;
uniform vec3 uFocusShape;
uniform vec3 uFocusBg;
`;
const FRAG = `
if (uFocusMode > 0) {
  vec2 p = vFocusW - uFocusCenter;
  if (uFocusMode == 1) {
    // a lamp's pool: a squircle through the play area's corners, warm inside, falling off softly into darkness
    vec2 e = p / (uFocusHalf * 1.12);
    e *= e;
    float d = (sqrt(sqrt(dot(e, e))) - 1.0) * min(uFocusHalf.x, uFocusHalf.y);
    float k = smoothstep(0.0, uFocusShape.y, d);
    vec3 warm = gl_FragColor.rgb * vec3(1.08, 1.0, 0.9);
    gl_FragColor.rgb = mix(warm, gl_FragColor.rgb * uFocusShape.z, k);
  } else {
    // rounded rectangle round the play area, fading to the background beyond
    vec2 q = abs(p) - uFocusHalf + uFocusShape.x;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uFocusShape.x;
    float k = pow(smoothstep(0.0, uFocusShape.y, d), uFocusCurve);
    if (uFocusMode == 2) gl_FragColor.rgb = mix(gl_FragColor.rgb, uFocusBg, k);
    else {
      // fade to transparent so the page background behind the canvas shows through. Opaque materials write
      // premultiplied colour and coverage straight into the (alpha) canvas: no blending, so no sorting; blended
      // ones just lose alpha, which also fades additive glows
      float a = 1.0 - k;
      #ifdef OPAQUE
      gl_FragColor = vec4(gl_FragColor.rgb * a, a);
      #else
      gl_FragColor.a *= a;
      #endif
    }
  }
}
`;

const patched = new WeakSet<THREE.Material>();
const PATCHABLE = (m: THREE.Material) =>
  !(m instanceof THREE.ShaderMaterial) && !(m instanceof THREE.PointsMaterial) && !(m instanceof THREE.SpriteMaterial) && 'isMaterial' in m;

export function patch(m: THREE.Material) {
  if (patched.has(m) || !PATCHABLE(m) || m.onBeforeCompile.toString().includes('vFocusW')) return;
  patched.add(m);
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERT_PARS + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${VERT}`);
    const frag = FRAG_PARS + shader.fragmentShader;
    shader.fragmentShader = frag.includes('#include <fog_fragment>')
      ? frag.replace('#include <fog_fragment>', `#include <fog_fragment>\n${FRAG}`)
      : frag.replace(/}\s*$/, `${FRAG}\n}`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|focus`;
  m.needsUpdate = true;
}
