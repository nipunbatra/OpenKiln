/**
 * Shared shader patches. All kiln materials read the solver state from one
 * texture, so bricks, ash cover and floor always show the same solution.
 */
import * as THREE from 'three';
import { HEAT_MAX, heatLut, noiseTexture } from './textures';

export interface KilnUniforms {
  /** R brick °C, G peak °C, B gas °C, A structure °C, along s. */
  uState: { value: THREE.DataTexture };
  uL: { value: number };
  uFront: { value: number };
  /** Offsets from the front: tail, head, damper, feed length. */
  uRange: { value: THREE.Vector4 };
  /** Two clip planes (normal, constant); a point is hidden where n·p + d > 0. */
  uClipA: { value: THREE.Vector4 };
  uClipB: { value: THREE.Vector4 };
  uHeat: { value: number };
  uCover: { value: number };
  uLut: { value: THREE.DataTexture };
  uTime: { value: number };
}

export const NO_CLIP = new THREE.Vector4(0, 0, 0, -1);

export function makeUniforms(n: number, L: number): KilnUniforms {
  const data = new Uint16Array(n * 4);
  const state = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  state.wrapS = THREE.RepeatWrapping;
  state.minFilter = state.magFilter = THREE.LinearFilter;
  state.needsUpdate = true;
  return {
    uState: { value: state }, uL: { value: L }, uFront: { value: 0 },
    uRange: { value: new THREE.Vector4(-1, 1, 1, 1) },
    uClipA: { value: NO_CLIP.clone() }, uClipB: { value: NO_CLIP.clone() },
    uHeat: { value: 0 }, uCover: { value: 1 }, uLut: { value: heatLut() }, uTime: { value: 0 },
  };
}

const HEAD = /* glsl */`
uniform sampler2D uState; uniform sampler2D uLut;
uniform float uL, uFront, uHeat, uCover, uTime;
uniform vec4 uRange, uClipA, uClipB;
vec4 kilnState(float s) { return texture2D(uState, vec2(s / uL, 0.5)); }
bool clipped(vec3 p) { return dot(uClipA.xyz, p) + uClipA.w > 0.0 || dot(uClipB.xyz, p) + uClipB.w > 0.0; }
float ahead(float s) { return mod(s - uFront - uRange.x, uL) + uRange.x; }
vec3 heatRamp(float T) { return texture2D(uLut, vec2(clamp(T / ${HEAT_MAX.toFixed(1)}, 0.004, 0.996), 0.5)).rgb; }
vec3 kHeat; float kOn;
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 glow(float T) {
  float t = clamp((T - 560.0) / 480.0, 0.0, 1.0);
  return vec3(1.0, 0.16 + 0.34 * t, 0.02 + 0.10 * t) * t * t * 1.9;
}
`;

const RGB_HASH = /* glsl */`
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
uniform sampler2D uNoise;
vec2 flat3(vec3 p) { return (p.xz + p.y * vec2(0.73, 0.61)) / 16.0; }
float vnoise(vec3 p) { return texture2D(uNoise, flat3(p)).g; }
float fbm3(vec3 p) { return texture2D(uNoise, flat3(p)).r; }
// Tilt the shading normal by the slope of a height given in metres
vec3 relief(vec3 n, float h) {
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, n), r2 = cross(n, px);
  float det = dot(px, r1);
  return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
}
float kBump;
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

/** Variation over metres, so that repeated textures do not read as tiles. */
const WEATHER = /* glsl */`{
  float big = fbm3(vWP * vec3(0.23, 0.5, 0.23)), mid = fbm3(vWP * vec3(1.1, 0.6, 1.1) + 13.0);
  diffuseColor.rgb *= 0.70 + 0.42 * big + 0.20 * mid;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.33, 0.255) * (0.8 + 0.4 * mid), 0.45 * (1.0 - smoothstep(0.0, 0.75, vWP.y + (mid - 0.5) * 0.7)));
}
`;

type Mode = 'solid' | 'sweep' | 'cover' | 'brick' | 'block' | 'cap';

function patch(mat: THREE.MeshStandardMaterial, u: KilnUniforms, mode: Mode, section: THREE.Color, soft = false): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uSection: { value: section }, uNoise: { value: noiseTexture() } });
    const inst = mode === 'brick' || mode === 'block' || mode === 'cap';
    let vHead = HEAD + 'varying vec3 vWP; varying float vS;\n';
    let vMain = '';
    if (inst) {
      vHead += `attribute vec4 iA; attribute vec3 iB; varying vec4 vA; varying vec3 vObj; varying vec3 vObjN; varying vec3 vDim;\n`;
      const span = mode === 'cap'
        ? 'bool on = a > uRange.x + 2.0 && a < uRange.z;'
        // Stepped faces at the loading and unloading ends
        : 'float st = iA.z * 0.55 + iA.w * 0.22; bool on = a - uRange.x > st && a < uRange.y - st;';
      vMain = `
        float a = ahead(iA.x); ${span}
        vec3 wc = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        if (clipped(wc)) on = false;
        vObj = position * iB; vObjN = normal; vDim = iB; vA = iA; vS = iA.x + position.x * iB.x;
        ${mode === 'cap' ? 'if (a > -uRange.w && a < 0.0) transformed.y += 0.05;' : ''}
        transformed *= on ? 1.0 : 0.0;`;
    } else if (mode === 'sweep' || mode === 'cover') {
      vHead += 'attribute float aS;\n';
      vMain = 'vS = aS;';
    } else vMain = 'vS = 0.0;';
    sh.vertexShader = vHead + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vMain}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        ${inst ? 'vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;' : 'vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;'}`);

    let fHead = HEAD + RGB_HASH + 'uniform vec3 uSection; varying vec3 vWP; varying float vS;\n';
    if (inst) fHead += 'varying vec4 vA; varying vec3 vObj; varying vec3 vObjN; varying vec3 vDim;\n';
    let color = '', emissive = '';
    const early = inst ? '' : 'if (clipped(vWP)) discard;\n';
    if (mode === 'cover') {
      color = `float a = ahead(vS); float edge = (h11(floor(vS * 7.0)) - 0.5) * 0.3;
        if (uCover < 0.5 || a < uRange.x + 2.2 + edge || a > uRange.z + edge) discard;
        ${WEATHER}
        // Trodden lines, drifts of brick dust, and coal spilt where fuel is fed
        float drift = fbm3(vWP * 0.55 + 21.0), patchy = vnoise(vWP * vec3(0.9, 1.0, 0.9) + 7.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.47, 0.30, 0.225), 0.38 * smoothstep(0.50, 0.78, drift));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.55, 0.49), 0.50 * smoothstep(0.52, 0.80, patchy) * (1.0 - smoothstep(0.50, 0.72, drift)));
        float feed = smoothstep(-uRange.w - 9.0, -uRange.w, a) * (1.0 - smoothstep(4.0, 22.0, a));
        diffuseColor.rgb *= 1.0 - (0.12 + 0.40 * feed) * smoothstep(0.52, 0.86, fbm3(vWP * 1.6 + 60.0));
        float baked = smoothstep(240.0, 900.0, kilnState(vS).r);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.80, 0.72, 0.66), baked * (0.55 + 0.45 * vnoise(vWP * 1.7)));
        kHeat = heatRamp(kilnState(vS).r); kOn = uHeat * 0.92;`;
    } else if (mode === 'brick' || mode === 'block') {
      color = `vec4 st = kilnState(vS);
        float seed = vA.w; vec3 q = vObj; float joint = 0.0;`;
      if (mode === 'block') {
        // Draw the bricks that make up the block: 9 × 4.5 in faces, 3 × 4.5 in ends.
        color += `
          vec3 n = abs(vObjN);
          vec2 cell = n.x > 0.5 ? vec2((q.z + vDim.z * 0.5) / 0.0762, (q.y + vDim.y * 0.5) / 0.1143)
                    : n.z > 0.5 ? vec2((q.x + vDim.x * 0.5) / 0.2286, (q.y + vDim.y * 0.5) / 0.1143)
                    : vec2((q.z + vDim.z * 0.5) / 0.0762, (q.x + vDim.x * 0.5) / 0.2286);
          vec2 f = fract(cell); vec2 w = fwidth(cell);
          vec2 e = smoothstep(vec2(0.0), w * 1.1 + 0.045, min(f, 1.0 - f));
          float soft = clamp(1.6 - max(w.x, w.y) * 1.8, 0.0, 1.0);
          joint = (1.0 - e.x * e.y) * soft;
          seed = mix(0.5, h21(floor(cell) + floor(vA.x * 13.0) + vA.y * 91.0), soft);`;
      } else {
        color += `vec3 r = 0.5 * vDim - abs(vObj); float m = r.x + r.y + r.z - max(r.x, max(r.y, r.z)) - min(r.x, min(r.y, r.z));
          joint = 0.8 * (1.0 - smoothstep(0.0, 0.010, m));`;
      }
      color += `
        float fired = smoothstep(560.0, 940.0, st.g);
        vec3 raw = mix(vec3(0.40, 0.335, 0.255), vec3(0.49, 0.415, 0.32), seed);
        vec3 red = mix(vec3(0.44, 0.145, 0.075), vec3(0.62, 0.235, 0.125), seed);
        red = mix(red, vec3(0.27, 0.11, 0.085), step(0.94, seed));
        vec3 base = mix(raw, red, fired);
        // Blotches, scorch marks and a film of ash make each brick different
        float near = 1.0 - smoothstep(9.0, 34.0, length(vViewPosition));
        float spot = fbm3(vWP * 9.0 + seed * 17.0), grain = near > 0.0 ? fbm3(vWP * 70.0) : 0.5;
        base *= 0.74 + 0.52 * spot;
        base = mix(base, base * 0.42, fired * smoothstep(0.60, 0.80, vnoise(vWP * 5.0 + seed * 31.0)) * 0.75);
        base = mix(base, vec3(0.42, 0.355, 0.30), fired * 0.5 * smoothstep(0.52, 0.86, fbm3(vWP * 2.3 + 40.0)));
        base *= 1.0 + (grain - 0.5) * 0.55 * near;
        kBump = near * ((grain - 0.5) * 0.0045 - joint * 0.006);
        base *= mix(0.42, 1.0, smoothstep(-0.2, 2.3, vWP.y)) * (1.0 - 0.72 * joint);
        kHeat = heatRamp(st.r) * (1.0 - 0.34 * joint); kOn = uHeat;
        diffuseColor.rgb = base;`;
      emissive = `totalEmissiveRadiance += glow(st.r) * (1.0 - 0.5 * joint);`;
    } else if (mode === 'cap') {
      color = `float a = ahead(vS); float act = a > -uRange.w && a < 0.0 ? 1.0 : 0.0;
        float rad = length(vObj.xz);
        // A few holes stand open at any moment; the rest show a faint rim of light
        float slot = floor(uTime * 0.16 + vA.w * 9.0), open = step(0.74, h11(vA.w * 913.0 + slot * 17.3));
        act *= mix(0.16 * smoothstep(0.075, 0.12, rad), 1.0, open) * (1.0 - smoothstep(0.085, 0.135, rad));`;
      emissive = `totalEmissiveRadiance += vec3(1.0, 0.27, 0.04) * act * 1.25 * (0.65 + 0.35 * sin(uTime * 5.0 + vA.w * 20.0));`;
    } else if (mode === 'solid') {
      color = WEATHER;
    } else if (mode === 'sweep') {
      // Floor and walls of the trench follow the structure temperature.
      color = WEATHER + `diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 2.6, vWP.y)); kHeat = heatRamp(kilnState(vS).a); kOn = uHeat;`;
    }
    if (soft) sh.fragmentShader = sh.fragmentShader // firm, rain-washed patches between loose soil
      .replace('#include <map_fragment>', `float firm = smoothstep(0.40, 0.62, fbm3(vWP * vec3(0.23, 0.35, 0.23) + 9.0) * 0.7 + fbm3(vWP * 1.2) * 0.3);
        diffuseColor *= mix(texture2D(map, vMapUv), texture2D(map, vMapUv, 5.0), 0.45 * firm);`)
      .replace('#include <normal_fragment_maps>', `vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0; mapN.xy *= normalScale * (1.0 - 0.5 * firm);
        normal = normalize(tbn * mapN);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', () => `#include <common>\n${fHead}`)
      .replace('void main() {', `void main() {\nkHeat = vec3(0.0); kOn = 0.0; kBump = 0.0;\n${early}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emissive}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${inst ? 'normal = relief(normal, kBump);' : ''}`)
      // Back faces seen through a cut are painted as solid section material.
      .replace('#include <opaque_fragment>', `${inst ? '' : 'if (!gl_FrontFacing) { outgoingLight = uSection; kOn = 0.0; }'}\n#include <opaque_fragment>`)
      // The heat map bypasses tone mapping, so colours match the printed scale.
      .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
        #ifdef FLAT_SHADED
          float kShade = 1.0;
        #else
          float kShade = 0.80 + 0.20 * abs(normalize(vNormal).z);
        #endif
        gl_FragColor.rgb = mix(gl_FragColor.rgb, toSrgb(kHeat) * kShade, kOn);`);
  };
  mat.customProgramCacheKey = () => `kiln-${mode}${soft ? '-soft' : ''}`;
  return mat;
}

export function kilnMaterial(
  u: KilnUniforms, mode: Mode, params: THREE.MeshStandardMaterialParameters, section = '#7a5a44', soft = false,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.94, metalness: 0, ...params,
    side: mode === 'solid' || mode === 'sweep' || mode === 'cover' ? THREE.DoubleSide : THREE.FrontSide,
  });
  return patch(mat, u, mode, new THREE.Color(section), soft);
}

/** Shadow of the ash cover: only where the cover lies, not over the empty trench. */
export function coverShadow(u: KilnUniforms): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute float aS; varying float vS;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = aS;');
    sh.fragmentShader = 'varying float vS; uniform float uL, uFront; uniform vec4 uRange;\n' + sh.fragmentShader
      .replace('void main() {', `void main() {
        float a = mod(vS - uFront - uRange.x, uL) + uRange.x;
        if (a < uRange.x + 1.0 || a > uRange.y - 1.0) discard;`);
  };
  return mat;
}
