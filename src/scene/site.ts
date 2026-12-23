/** Surroundings of the kiln: fields, brick yard, clay pit, stores and people. */
import * as THREE from 'three';
import { wrap } from '../sim/layout';
import { STACK_HEIGHT } from '../sim/setting';
import type { KilnSim } from '../sim/solver';
import type { KilnModel } from './kilnModel';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { noise2, surface } from './assets';
import { fields, grass, heap, looseBrick, rubble, shadowBox, trees, workingGround } from './terrain';
import { rng } from './textures';
import { boxUv } from './kilnModel';

export const HAZE = new THREE.Color('#dcd9d0');

export function sky(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 18), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { haze: { value: HAZE }, high: { value: new THREE.Color('#6f98c0') }, sun: { value: new THREE.Vector3(0.55, 0.42, 0.5).normalize() } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 haze, high, sun; varying vec3 d;
      float sh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(sh(i), sh(i+vec2(1,0)), f.x), mix(sh(i+vec2(0,1)), sh(i+vec2(1,1)), f.x), f.y); }
      float sf(vec2 p){ float a = 0.5, v = 0.0; for (int i = 0; i < 5; i++) { v += a * sn(p); p = p * 2.03 + 11.3; a *= 0.5; } return v; }
      void main(){ vec3 n = normalize(d); float h = smoothstep(-0.02, 0.42, n.y);
        vec3 c = mix(haze, high, pow(h, 0.8)); float s = max(0.0, dot(n, sun));
        vec2 q = n.xz / (n.y + 0.16); float cl = smoothstep(0.50, 0.82, sf(q * vec2(0.55, 1.5) + 3.0));
        c = mix(c, vec3(0.96, 0.95, 0.93), cl * 0.55 * smoothstep(0.03, 0.26, n.y));
        c += vec3(1.0,0.86,0.62) * (0.16 * pow(s, 6.0) + 0.35 * pow(s, 90.0));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = -1;
  return m;
}

/** A simple articulated figure. */
export class Worker {
  readonly group = new THREE.Group();
  private readonly limbs: THREE.Object3D[] = [];
  readonly load: THREE.Object3D;
  constructor(shirt: string, cloth: string, carry: 'none' | 'raw' | 'fired' | 'spoon' = 'none') {
    const skin = new THREE.MeshStandardMaterial({ color: '#7a4f35', roughness: 0.8 });
    const top = new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.95 });
    const low = new THREE.MeshStandardMaterial({ color: cloth, roughness: 0.95 }), cloth2 = new THREE.MeshStandardMaterial({ color: new THREE.Color(shirt).lerp(new THREE.Color('#c9b894'), 0.6), roughness: 1 });
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.group) => {
      const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o;
    };
    const limb = (x: number, y: number, g: THREE.BufferGeometry, m: THREE.Material, len: number) => {
      const piv = new THREE.Group(); piv.position.set(x, y, 0); this.group.add(piv);
      part(g, m, 0, -len / 2, 0, piv); this.limbs.push(piv); return piv;
    };
    const leg = () => new THREE.CapsuleGeometry(0.072, 0.62, 6, 12).scale(1, 1, 1.1), arm = () => new THREE.CapsuleGeometry(0.044, 0.48, 6, 12);
    for (const x of [-0.085, 0.085]) {
      const p = limb(x, 0.84, leg(), low, 0.78);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8).scale(0.72, 0.45, 1.6), skin); foot.position.set(0, -0.79, 0.045); foot.castShadow = true; p.add(foot);
    }
    // Shirt and wrapped cloth as turned profiles, flattened front to back
    const lathe = (pts: [number, number][], depth: number) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 22).scale(1, 1, depth);
    part(lathe([[0.155, -0.28], [0.165, -0.2], [0.15, -0.08], [0.165, 0.08], [0.195, 0.2], [0.185, 0.28], [0.11, 0.335], [0.05, 0.35]], 0.62), top, 0, 1.12, 0);
    part(lathe([[0.19, -0.26], [0.178, -0.1], [0.165, 0.06], [0.15, 0.1]], 0.72), low, 0, 0.82, 0);
    part(new THREE.CylinderGeometry(0.045, 0.052, 0.1, 12), skin, 0, 1.47, 0);
    for (const x of [-0.205, 0.205]) {
      const p = limb(x, 1.36, arm(), skin, 0.54);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.14, 6, 12), top); sleeve.position.y = -0.1; sleeve.castShadow = true;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8).scale(0.8, 1.25, 0.6), skin); hand.position.y = -0.57; p.add(sleeve, hand);
    }
    part(new THREE.SphereGeometry(0.105, 18, 14).scale(0.88, 1.12, 1), skin, 0, 1.59, 0.005);
    part(new THREE.SphereGeometry(0.02, 8, 6), skin, 0, 1.58, 0.108);
    const wrap1 = part(new THREE.TorusGeometry(0.088, 0.036, 10, 24), cloth2, 0, 1.655, -0.005); wrap1.rotation.x = Math.PI / 2 + 0.16;
    part(new THREE.SphereGeometry(0.1, 16, 10, 0, 6.3, 0, 1.5), cloth2, 0, 1.655, -0.008);
    this.load = new THREE.Group(); this.group.add(this.load);
    if (carry === 'raw' || carry === 'fired') {
      const m = new THREE.MeshStandardMaterial({ color: carry === 'raw' ? '#a18a6c' : '#9c4a30', roughness: 0.95 });
      for (let i = 0; i < 8; i++) part(new THREE.BoxGeometry(0.225, 0.074, 0.11), m, i % 2 ? 0.12 : -0.12, 1.74 + Math.floor(i / 2) * 0.078, 0, this.load);
    } else if (carry === 'spoon') {
      const m = new THREE.MeshStandardMaterial({ color: '#4a4643', roughness: 0.7 });
      const h = part(new THREE.CylinderGeometry(0.018, 0.018, 1.3, 6), m, 0.24, 0.9, 0.42, this.load); h.rotation.x = 1.05;
      part(new THREE.SphereGeometry(0.09, 10, 8), m, 0.24, 0.6, 0.95, this.load);
    }
    this.group.userData.part = 'workers';
    this.group.traverse((o) => { o.userData.part = 'workers'; });
  }
  walk(phase: number, amount = 1): void {
    const a = Math.sin(phase) * 0.55 * amount;
    this.limbs[0].rotation.x = a; this.limbs[1].rotation.x = -a;
    this.limbs[2].rotation.x = this.load.visible && this.load.children.length === 8 ? Math.PI * 0.96 : -a * 0.8;
    this.limbs[3].rotation.x = this.load.visible && this.load.children.length === 8 ? Math.PI * 0.96 : a * 0.8;
    this.group.position.y = this.baseY + Math.abs(Math.cos(phase)) * 0.03 * amount;
  }
  work(phase: number): void {
    this.limbs[2].rotation.x = -0.9 + Math.sin(phase) * 0.35; this.limbs[3].rotation.x = -0.9 + Math.sin(phase) * 0.35;
    this.group.position.y = this.baseY;
  }
  baseY = 0;
}

export type StageKey = 'clay' | 'moulding' | 'drying' | 'loading' | 'preheating' | 'firing' | 'cooling' | 'unloading';

export class Site {
  readonly group = new THREE.Group();
  readonly spots: Record<'clay' | 'moulding' | 'drying' | 'stock', THREE.Vector3>;
  private readonly walkers: { w: Worker; kind: 'load' | 'unload' | 'fire' | 'mould' | 'clay' | 'cart'; phase: number; k: number }[] = [];
  private readonly mould: THREE.InstancedMesh;
  private readonly mouldSlots: THREE.Vector3[] = [];
  private readonly wet = { value: 0 };
  private t = 0;
  private readonly carts: { g: THREE.Group; load: THREE.Object3D; phase: number; raw: boolean }[] = [];

  constructor(private readonly sim: KilnSim, private readonly model: KilnModel) {
    const E = model.extent, r = rng(5);
    const back = -(E.z + 9), front = E.z + 9;
    this.spots = {
      drying: new THREE.Vector3(-E.x * 0.28, 0, back - 17), moulding: new THREE.Vector3(E.x * 0.55, 0, back - 14),
      clay: new THREE.Vector3(E.x + 20, 0, back - 8), stock: new THREE.Vector3(-E.x * 0.4, 0, front + 7),
    };
    const yard = { x: E.x + 38, z: E.z + 42 };
    const coal = new THREE.Vector3(E.x * 0.74, 0, front + 5), gates = model.gates.map((q) => model.layout.point(q, 1));
    this.group.add(fields(640, yard), workingGround(yard, {
      kiln: model.layout, extent: E, gates, stock: this.spots.stock, coal, clay: this.spots.clay, drying: this.spots.drying, moulding: this.spots.moulding,
    }));
    const near = (p: THREE.Vector3, rx: number, rz: number) => (x: number, z: number) => Math.abs(x - p.x) < rx && Math.abs(z - p.z) < rz;
    const busy = [near(this.spots.stock, 32, 13), near(this.spots.drying, 20, 17), near(this.spots.moulding, 12, 10), near(this.spots.clay, 13, 10), near(coal, 8, 7)];
    this.group.add(trees(yard), grass(yard, E, (x, z) => busy.some((f) => f(x, z)) || gates.some(([gx, gz]) => Math.hypot(x - gx, z - gz) < 7)));
    this.group.add(rubble([
      ...gates.map(([x, z]) => ({ x, z: z + Math.sign(z) * 6, spread: 4, n: 70 })),
      { x: this.spots.stock.x, z: this.spots.stock.z + 3, spread: 15, n: 420 }, { x: this.spots.drying.x, z: this.spots.drying.z, spread: 14, n: 120 },
    ], model.layout));

    this.hacks(r);
    this.stock(r);
    this.clayPit(r);
    this.stores(E, front, coal);

    // Moulding ground: wet bricks laid on edge in rows
    const m = this.spots.moulding;
    for (let i = 0; i < 9; i++) for (let j = 0; j < 58; j++) this.mouldSlots.push(new THREE.Vector3(m.x - 7 + j * 0.27, 0.045, m.z - 6 + i * 1.35 + (j % 2) * 0.02));
    const mat = looseBrick();
    this.mould = new THREE.InstancedMesh(new THREE.BoxGeometry(0.114, 0.076, 0.229), mat, this.mouldSlots.length);
    const M = new THREE.Matrix4(), col = new THREE.Color();
    this.mouldSlots.forEach((p, i) => { this.mould.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z)); this.mould.setColorAt(i, col.set('#6f5a43')); });
    this.mould.castShadow = this.mould.receiveShadow = true; this.mould.userData.part = 'moulding'; this.mould.frustumCulled = false;
    this.group.add(this.mould);

    // Prepared clay beside the moulders
    const lump = new THREE.MeshStandardMaterial({ ...surface('bank', 1.4), color: '#a9937a', roughness: 0.8 });
    for (let i = 0; i < 4; i++) {
      const o = heap(1.0 + r() * 0.3, 0.62, i * 7.3, lump, 0.16);
      o.position.set(m.x - 8.6, 0, m.z - 5 + i * 3.6); o.userData.part = 'moulding'; this.group.add(o);
    }

    const shirts = ['#b9c4c9', '#8c4a3f', '#4c6b8a', '#c9b06a', '#6d7f5a', '#d8d2c4', '#7a5b7f', '#a86b45'];
    const cloths = ['#4b4f57', '#6b5c4a', '#2f3b4c', '#5a4a44'];
    const crew = (n: number, kind: 'load' | 'unload' | 'fire' | 'mould' | 'clay', carry: 'none' | 'raw' | 'fired' | 'spoon') => {
      for (let i = 0; i < n; i++) {
        const w = new Worker(shirts[Math.floor(r() * shirts.length)], cloths[Math.floor(r() * cloths.length)], carry);
        this.walkers.push({ w, kind, phase: r() * 10, k: i }); this.group.add(w.group);
      }
    };
    crew(4, 'load', 'raw'); crew(4, 'unload', 'fired'); crew(2, 'fire', 'spoon'); crew(3, 'mould', 'none'); crew(2, 'clay', 'none');
    for (let i = 0; i < 4; i++) this.addCart(i % 2 === 0, i);
  }

  /** Open lattice stacks in which green bricks air-dry. */
  private hacks(r: () => number): void {
    const c = this.spots.drying, items: [number, number, number, number, number][] = [];
    for (let row = 0; row < 15; row++) {
      const z = c.z - 13 + row * 1.9, len = 20 + Math.floor(r() * 5) * 2, x0 = c.x - 14 + (r() - 0.5) * 3;
      for (let q = 0; q < len / 0.17; q += 48) {
        const w = (Math.min(q + 45, len / 0.17) - q) * 0.17, b = shadowBox(w, 0.86, 0.2); b.position.set(x0 + q * 0.17 + w / 2 - 0.08, 0.46, z); this.group.add(b);
      }
      for (let i = 0; i < len / 0.17; i++) {
        if (Math.floor(i / 48) % 1 === 0 && i % 48 > 44) continue;
        for (let k = 0; k < 8; k++) items.push([x0 + i * 0.17, 0.06 + k * 0.114, z, (i + k) % 2 ? 0.42 : -0.42, r()]);
      }
    }
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.076, 0.112, 0.229), looseBrick(), items.length);
    const M = new THREE.Matrix4(), col = new THREE.Color();
    items.forEach(([x, y, z, a, s], i) => {
      mesh.setMatrixAt(i, M.makeRotationY(a + (s - 0.5) * 0.16).setPosition(x + (s - 0.5) * 0.012, y, z + noise2(x * 0.6, z * 3) * 0.05));
      mesh.setColorAt(i, col.set('#b3a082').multiplyScalar(0.80 + ((s * 7.13) % 1) * 0.34));
    });
    mesh.receiveShadow = true; mesh.userData.part = 'drying'; mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  private stock(r: () => number): void {
    const c = this.spots.stock, items: [number, number, number, number, number, number][] = [], tone = new THREE.Color();
    const pick = () => { const t = r(); return t < 0.55 ? 0 : t < 0.8 ? 1 : t < 0.93 ? 2 : 3; };
    // Only bricks on the outside of a stack are drawn.
    const stack = (x: number, z: number, nx: number, nz: number, h: number, yaw: number) => {
      const L = 0.234, W = 0.117, w = nx * L, d = nz * W, ca = Math.cos(yaw), sa = Math.sin(yaw);
      const put = (u: number, y: number, v: number, turn: number) => items.push([x + ca * u + sa * v, y, z - sa * u + ca * v, yaw + turn + (r() - 0.5) * 0.05, pick(), r()]);
      for (let k = 0; k < h; k++) {
        const y = 0.04 + k * 0.078, header = k % 2 === 1, a = header ? nx * 2 : nx, b = header ? nz / 2 : nz, top = k >= h - 2;
        for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) {
          if (!top && i > 0 && i < a - 1 && j > 0 && j < b - 1) continue;
          if (k === h - 1 && noise2(i * 0.35 + x, j * 0.35 + z) > 0.12) continue; // unfinished top course
          put((i + 0.5) * w / a - w / 2 + (r() - 0.5) * 0.012, y, (j + 0.5) * d / b - d / 2 + (r() - 0.5) * 0.012, header ? Math.PI / 2 : 0);
        }
      }
      const s = shadowBox(w, h * 0.078 - 0.1, d); s.position.set(x, h * 0.039, z); s.rotation.y = yaw; this.group.add(s);
    };
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
      if (r() < 0.14) continue;
      stack(c.x - 14 + i * 5.6 + (r() - 0.5) * 0.5, c.z + j * 3.9 + (r() - 0.5) * 0.5, 17, 20, 13 + Math.floor(r() * 9), (r() - 0.5) * 0.07);
    }
    const tx = c.x + 24, tz = this.model.extent.z + 18, yaw = 0.25;
    for (let i = 0; i < 18; i++) for (let j = 0; j < 16; j++) for (let k = 0; k < 3; k++) {
      if (k === 2 && noise2(i * 0.4, j * 0.4 + 9) > 0) continue;
      const u = -2.2 + i * 0.245, v = -0.95 + j * 0.125;
      items.push([tx + Math.cos(yaw) * u + Math.sin(yaw) * v, 1.62 + k * 0.078, tz - Math.sin(yaw) * u + Math.cos(yaw) * v, yaw + (r() - 0.5) * 0.12, pick(), r()]);
    }
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.229, 0.076, 0.112), looseBrick(), items.length), M = new THREE.Matrix4();
    const tones = ['#a8644a', '#97543d', '#bb7f60', '#6d483b'];
    items.forEach(([x, y, z, a, t, k], i) => { mesh.setMatrixAt(i, M.makeRotationY(a).setPosition(x, y, z)); mesh.setColorAt(i, tone.set(tones[t]).multiplyScalar(0.82 + k * 0.34)); });
    mesh.receiveShadow = true; mesh.userData.part = 'stock'; mesh.frustumCulled = false;
    this.group.add(mesh, this.truck(tx, tz, yaw));
  }

  private clayPit(r: () => number): void {
    const c = this.spots.clay, g = new THREE.Group(), seg = 120, rows = 34, pos: number[] = [], uv: number[] = [], idx: number[] = [], col: number[] = [];
    // One continuous surface: dug floor, crumbling edge and thrown-up spoil
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, t = j / rows, w = noise2(Math.cos(a) * 1.7 + 5, Math.sin(a) * 1.7), rr = 12.5 * t, x = Math.cos(a) * rr * (1 + 0.10 * w), z = Math.sin(a) * rr * 0.74 * (1 + 0.10 * w);
      const e = rr + noise2(x * 0.8, z * 0.8) * 0.55, rim = Math.exp(-(((e - 9.1) / 1.35) ** 2)) * (0.95 + 0.75 * noise2(Math.cos(a) * 3 + 2, Math.sin(a) * 3));
      const y = 0.05 + rim * 1.25 + noise2(x * 1.7, z * 1.7) * 0.12 * Math.min(1, (12.5 - rr) * 0.6) + noise2(x * 5, z * 5) * 0.035 - 0.10 * Math.max(0, t - 0.92) / 0.08;
      const wet = Math.min(1, Math.max(0, (7.6 - e) / 1.6)); pos.push(x, y, z); uv.push(x / 3.4, z / 3.4); col.push(1 - 0.5 * wet, 1 - 0.54 * wet, 1 - 0.6 * wet);
      if (i < seg && j < rows) { const b = j * (seg + 1) + i, d = b + seg + 1; idx.push(b, b + 1, d, d, b + 1, d + 1); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const pit = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...surface('bank', 1.6), vertexColors: true, roughness: 0.86 })); pit.castShadow = pit.receiveShadow = true;
    const water = new THREE.Mesh(new THREE.CircleGeometry(5.4, 60).rotateX(-Math.PI / 2).scale(1.1, 1, 0.62), new THREE.MeshStandardMaterial({ color: '#4b4c3f', roughness: 0.07, metalness: 0, envMapIntensity: 1.6 }));
    water.position.set(-0.8, 0.075, 0.7);
    g.add(pit, water);
    const spoil = new THREE.MeshStandardMaterial({ ...surface('bank', 1.6), roughness: 1 });
    for (let i = 0; i < 5; i++) { const o = heap(1.7 + r() * 1.3, 0.9 + r() * 0.6, i * 11.1, spoil, 0.2); o.position.set(-14 - r() * 3, 0, -6 + i * 3); g.add(o); }
    g.position.copy(c); g.traverse((o) => { o.userData.part = 'clay'; });
    this.group.add(g);
  }

  private stores(E: { x: number; z: number }, front: number, at: THREE.Vector3): void {
    const coal = heap(5.0, 2.3, 3, new THREE.MeshStandardMaterial({ color: '#262525', normalMap: surface('bank').normalMap, normalScale: new THREE.Vector2(3, 3), roughness: 0.62 }), 0.24);
    coal.position.copy(at); coal.userData.part = 'coal'; this.group.add(coal);
    const wall = new THREE.MeshStandardMaterial({ ...surface('masonry'), color: '#efe3d6', roughness: 0.95 });
    const tin = new THREE.MeshStandardMaterial({ color: '#8f9695', roughness: 0.42, metalness: 0.75 }), rust = new THREE.MeshStandardMaterial({ color: '#8b6a54', roughness: 0.75, metalness: 0.35 });
    const sheet = new THREE.PlaneGeometry(4.9, 4, 98, 1).rotateX(-Math.PI / 2), sp = sheet.attributes.position;
    for (let i = 0; i < sp.count; i++) sp.setY(i, Math.sin(sp.getX(i) * 41) * 0.022);
    sheet.computeVertexNormals(); tin.side = rust.side = THREE.DoubleSide;
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group(), b = new THREE.Mesh(boxUv(4.2, 2.3, 3.2, 1.92), wall), roof = new THREE.Mesh(sheet, i % 3 === 1 ? rust : tin);
      b.position.y = 1.15; roof.position.y = 2.52; roof.rotation.x = 0.12;
      const dark = new THREE.MeshStandardMaterial({ color: '#3b4a4c', roughness: 0.8 }), frame = new THREE.MeshStandardMaterial({ color: '#6b5844', roughness: 0.9 });
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.88, 1.8, 0.06), dark); door.position.set(0.7, 0.9, 1.6);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.1), frame); lintel.position.set(0.7, 1.87, 1.61);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.55, 0.05), new THREE.MeshStandardMaterial({ color: '#17191a', roughness: 0.5 })); win.position.set(-1, 1.35, 1.6);
      g.add(b, roof, door, lintel, win);
      for (let k = 0; k < 5; k++) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.076, 0.11), wall); st.position.set(-1.8 + k * 0.85, 2.62 - 0.12 * (k % 2 ? 1 : -1) , k % 2 ? 1.2 : -1.2); st.rotation.y = k; g.add(st); }
      g.position.set(E.x + 12 + (i % 3) * 5.2, 0, front - 2 + Math.floor(i / 3) * 8);
      g.traverse((o) => { o.castShadow = o.receiveShadow = true; o.userData.part = 'huts'; }); this.group.add(g);
    }
  }

  private truck(x: number, z: number, yaw: number): THREE.Group {
    const t = new THREE.Group(), paint = (color: string, roughness = 0.45, metalness = 0.15) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const red = paint('#a94a2c'), cream = paint('#d9c79a'), teal = paint('#2f6d6c'), dark = paint('#24272a', 0.8, 0), steel = paint('#8c8f90', 0.35, 0.8), glass = paint('#2b3a40', 0.06, 0.1);
    const box = (w: number, h: number, d: number, m: THREE.Material, px: number, py: number, pz: number, rad = 0.03) => { const o = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(rad, h / 2.1, w / 2.1, d / 2.1)), m); o.position.set(px, py, pz); t.add(o); return o; };
    box(6.9, 0.2, 0.9, dark, 0.7, 0.78, 0); box(5.2, 0.12, 2.35, paint('#7a6248', 0.9, 0), 0, 1.2, 0);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) box(5.2, 0.2, 0.05, k % 2 ? cream : red, 0, 1.38 + k * 0.23, s * 1.16, 0.01);
      for (let k = 0; k < 6; k++) box(0.07, 0.78, 0.08, teal, -2.5 + k, 1.6, s * 1.2, 0.01);
    }
    for (let k = 0; k < 3; k++) box(0.05, 0.2, 2.3, k % 2 ? cream : red, -2.6, 1.38 + k * 0.23, 0, 0.01);
    box(1.75, 1.05, 2.2, red, 3.6, 1.5, 0, 0.14); box(1.6, 0.95, 2.1, red, 3.52, 2.4, 0, 0.16); box(1.9, 0.09, 2.3, cream, 3.5, 2.92, 0, 0.04);
    box(0.05, 0.62, 1.8, glass, 4.32, 2.42, 0, 0.02); for (const s of [-1, 1]) { box(0.95, 0.55, 0.04, glass, 3.5, 2.42, s * 1.05, 0.02); box(0.1, 0.26, 0.16, dark, 4.3, 2.35, s * 1.3, 0.03); }
    box(0.08, 0.5, 1.3, steel, 4.5, 1.45, 0, 0.02); for (let k = 0; k < 5; k++) box(0.03, 0.035, 1.2, dark, 4.55, 1.28 + k * 0.085, 0, 0.01);
    box(0.22, 0.24, 2.4, cream, 4.62, 0.9, 0, 0.05);
    for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 20).rotateZ(Math.PI / 2), paint('#eee8d6', 0.1, 0)); l.position.set(4.52, 1.42, s * 0.86); t.add(l); box(1.25, 0.1, 0.34, teal, 3.5, 1.12, s * 1.02, 0.04); }
    const tyre = new THREE.TorusGeometry(0.36, 0.15, 12, 30), hub = new THREE.CylinderGeometry(0.22, 0.22, 0.22, 18).rotateX(Math.PI / 2);
    for (const px of [-1.75, -0.65, 3.5]) for (const s of [-1, 1]) for (const d of px < 3 ? [0, 0.3] : [0]) { const w = new THREE.Mesh(tyre, dark), q = new THREE.Mesh(hub, steel); w.position.set(px, 0.5, s * (1.02 - d)); q.position.copy(w.position); t.add(w, q); }
    t.position.set(x, 0, z); t.rotation.y = yaw; t.traverse((o) => { o.castShadow = o.receiveShadow = true; o.userData.part = 'stock'; });
    return t;
  }

  private addCart(raw: boolean, i: number): void {
    const g = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: '#4a4038', roughness: 0.8 });
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 1.7), dark); bed.position.y = 0.62; g.add(bed);
    for (const x of [-0.55, 0.55]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.045, 8, 26), dark); w.rotation.y = Math.PI / 2; w.position.set(x, 0.42, 0); g.add(w); }
    for (const x of [-0.35, 0.35]) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 6), dark); s.rotation.x = Math.PI / 2 - 0.12; s.position.set(x, 0.75, 1.4); g.add(s); }
    const load = new THREE.InstancedMesh(new THREE.BoxGeometry(0.112, 0.074, 0.226), looseBrick(), 7 * 6 * 6), LM = new THREE.Matrix4(), lc = new THREE.Color(), lr = rng(i + 3);
    for (let k = 0; k < 252; k++) { load.setMatrixAt(k, LM.makeRotationY((lr() - 0.5) * 0.1).setPosition(-0.36 + (k % 7) * 0.12, 0.7 + Math.floor(k / 42) * 0.077, -0.62 + (Math.floor(k / 7) % 6) * 0.24)); load.setColorAt(k, lc.set(raw ? '#b3a082' : '#a15d44').multiplyScalar(0.8 + lr() * 0.35)); }
    g.add(load);
    const w = new Worker(raw ? '#c8c2b0' : '#5c7488', '#3e4048'); w.group.position.set(0, 0, 2.05); w.group.rotation.y = 0; g.add(w.group);
    g.traverse((o) => { o.castShadow = true; o.userData.part = 'workers'; });
    this.group.add(g);
    this.carts.push({ g, load, phase: i * 0.27, raw });
    this.walkers.push({ w, kind: 'cart', phase: i, k: i });
  }

  /** Way round the outside of the kiln between a yard and a point near the trench. */
  private cartPath(raw: boolean): THREE.CatmullRomCurve3 {
    const { layout: L } = this.sim, E = this.model.extent;
    const s = raw ? this.sim.front + this.sim.head + 6 : this.sim.front + this.sim.tail - 6;
    const near = this.model.gates.reduce((a, b) => (this.dist(a, s) < this.dist(b, s) ? a : b));
    const [x, z] = L.point(near, 1), side = Math.sign(z) || 1;
    const home = raw ? this.spots.drying : this.spots.stock, hs = Math.sign(home.z);
    const pts = [new THREE.Vector3(x, 0, z - side * 1.5), new THREE.Vector3(x, 0, side * (E.z + 4))];
    if (hs !== side) {
      const ex = x < 0 ? -(E.x + 5) : E.x + 5;
      pts.push(new THREE.Vector3(ex, 0, side * (E.z + 3)), new THREE.Vector3(ex, 0, hs * (E.z + 3)));
    }
    pts.push(new THREE.Vector3(home.x + (raw ? 13 : 16), 0, home.z - hs * 5));
    return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.25);
  }
  private dist(a: number, b: number): number { const L = this.sim.layout.L, d = wrap(a - b, L); return Math.min(d, L - d); }
  private paths: Record<string, { key: number; curve: THREE.CatmullRomCurve3; len: number }> = {};

  update(dt: number): void {
    this.t += dt;
    const { sim } = this, L = sim.layout, t = this.t;
    const face = (g: THREE.Object3D, dx: number, dz: number) => { g.rotation.y = Math.atan2(dx, dz); };
    for (const a of this.walkers) {
      const g = a.w.group;
      if (a.kind === 'load' || a.kind === 'unload') {
        const load = a.kind === 'load', edge = load ? sim.head : sim.tail, dir = load ? 1 : -1;
        const cyc = (t * 0.09 + a.phase + a.k * 0.25) % 1, out = cyc < 0.5, f = out ? cyc * 2 : 2 - cyc * 2;
        const lane = 0.16 + 0.22 * a.k, d = edge + dir * (1.1 + f * 9);
        const [x, z] = L.point(sim.front + d, lane), [x2, z2] = L.point(sim.front + d + (out ? dir : -dir) * 0.3, lane);
        g.position.x = x; g.position.z = z; a.w.baseY = 0.02; face(g, x2 - x, z2 - z);
        a.w.load.visible = load ? !out : out; a.w.walk(t * 6 + a.phase);
      } else if (a.kind === 'fire') {
        const d = -sim.params.feedLength * (0.5 + 0.42 * Math.sin(t * 0.13 + 0.9 + a.k * 2.4)), lane = 0.28 + 0.44 * a.k + 0.16 * Math.sin(t * 0.21 + a.k * 3);
        const [x, z] = L.point(sim.front + d, lane), dx = x - g.position.x, dz = z - g.position.z;
        a.w.baseY = STACK_HEIGHT + 0.28; g.position.x = x; g.position.z = z;
        if (Math.hypot(dx, dz) > 1e-4) face(g, dx, dz);
        a.w.walk(t * 4, 0.5);
      } else if (a.kind === 'mould') {
        const slot = this.mouldSlots[Math.floor((((t * 1.6 + a.k * 174) % 522) / 522) * this.mouldSlots.length)];
        g.position.set(slot.x, 0, slot.z + 0.55); face(g, 0, -1); a.w.baseY = -0.32; a.w.work(t * 5 + a.k); g.rotation.x = 0;
      } else if (a.kind === 'clay') {
        const c = this.spots.clay; g.position.set(c.x + 2.5 + a.k * 1.7, 0, c.z - 1 + a.k * 2.2); g.rotation.y = 0.8 + a.k; a.w.baseY = 0.02; a.w.work(t * 2.4 + a.k * 2);
      } else a.w.walk(t * 5 + a.phase, 0.8);
    }
    for (const raw of [true, false]) {
      const k = raw ? 'raw' : 'fired', key = Math.floor(sim.front / 4);
      if (this.paths[k]?.key !== key) { const curve = this.cartPath(raw); this.paths[k] = { key, curve, len: curve.getLength() }; }
    }
    const v = new THREE.Vector3(), w = new THREE.Vector3();
    for (const c of this.carts) {
      const p = this.paths[c.raw ? 'raw' : 'fired'];
      c.phase = (c.phase + dt * 1.5 / (2 * p.len)) % 1;
      const toHome = c.phase < 0.5, f = toHome ? c.phase * 2 : 2 - c.phase * 2, e = Math.min(0.999, Math.max(0.001, f));
      p.curve.getPointAt(e, v); p.curve.getTangentAt(e, w);
      if (!toHome) w.negate();
      c.g.position.copy(v); c.g.rotation.y = Math.atan2(w.x, w.z);
      c.load.visible = c.raw ? !toHome : toHome;
    }
    // Fresh bricks are dark and lighten as they lose water.
    const col = new THREE.Color(), wet = new THREE.Color('#5c4936'), dry = new THREE.Color('#a18b6b'), n = this.mouldSlots.length;
    if (Math.floor(t * 4) !== this.wet.value) {
      this.wet.value = Math.floor(t * 4);
      const M = new THREE.Matrix4();
      this.mouldSlots.forEach((p, i) => {
        let age = 1;
        for (let k = 0; k < 3; k++) { const lead = Math.floor((((t * 1.6 + k * 174) % 522) / 522) * n); age = Math.min(age, wrap(lead - i, n) / (n / 3)); }
        this.mould.setColorAt(i, col.copy(wet).lerp(dry, Math.pow(age, 0.6)));
        const s = age > 0.97 ? 0 : 1;
        this.mould.setMatrixAt(i, M.makeScale(s, s, s).setPosition(p.x, p.y, p.z));
      });
      this.mould.instanceColor!.needsUpdate = true; this.mould.instanceMatrix.needsUpdate = true;
    }
  }
}
