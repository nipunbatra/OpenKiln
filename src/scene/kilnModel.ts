/** One kiln: masonry, flues, chimney, ash cover, fuel holes, gates and bricks. */
import * as THREE from 'three';
import { FT, wrap, type Layout } from '../sim/layout';
import { STACK_HEIGHT } from '../sim/setting';
import type { KilnSim } from '../sim/solver';
import { KILNS } from '../sim/kilns';
import { BrickField } from './bricks';
import { kilnMaterial, makeUniforms, type KilnUniforms } from './materials';
import { crossSheet, outward, sweep } from './sweep';
import { ash as ashTexture, brickWall, concrete, rng, soil } from './textures';

const WALL = 0.6;
const WALK = 1.3;
const SLOPE = 3.0;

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
  private readonly bricksTex = brickWall();

  constructor(private readonly sim: KilnSim) {
    const L = (this.layout = sim.layout), H = L.H;
    const u = (this.u = makeUniforms(sim.n, L.L));
    this.extent = { x: L.halfX + WALL + WALK + SLOPE, z: L.halfZ + WALL + WALK + SLOPE };
    const wallMat = kilnMaterial(u, 'solid', { map: this.bricksTex }, '#8a5a42');
    const thermal = kilnMaterial(u, 'sweep', { map: this.bricksTex }, '#8a5a42');
    const soilTex = soil();
    const earth = kilnMaterial(u, 'solid', { map: soilTex, color: '#dccdb8' }, '#8f7257');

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

    add(sweep(L, [{ r: 1, y: 0.02 }, { r: 0, y: 0.02 }], [1.83, 0.914]), thermal, 'trench', false);
    add(sweep(L, [{ r: 0, y: 0 }, { r: 0, y: H }], [1.83, 0.914]), thermal, 'island');
    // Outer wall and earth bank form one closed ring with openings at the gates
    add(sweep(L, [{ r: 1, y: H }, { r: 1, y: 0 }, { r: 1, off: WALL, y: 0 }, { r: 1, off: WALL, y: H }, { r: 1, y: H }], [1.83, 0.914], inGate), wallMat, 'outerWall');
    add(sweep(L, [{ r: 1, off: WALL, y: 0 }, { r: 1, off: WALL + WALK + SLOPE, y: 0 }, { r: 1, off: WALL + WALK + SLOPE * 0.55, y: H * 0.52 }, { r: 1, off: WALL + WALK, y: H - 0.02 }, { r: 1, off: WALL, y: H - 0.02 }], [7, 7], inGate), earth, 'outerWall');
    this.buildGates(wallMat);

    // Island: walls are the trench inner wall; the top can be made transparent
    const shape = new THREE.Shape();
    const N = 220;
    for (let i = 0; i < N; i++) {
      const [x, z] = L.point(i / N * L.L, 0);
      shape[i ? 'lineTo' : 'moveTo'](x, -z);
    }
    this.islandMat = kilnMaterial(u, 'solid', { map: soilTex, color: '#d3c2aa' }, '#8f7257');
    const topGeo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, H, 0);
    const uv = topGeo.attributes.uv, pos = topGeo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 7, pos.getZ(i) / 7);
    this.islandTop = add(topGeo, this.islandMat, 'island');

    // Ash and brick-dust cover
    const cover = kilnMaterial(u, 'cover', { map: ashTexture(), color: '#ffffff' }, '#8c7360');
    const y0 = STACK_HEIGHT + 0.03, y1 = STACK_HEIGHT + 0.27;
    add(sweep(L, [{ r: 1, y: y1 - 0.04 }, { r: 0.5, y: y1 }, { r: 0, y: y1 - 0.04 }, { r: 0, y: y0 }, { r: 1, y: y0 }, { r: 1, y: y1 }], [5, 5]), cover, 'ash');
    this.buildCaps(y1);

    // Flue ducts under the island
    const ductTex = brickWall([128, 92, 74], [104, 88, 74], 8);
    this.mainMat = kilnMaterial(u, 'solid', { map: ductTex }, '#6b5546');
    const half = L.leg / 2;
    this.mainDuct = add(new THREE.BoxGeometry(half * 2, 1.5, 1.1).translate(0, 1.95, 0), this.mainMat, 'mainFlue', false);
    for (const s of L.flues) {
      const [x, z] = L.point(s, 0), qx = Math.max(-half, Math.min(half, x));
      const from = new THREE.Vector3(x, 0.75, z), to = new THREE.Vector3(qx, 1.5, 0);
      const mat = kilnMaterial(u, 'solid', { map: ductTex }, '#6b5546');
      const len = Math.hypot(x - qx, z);
      if (len < 0.8) continue;
      const g = new THREE.BoxGeometry(0.76, 0.91, len).translate(0, 0, len / 2);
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
    const g = this.sectionTexture();
    this.fill = new THREE.Mesh(new THREE.PlaneGeometry(L.islandWidth, H), new THREE.MeshStandardMaterial({ map: g, roughness: 1, side: THREE.DoubleSide }));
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

  private sectionTexture(): THREE.CanvasTexture {
    const W = this.layout.islandWidth, H = this.layout.H, k = 64, c = document.createElement('canvas');
    c.width = W * k; c.height = H * k;
    const g = c.getContext('2d')!, r = rng(61);
    g.fillStyle = '#8b7358'; g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 5200; i++) { g.fillStyle = r() < 0.5 ? 'rgba(60,44,30,0.16)' : 'rgba(210,188,156,0.16)'; const s = 1 + r() * 4; g.fillRect(r() * c.width, r() * c.height, s * 2, s); }
    // Main flue: brick lining and an arched crown
    const y = (v: number) => (H - v) * k, x = (v: number) => (W / 2 + v) * k;
    const arch = (hw: number, y0: number, y1: number, fill: string) => {
      g.fillStyle = fill; g.beginPath(); g.moveTo(x(-hw), y(y0)); g.lineTo(x(-hw), y(y1)); g.arc(x(0), y(y1), hw * k, Math.PI, 0); g.lineTo(x(hw), y(y0)); g.closePath(); g.fill();
    };
    arch(0.76, 0.85, 2.05, '#8e5038'); arch(0.38, 1.2, 2.05, '#17110d');
    g.fillStyle = '#8e5038'; g.fillRect(0, 0, 0.46 * k, c.height); g.fillRect(c.width - 0.46 * k, 0, 0.46 * k, c.height);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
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
        const uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.83, uv.getY(i) / 0.914);
        const m = new THREE.Mesh(geo, wallMat);
        m.castShadow = m.receiveShadow = true; m.userData.part = 'gate';
        g.add(m);
      }
      g.position.set(x, 0, z); g.rotation.y = yaw;
      this.group.add(g);
      const geo = new THREE.BoxGeometry(w - 0.1, H - 0.35, 0.95).translate(0, (H - 0.35) / 2, 0.5);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 3.2);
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
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.22, 16), new THREE.MeshStandardMaterial({ color: '#7d6a58', roughness: 0.9 }));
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
    const geo = new THREE.CylinderGeometry(0.10, 0.12, 0.06, 14);
    const mesh = new THREE.InstancedMesh(geo, kilnMaterial(this.u, 'cap', { color: '#3d3a37', roughness: 0.6, metalness: 0.35 }), list.length);
    const A = new Float32Array(list.length * 4), B = new Float32Array(list.length * 3).fill(1), m = new THREE.Matrix4(), r = rng(4);
    list.forEach(([s, q], i) => {
      const [x, z] = L.point(s, q);
      mesh.setMatrixAt(i, m.makeTranslation(x, y + 0.03, z));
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
    const tex = brickWall([164, 98, 76], [150, 126, 106], 12);
    tex.repeat.set(round ? 7 : 8, h / 0.914);
    const y0 = 0.6;
    const geo = new THREE.CylinderGeometry(top * k, base * k, h - y0, seg, 1, false);
    const body = new THREE.Mesh(round ? geo : geo.toNonIndexed(), kilnMaterial(this.u, 'solid', { map: tex, roughness: 0.95, flatShading: !round }, '#8a5a42'));
    if (!round) { body.rotation.y = Math.PI / 4; body.geometry.computeVertexNormals(); }
    body.position.y = y0 + (h - y0) / 2;
    const ring = (y: number, grow: number, height: number, color: string) => {
      const f = (y - y0) / (h - y0), rr = base + (top - base) * f + grow;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rr * k, rr * k, height, seg), kilnMaterial(this.u, 'solid', { color, roughness: 0.9, flatShading: !round }, '#8a5a42'));
      m.position.y = y; if (!round) m.rotation.y = Math.PI / 4;
      m.castShadow = true; m.userData.part = 'chimney';
      this.chimney.add(m);
    };
    ring(this.layout.H + 0.5, 0.5, 1.0, '#a58a70');
    for (let y = 8; y < h - 2; y += 6) ring(y, 0.05, 0.16, '#5d5048');
    ring(h - 0.35, 0.16, 0.7, '#6f4a3a');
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
