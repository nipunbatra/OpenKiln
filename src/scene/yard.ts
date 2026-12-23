/**
 * The working yard: sale stacks, drying field, road, power line and village.
 *
 * The arrangement follows photographs of operating kilns: fired stacks fill the
 * ground round the kiln and leave only lanes, and the drying field is larger
 * than the kiln. The number and position of stacks are illustrative.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise2 } from './assets';
import { looseBrick } from './terrain';
import { noiseTexture, rng } from './textures';

export interface Block { x: number; z: number; w: number; d: number; h: number; yaw: number; /** 0 to 1: shade of fired bricks, or dryness of green ones. */ tone: number }
export type Free = (x: number, z: number, margin: number) => boolean;

const free4 = (free: Free, x: number, z: number, w: number, d: number): boolean =>
  [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]].every(([a, b]) => free(x + a * w / 2, z + b * d / 2, 0.4));

/** Sale stacks in ranks, each built of a few parts of different height. */
export function planStacks(area: { x0: number; x1: number; z0: number; z1: number }, free: Free, seed: number): Block[] {
  const r = rng(seed), out: Block[] = [];
  let z = area.z0;
  while (z < area.z1) {
    const d = 3.0 + r() * 2.2;
    let x = area.x0 + r() * 3;
    while (x < area.x1) {
      let len = 5 + r() * 8; const tone = r(), h = 1.1 + r() * 1.1, yaw = (r() - 0.5) * 0.05, lean = (r() - 0.5) * 0.5;
      const fits = () => free4(free, x + len / 2, z + d / 2 + lean, len, d);
      while (len > 3 && !fits()) len *= 0.72; // shorter stacks beside the lanes
      if (!fits()) { x += 1.1; continue; }
      if (r() > 0.09) {
        let u = 0;
        while (u < len - 0.6) {
          const w = Math.min(len - u, 1.6 + r() * 2.6), k = Math.round((h + (r() - 0.5) * 0.55) / 0.078) * 0.078;
          out.push({ x: x + u + w / 2, z: z + d / 2 + lean + (r() - 0.5) * 0.25, w: w - 0.02, d: d - r() * 0.5, h: k, yaw, tone: Math.min(1, Math.max(0, tone + (r() - 0.5) * 0.35)) });
          u += w;
        }
      }
      x += len + 0.7 + (r() < 0.25 ? 2.4 : r() * 0.9);
    }
    z += d + 0.9 + (r() < 0.3 ? 2.2 : r() * 0.8);
  }
  return out;
}

/** Long double rows of drying bricks, in plots separated by paths. */
export function planRows(area: { x0: number; x1: number; z0: number; z1: number }, free: Free, seed: number): Block[] {
  const r = rng(seed), out: Block[] = [], plot = 23, path = 2.6;
  for (let px = area.x0; px < area.x1; px += plot + path) {
    let state = r();
    for (let z = area.z1; z > area.z0; z -= 1.62) {
      if (Math.abs(((area.z1 - z) % 27) - 25.5) < 1.6) { state = r(); continue; } // cross path
      if (r() < 0.12) state = r();
      if (state > 0.86) continue; // cleared strip
      const len = Math.min(plot, area.x1 - px) * (r() < 0.12 ? 0.4 + r() * 0.5 : 1), x = px + len / 2 + (r() - 0.5) * 0.3;
      if (!free4(free, x, z, len, 0.4)) continue;
      out.push({ x, z: z + (r() - 0.5) * 0.12, w: len, d: 0.30, h: (state < 0.2 ? 4 : 7 + Math.round(r())) * 0.114, yaw: (r() - 0.5) * 0.006, tone: Math.min(1, Math.max(0, state * 1.1 + (r() - 0.5) * 0.2)) });
    }
  }
  return out;
}

const HASH = /* glsl */`
uniform sampler2D uNoise;
float yh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float yn(vec2 p) { return texture2D(uNoise, p / 16.0).r; }
`;

/** Boxes whose bricks are drawn by the shader. */
function brickBoxes(kind: string, list: Block[], color: string, relief: number): THREE.InstancedMesh {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = { value: noiseTexture() };
    const vary = 'varying vec3 vO, vN0, vP, vDim; varying vec2 vSeed;\n';
    sh.vertexShader = 'attribute vec3 iDim; attribute vec2 iSeed;\n' + vary + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vO = (position + vec3(0.5, 0.5, 0.5)) * iDim; vN0 = normal; vDim = iDim; vSeed = iSeed; vP = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;`);
    sh.fragmentShader = vary + HASH + sh.fragmentShader
      .replace('#include <common>', `#include <common>
        float kH;
        vec3 bumpBy(vec3 n, float h) {
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, n), r2 = cross(n, px); float det = dot(px, r1);
          return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\nnormal = bumpBy(normal, kH * ${relief.toFixed(4)});`);
  };
  mat.customProgramCacheKey = () => `yard-${kind}`;
  const geo = new THREE.BoxGeometry(1, 1, 1), mesh = new THREE.InstancedMesh(geo, mat, list.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const dim = new Float32Array(list.length * 3), seed = new Float32Array(list.length * 2);
  list.forEach((b, i) => {
    mesh.setMatrixAt(i, M.compose(new THREE.Vector3(b.x, b.h / 2, b.z), Q.setFromAxisAngle(up, b.yaw), new THREE.Vector3(b.w, b.h, b.d)));
    dim.set([b.w, b.h, b.d], i * 3); seed.set([(i * 0.618) % 1, b.tone], i * 2);
  });
  geo.setAttribute('iDim', new THREE.InstancedBufferAttribute(dim, 3)); geo.setAttribute('iSeed', new THREE.InstancedBufferAttribute(seed, 2));
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}

export function saleStacks(list: Block[]): THREE.Group {
  const out = new THREE.Group();
  const walls = brickBoxes('fired', list, `
    vec3 an = abs(vN0); float id = floor(vSeed.x * 977.0);
    float sag = (yn(vec2(vO.x, vO.z) * 2.6 + id) - 0.5) * 0.016 * smoothstep(0.0, 0.5, vO.y), hy = vO.y + sag, course = floor(hy / 0.078), odd = mod(course, 2.0), along, unit, v, raw = an.y > 0.5 || an.z > 0.5 ? vO.x : vO.z, wa = fwidth(vO.x) + fwidth(vO.z), wv = an.y > 0.5 ? wa / 0.117 : fwidth(vO.y) / 0.078;
    if (an.y < 0.5) wa = fwidth(raw);
    if (an.y > 0.5) { along = vO.x; v = vO.z / 0.117; course = floor(v); unit = 0.234; along += mod(course, 2.0) * 0.117; }
    else { bool front = an.z > 0.5; along = front ? vO.x : vO.z; v = hy / 0.078; unit = (odd > 0.5) == front ? 0.117 : 0.234; along += yh(vec2(course, id)) * 0.09; }
    float c = along / unit; vec2 cell = vec2(floor(c), course), f = vec2(fract(c), fract(v)), w = vec2(wa / unit, wv);
    float near = clamp(1.5 - max(w.x, w.y) * 1.7, 0.0, 1.0), a = yh(cell + id), b = yh(cell * 1.7 + id + 31.0);
    vec2 e = min(f, 1.0 - f) * vec2(unit, an.y > 0.5 ? 0.117 : 0.078), g = smoothstep(vec2(0.0), vec2(0.004 + 0.005 * a) + w * vec2(unit, 0.09), e);
    float joint = 1.0 - g.x * g.y;
    vec3 tone = mix(vec3(0.50, 0.185, 0.095), vec3(0.60, 0.275, 0.165), mix(0.5, a, near));
    tone = mix(tone, vec3(0.67, 0.385, 0.25), 0.6 * step(0.86, b) * near + 0.08 * (1.0 - near));
    tone = mix(tone, vec3(0.235, 0.105, 0.075), 0.85 * step(b, 0.07) * near);
    tone *= mix(0.80, 1.12, vSeed.y);
    // A part of the bricks stands proud or sits back, which gives the face its broken shade
    float set = (a - 0.5) * near; tone *= 1.0 + 0.24 * set;
    tone *= 1.0 - mix(0.34, 0.86, near) * joint;
    float patchy = yn(vP.xz * 0.9 + vP.y * 1.3);
    tone *= 1.0 - 0.34 * smoothstep(0.52, 0.72, yn(vec2(along * 1.1 + id, vO.y * 2.2))); // scorched courses
    tone = mix(tone, vec3(0.56, 0.40, 0.29), (an.y > 0.5 ? 0.42 : 0.16) * smoothstep(0.40, 0.70, patchy));
    tone *= 0.80 + 0.40 * yn(vP.xz * 5.0 + vP.y * 4.0);
    float grain = (yn(vec2(along, an.y > 0.5 ? vO.z : vO.y) * 46.0 + a * 40.0) - 0.5) * (1.0 - smoothstep(3.0, 16.0, length(vViewPosition)));
    tone *= 1.0 + 0.9 * grain;
    if (an.y < 0.5) tone *= mix(0.55, 1.0, smoothstep(0.0, 0.55, vO.y));
    diffuseColor.rgb = tone; kH = near * (set * 0.7 - joint) + grain * 0.35;`, 0.009);
  walls.userData.part = 'stock'; out.add(walls);
  // Part courses on top and fallen bricks at the foot break the straight edges
  const r = rng(83), items: [number, number, number, number, number, number][] = [];
  for (const b of list) {
    const nx = Math.floor(b.w / 0.236), nz = Math.floor(b.d / 0.119), ca = Math.cos(b.yaw), sa = Math.sin(b.yaw);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const rim = i === 0 || j === 0 || i === nx - 1 || j === nz - 1, n = noise2(i * 0.42 + b.x, j * 0.24 + b.z);
      if (n < (rim ? 0.10 : 0.46)) continue;
      const u = (i + 0.5) * b.w / nx - b.w / 2, v = (j + 0.5) * b.d / nz - b.d / 2;
      items.push([b.x + ca * u + sa * v, b.h + 0.038, b.z - sa * u + ca * v, b.yaw + (r() - 0.5) * 0.09, 0, r()]);
    }
    for (let i = 0; i < 5; i++) { const s = r() < 0.5 ? -1 : 1; items.push([b.x + (r() - 0.5) * b.w, 0.045, b.z + s * (b.d / 2 + 0.08 + r() * 0.55), r() * 3, (r() - 0.5) * 0.5, r()]); }
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.229, 0.076, 0.112), looseBrick([0.229, 0.076, 0.112], 0.5), items.length), M = new THREE.Matrix4(), E = new THREE.Euler(), col = new THREE.Color();
  items.forEach(([x, y, z, a, t, k], i) => { mesh.setMatrixAt(i, M.makeRotationFromEuler(E.set(t, a, 0, 'YXZ')).setPosition(x, y, z)); mesh.setColorAt(i, col.set(FIRED[Math.floor(k * 40) % FIRED.length]).multiplyScalar(0.92 + k * 0.2)); });
  mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.userData.part = 'stock'; out.add(mesh);
  return out;
}

/** Shades of fired brick, light to over-burnt. */
export const FIRED = ['#bd7a5b', '#b26c4d', '#c78c6d', '#a96245', '#c08160', '#8a5443', '#b77252'];
/** Green brick from wet (0) to dry (1). */
export const green = (t: number, out = new THREE.Color()): THREE.Color => out.set('#665847').lerp(new THREE.Color('#ab9878'), Math.min(1, Math.max(0, t)));

export function dryingField(list: Block[]): THREE.InstancedMesh {
  const mesh = brickBoxes('green', list, `
    vec3 an = abs(vN0); float id = floor(vSeed.x * 977.0), course = floor(vO.y / 0.114);
    float c = vO.x / 0.17 + (an.y > 0.5 ? 0.0 : 0.5 * mod(course, 2.0)), v = vO.y / 0.114, wx = fwidth(vO.x) / 0.17, wy = fwidth(vO.y) / 0.114;
    float near = clamp(1.4 - max(wx, an.y > 0.5 ? 0.0 : wy) * 1.5, 0.0, 1.0), a = yh(vec2(floor(c), course) + id);
    float fx = abs(fract(c) - 0.5 + (a - 0.5) * 0.10), brick = 1.0 - smoothstep(0.30 - wx * 0.5, 0.30 + wx * 0.5 + 0.02, fx);
    float line = an.y > 0.5 ? 1.0 : smoothstep(0.0, 0.07 + wy, min(fract(v), 1.0 - fract(v)));
    if (an.x > 0.5) brick = 1.0;
    float solid = mix(an.y > 0.5 ? 0.80 : 0.66, brick * (0.45 + 0.55 * line), near);
    vec3 tone = mix(vec3(0.175, 0.135, 0.092), vec3(0.40, 0.315, 0.20), vSeed.y) * (0.86 + 0.28 * mix(0.5, a, near));
    tone *= 0.82 + 0.36 * yn(vP.xz * 1.4 + vP.y * 2.0);
    tone *= mix(0.24, 1.0, solid);
    if (an.y < 0.5) tone *= mix(0.6, 1.0, smoothstep(0.0, 0.3, vO.y));
    diffuseColor.rgb = tone; kH = near * solid;`, 0.012);
  mesh.userData.part = 'drying';
  return mesh;
}

/** Contact shade and soft shadow under the stacks, painted on the ground sheet. */
export function paintContact(g: CanvasRenderingContext2D, X: (v: number) => number, Z: (v: number) => number, u: number, uz: number, list: Block[], strength: number): void {
  g.save(); g.filter = `blur(${0.45 * u}px)`; g.fillStyle = `rgba(52,40,31,${strength})`;
  g.beginPath(); // one path, so the blur runs once
  for (const b of list) g.rect(X(b.x - b.w / 2 - 0.35 - b.h * 0.12), Z(b.z - b.d / 2 - 0.35 - b.h * 0.12), (b.w + 0.7) * u, (b.d + 0.7) * uz);
  g.fill(); g.restore();
}

/** Houses in loose clusters between the fields. */
export function village(clear: (x: number, z: number) => boolean): THREE.Group {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d')!, r = rng(61);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(90,80,68,${r() * 0.10})`; const h = r() * 60; g.fillRect(r() * 256, r() < 0.5 ? 0 : 128 - h, 1 + r() * 5, h); }
  for (let j = 0; j < 2; j++) for (let i = 0; i < 5; i++) { if (r() < 0.2) continue; const door = j === 1 && i === 2; g.fillStyle = ['#2d3236', '#3a4a4d', '#4a3a2e'][Math.floor(r() * 3)]; g.fillRect(18 + i * 48, 16 + j * 58, door ? 20 : 17, door ? 54 : 25); g.fillStyle = 'rgba(70,60,50,0.35)'; g.fillRect(15 + i * 48, 13 + j * 58, 24, 3); }
  g.fillStyle = 'rgba(96,82,66,0.5)'; g.fillRect(0, 118, 256, 10); g.fillStyle = 'rgba(80,72,62,0.7)'; g.fillRect(0, 62, 256, 3); g.fillRect(0, 0, 256, 4);
  const face = new THREE.CanvasTexture(c); face.colorSpace = THREE.SRGBColorSpace; face.anisotropy = 4;
  const wall = new THREE.MeshStandardMaterial({ map: face, roughness: 0.95 }), roof = new THREE.MeshStandardMaterial({ color: '#a59a8a', roughness: 1 });
  const spots: [number, number, number, number, number, number][] = [];
  for (let n = 0; n < 900 && spots.length < 95; n++) {
    const q = Math.floor(r() * 7), a = q * 0.93 + 0.4, d = 165 + (q * 37) % 95, x = Math.cos(a) * d + (r() - 0.5) * 70, z = Math.sin(a) * d + (r() - 0.5) * 46;
    if (!clear(x, z) || spots.some((s) => Math.abs(s[0] - x) < 9 && Math.abs(s[1] - z) < 9)) continue;
    spots.push([x, z, 5 + r() * 6, 3.1 + (r() < 0.4 ? 3.1 : 0) + r() * 0.5, 4.5 + r() * 4, Math.round(r() * 2) * 0.12 + 0.05]);
  }
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), W = new THREE.InstancedMesh(box, [wall, wall, roof, roof, wall, wall], spots.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const paint = ['#e6dfd0', '#d9cfba', '#cdb79a', '#b98d73', '#c6d0cc', '#e3d3b0', '#b7a58e', '#d8b9a4'];
  spots.forEach(([x, z, w, h, d, yaw], i) => { W.setMatrixAt(i, M.compose(new THREE.Vector3(x, 0, z), Q.setFromAxisAngle(up, yaw), new THREE.Vector3(w, h, d))); W.setColorAt(i, col.set(paint[Math.floor(r() * paint.length)])); });
  W.userData.part = 'yard'; W.frustumCulled = false;
  const out = new THREE.Group(); out.add(W);
  return out;
}

/** Concrete poles and sagging wires along the road. */
export function powerLine(z: (x: number) => number, x0: number, x1: number): THREE.Group {
  const parts: THREE.BufferGeometry[] = [], wire: number[] = [], at: THREE.Vector3[] = [];
  for (let x = x0; x <= x1; x += 38) {
    const p = new THREE.Vector3(x, 0, z(x)); at.push(p);
    parts.push(new THREE.CylinderGeometry(0.10, 0.17, 8.6, 8).translate(p.x, 4.2, p.z), new THREE.BoxGeometry(0.1, 0.1, 1.7).translate(p.x, 8.0, p.z));
  }
  for (let i = 0; i < at.length - 1; i++) for (const k of [-0.75, 0, 0.75]) for (let s = 0; s < 10; s++) for (const t of [s / 10, (s + 1) / 10]) {
    const p = at[i].clone().lerp(at[i + 1], t); wire.push(p.x, (k ? 8.12 : 8.62) - 0.9 * 4 * t * (1 - t), p.z + k);
  }
  const out = new THREE.Group(), poles = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: '#a29c90', roughness: 0.95 }));
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)), new THREE.LineBasicMaterial({ color: '#4a4c4d', transparent: true, opacity: 0.55 }));
  poles.castShadow = true; poles.userData.part = lines.userData.part = 'yard'; lines.raycast = () => {};
  out.add(poles, lines);
  return out;
}

/** Water drums, clay pots, moulds and a sand heap beside the moulders. */
export function mouldingTools(x: number, z: number, heap: (radius: number, height: number, seed: number) => THREE.Object3D): THREE.Group {
  const out = new THREE.Group(), r = rng(53), blue = new THREE.MeshStandardMaterial({ color: '#3f6482', roughness: 0.55 }), clay = new THREE.MeshStandardMaterial({ color: '#8a4f37', roughness: 0.85 }), wood = new THREE.MeshStandardMaterial({ color: '#7a6347', roughness: 0.9 }), water = new THREE.MeshStandardMaterial({ color: '#3d443f', roughness: 0.08 }), sack = new THREE.MeshStandardMaterial({ color: '#c4b797', roughness: 0.95 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number, turn = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x + px, py, z + pz); o.rotation.y = turn; o.castShadow = o.receiveShadow = true; o.userData.part = 'moulding'; out.add(o); return o; };
  const drum = new THREE.LatheGeometry([[0, 0], [0.28, 0], [0.29, 0.03], [0.285, 0.28], [0.3, 0.3], [0.285, 0.32], [0.285, 0.58], [0.3, 0.6], [0.285, 0.62], [0.285, 0.86], [0.295, 0.88], [0.27, 0.88], [0.27, 0.8]].map(([a, b]) => new THREE.Vector2(a, b)), 28);
  const pot = new THREE.LatheGeometry([[0, 0], [0.09, 0], [0.17, 0.08], [0.2, 0.17], [0.17, 0.27], [0.09, 0.33], [0.085, 0.36], [0.115, 0.39]].map(([a, b]) => new THREE.Vector2(a, b)), 24);
  for (const [px, pz] of [[7.6, -5.2], [8.25, -5.5], [-7.4, 5.6]]) { add(drum, blue, px, 0, pz); add(new THREE.CircleGeometry(0.27, 24).rotateX(-Math.PI / 2), water, px, 0.78, pz); }
  for (let i = 0; i < 7; i++) add(pot, clay, 6.6 + r() * 2, 0, -3.8 + i * 0.55 + r() * 0.3);
  for (let i = 0; i < 9; i++) { const g = new THREE.Group(); for (const [w, d, a, b] of [[0.29, 0.022, 0, 0.08], [0.29, 0.022, 0, -0.08], [0.022, 0.16, 0.13, 0], [0.022, 0.16, -0.13, 0]]) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, 0.085, d), wood); o.position.set(a, 0.045, b); o.castShadow = true; o.userData.part = 'moulding'; g.add(o); } g.position.set(x + 6.4 + r() * 2.2, i > 5 ? 0.085 : 0, z - 1 + r() * 2.4); g.rotation.y = r() * 3; out.add(g); }
  for (let i = 0; i < 6; i++) add(new THREE.CapsuleGeometry(0.19, 0.42, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.62, 1.1), sack, 7.6 + (i % 2) * 0.12, 0.11 + Math.floor(i / 2) * 0.2, 3.2 + (i % 2) * 0.46, 0.2 + r() * 0.25);
  const sand = heap(1.5, 0.75, 5); sand.position.set(x + 8.2, 0, z + 1.6); sand.userData.part = 'moulding'; out.add(sand);
  return out;
}
