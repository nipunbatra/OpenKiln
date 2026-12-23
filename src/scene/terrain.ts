/** Ground, vegetation and debris around the kiln. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Layout } from '../sim/layout';
import { TILE, noise2, rough, texture } from './assets';
import { landscape, noiseTexture, rng } from './textures';

/** Half extents, and the offset of the centre towards the drying field. */
export interface Yard { x: number; z: number; c: number }

const NOISE = /* glsl */`
uniform sampler2D uNoise;
float gf(vec2 p) { return texture2D(uNoise, p / 16.0).r; }
`;
const withNoise = (sh: { uniforms: Record<string, THREE.IUniform> }) => { sh.uniforms.uNoise = { value: noiseTexture() }; };

/** Fields to the horizon, with fine variation so that they hold up close by. */
export function fields(size: number, yard: Yard): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ map: landscape(2048, size, yard), roughness: 1 });
  mat.onBeforeCompile = (sh) => {
    withNoise(sh);
    sh.vertexShader = 'varying vec3 vP;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vP;\n' + NOISE + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float fd = 1.0 - smoothstep(40.0, 190.0, length(vP - cameraPosition));
      diffuseColor.rgb *= 0.80 + 0.34 * gf(vP.xz * 0.11) + (gf(vP.xz * 2.6) - 0.5) * 0.7 * fd;`);
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), mat);
  m.receiveShadow = true; m.position.y = -0.03; m.userData.part = 'yard';
  return m;
}

export interface Marks { kiln: Layout; extent: { x: number; z: number }; paint?: (g: CanvasRenderingContext2D, X: (v: number) => number, Z: (v: number) => number, u: number, uz: number, blot: (x: number, z: number, rad: number, col: string, a: number) => void) => void; gates: [number, number][]; stock: THREE.Vector3; coal: THREE.Vector3; clay: THREE.Vector3; drying: THREE.Vector3; moulding: THREE.Vector3 }

/** Bare working ground. A painted sheet records wear, dust, tracks and damp. */
export function workingGround(yard: Yard, k: Marks): THREE.Mesh {
  const S = 2048, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!, r = rng(19), X = (v: number) => (v / (2 * yard.x) + 0.5) * S, Z = (v: number) => ((v - yard.c) / (2 * yard.z) + 0.5) * S, u = S / (2 * yard.x), uz = S / (2 * yard.z), edge = yard.z + yard.c;
  g.fillStyle = '#b0b1b0'; g.fillRect(0, 0, S, S);
  const discs = new Map<string, HTMLCanvasElement>();
  const disc = (col: string) => { // soft spot, drawn once for each colour
    const hit = discs.get(col); if (hit) return hit;
    const d = document.createElement('canvas'); d.width = d.height = 128; const h = d.getContext('2d')!, q = h.createRadialGradient(64, 64, 0, 64, 64, 64);
    q.addColorStop(0, col); q.addColorStop(1, col.replace(/[\d.]+\)$/, '0)')); h.fillStyle = q; h.fillRect(0, 0, 128, 128); discs.set(col, d); return d;
  };
  const blot = (x: number, z: number, rad: number, col: string, a: number) => { g.globalAlpha = a; g.drawImage(disc(col), X(x) - rad * u, Z(z) - rad * uz, 2 * rad * u, 2 * rad * uz); g.globalAlpha = 1; };
  for (let i = 0; i < 260; i++) blot((r() - 0.5) * 2 * yard.x, yard.c + (r() - 0.5) * 2 * yard.z, 2 + r() * 9, r() < 0.5 ? 'rgba(112,100,88,1)' : 'rgba(214,206,194,1)', 0.22);
  // Red dust where fired bricks are handled, black round the coal, damp near the pit
  for (let i = 0; i < 70; i++) blot(k.stock.x + (r() - 0.5) * 44, k.stock.z + (r() - 0.5) * 17, 2 + r() * 6, 'rgba(190,136,114,1)', 0.20);
  for (const [x, z] of k.gates) for (let i = 0; i < 9; i++) blot(x + (r() - 0.5) * 8, z + Math.sign(z) * (3 + r() * 9), 1.5 + r() * 4, 'rgba(188,136,114,1)', 0.20);
  for (let i = 0; i < 40; i++) blot(k.coal.x + (r() - 0.5) * 15, k.coal.z + (r() - 0.5) * 9, 1 + r() * 4, 'rgba(48,45,44,1)', 0.15);
  for (let i = 0; i < 40; i++) blot(k.clay.x + (r() - 0.5) * 24, k.clay.z + (r() - 0.5) * 18, 2 + r() * 5, 'rgba(92,76,58,1)', 0.25);
  for (let i = 0; i < 30; i++) blot(k.moulding.x + (r() - 0.5) * 20, k.moulding.z + (r() - 0.5) * 16, 2 + r() * 5, 'rgba(206,194,176,1)', 0.25);
  for (let i = 0; i < 34; i++) blot(k.moulding.x - 8 + (r() - 0.5) * 7, k.moulding.z + (r() - 0.5) * 14, 0.8 + r() * 2.2, 'rgba(98,82,66,1)', 0.28);
  // Wheel ruts in pairs, with many passes
  const rut = (pts: [number, number][], passes: number, wide: number) => {
    for (let n = 0; n < passes; n++) for (const side of [-0.85, 0.85]) {
      const jx = (r() - 0.5) * wide, jz = (r() - 0.5) * wide;
      g.strokeStyle = r() < 0.62 ? `rgba(92,80,68,${0.05 + r() * 0.10})` : `rgba(226,216,200,${0.05 + r() * 0.08})`;
      g.lineWidth = (0.16 + r() * 0.2) * u; g.lineJoin = 'round'; g.lineCap = 'round';
      const v = pts.map(([x, z], i) => { const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [X(x - (b[1] - a[1]) / l * side + jx), Z(z + (b[0] - a[0]) / l * side + jz)]; });
      g.beginPath(); g.moveTo(v[0][0], v[0][1]);
      for (let i = 1; i < v.length - 1; i++) g.quadraticCurveTo(v[i][0], v[i][1], (v[i][0] + v[i + 1][0]) / 2, (v[i][1] + v[i + 1][1]) / 2);
      g.lineTo(v[v.length - 1][0], v[v.length - 1][1]); g.stroke();
    }
  };
  const { x: ex, z: ez } = k.extent;
  const ring: [number, number][] = [[-ex + 8, ez + 5], [ex - 6, ez + 5], [ex + 5, ez - 2], [ex + 5, -ez + 2], [ex - 6, -ez - 5], [-ex + 8, -ez - 5], [-ex - 5, -ez + 3], [-ex - 5, ez - 3], [-ex + 8, ez + 5]];
  rut(ring, 16, 2.6);
  rut([[16, edge], [15, ez + 16], [6, ez + 7], [-14, ez + 5]], 18, 2.2);
  rut([[k.stock.x + 24, k.stock.z + 6], [15, ez + 15], [16, edge]], 10, 1.4);
  for (const [x, z] of k.gates) rut([[x + 9, Math.sign(z) * (ez + 6)], [x + 2, Math.sign(z) * (ez + 3)], [x, z]], 6, 0.7);
  k.paint?.(g, X, Z, u, uz, blot);
  // Soft contact darkening at the foot of the bank
  g.save(); g.filter = `blur(${0.9 * u}px)`; g.strokeStyle = 'rgba(48,38,28,0.62)'; g.lineWidth = 2.2 * u; g.beginPath();
  for (let i = 0; i <= 240; i++) {
    const s = i / 240 * k.kiln.L, [ax, az] = k.kiln.point(s, 1), [bx, bz] = k.kiln.point(s, 0), l = Math.hypot(ax - bx, az - bz), o = 4.9;
    g[i ? 'lineTo' : 'moveTo'](X(ax + (ax - bx) / l * o), Z(az + (az - bz) / l * o));
  }
  g.stroke(); g.restore();
  const sheet = new THREE.CanvasTexture(c); sheet.colorSpace = THREE.SRGBColorSpace; sheet.anisotropy = 8;

  const mat = new THREE.MeshStandardMaterial({ map: sheet, roughness: 1, transparent: true, depthWrite: false });
  const U = { uSoil: { value: texture('soil') }, uSoilN: { value: texture('soilN') }, uYard: { value: new THREE.Vector3(yard.x, yard.z, yard.c) } };
  mat.onBeforeCompile = (sh) => {
    withNoise(sh);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vP;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vP; uniform sampler2D uSoil, uSoilN; uniform vec3 uYard;\n' + NOISE + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 p1 = vP.xz / ${TILE.soil.toFixed(2)}, p2 = mat2(0.80, -0.60, 0.60, 0.80) * vP.xz / 11.3;
        float mixS = smoothstep(0.35, 0.65, gf(vP.xz * 0.19));
        // Trodden and swept ground is smooth; loose soil keeps its grain
        float firm = smoothstep(0.40, 0.62, gf(vP.xz * 0.13 + 9.0) * 0.72 + gf(vP.xz * 0.9) * 0.28);
        vec3 dirt = mix(texture2D(uSoil, p1).rgb, texture2D(uSoil, p2).rgb, 0.30 + 0.35 * mixS);
        dirt = mix(dirt, texture2D(uSoil, p1, 5.0).rgb, 0.50 * firm);
        dirt = mix(dirt, dirt * vec3(1.10, 1.09, 1.07), firm);
        diffuseColor.rgb = dirt * diffuseColor.rgb * 2.45 * (0.82 + 0.36 * gf(vP.xz * 0.07 + 5.0));
        vec2 e = abs(vP.xz - vec2(0.0, uYard.z)) / uYard.xy;
        float edge = pow(pow(e.x, 5.0) + pow(e.y, 5.0), 0.2) + (gf(vP.xz * 0.16) - 0.5) * 0.20 + (gf(vP.xz * 1.3) - 0.5) * 0.06;
        diffuseColor.a = 1.0 - smoothstep(0.83, 0.93, edge);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 nm = ((texture2D(uSoilN, p1).xy - 0.5) * 1.6 + (texture2D(uSoilN, p2).xy - 0.5) * 1.1) * (1.0 - 0.55 * firm);
        normal = normalize((viewMatrix * vec4(normalize(vec3(nm.x, 1.0, -nm.y)), 0.0)).xyz);`);
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(yard.x * 2, yard.z * 2).rotateX(-Math.PI / 2), mat);
  m.receiveShadow = true; m.position.set(0, 0, yard.c); m.userData.part = 'yard';
  return m;
}

/** Leaf and grass cards: lit by the normal of the plant, not of the card. */
function cardMaterial(map: THREE.Texture, tint: string, cut: number, keep: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ map, color: tint, roughness: 0.95, side: THREE.DoubleSide, alphaTest: cut, vertexColors: true, envMapIntensity: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      // Keep distant foliage from thinning out as its texture is reduced
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= 1.0 + max(0.0, 0.5 * log2(max(dot(dFdx(vMapUv * 512.0), dFdx(vMapUv * 512.0)), dot(dFdy(vMapUv * 512.0), dFdy(vMapUv * 512.0))))) * ' + keep.toFixed(2) + ';');
  };
  return mat;
}

function card(w: number, h: number, m: THREE.Matrix4, normal: (p: THREE.Vector3) => THREE.Vector3, shade: (p: THREE.Vector3) => number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h).applyMatrix4(m), p = g.attributes.position, v = new THREE.Vector3(), col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = normal(v), s = shade(v);
    g.attributes.normal.setXYZ(i, n.x, n.y, n.z); col.set([s, s, s * 0.96], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** One tree: forked trunk and a crown of leaf clusters. */
function treeShape(seed: number, tall: number, spread: number, leaves = 170, size = 1): { wood: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const r = rng(seed), wood: THREE.BufferGeometry[] = [], cards: THREE.BufferGeometry[] = [], centre = new THREE.Vector3(0, tall * 0.68, 0);
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 7, 1).translate(0, d.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z); wood.push(g);
  };
  const fork = new THREE.Vector3((r() - 0.5) * 0.4, tall * 0.34, (r() - 0.5) * 0.4), tips: THREE.Vector3[] = [];
  limb(new THREE.Vector3(0, -0.1, 0), fork, 0.24, 0.17);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * 6.28 + r(), t = new THREE.Vector3(Math.cos(a) * spread * (0.4 + r() * 0.35), tall * (0.56 + r() * 0.26), Math.sin(a) * spread * (0.4 + r() * 0.35));
    limb(fork, t, 0.11, 0.035); tips.push(t);
  }
  tips.push(new THREE.Vector3(0, tall * 0.86, 0));
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < leaves; i++) {
    const t = tips[i % tips.length], a = r() * 6.28, q = Math.acos(2 * r() - 1), d = Math.cbrt(r()) * spread * 0.50;
    const c = new THREE.Vector3(t.x + Math.sin(q) * Math.cos(a) * d, t.y + Math.cos(q) * d * 0.72, t.z + Math.sin(q) * Math.sin(a) * d), s = Math.max(1.5, spread) * (0.30 + r() * 0.24) * size;
    M.compose(c, Q.setFromEuler(E.set(r() * 6.28, r() * 6.28, r() * 6.28)), one);
    cards.push(card(s, s, M, (p) => p.clone().sub(centre).multiply(new THREE.Vector3(1, 1.25, 1)).normalize().add(new THREE.Vector3(0, 0.35, 0)).normalize(),
      (p) => { const k = p.clone().sub(centre).length() / (spread * 1.05); return Math.min(1.35, 0.62 + 0.55 * k + 0.35 * (p.y - centre.y) / tall); }));
  }
  return { wood: mergeGeometries(wood), crown: mergeGeometries(cards) };
}

export function trees(yard: Yard, inside: [number, number, number][] = []): THREE.Group {
  const r = rng(5), spots: [number, number, number][] = [], out = new THREE.Group();
  while (spots.length < 300) {
    const x = (r() - 0.5) * 610, z = (r() - 0.5) * 610, grove = r() < 0.45;
    const px = grove ? Math.round(x / 86) * 86 + (r() - 0.5) * 30 : x, pz = grove ? Math.round(z / 94) * 94 + (r() - 0.5) * 24 : Math.round(z / 58) * 58 + (r() - 0.5) * 4;
    if (Math.abs(px) < yard.x + 4 && pz > yard.c - yard.z - 3 && pz < yard.c + yard.z + 32) continue;
    spots.push([px, pz, 0.7 + r() * 0.75]);
  }
  for (let i = 0; i < 70; i++) { // dense growth along both sides and the back of the yard
    const t = r(), side = r(), d = 3 + r() * 13;
    spots.push(side < 0.38 ? [-(yard.x + d), yard.c + (t - 0.5) * 2 * yard.z, 0.7 + r() * 0.8] : side < 0.7 ? [yard.x + d, yard.c + (t - 0.5) * 2 * yard.z, 0.7 + r() * 0.8] : [(t - 0.5) * 2 * yard.x, yard.c - yard.z - d, 0.7 + r() * 0.8]);
  }
  spots.push(...inside);
  const bark = new THREE.MeshStandardMaterial({ color: '#6b5844', roughness: 1 }), leaf = cardMaterial(texture('leaves'), '#ffffff', 0.40, 0.10);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const plain = spots.length, rows: [number, number, number][] = [], far: [number, number, number][] = [];
  for (const [x0, z0, along] of [[-150, -96, 1], [96, 104, 1], [-118, 40, 0], [172, -60, 0]]) for (let i = 0; i < 26; i++) {
    const d = i * 3.4 + (r() - 0.5) * 1.2; if (r() < 0.12) continue;
    rows.push([x0 + (along ? d : (r() - 0.5)), z0 + (along ? (r() - 0.5) : d), 0.75 + r() * 0.45]);
  }
  for (let i = 0; i < 330; i++) { const a = r() * 6.28, d = 272 + r() * 46 + 20 * Math.sin(a * 5); far.push([Math.cos(a) * d, Math.sin(a) * d, 0.9 + r() * 0.9]); }
  [treeShape(3, 6.4, 3.4), treeShape(11, 7.6, 3.0), treeShape(29, 5.4, 3.9), treeShape(41, 14, 1.9), treeShape(7, 8, 4.4, 26, 2.1)].forEach((shape, v) => {
    const mine = v === 3 ? rows : v === 4 ? far : spots.filter((_, i) => i < plain && i % 3 === v), w = new THREE.InstancedMesh(shape.wood, bark, mine.length), c = new THREE.InstancedMesh(shape.crown, leaf, mine.length);
    mine.forEach(([x, z, k], i) => {
      M.compose(new THREE.Vector3(x, 0, z), Q.setFromAxisAngle(up, r() * 6.28), new THREE.Vector3(k, k * (0.9 + r() * 0.25), k));
      w.setMatrixAt(i, M); c.setMatrixAt(i, M); c.setColorAt(i, col.setHSL(0.13 + r() * 0.10, 0.12 + r() * 0.22, 0.60 + r() * 0.30));
    });
    w.castShadow = c.castShadow = v < 3; c.receiveShadow = v < 4; // the rest stand beyond the shadow map
    out.add(w, c);
  });
  return out;
}

/** Tufts along the yard edge, the foot of the bank and the field borders. */
export function grass(yard: Yard, extent: { x: number; z: number }, busy: (x: number, z: number) => boolean): THREE.InstancedMesh {
  const r = rng(71), up = new THREE.Vector3(0, 1, 0), geo = mergeGeometries([0, 1, 2].map((i) => card(1, 0.5,
    new THREE.Matrix4().makeRotationY(i * Math.PI / 3).multiply(new THREE.Matrix4().makeTranslation(0, 0.24, 0)), () => up.clone(), (p) => 0.8 + p.y)));
  const at: [number, number, number][] = [];
  for (let n = 0; n < 90000 && at.length < 7500; n++) {
    const x = (r() - 0.5) * 2 * (yard.x + 34), z = yard.c + (r() - 0.5) * 2 * (yard.z + 34);
    const e = ((Math.abs(x) / yard.x) ** 5 + (Math.abs(z - yard.c) / yard.z) ** 5) ** 0.2, patch = noise2(x * 0.17, z * 0.17) * 0.5 + 0.5;
    const outer = Math.max(0, (e - 0.80) * 5) * patch, foot = Math.abs(x) < extent.x + 1.6 && Math.abs(z) < extent.z + 1.6 && (Math.abs(x) > extent.x - 0.6 || Math.abs(z) > extent.z - 0.6) ? 0.25 * patch : 0;
    if (r() > outer + foot || busy(x, z)) continue;
    at.push([x, z, 0.32 + r() ** 2 * 0.75]);
  }
  const mesh = new THREE.InstancedMesh(geo, cardMaterial(texture('grass'), '#ffffff', 0.4, 0.12), at.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), col = new THREE.Color();
  at.forEach(([x, z, k], i) => {
    mesh.setMatrixAt(i, M.compose(new THREE.Vector3(x, 0, z), Q.setFromAxisAngle(up, r() * 6.28), new THREE.Vector3(k, k * (0.6 + r() * 0.6), k)));
    mesh.setColorAt(i, col.setHSL(0.13 + r() * 0.08, 0.15 + r() * 0.2, 0.80 + r() * 0.2));
  });
  mesh.receiveShadow = true; mesh.userData.part = 'yard';
  return mesh;
}

/** Broken bricks: dense at the foot of the bank, the gates and the stacks. */
export function rubble(centres: { x: number; z: number; spread: number; n: number }[], layout: Layout): THREE.InstancedMesh {
  const r = rng(37), items: [number, number][] = [];
  for (const c of centres) for (let i = 0; i < c.n; i++) { const a = r() * 6.28, d = Math.sqrt(-2 * Math.log(1 - r() * 0.97)) * c.spread * 0.55; items.push([c.x + Math.cos(a) * d, c.z + Math.sin(a) * d]); }
  for (let i = 0; i < 1500; i++) {
    const s = r() * layout.L, [ax, az] = layout.point(s, 1), [bx, bz] = layout.point(s, 0), l = Math.hypot(ax - bx, az - bz), o = 4.7 + r() ** 2 * 3.2;
    items.push([ax + (ax - bx) / l * o, az + (az - bz) / l * o]);
  }
  const geo = new THREE.IcosahedronGeometry(0.62, 1), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { // chipped block
    const v = new THREE.Vector3().fromBufferAttribute(p, i), k = 0.5 / Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)), f = 0.78 + 0.22 * noise2(v.x * 5 + v.y * 3, v.z * 5);
    p.setXYZ(i, v.x * k * f, v.y * k * f, v.z * k * f);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), items.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), col = new THREE.Color();
  const tones = ['#a2664b', '#8f5540', '#b57e60', '#7a5040', '#b7a48a', '#6b5a4c'];
  items.forEach(([x, z], i) => {
    const s = 0.4 + r() * 0.75;
    M.compose(new THREE.Vector3(x, 0.02, z), Q.setFromEuler(E.set((r() - 0.5) * 0.9, r() * 6.28, (r() - 0.5) * 0.9)), new THREE.Vector3(0.23 * s, 0.075, 0.115));
    mesh.setMatrixAt(i, M); mesh.setColorAt(i, col.set(tones[Math.floor(r() * tones.length)]).multiplyScalar(0.75 + r() * 0.4));
  });
  mesh.castShadow = mesh.receiveShadow = true; mesh.userData.part = 'yard'; mesh.frustumCulled = false;
  return mesh;
}

/** Heap of loose material with slumped sides. */
export function heap(radius: number, height: number, seed: number, mat: THREE.Material, lump = 0.14): THREE.Mesh {
  const g = new THREE.CircleGeometry(radius * 1.25, 72).rotateX(-Math.PI / 2), rings = 26, seg = 72, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  g.dispose();
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) {
    const a = i / seg * Math.PI * 2, t = j / rings, rr = radius * t * (1 + 0.16 * rough(Math.cos(a) * 1.4 + seed, Math.sin(a) * 1.4)), x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const y = height * Math.max(0, 1 - t) ** 0.95 * (1 - 0.35 * Math.exp(-t * 9)) + rough(x * 1.3 + seed, z * 1.3) * lump * Math.min(1, (1 - t) * 5) + rough(x * 5 + seed, z * 5) * lump * 0.35 * Math.min(1, (1 - t) * 8) - 0.02;
    pos.push(x, y, z); uv.push(x / 2.4, z / 2.4);
    if (i < seg && j < rings) { const b = j * (seg + 1) + i, c = b + seg + 1; idx.push(b, b + 1, c, c, b + 1, c + 1); }
  }
  const h = new THREE.BufferGeometry();
  h.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); h.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); h.setIndex(idx); h.computeVertexNormals();
  const m = new THREE.Mesh(h, mat); m.castShadow = m.receiveShadow = true;
  return m;
}

/** Separate bricks in stacks and rows. `size` is the box they are drawn with. */
export function looseBrick(size: [number, number, number], dust = 0.5): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  mat.onBeforeCompile = (sh) => {
    withNoise(sh);
    sh.uniforms.uHalf = { value: new THREE.Vector3(...size).multiplyScalar(0.5) }; sh.uniforms.uDust = { value: dust };
    sh.vertexShader = 'varying vec3 vP, vO; varying float vUp;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vO = position; vUp = normal.y;
      #ifdef USE_INSTANCING
        vP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif`);
    sh.fragmentShader = 'varying vec3 vP, vO; varying float vUp; uniform vec3 uHalf; uniform float uDust;\n' + NOISE + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 q = vP.xy * 1.0 + vP.zz * vec2(0.73, 1.31);
      float dist = length(vP - cameraPosition), fd = 1.0 - smoothstep(14.0, 60.0, dist);
      vec3 e3 = uHalf - abs(vO); float m = e3.x + e3.y + e3.z - max(e3.x, max(e3.y, e3.z)) - min(e3.x, min(e3.y, e3.z));
      float wear = gf(q * 9.0), w = max(0.007 + 0.006 * wear, fwidth(m) * 0.8);
      diffuseColor.rgb *= 1.0 - 0.62 * (1.0 - smoothstep(0.0, w, m));
      diffuseColor.rgb *= 0.78 + 0.42 * gf(q * 6.0) + (gf(q * 46.0) - 0.5) * 0.5 * fd;
      float film = uDust * (0.30 + 0.70 * smoothstep(0.5, 0.9, vUp)) * smoothstep(0.38, 0.70, gf(vP.xz * 1.1 + vP.y * 0.7));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.405, 0.30), film * 0.62);
      diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.5, vP.y));`);
  };
  return mat;
}

/** Join the fixed parts of an object, so that each material needs one draw call. */
export function mergeStatic(root: THREE.Group): THREE.Group {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert(), by = new Map<THREE.Material, { geo: THREE.BufferGeometry[]; first: THREE.Mesh }>(), used: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(m.material)) return;
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(inverse.clone().multiply(m.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const e = by.get(m.material) ?? { geo: [], first: m };
    e.geo.push(g); by.set(m.material, e); used.push(m);
  });
  for (const m of used) m.removeFromParent();
  for (const [mat, { geo, first }] of by) {
    const m = new THREE.Mesh(mergeGeometries(geo), mat);
    m.castShadow = first.castShadow; m.receiveShadow = first.receiveShadow; m.userData.part = first.userData.part;
    root.add(m);
  }
  return root;
}

/** Casts the shadow of a stack in place of its many bricks. */
export function shadowBox(w: number, h: number, d: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  m.castShadow = true;
  return m;
}
