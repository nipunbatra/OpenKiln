/** One kiln: masonry, flues, chimney, ash cover, fuel holes, gates and bricks. */
import * as THREE from 'three';
import { FT, wrap, type Layout } from '../sim/layout';
import { STACK_HEIGHT } from '../sim/setting';
import type { KilnSim } from '../sim/solver';
import { KILNS } from '../sim/kilns';
import { BrickField } from './bricks';
import { coverShadow, kilnMaterial, makeUniforms, type KilnUniforms } from './materials';
import { crossSheet, outward, sweep } from './sweep';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { concrete, rng } from './textures';
import { TILE, rough, surface } from './assets';

const WALL = 0.6;
const WALK = 1.3;
const SLOPE = 3.0;

/** Unevenness of the hand-laid ash cover, m. */
const coverRelief = (x: number, z: number): number => rough(x * 0.55, z * 0.55) * 0.085 + rough(x * 2.4 + 30, z * 2.4) * 0.022;

/** Box whose texture keeps its true scale on every face. */
export function boxUv(w: number, h: number, d: number, tile: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, f = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let k = 0; k < 24; k++) { const [a, b] = f[k >> 2]; uv.setXY(k, uv.getX(k) * a / tile, uv.getY(k) * b / tile); }
  return g;
}

/** Project the texture along the axis that each face points to. */
function planarUv(g: THREE.BufferGeometry, tile: number): void {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay > ax && ay > az) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
    else uv.setXY(i, (ax > az ? p.getZ(i) : p.getX(i)) / tile, p.getY(i) / tile);
  }
}

export interface Anchor { part: string; label: string; position: THREE.Vector3 }

export class KilnModel {
  readonly group = new THREE.Group();
  readonly u: KilnUniforms;
  readonly bricks: BrickField;
  readonly layout: Layout;
  readonly gates: number[];
  /** Outer half extents of the earthwork, m. */
  readonly extent: { x: number; z: number };
  private readonly islandTop: THREE.Mesh;
  private readonly islandMat: THREE.MeshStandardMaterial;
  private readonly chimney = new THREE.Group();
  private chimneyHeight = 0;
  private readonly ducts: { s: number; mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; from: THREE.Vector3; to: THREE.Vector3 }[] = [];
  private readonly mainDuct: THREE.Mesh;
  private readonly mainMat: THREE.MeshStandardMaterial;
  private readonly shunts: THREE.Group[] = [];
  private readonly damper: THREE.Mesh;
  private damperS = -1;
  private readonly gateFill: { s: number; mesh: THREE.Mesh }[] = [];
  private readonly fan?: THREE.Group;
  private readonly rotor?: THREE.Object3D;

  constructor(private readonly sim: KilnSim) {
    const L = (this.layout = sim.layout), H = L.H;
    const u = (this.u = makeUniforms(sim.n, L.L));
    this.extent = { x: L.halfX + WALL + WALK + SLOPE, z: L.halfZ + WALL + WALK + SLOPE };
    const wallMat = kilnMaterial(u, 'solid', { ...surface('masonry') }, '#6f4533');
    const thermal = kilnMaterial(u, 'sweep', { ...surface('masonry') }, '#6f4533');
    const earth = kilnMaterial(u, 'solid', { ...surface('bank', 1.0) }, '#6e5843', true);
    const brickUv: [number, number] = [TILE.masonry, TILE.masonry], bankUv: [number, number] = [TILE.bank, TILE.bank];

    // Wicket gates, three on each long side
    const legs = L.segments.filter((s) => s.kind === 'leg');
    this.gates = legs.flatMap((g) => [1 / 6, 0.5, 5 / 6].map((f) => {
      const n = Math.round(g.length / 1.8288);
      return g.s0 + (Math.floor(f * n) + 0.5) * (g.length / n);
    }));
    const inGate = (s: number) => this.gates.some((g) => Math.abs(s - g) < 1.5);

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, part: string, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.userData.part = part; m.castShadow = shadow; m.receiveShadow = true;
      this.group.add(m);
      return m;
    };

    // Trampled floor of ash, brick dust and soil
    const floor = kilnMaterial(u, 'sweep', { ...surface('soil', 1.2), color: '#e2b79f' }, '#6e5843', true);
    add(sweep(L, [1, 0.75, 0.5, 0.25, 0].map((r) => ({ r, y: 0.02 })), [TILE.soil, TILE.soil], undefined, (x, z) => 0.02 + rough(x * 0.7, z * 0.7) * 0.035), floor, 'trench', false);
    add(sweep(L, [{ r: 0, y: 0 }, { r: 0, y: H }], brickUv), thermal, 'island');
    // Outer wall and earth bank form one closed ring with openings at the gates
    add(sweep(L, [{ r: 1, y: H }, { r: 1, y: 0 }, { r: 1, off: WALL, y: 0 }, { r: 1, off: WALL, y: H }, { r: 1, y: H }], brickUv, inGate), wallMat, 'outerWall');
    // The bank is uneven: worn at the shoulder, gullied on the face, loose at the foot
    const face = [1, 0.93, 0.84, 0.74, 0.63, 0.52, 0.41, 0.3, 0.19, 0.09, 0];
    const bank = [{ r: 1, off: WALL, y: 0 }, ...face.map((f) => ({ r: 1, off: WALL + WALK + SLOPE * f, y: (H - 0.02) * (1 - f) ** 0.86 })),
      { r: 1, off: WALL + WALK * 0.55, y: H - 0.02 }, { r: 1, off: WALL, y: H - 0.02 }];
    add(sweep(L, bank, bankUv, inGate, (x, z, p) => {
      const f = Math.min(1, Math.max(0, ((p.off ?? 0) - WALL - WALK) / SLOPE));
      if (p.y <= 0) return -0.03;
      const gully = Math.max(0, rough(x * 0.9 + 40, z * 0.9)) * -0.42 * Math.sin(Math.PI * Math.min(1, f * 1.1));
      return gully + rough(x * 0.45, z * 0.45) * 0.24 * Math.min(1, f * 5 + 0.1) - (f === 0 ? 0.03 : 0);
    }), earth, 'outerWall');
    this.buildGates(wallMat);

    // Island: walls are the trench inner wall; the top can be made transparent
    const shape = new THREE.Shape();
    const N = 220;
    for (let i = 0; i < N; i++) {
      const [x, z] = L.point(i / N * L.L, 0);
      shape[i ? 'lineTo' : 'moveTo'](x, -z);
    }
    this.islandMat = kilnMaterial(u, 'solid', { ...surface('soil', 1.3) }, '#6e5843', true);
    const topGeo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, H - 0.02, 0);
    const uv = topGeo.attributes.uv, pos = topGeo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / TILE.soil, pos.getZ(i) / TILE.soil);
    this.islandTop = add(topGeo, this.islandMat, 'island');

    // Ash and brick-dust cover
    const cover = kilnMaterial(u, 'cover', { ...surface('ash', 1.4) }, '#66574a');
    const across = Array.from({ length: 15 }, (_, i) => 1 - i / 14);
    const y0 = STACK_HEIGHT + 0.03, y1 = STACK_HEIGHT + 0.27;
    const ashMesh = add(sweep(L, [...across.map((r) => ({ r, y: y1 })), { r: 0, y: y0 }, { r: 1, y: y0 }, { r: 1, y: y1 }], [TILE.ash, TILE.ash], undefined,
      (x, z, p) => (p.y === y1 ? coverRelief(x, z) : 0)), cover, 'ash');
    ashMesh.customDepthMaterial = coverShadow(u);
    this.buildCaps(y1);

    // Flue ducts under the island
    this.mainMat = kilnMaterial(u, 'solid', { ...surface('masonry'), color: '#c9b3a4' }, '#6b5546');
    const half = L.leg / 2;
    this.mainDuct = add(boxUv(half * 2, 1.5, 1.1, TILE.masonry).translate(0, 1.95, 0), this.mainMat, 'mainFlue', false);
    for (const s of L.flues) {
      const [x, z] = L.point(s, 0), qx = Math.max(-half, Math.min(half, x));
      const from = new THREE.Vector3(x, 0.75, z), to = new THREE.Vector3(qx, 1.5, 0);
      const mat = kilnMaterial(u, 'solid', { ...surface('masonry'), color: '#c9b3a4' }, '#6b5546');
      const len = Math.hypot(x - qx, z);
      if (len < 0.8) continue;
      const g = boxUv(0.76, 0.91, len, TILE.masonry).translate(0, 0, len / 2);
      const m = add(g, mat, 'sideFlue', false);
      m.position.copy(from); m.lookAt(to.x, from.y, to.z); 
      this.ducts.push({ s, mesh: m, mat, from, to });
      this.buildFlueMouth(s);
    }
    // Movable steel shunts over the open flues
    const steel = new THREE.MeshStandardMaterial({ color: '#6d6a66', roughness: 0.55, metalness: 0.55 });
    for (let k = 0; k < 2; k++) {
      const g = new THREE.Group();
      const pipe = new THREE.CatmullRomCurve3([[0, 0, 0], [0, 0.75, 0], [0, 1.05, -0.35], [0, 1.05, -1.65], [0, 0.75, -2], [0, 0, -2]].map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.2);
      const m = new THREE.Mesh(new THREE.TubeGeometry(pipe, 40, 0.34, 14), steel);
      m.castShadow = true; m.userData.part = 'shunt';
      g.add(m); this.group.add(g); this.shunts.push(g);
    }

    this.damper = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#4f6f8f', side: THREE.DoubleSide, roughness: 0.8 }));
    this.damper.userData.part = 'damper'; this.damper.castShadow = true;
    this.group.add(this.damper);

    // Earth fill shown on the plane of a transverse cut
    const fg = new THREE.PlaneGeometry(L.islandWidth, H), fu = fg.attributes.uv;
    for (let i = 0; i < fu.count; i++) fu.setXY(i, fu.getX(i) * L.islandWidth / TILE.bank, fu.getY(i) * H / TILE.bank);
    this.fill = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ ...surface('bank', 1.2), color: '#cfc0ae', roughness: 1, side: THREE.DoubleSide }));
    this.fill.add(this.flueMouth());
    this.fill.visible = false; this.fill.userData.part = 'island';
    this.group.add(this.fill);

    this.group.add(this.chimney);
    if (KILNS[sim.id].hasFan) {
      const built = this.buildFan();
      this.fan = built.group; this.rotor = built.rotor;
      this.group.add(this.fan);
    }
    this.setChimney(sim.params.chimneyHeight);
    this.bricks = new BrickField(L, sim.params.setting, u);
    this.group.add(this.bricks.group);
  }

  private readonly fill: THREE.Mesh;

  /** Lining, crown and bore of the main flue as seen on a cut. */
  private flueMouth(): THREE.Mesh {
    const lining = new THREE.Shape(), bore = new THREE.Path(), arch = (q: THREE.Path, hw: number, y0: number) => { q.moveTo(-hw, y0); q.lineTo(-hw, 2.05); q.absarc(0, 2.05, hw, Math.PI, 0, true); q.lineTo(hw, y0); q.closePath(); };
    arch(lining, 0.76, 0.85); arch(bore, 0.38, 1.2); lining.holes.push(bore);
    const g = new THREE.ShapeGeometry(lining, 24), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / TILE.masonry, uv.getY(i) / TILE.masonry);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ ...surface('masonry'), roughness: 1, side: THREE.DoubleSide }));
    const hole = new THREE.Shape(); arch(hole, 0.38, 1.2);
    m.add(new THREE.Mesh(new THREE.ShapeGeometry(hole, 24), new THREE.MeshBasicMaterial({ color: '#0e0b09', side: THREE.DoubleSide })));
    m.position.set(0, -this.layout.H / 2, 0.012);
    return m;
  }

  /** Place the earth fill on a transverse cut through the long legs. */
  setFill(x: number | null, facing = 1): void {
    this.fill.visible = x !== null && Math.abs(x) < this.layout.leg / 2;
    if (x === null) return;
    this.fill.position.set(x - facing * 0.01, this.layout.H / 2, 0);
    this.fill.rotation.y = facing * Math.PI / 2;
  }

  private buildGates(wallMat: THREE.Material): void {
    const H = this.layout.H, fill = wallMat;
    for (const s of this.gates) {
      const [x, z] = this.layout.point(s, 1), [nx, nz] = outward(this.layout, s);
      const yaw = Math.atan2(nx, nz), w = 3.66;
      const g = new THREE.Group();
      // Cheeks retain the bank on both sides of the opening
      for (const k of [-1, 1]) {
        const sh = new THREE.Shape();
        sh.moveTo(0, 0); sh.lineTo(WALL + WALK + SLOPE, 0); sh.lineTo(WALL + WALK + SLOPE * 0.5, H * 0.56); sh.lineTo(WALL + WALK, H); sh.lineTo(0, H);
        const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.24, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(k * (w / 2) + 0.12, 0, 0);
        planarUv(geo, TILE.masonry);
        const m = new THREE.Mesh(geo, wallMat);
        m.castShadow = m.receiveShadow = true; m.userData.part = 'gate';
        g.add(m);
      }
      g.position.set(x, 0, z); g.rotation.y = yaw;
      this.group.add(g);
      const geo = boxUv(w - 0.1, H - 0.35, 0.95, TILE.masonry).translate(0, (H - 0.35) / 2, 0.5);
      const m = new THREE.Mesh(geo, fill);
      m.position.copy(g.position); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; m.userData.part = 'gate';
      this.group.add(m);
      this.gateFill.push({ s, mesh: m });
    }
  }

  private buildFlueMouth(s: number): void {
    const [x, z] = this.layout.point(s, 0.003), [nx, nz] = outward(this.layout, s);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.91), new THREE.MeshBasicMaterial({ color: '#120d0a', side: THREE.DoubleSide }));
    m.position.set(x, 0.75, z); m.rotation.y = Math.atan2(nx, nz); m.userData.part = 'sideFlue';
    this.group.add(m); this.loose.push(m);
    // Capped riser on the island where a shunt can be fitted
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.22, 24), new THREE.MeshStandardMaterial({ ...surface('ash', 1.5), color: '#b9a898', roughness: 1 }));
    const [a, b] = this.layout.point(s, 0);
    cap.position.set(a - nx * 0.75, this.layout.H + 0.1, b - nz * 0.75);
    cap.castShadow = true; cap.userData.part = 'shunt';
    this.group.add(cap); this.loose.push(cap);
  }

  /** Fuel-feeding holes in rows along the cover. */
  private buildCaps(y: number): void {
    const L = this.layout, rows: { s: number; w: number }[] = [];
    for (const seg of L.segments) {
      const n = Math.max(1, Math.round(seg.length / 0.9144));
      for (let i = 0; i < n; i++) rows.push({ s: seg.s0 + (i + 0.5) * seg.length / n, w: L.widthAt(seg.s0 + (i + 0.5) * seg.length / n) });
    }
    const list = rows.flatMap(({ s, w }) => {
      const n = Math.round(w / 1.12);
      return Array.from({ length: n }, (_, k) => [s, (k + 0.5) / n] as const);
    });
    // Iron lid seated in a low collar of ash
    const lid = new THREE.CylinderGeometry(0.115, 0.125, 0.035, 18).translate(0, 0.055, 0), knob = new THREE.TorusGeometry(0.03, 0.008, 6, 12).translate(0, 0.095, 0);
    const collar = new THREE.CylinderGeometry(0.15, 0.27, 0.075, 18).translate(0, 0.01, 0);
    const paint = (g: THREE.BufferGeometry, c: string) => { const k = new THREE.Color(c), n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [k.r, k.g, k.b][i % 3]), 3)); return g; };
    const geo = mergeGeometries([paint(lid, '#4a443f'), paint(knob, '#5a534c'), paint(collar, '#8d7d70')]);
    const mesh = new THREE.InstancedMesh(geo, kilnMaterial(this.u, 'cap', { vertexColors: true, roughness: 0.78 }), list.length);
    const A = new Float32Array(list.length * 4), B = new Float32Array(list.length * 3).fill(1), m = new THREE.Matrix4(), r = rng(4);
    list.forEach(([s, q], i) => {
      const [x0, z0] = L.point(s, q), x = x0 + (r() - 0.5) * 0.13, z = z0 + (r() - 0.5) * 0.13;
      mesh.setMatrixAt(i, m.makeRotationY(r() * 6.28).setPosition(x, y + coverRelief(x, z) - r() * 0.02, z));
      A.set([s, q, 0, r()], i * 4);
    });
    geo.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4));
    geo.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 3));
    mesh.frustumCulled = false; mesh.userData.part = 'feedHole'; mesh.userData.s = list;
    this.group.add(mesh);
    this.caps = mesh;
  }
  private caps!: THREE.InstancedMesh;
  private casting = true;
  /** Small parts that are shown or hidden whole when the kiln is cut. */
  private readonly loose: THREE.Object3D[] = [];

  setChimney(h: number): void {
    if (Math.abs(h - this.chimneyHeight) < 0.05) return;
    this.chimneyHeight = h;
    this.chimney.clear();
    const round = this.sim.id === 'fcbtk';
    const tall = this.sim.id === 'ndzz';
    const base = round ? 2.1 : (tall ? 12 : 9) * FT / 2 + 0.3, top = round ? 0.85 : (tall ? 4 : 3.4) * FT / 2 + 0.22;
    const seg = round ? 40 : 4, k = round ? 1 : Math.SQRT2;
    const skin = surface('masonry', 1.3), girth = round ? 2 * Math.PI * (base + top) / 2 : 8 * (base + top) / 2;
    const y0 = 0.6;
    const geo = new THREE.CylinderGeometry(top * k, base * k, h - y0, seg, 24, false), cu = geo.attributes.uv;
    // Whole number of repeats round the shaft; darkened by soot towards the mouth
    for (let i = 0; i < cu.count; i++) cu.setXY(i, cu.getX(i) * Math.max(4, Math.round(girth / TILE.masonry)), cu.getY(i) * (h - y0) / TILE.masonry);
    const cp = geo.attributes.position, soot = new Float32Array(cp.count * 3);
    for (let i = 0; i < cp.count; i++) {
      const f = cp.getY(i) / (h - y0) + 0.5, a = Math.atan2(cp.getZ(i), cp.getX(i));
      const v = 1 - 0.72 * Math.min(1, Math.max(0, (f - 0.72 + 0.10 * rough(a * 1.6 + 9, f * 7)) / 0.28)) ** 1.6;
      // Lime wash and weather bleach the shaft below the soot
      const pale = Math.max(0, Math.min(1, 0.55 + 0.9 * rough(a * 1.3 + 3, f * 9))) * Math.min(1, f * 6) * (1 - Math.min(1, Math.max(0, (f - 0.6) / 0.25)));
      soot.set([v * (1 + 0.10 * pale), v * 0.985 * (1 + 0.62 * pale), v * 0.97 * (1 + 1.05 * pale)], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(soot, 3));
    const body = new THREE.Mesh(round ? geo : geo.toNonIndexed(), kilnMaterial(this.u, 'solid', { ...skin, vertexColors: true, roughness: 0.95, flatShading: !round }, '#6f4533'));
    if (!round) { body.rotation.y = Math.PI / 4; body.geometry.computeVertexNormals(); }
    body.position.y = y0 + (h - y0) / 2;
    const ring = (y: number, grow: number, height: number, color: string) => {
      const f = (y - y0) / (h - y0), rr = base + (top - base) * f + grow;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rr * k, rr * k, height, seg), kilnMaterial(this.u, 'solid', { color, roughness: 0.9, flatShading: !round }, '#6f4533'));
      m.position.y = y; if (!round) m.rotation.y = Math.PI / 4;
      m.castShadow = true; m.userData.part = 'chimney';
      this.chimney.add(m);
    };
    const plinth = new THREE.Mesh(round ? new THREE.CylinderGeometry(base + 0.5, base + 0.55, 1, 48) : boxUv(2 * base + 1, 1, 2 * base + 1, TILE.soil), kilnMaterial(this.u, 'solid', { ...surface('soil', 1.4), color: '#cdbfae' }, '#6f4533'));
    plinth.position.y = this.layout.H + 0.5; plinth.castShadow = plinth.receiveShadow = true; plinth.userData.part = 'chimney'; this.chimney.add(plinth);
    for (let y = 8; y < h - 2; y += 6) ring(y, 0.05, 0.16, '#5d5048');
    ring(h - 0.35, 0.16, 0.7, '#4a3a33');
    ring(h - 1.0, 0.08, 0.35, '#54423a');
    // Climbing rungs and a lightning rod
    const iron = new THREE.MeshStandardMaterial({ color: '#4b4640', roughness: 0.6, metalness: 0.5 }), rungs = Math.floor((h - 5) / 0.4);
    const ladder = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.03, 0.16), iron, rungs), M = new THREE.Matrix4();
    for (let i = 0; i < rungs; i++) { const y = 4.4 + i * 0.4, f = (y - y0) / (h - y0); ladder.setMatrixAt(i, M.makeTranslation(0, y, base + (top - base) * f + 0.06)); }
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 2.4, 6), iron); rod.position.set(top, h + 1, 0);
    ladder.userData.part = rod.userData.part = 'chimney'; ladder.castShadow = true; this.chimney.add(ladder, rod);
    const mouth = new THREE.Mesh(new THREE.CircleGeometry((top - 0.18) * (round ? 1 : 1.25), round ? 32 : 4, round ? 0 : Math.PI / 4), new THREE.MeshBasicMaterial({ color: '#0d0b0a' }));
    mouth.rotation.x = -Math.PI / 2; mouth.position.y = h + 0.02;
    body.castShadow = true; body.receiveShadow = true; body.userData.part = 'chimney';
    this.chimney.add(body, mouth);
  }

  get stackTop(): THREE.Vector3 { return new THREE.Vector3(0, this.chimneyHeight, 0); }

  private buildFan(): { group: THREE.Group; rotor: THREE.Object3D } {
    const group = new THREE.Group(), H = this.layout.H;
    const paint = new THREE.MeshStandardMaterial({ color: '#3f6f73', roughness: 0.5, metalness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: '#35383a', roughness: 0.6, metalness: 0.4 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.3, 3.4), new THREE.MeshStandardMaterial({ map: concrete(), roughness: 0.95 }));
    slab.position.y = 0.15;
    const casing = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.7, 36), paint);
    casing.rotation.x = Math.PI / 2; casing.position.set(-0.6, 1.5, 0);
    const outlet = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.75, 0.66), paint);
    outlet.position.set(-1.7, 2.15, 0);
    const inlet = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.3, 20), dark);
    inlet.rotation.x = Math.PI / 2; inlet.position.set(-0.6, 1.5, 0.9);
    const down = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.4, 20), dark);
    down.position.set(-0.6, 0.85, 1.5);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.9, 20), dark);
    motor.rotation.x = Math.PI / 2; motor.position.set(1.5, 0.75, -0.5);
    const rotor = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.62, 0.06), new THREE.MeshStandardMaterial({ color: '#c9cdca', roughness: 0.4, metalness: 0.5 }));
      b.position.set(Math.cos(i * Math.PI / 4) * 0.5, Math.sin(i * Math.PI / 4) * 0.5, 0);
      b.rotation.z = i * Math.PI / 4 + 1.1; rotor.add(b);
    }
    rotor.position.set(-0.6, 1.5, -0.38);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.02, 30), dark);
    disc.rotation.x = Math.PI / 2; disc.position.set(-0.6, 1.5, -0.36);
    group.add(slab, casing, outlet, inlet, down, motor, disc, rotor);
    group.traverse((o) => { o.castShadow = true; o.userData.part = 'fan'; });
    group.position.set(4.6, H, 0);
    return { group, rotor };
  }

  /** Copy the solver state to the shaders and move the movable parts. */
  update(dt: number): void {
    const sim = this.sim, u = this.u;
    const data = u.uState.value.image.data as Uint16Array, h = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < sim.n; i++) {
      data[i * 4] = h(sim.brickT[i]); data[i * 4 + 1] = h(sim.maxT[i]);
      data[i * 4 + 2] = h(sim.gasT[i]); data[i * 4 + 3] = h(sim.wallT[i]);
    }
    u.uState.value.needsUpdate = true;
    u.uFront.value = sim.front;
    u.uTime.value += dt;
    const damperOffset = wrap(sim.damperS - sim.front, this.layout.L);
    u.uRange.value.set(sim.tail, sim.head, damperOffset, sim.params.feedLength);
    this.setChimney(sim.params.chimneyHeight);
    this.bricks.setSetting(sim.params.setting);
    if (Math.abs(sim.damperS - this.damperS) > 0.05) {
      this.damperS = sim.damperS;
      this.damper.geometry.dispose();
      this.damper.geometry = crossSheet(this.layout, sim.damperS, 0.02, STACK_HEIGHT + 0.42);
    }
    this.shunts.forEach((g, k) => {
      const s = sim.activeFlues[k];
      g.visible = false;
      if (s === undefined) return;
      const [x, z] = this.layout.point(s, 0), [nx, nz] = outward(this.layout, s);
      g.position.set(x - nx * 0.75, this.layout.H + 0.05, z - nz * 0.75);
      g.rotation.y = Math.atan2(nx, nz);
      g.visible = !this.hidden(g.position);
    });
    for (const g of this.gateFill) g.mesh.visible = sim.loaded[Math.floor(g.s / sim.dx)] === 1;
    for (const o of this.loose) o.visible = !this.hidden(o.position);
    if (this.fan) this.fan.visible = !this.hidden(this.fan.position);
    if (this.rotor) this.rotor.rotation.z -= dt * 9 * sim.params.fanSpeed;
  }

  /** Show or hide the flues below the island. */
  setFlues(visible: boolean, ductsHot: boolean, solidIsland = false): void {
    const glass = visible && !solidIsland;
    if (this.islandMat.transparent !== glass) this.islandMat.needsUpdate = true;
    this.islandMat.transparent = glass; this.islandMat.opacity = glass ? 0.16 : 1;
    this.islandMat.depthWrite = !glass; this.islandTop.castShadow = !glass;
    this.mainDuct.visible = visible;
    for (const d of this.ducts) {
      d.mesh.visible = visible;
      const on = this.sim.activeFlues.includes(d.s);
      d.mat.emissive.set(on && ductsHot ? '#b0502a' : '#000000');
      d.mat.emissiveIntensity = 0.55;
    }
    this.mainMat.emissive.set(ductsHot ? '#7a3a20' : '#000000');
    this.mainMat.emissiveIntensity = 0.35;
  }

  setLayers(o: { cover: boolean; heat: number; bank: boolean }): void {
    this.u.uCover.value = o.cover ? 1 : 0;
    this.u.uHeat.value = o.heat;
    this.caps.visible = o.cover;
  }

  clip(a: THREE.Vector4 | null, b: THREE.Vector4 | null): void {
    // Masonry removed by a cut must not leave its shadow behind.
    const cast = !a;
    if (cast !== this.casting) {
      this.casting = cast;
      this.group.traverse((o) => { if (o.userData.part === 'outerWall' || o.userData.part === 'gate' || o.userData.part === 'ash') o.castShadow = cast; });
    }
    this.u.uClipA.value.copy(a ?? new THREE.Vector4(0, 0, 0, -1));
    this.u.uClipB.value.copy(b ?? new THREE.Vector4(0, 0, 0, -1));
  }

  /** Is this point removed by the current cut? */
  hidden(p: THREE.Vector3): boolean {
    const t = (c: THREE.Vector4) => c.x * p.x + c.y * p.y + c.z * p.z + c.w > 0;
    return t(this.u.uClipA.value) || t(this.u.uClipB.value);
  }

  /** Closest circuit coordinate to a plan position. */
  locate(x: number, z: number): { s: number; r: number } {
    let best = Infinity, s = 0;
    for (let i = 0; i < this.sim.n; i++) {
      const q = (i + 0.5) * this.sim.dx, [a, b] = this.layout.point(q, 0.5), d = (a - x) ** 2 + (b - z) ** 2;
      if (d < best) { best = d; s = q; }
    }
    const [ax, az] = this.layout.point(s, 0), [bx, bz] = this.layout.point(s, 1);
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    return { s, r: ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2 };
  }

  duct(s: number): { from: THREE.Vector3; to: THREE.Vector3 } | undefined {
    return this.ducts.find((d) => d.s === s);
  }

  anchors(): Anchor[] {
    const { layout: L, sim } = this, H = L.H;
    const at = (d: number, r: number, y: number) => {
      const [x, z] = L.point(sim.front + d, r);
      return new THREE.Vector3(x, y, z);
    };
    const out: Anchor[] = [
      { part: 'chimney', label: 'Chimney', position: new THREE.Vector3(0, this.chimneyHeight * 0.72, 0) },
      { part: 'feedZone', label: 'Firing zone', position: at(-sim.params.feedLength / 2, 0.5, H) },
      { part: 'preheat', label: 'Preheating zone', position: at(sim.params.preheatLength * 0.55, 0.6, H) },
      { part: 'cooling', label: 'Cooling zone', position: at(-sim.params.feedLength - sim.params.coolLength * 0.45, 0.6, H) },
      { part: 'loading', label: 'Loading', position: at(sim.head + 1, 0.5, 1.6) },
      { part: 'unloading', label: 'Unloading', position: at(sim.tail - 1, 0.5, 1.6) },
      { part: 'island', label: 'Central island', position: new THREE.Vector3(-L.leg * 0.3, H, 0) },
    ];
    const f = sim.activeFlues[0];
    if (f !== undefined) {
      const [x, z] = L.point(f, -0.08);
      out.push({ part: 'shunt', label: 'Open flue and shunt', position: new THREE.Vector3(x, H + 1, z) });
      const [a, b] = L.point(sim.damperS, 0.7);
      out.push({ part: 'damper', label: 'Damper sheet', position: new THREE.Vector3(a, STACK_HEIGHT + 0.4, b) });
    }
    if (this.fan) out.push({ part: 'fan', label: 'Induced-draught fan', position: new THREE.Vector3(4.6, H + 2.4, 0) });
    return out;
  }
}
