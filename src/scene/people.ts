/** Workers: skinned figures from scripts/people, posed in code. */
import * as THREE from 'three';
import { BOUNDS, FIGURES, JOINTS } from '../assets/people';

type Bone = 'hips' | 'spine' | 'chest' | 'head' | 'armL' | 'foreL' | 'armR' | 'foreR' | 'legL' | 'shinL' | 'footL' | 'legR' | 'shinR' | 'footR';
export type Dress = 0 | 1 | 2;
export type Load = 'none' | 'raw' | 'fired' | 'spoon' | 'spade';

interface Figure { geometry: THREE.BufferGeometry; material: Uint8Array; shade: Uint8Array }
const cache: Figure[] = [];

function figure(kind: Dress): Figure {
  if (cache[kind]) return cache[kind];
  const [n, f, text] = FIGURES[kind], raw = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)), g = new THREE.BufferGeometry();
  let at = 0;
  const take = (bytes: number) => raw.slice(at, (at += bytes));
  const q = new Uint16Array(take(n * 6).buffer), normal = new Int8Array(take(n * 3).buffer), material = take(n), shade = take(n), skin = take(n * 4), weight = take(n * 4), index = new Uint16Array(take(f * 6).buffer);
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) pos[i] = BOUNDS[i % 3] + q[i] / 65535 * (BOUNDS[3 + i % 3] - BOUNDS[i % 3]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skin, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true)); g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.3);
  return (cache[kind] = { geometry: g, material, shade });
}

const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
const iron = new THREE.MeshStandardMaterial({ color: '#4a4643', roughness: 0.65, metalness: 0.3 }), wood = new THREE.MeshStandardMaterial({ color: '#7c6446', roughness: 0.9 });
const SKINS = ['#8a5a3c', '#73472e', '#9a6845', '#643d28'];

const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material): THREE.Mesh => {
  const d = b.clone().sub(a), o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), m);
  o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return o;
};

export class Worker {
  readonly group = new THREE.Group();
  readonly load = new THREE.Group();
  baseY = 0;
  private readonly bone = {} as Record<Bone, THREE.Bone>;
  private readonly hipY: number;

  constructor(dress: Dress, colours: { top: string; lower: string; wrap: string }, private readonly carry: Load = 'none', tone = 0) {
    const { geometry, material, shade } = figure(dress), g = geometry.clone(), n = material.length;
    // The arrays are shared; only the colours belong to this worker
    for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) g.setAttribute(k, geometry.attributes[k]);
    g.setIndex(geometry.index); g.boundingSphere = geometry.boundingSphere;
    const palette = [SKINS[tone % SKINS.length], colours.top, colours.lower, colours.wrap, '#1b1715', '#3b2a22'].map((c) => new THREE.Color(c)), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const c = palette[material[i]], s = shade[i] / 255, y = geometry.attributes.position.getY(i);
      const dust = material[i] === 4 ? 0 : 0.34 * Math.max(0, 1 - y / 0.75) + 0.07; // clothes and legs pick up the yard's dust
      col.set([(c.r * (1 - dust) + 0.42 * dust) * s, (c.g * (1 - dust) + 0.31 * dust) * s, (c.b * (1 - dust) + 0.21 * dust) * s], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const bones = JOINTS.map(([name, parent, x, y, z]) => {
      const b = new THREE.Bone(); b.name = name; this.bone[name as Bone] = b;
      const p = parent < 0 ? [0, 0, 0] : JOINTS[parent].slice(2) as number[]; b.position.set(x - p[0], y - p[1], z - p[2]);
      return b;
    });
    JOINTS.forEach(([, parent], i) => { if (parent >= 0) bones[parent].add(bones[i]); });
    this.hipY = JOINTS[0][3];
    const mesh = new THREE.SkinnedMesh(g, cloth); mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);

    if (carry === 'raw' || carry === 'fired') {
      const m = new THREE.MeshStandardMaterial({ color: carry === 'raw' ? '#a18a6c' : '#94523a', roughness: 0.95 }), I = new THREE.InstancedMesh(new THREE.BoxGeometry(0.225, 0.074, 0.11), m, 10), M = new THREE.Matrix4();
      for (let i = 0; i < 10; i++) I.setMatrixAt(i, M.makeRotationY(((i * 37) % 7 - 3) * 0.02).setPosition(i % 2 ? 0.116 : -0.116, 0.325 + Math.floor(i / 2) * 0.077, -0.005 + ((i * 13) % 5 - 2) * 0.004));
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.022, 0.16), wood); board.position.set(0, 0.275, 0);
      I.castShadow = board.castShadow = true; this.load.add(I, board); this.bone.head.add(this.load);
    } else if (carry !== 'none') this.tool(carry);
    this.group.traverse((o) => { o.userData.part = 'workers'; });
    this.stand();
  }

  /** A ladle or spade whose handle runs through both hands. */
  private tool(carry: 'spoon' | 'spade'): void {
    if (carry === 'spoon') this.stoke(0); else this.dig(0);
    this.group.updateMatrixWorld(true);
    const palm = (side: 'L' | 'R') => { const j = JOINTS.find(([n]) => n === `fore${side}`)!, k = side === 'L' ? 1 : -1; return this.bone[`fore${side}`].localToWorld(new THREE.Vector3(k * 0.336 - j[2], 0.785 - j[3], 0.052 - j[4])); };
    const [low, high] = [palm('L'), palm('R')].sort((p, q) => p.y - q.y), d = low.clone().sub(high).normalize();
    d.y = Math.min(d.y, -0.62); d.normalize();
    const tip = low.clone().addScaledVector(d, (low.y - (carry === 'spoon' ? 0.36 : 0.10)) / -d.y), spade = carry === 'spade';
    this.load.add(rod(low.clone().addScaledVector(d, -0.62), tip, spade ? 0.016 : 0.013, spade ? wood : iron));
    const end = new THREE.Mesh(spade ? new THREE.BoxGeometry(0.21, 0.25, 0.012) : new THREE.SphereGeometry(0.085, 14, 8, 0, 6.3, 1.4, 1.75), iron);
    end.position.copy(tip); if (spade) end.rotation.x = 0.95; this.load.add(end);
    this.load.traverse((o) => { o.castShadow = true; }); this.group.add(this.load);
  }

  private pose(k: Bone, x: number, y = 0, z = 0): void { this.bone[k].rotation.set(x, y, z); }
  private hips(y: number, x = 0, z = 0): void { this.bone.hips.position.set(x, y, z); }
  private get laden(): boolean { return this.load.visible && (this.carry === 'raw' || this.carry === 'fired'); }

  stand(): void {
    this.hips(this.hipY); for (const k of Object.keys(this.bone) as Bone[]) this.pose(k, 0);
    this.pose('armL', 0.04, 0, -0.20); this.pose('armR', 0.04, 0, 0.20); this.pose('foreL', -0.22); this.pose('foreR', -0.22);
  }

  walk(phase: number, amount = 1): void {
    const s = Math.sin(phase), c = Math.cos(phase), a = amount;
    const legs = (side: 'L' | 'R', q: number, lift: number) => {
      const thigh = -0.46 * a * q - 0.05 * a, knee = a * (0.10 + 0.85 * Math.max(0, lift) ** 1.4);
      this.pose(`leg${side}`, thigh); this.pose(`shin${side}`, knee); this.pose(`foot${side}`, -(thigh + knee) * 0.75 + 0.12 * Math.max(0, lift));
    };
    legs('L', s, c); legs('R', -s, -c);
    this.hips(this.hipY - 0.028 * a * Math.abs(s), 0.012 * c * a); this.pose('hips', 0.03 * a, 0.08 * s * a, 0); this.pose('spine', 0.02, -0.08 * s * a, 0); this.pose('chest', 0.02, -0.07 * s * a, 0);
    this.pose('head', this.laden ? 0 : 0.05, 0.05 * s * a, 0);
    if (this.laden) {
      this.pose('armL', -2.45, 0, 0.10); this.pose('foreL', -0.72, 0, 0.25); this.pose('armR', -2.45, 0, -0.10); this.pose('foreR', -0.72, 0, -0.25);
    } else {
      this.pose('armL', 0.50 * s * a, 0, -0.20); this.pose('armR', -0.50 * s * a, 0, 0.20); this.pose('foreL', -0.28 - 0.18 * a * Math.max(0, -s)); this.pose('foreR', -0.28 - 0.18 * a * Math.max(0, s));
    }
    this.group.position.y = this.baseY;
  }

  /** Feeding fuel: both hands on the ladle. */
  stoke(phase: number, step = 0): void {
    this.walk(phase, step);
    const d = 0.08 * Math.sin(phase * 0.7);
    this.pose('spine', 0.14 + d * 0.5); this.pose('chest', 0.10 + d * 0.5); this.pose('head', 0.24);
    this.pose('armL', -0.42 - d, 0, -0.42); this.pose('foreL', -1.15, 0, -0.30); this.pose('armR', -0.62 - d, 0, 0.34); this.pose('foreR', -0.60, 0, 0.35);
    this.load.position.y = d * 0.2;
  }

  /** Squatting over the mould. */
  squat(phase: number): void {
    const d = Math.sin(phase), sway = Math.sin(phase * 0.5);
    this.hips(0.30, 0, -0.17); this.pose('hips', 0.30); this.pose('spine', 0.34 + 0.06 * d); this.pose('chest', 0.26 + 0.05 * d); this.pose('head', -0.28);
    this.pose('legL', -2.28, 0.10, 0.20); this.pose('legR', -2.28, -0.10, -0.20); this.pose('shinL', 2.42); this.pose('shinR', 2.42); this.pose('footL', -0.42); this.pose('footR', -0.42);
    this.pose('armL', -0.86 - 0.16 * d, 0.1 * sway, -0.25); this.pose('armR', -0.86 - 0.16 * d, 0.1 * sway, 0.25); this.pose('foreL', -0.32 + 0.14 * d, 0, -0.15); this.pose('foreR', -0.32 + 0.14 * d, 0, 0.15);
    this.group.position.y = this.baseY;
  }

  /** Digging or mixing clay. */
  dig(phase: number): void {
    const d = 0.5 + 0.5 * Math.sin(phase);
    this.stand(); this.hips(this.hipY - 0.07, 0, -0.10); this.pose('hips', 0.12 + 0.08 * d); this.pose('spine', 0.26 + 0.12 * d); this.pose('chest', 0.18 + 0.10 * d); this.pose('head', -0.05);
    this.pose('legL', -0.62, 0, 0.05); this.pose('shinL', 0.62); this.pose('footL', -0.14); this.pose('legR', 0.10, 0, -0.05); this.pose('shinR', 0.22); this.pose('footR', -0.42);
    this.pose('armL', -0.62, 0, -0.34); this.pose('foreL', -0.85, 0, -0.35); this.pose('armR', -0.78, 0, 0.26); this.pose('foreR', -0.32, 0, 0.35);
    this.load.position.set(0, 0.08 * (1 - d), 0); this.group.position.y = this.baseY;
  }

  /** Leaning into the handles of a cart. */
  push(phase: number): void {
    this.walk(phase, 0.85); this.pose('spine', 0.16); this.pose('chest', 0.10); this.pose('head', -0.12);
    this.pose('armL', -0.38, 0, -0.10); this.pose('foreL', -0.42); this.pose('armR', -0.38, 0, 0.10); this.pose('foreR', -0.42);
  }
}
