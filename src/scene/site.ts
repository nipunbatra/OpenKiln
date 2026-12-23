/** Surroundings of the kiln: fields, brick yard, clay pit, stores and people. */
import * as THREE from 'three';
import { wrap } from '../sim/layout';
import { STACK_HEIGHT } from '../sim/setting';
import type { KilnSim } from '../sim/solver';
import type { KilnModel } from './kilnModel';
import { brickWall, clay, landscape, rng, soil } from './textures';

export const HAZE = new THREE.Color('#d9d6cb');

export function sky(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 18), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { haze: { value: HAZE }, high: { value: new THREE.Color('#7fa3c4') }, sun: { value: new THREE.Vector3(0.55, 0.42, 0.5).normalize() } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 haze, high, sun; varying vec3 d;
      void main(){ vec3 n = normalize(d); float h = smoothstep(0.0, 0.55, n.y);
        vec3 c = mix(haze, high, pow(h, 0.8)); float s = max(0.0, dot(n, sun));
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
    const low = new THREE.MeshStandardMaterial({ color: cloth, roughness: 0.95 });
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.group) => {
      const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o;
    };
    const limb = (x: number, y: number, g: THREE.BufferGeometry, m: THREE.Material, len: number) => {
      const piv = new THREE.Group(); piv.position.set(x, y, 0); this.group.add(piv);
      part(g, m, 0, -len / 2, 0, piv); this.limbs.push(piv); return piv;
    };
    limb(-0.09, 0.84, new THREE.CapsuleGeometry(0.075, 0.66, 4, 8), low, 0.8);
    limb(0.09, 0.84, new THREE.CapsuleGeometry(0.075, 0.66, 4, 8), low, 0.8);
    part(new THREE.CapsuleGeometry(0.165, 0.36, 4, 12), top, 0, 1.1, 0);
    part(new THREE.CylinderGeometry(0.16, 0.2, 0.34, 12), low, 0, 0.8, 0);
    limb(-0.23, 1.32, new THREE.CapsuleGeometry(0.05, 0.5, 4, 8), skin, 0.56);
    limb(0.23, 1.32, new THREE.CapsuleGeometry(0.05, 0.5, 4, 8), skin, 0.56);
    part(new THREE.SphereGeometry(0.115, 14, 12), skin, 0, 1.55, 0);
    part(new THREE.SphereGeometry(0.128, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), top, 0, 1.57, 0);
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
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(640, 640).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: landscape(2048, 640, yard), roughness: 1 }));
    ground.receiveShadow = true; ground.position.y = -0.02; ground.userData.part = 'yard';
    this.group.add(ground);
    // Finer soil near the kiln, faded at its edge
    const near = soil(); near.repeat.set(26, 26);
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d')!, q = g.createRadialGradient(128, 128, 40, 128, 128, 126);
    q.addColorStop(0, '#6a6a6a'); q.addColorStop(1, '#000'); g.fillStyle = q; g.fillRect(0, 0, 256, 256);
    const fine = new THREE.Mesh(new THREE.PlaneGeometry(yard.x * 2, yard.z * 2).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: near, alphaMap: new THREE.CanvasTexture(c), transparent: true, roughness: 1, depthWrite: false, color: '#e2d6c2' }));
    fine.receiveShadow = true; fine.position.y = 0.005; fine.userData.part = 'yard';
    this.group.add(fine);

    this.trees(yard, r);
    this.hacks(r);
    this.stock(r);
    this.clayPit(r);
    this.stores(E, front);

    // Moulding ground: wet bricks laid on edge in rows
    const m = this.spots.moulding;
    for (let i = 0; i < 9; i++) for (let j = 0; j < 58; j++) this.mouldSlots.push(new THREE.Vector3(m.x - 7 + j * 0.27, 0.045, m.z - 6 + i * 1.35 + (j % 2) * 0.02));
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
    this.mould = new THREE.InstancedMesh(new THREE.BoxGeometry(0.114, 0.076, 0.229), mat, this.mouldSlots.length);
    const M = new THREE.Matrix4(), col = new THREE.Color();
    this.mouldSlots.forEach((p, i) => { this.mould.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z)); this.mould.setColorAt(i, col.set('#6f5a43')); });
    this.mould.castShadow = this.mould.receiveShadow = true; this.mould.userData.part = 'moulding'; this.mould.frustumCulled = false;
    this.group.add(this.mould);

    // Prepared clay beside the moulders
    const lump = new THREE.MeshStandardMaterial({ map: clay(), color: '#a08a70', roughness: 0.85 });
    for (let i = 0; i < 4; i++) {
      const o = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 10, 0, 6.3, 0, 1.5).scale(1.2, 0.7, 1), lump);
      o.position.set(m.x - 8.4, 0, m.z - 5 + i * 3.6); o.castShadow = o.receiveShadow = true; o.userData.part = 'moulding'; this.group.add(o);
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

  private trees(yard: { x: number; z: number }, r: () => number): void {
    const spots: [number, number, number][] = [];
    while (spots.length < 230) {
      const x = (r() - 0.5) * 600, z = (r() - 0.5) * 600;
      if (Math.abs(x) < yard.x + 8 && Math.abs(z) < yard.z + 34) continue;
      // Trees stand in lines along field edges and in small groves
      const grove = r() < 0.4;
      spots.push([grove ? Math.round(x / 80) * 80 + (r() - 0.5) * 26 : x, grove ? Math.round(z / 90) * 90 + (r() - 0.5) * 22 : Math.round(z / 58) * 58 + (r() - 0.5) * 4, 0.7 + r() * 0.8]);
    }
    const ok = spots.filter(([x, z]) => Math.abs(x) > yard.x + 5 || Math.abs(z) > yard.z + 34);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.28, 3.4, 7), new THREE.MeshStandardMaterial({ color: '#5a4938', roughness: 1 }), ok.length);
    const blob = new THREE.IcosahedronGeometry(1, 3), p = blob.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      v.multiplyScalar(1 + 0.16 * Math.sin(v.x * 7 + v.y * 5) * Math.cos(v.z * 6 + v.y * 3) + 0.08 * Math.sin(v.x * 17 + v.z * 13));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    blob.computeVertexNormals();
    const crown = new THREE.InstancedMesh(blob, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }), ok.length * 4);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler(), col = new THREE.Color();
    ok.forEach(([x, z, k], i) => {
      trunk.setMatrixAt(i, M.compose(P.set(x, 1.6 * k, z), Q.identity(), S.set(k, k, k)));
      for (let j = 0; j < 4; j++) {
        const a = r() * 6.28, d = j ? 1.3 : 0, s = (j ? 1.5 : 2.2) * k * (0.8 + r() * 0.4);
        P.set(x + Math.cos(a) * d * k, (3.9 + (j ? r() * 1.4 - 0.4 : 0.6)) * k, z + Math.sin(a) * d * k);
        crown.setMatrixAt(i * 4 + j, M.compose(P, Q.setFromEuler(E.set(r() * 6, r() * 6, 0)), S.set(s, s * 0.82, s)));
        crown.setColorAt(i * 4 + j, col.setHSL(0.21 + r() * 0.06, 0.24 + r() * 0.12, 0.17 + r() * 0.09));
      }
    });
    crown.castShadow = trunk.castShadow = true;
    this.group.add(trunk, crown);
  }

  /** Open lattice stacks in which green bricks air-dry. */
  private hacks(r: () => number): void {
    const c = this.spots.drying, items: [number, number, number, number, number][] = [];
    for (let row = 0; row < 15; row++) {
      const z = c.z - 13 + row * 1.9, len = 20 + Math.floor(r() * 5) * 2, x0 = c.x - 14 + (r() - 0.5) * 3;
      for (let i = 0; i < len / 0.17; i++) {
        if (Math.floor(i / 48) % 1 === 0 && i % 48 > 44) continue;
        for (let k = 0; k < 8; k++) items.push([x0 + i * 0.17, 0.06 + k * 0.114, z, (i + k) % 2 ? 0.42 : -0.42, r()]);
      }
    }
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.076, 0.112, 0.229), new THREE.MeshStandardMaterial({ roughness: 0.95 }), items.length);
    const M = new THREE.Matrix4(), col = new THREE.Color();
    items.forEach(([x, y, z, a, s], i) => {
      mesh.setMatrixAt(i, M.makeRotationY(a).setPosition(x, y, z));
      mesh.setColorAt(i, col.set('#a39072').multiplyScalar(0.82 + s * 0.3));
    });
    mesh.castShadow = mesh.receiveShadow = true; mesh.userData.part = 'drying'; mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  private stock(r: () => number): void {
    const c = this.spots.stock, tex = brickWall([158, 88, 66], [104, 62, 48], 6);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 });
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
      if (r() < 0.12) continue;
      const w = 4.2, h = 1.5 + Math.floor(r() * 4) * 0.23, d = 2.4;
      const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
      const f = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let k = 0; k < 24; k++) { const [a, b] = f[Math.floor(k / 4)]; uv.setXY(k, uv.getX(k) * a / 1.83, uv.getY(k) * b / 0.914); }
      const m = new THREE.Mesh(g, mat);
      m.position.set(c.x - 14 + i * 5.6 + (r() - 0.5) * 0.4, h / 2, c.z + j * 3.9 + (r() - 0.5) * 0.4); m.rotation.y = (r() - 0.5) * 0.05;
      m.castShadow = m.receiveShadow = true; m.userData.part = 'stock';
      this.group.add(m);
    }
  }

  private clayPit(r: () => number): void {
    const c = this.spots.clay, tex = clay(), g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ map: tex, color: '#e6d6bd', roughness: 1 });
    // Raised rim with a wet floor inside
    const ring = new THREE.TorusGeometry(8.2, 1.7, 14, 72), p = ring.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(y, x);
      p.setXYZ(i, x * (1 + 0.07 * Math.sin(a * 3)), y * 0.72 * (1 + 0.05 * Math.cos(a * 5)), z * (0.55 + 0.22 * Math.sin(a * 7 + 1) + 0.12 * Math.sin(a * 13)));
    }
    ring.rotateX(-Math.PI / 2); ring.computeVertexNormals();
    const rim = new THREE.Mesh(ring, mat); rim.castShadow = rim.receiveShadow = true;
    const wet = new THREE.Mesh(new THREE.CircleGeometry(8, 48).rotateX(-Math.PI / 2).scale(1, 1, 0.72), new THREE.MeshStandardMaterial({ map: tex, color: '#6d5a45', roughness: 0.42 }));
    wet.position.y = 0.06; wet.receiveShadow = true;
    const water = new THREE.Mesh(new THREE.CircleGeometry(3.4, 40).rotateX(-Math.PI / 2).scale(1.2, 1, 0.6), new THREE.MeshStandardMaterial({ color: '#4d5a55', roughness: 0.08, metalness: 0.1 }));
    water.position.set(-1.6, 0.09, 0.6);
    g.add(rim, wet, water);
    for (let i = 0; i < 6; i++) {
      const s = 1.1 + r() * 1.3, m = new THREE.Mesh(new THREE.SphereGeometry(s, 18, 10, 0, 6.3, 0, 1.5).scale(1.4, 0.55, 1), mat);
      m.position.set(-11.5 - r() * 4, 0, -5 + i * 2); m.castShadow = m.receiveShadow = true; g.add(m);
    }
    g.position.copy(c); g.traverse((o) => { o.userData.part = 'clay'; });
    this.group.add(g);
  }

  private stores(E: { x: number; z: number }, front: number): void {
    // Coal heap, crusher shed and worker huts
    const coal = new THREE.MeshStandardMaterial({ color: '#1f1e1e', roughness: 0.75 });
    const heap = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2.1, 40, 8), coal), p = heap.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { const n = Math.sin(p.getX(i) * 3.1) * Math.cos(p.getZ(i) * 2.7) * 0.22; if (p.getY(i) > -1) p.setXYZ(i, p.getX(i) + n, p.getY(i) + n * 0.6, p.getZ(i) + n); }
    heap.geometry.computeVertexNormals(); heap.position.set(E.x * 0.74, 1.0, front + 5); heap.scale.set(1.3, 1, 0.9);
    heap.castShadow = heap.receiveShadow = true; heap.userData.part = 'coal'; this.group.add(heap);
    const wall = new THREE.MeshStandardMaterial({ map: brickWall([152, 92, 68], [150, 128, 104], 15), roughness: 0.95 });
    const tin = new THREE.MeshStandardMaterial({ color: '#8d9496', roughness: 0.5, metalness: 0.5 });
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.3, 3.2), wall), roof = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.07, 4), tin);
      b.position.y = 1.15; roof.position.y = 2.5; roof.rotation.x = 0.12;
      const door = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.75), new THREE.MeshStandardMaterial({ color: '#33424a' })); door.position.set(0.7, 0.9, 1.61);
      g.add(b, roof, door); g.position.set(E.x + 12 + (i % 3) * 5.2, 0, front - 2 + Math.floor(i / 3) * 8);
      g.traverse((o) => { o.castShadow = o.receiveShadow = true; o.userData.part = 'huts'; }); this.group.add(g);
    }
    // Truck being loaded with fired bricks
    const t = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: '#b5562f', roughness: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: '#25282b', roughness: 0.7 });
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); t.add(o); };
    box(5.2, 0.14, 2.3, dark, 0, 1.0, 0); box(5.2, 0.75, 0.08, body, 0, 1.45, 1.12); box(5.2, 0.75, 0.08, body, 0, 1.45, -1.12); box(0.08, 0.75, 2.2, body, -2.58, 1.45, 0);
    box(4.6, 0.62, 2, new THREE.MeshStandardMaterial({ map: brickWall([158, 88, 66], [104, 62, 48], 6), roughness: 0.95 }), 0.1, 1.38, 0);
    box(1.7, 1.75, 2.2, body, 3.6, 1.55, 0); box(0.1, 0.65, 1.8, new THREE.MeshStandardMaterial({ color: '#5f7681', roughness: 0.15 }), 4.46, 1.95, 0);
    for (const [x, z] of [[-1.7, 1], [-0.6, 1], [3.5, 1], [-1.7, -1], [-0.6, -1], [3.5, -1]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.32, 20), dark); w.rotation.x = Math.PI / 2; w.position.set(x, 0.5, z); t.add(w); }
    t.position.set(this.spots.stock.x + 24, 0, front + 9); t.rotation.y = 0.25;
    t.traverse((o) => { o.castShadow = o.receiveShadow = true; o.userData.part = 'stock'; }); this.group.add(t);
  }

  private addCart(raw: boolean, i: number): void {
    const g = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: '#4a4038', roughness: 0.8 });
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 1.7), dark); bed.position.y = 0.62; g.add(bed);
    for (const x of [-0.55, 0.55]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.045, 8, 26), dark); w.rotation.y = Math.PI / 2; w.position.set(x, 0.42, 0); g.add(w); }
    for (const x of [-0.35, 0.35]) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 6), dark); s.rotation.x = Math.PI / 2 - 0.12; s.position.set(x, 0.75, 1.4); g.add(s); }
    const load = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.5, 1.5), new THREE.MeshStandardMaterial({ map: brickWall(raw ? [158, 138, 108] : [168, 78, 52], raw ? [112, 96, 74] : [92, 48, 36], 9), roughness: 0.95 }));
    load.position.y = 0.92; g.add(load);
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
