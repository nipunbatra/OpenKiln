/** Renderer, cameras, views, picking and labels for one or two kilns. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { wrap } from '../sim/layout';
import { STAGES, type ProcessStage } from '../data/parts';
import { sky } from './site';
import type { World } from './world';

export type ViewId = 'site' | 'cutaway' | 'section' | 'plan' | 'process';
export interface Layers { heat: boolean; flow: boolean; cover: boolean; labels: boolean }

interface Frame { origin: THREE.Vector3; yaw: number }

const FOV = 36;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  worlds: World[] = [];
  view: ViewId = 'site';
  stage: ProcessStage['key'] = 'loading';
  layers: Layers = { heat: false, flow: false, cover: true, labels: true };
  /** Depth of the longitudinal cut (0 inner wall, 1 outer wall). */
  cut = 0.5;
  /** Position of the transverse cut relative to the fire front, m. */
  sectionAt = -3;
  onPick: (part: string, world: number, s?: number) => void = () => {};
  onStats?: (s: { fps: number; bricks: number }) => void;
  private readonly cams = [new THREE.PerspectiveCamera(FOV, 1, 0.5, 1400), new THREE.PerspectiveCamera(FOV, 1, 0.5, 1400)];
  private readonly labelRoot: HTMLElement;
  private readonly host: HTMLElement;
  private readonly frames: Frame[] = [{ origin: new THREE.Vector3(), yaw: 0 }, { origin: new THREE.Vector3(), yaw: 0 }];
  private sides: number[] = [1, 1];
  private tween: { t: number; p0: THREE.Vector3; q0: THREE.Vector3; p1: THREE.Vector3; q1: THREE.Vector3 } | null = null;
  private frameNo = 0;
  private slow = 0;
  /** Detail level, 3 (full) to 0. It falls when frames take too long. */
  private quality = 3;
  private readonly ray = new THREE.Raycaster();
  private selected = '';

  constructor(host: HTMLElement, labelRoot: HTMLElement) {
    this.host = host; this.labelRoot = labelRoot;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setPixelRatio(this.ratio());
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute('aria-label', 'Three-dimensional view of the kiln. Drag to rotate, scroll to zoom, click a component for an explanation.');
    this.renderer.domElement.setAttribute('role', 'img');
    host.prepend(this.renderer.domElement);
    this.controls = new OrbitControls(this.cams[0], this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.09;
    this.controls.maxPolarAngle = Math.PI * 0.495; this.controls.minDistance = 3; this.controls.maxDistance = 420;
    this.controls.addEventListener('start', () => { this.tween = null; });
    let down: [number, number] | null = null;
    this.renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    this.renderer.domElement.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) this.pick(e.clientX, e.clientY);
      down = null;
    });
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  private environment?: THREE.Texture;

  /** Light from the sky and the ground, used for ambient shading of all materials. */
  private skyLight(): THREE.Texture {
    if (this.environment) return this.environment;
    const scene = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(this.renderer);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(800, 32).rotateX(-Math.PI / 2).translate(0, -6, 0), new THREE.MeshBasicMaterial({ color: '#8d7a60' }));
    scene.add(sky(), ground);
    this.environment = pmrem.fromScene(scene, 0.02, 0.5, 1000).texture;
    pmrem.dispose();
    return this.environment;
  }

  setWorlds(worlds: World[]): void {
    this.worlds = worlds;
    for (const w of worlds) { w.scene.environment = this.skyLight(); w.scene.environmentIntensity = 0.44; }
    this.updateFrames(true);
    this.resize();
    this.applyLayers();
    this.go(this.view, true);
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    const n = Math.max(1, this.worlds.length);
    for (const c of this.cams) { c.aspect = w / (h / n); c.updateProjectionMatrix(); }
  }

  setLayers(l: Partial<Layers>): void { Object.assign(this.layers, l); this.applyLayers(); }

  private applyLayers(): void {
    const { heat, cover } = this.layers;
    const cutaway = this.view === 'cutaway' || this.view === 'section' || (this.view === 'process' && this.stageNeedsCut());
    for (const w of this.worlds) {
      w.model.setLayers({ cover, heat: heat ? 1 : 0, bank: true });
      w.model.setFlues(cutaway || this.view === 'plan' || this.layers.flow, true, this.view !== 'plan' && !this.layers.flow);
    }
  }

  private stageNeedsCut(): boolean { return this.stage === 'preheating' || this.stage === 'cooling'; }

  /** Local axes: origin on the circuit and yaw of the outward direction. */
  private updateFrames(force = false): void {
    this.worlds.forEach((w, i) => {
      const { sim } = w, L = sim.layout, f = this.frames[i];
      if (this.view === 'site' || this.view === 'plan') { f.origin.set(0, 0, 0); f.yaw = 0; return; }
      if (this.view === 'process') {
        const spot = this.stageSpot(w);
        if (force || this.tween || spot.moving) f.origin.lerp(spot.origin, force ? 1 : 0.2);
        f.yaw = spot.yaw;
        return;
      }
      const s = sim.front + (this.view === 'section' ? this.sectionAt : -sim.params.feedLength / 2);
      const [x, z] = L.point(s, 0.5), [ax, az] = L.point(s, 0), [bx, bz] = L.point(s, 1);
      const yaw = Math.atan2(bx - ax, bz - az);
      if (this.view === 'cutaway') {
        // Longitudinal cuts are only made on the long legs.
        if (Math.abs(z) > L.islandWidth / 2 && Math.abs(x) < L.leg / 2 + 1) this.sides[i] = Math.sign(z);
        const cx = Math.max(-L.leg / 2, Math.min(L.leg / 2, x));
        f.origin.set(cx, 0, this.sides[i] * (L.islandWidth / 2 + L.W * 0.5)); f.yaw = this.sides[i] > 0 ? 0 : Math.PI;
      } else { f.origin.set(x, 0, z); f.yaw = yaw; }
    });
  }

  private stageSpot(w: World): { origin: THREE.Vector3; yaw: number; moving: boolean } {
    const { sim, site } = w, L = sim.layout;
    const key = this.stage;
    if (key === 'clay' || key === 'moulding' || key === 'drying') return { origin: site.spots[key].clone(), yaw: Math.PI, moving: false };
    const d = { loading: sim.head + 2, preheating: sim.params.preheatLength * 0.2, firing: -sim.params.feedLength / 2, cooling: -sim.params.feedLength - sim.params.coolLength * 0.4, unloading: sim.tail - 2 }[key];
    const [x, z] = L.point(sim.front + d, 0.5), [ax, az] = L.point(sim.front + d, 0), [bx, bz] = L.point(sim.front + d, 1);
    return { origin: new THREE.Vector3(x, 0, z), yaw: Math.atan2(bx - ax, bz - az), moving: true };
  }

  /** Camera position and target in the local frame of the current view. */
  private preset(w: World): [THREE.Vector3, THREE.Vector3] {
    const E = w.model.extent, asp = this.cams[0].aspect, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const fit = Math.max(1, 1.75 / asp);
    switch (this.view) {
      case 'site': {
        // Frame the kiln and the whole chimney.
        const h = w.sim.params.chimneyHeight, wide = asp > 2, k = fit * (wide ? 0.86 : 0.94 * Math.max(1, h / 36));
        return [V(E.x * 0.95 * k, 28 * k, E.z * 3.9 * k), V(1, wide ? 6 : h * 0.26, -4)];
      }
      case 'cutaway': return [V(-5 * fit, 8.4 * fit, 17.5 * fit), V(0, 3.1, -0.5)];
      case 'section': { // in front of the cut, looking back at the fire
        const k = Math.max(1, 1.5 / asp);
        return [V(14.5 * k, 5.6, 0.6), V(0, 2.3, -3.2)];
      }
      case 'plan': return [V(0, Math.max(E.x * 1.02 / asp, E.z * 1.12) / Math.tan(FOV * Math.PI / 360) * 1.08, 0.5), V(0, 0, 0)];
      case 'process': {
        const p: Record<ProcessStage['key'], [THREE.Vector3, THREE.Vector3]> = {
          clay: [V(-12, 8.5, 17), V(0, 0.5, 0)], moulding: [V(7, 6.4, 13), V(-0.5, 0.2, 0.5)], drying: [V(-17, 6.5, 19), V(1, 0.6, 0)],
          loading: [V(13, 7.4, 8.4), V(-4, 1.1, 0)], preheating: [V(-3, 7.5, 19), V(0, 1.3, 0)], firing: [V(-9, 9.6, 12.5), V(0, 2.8, 0)],
          cooling: [V(-3, 7.5, 19), V(0, 1.3, 0)], unloading: [V(-13, 7.4, 8.4), V(4, 1.1, 0)],
        };
        return p[this.stage];
      }
    }
  }

  /** Travel direction is local −x or +x depending on side; keep views consistent. */
  private toWorld(v: THREE.Vector3, f: Frame, flip: number, out = new THREE.Vector3()): THREE.Vector3 {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw), x = v.x * flip;
    return out.set(f.origin.x + c * x + s * v.z, f.origin.y + v.y, f.origin.z - s * x + c * v.z);
  }

  go(view: ViewId, instant = false, stage?: ProcessStage['key']): void {
    this.view = view;
    if (stage) this.stage = stage;
    if (!this.worlds.length) return;
    this.tween = null;
    this.updateFrames(true);
    this.applyLayers();
    const [p, q] = this.preset(this.worlds[0]), f = this.frames[0];
    const p1 = this.toWorld(p, f, 1), q1 = this.toWorld(q, f, 1);
    this.controls.maxPolarAngle = view === 'plan' ? Math.PI * 0.45 : Math.PI * 0.497;
    this.last.copy(f.origin); this.lastYaw = f.yaw;
    if (instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.cams[0].position.copy(p1); this.controls.target.copy(q1); this.controls.update();
    } else this.tween = { t: 0, p0: this.cams[0].position.clone(), q0: this.controls.target.clone(), p1, q1 };
  }
  private readonly last = new THREE.Vector3();
  private lastYaw = 0;

  private readonly UP = new THREE.Vector3(0, 1, 0);

  private moveCameras(dt: number): void {
    this.updateFrames();
    const f = this.frames[0], cam = this.cams[0], t = this.controls.target;
    // Follow the fire: carry the camera along with its frame.
    const dyaw = f.yaw - this.lastYaw;
    if (this.view !== 'site' && this.view !== 'plan') {
      const carry = (v: THREE.Vector3) => { v.sub(this.last); if (Math.abs(dyaw) > 1e-6) v.applyAxisAngle(this.UP, dyaw); v.add(f.origin); };
      carry(cam.position); carry(t);
      if (this.tween) { carry(this.tween.p0); carry(this.tween.q0); carry(this.tween.p1); carry(this.tween.q1); }
    }
    this.last.copy(f.origin); this.lastYaw = f.yaw;
    if (this.tween) {
      this.tween.t = Math.min(1, this.tween.t + dt / 1.1);
      const e = this.tween.t, k = e < 0.5 ? 4 * e ** 3 : 1 - (-2 * e + 2) ** 3 / 2;
      cam.position.lerpVectors(this.tween.p0, this.tween.p1, k); t.lerpVectors(this.tween.q0, this.tween.q1, k);
      if (e >= 1) this.tween = null;
    }
    this.controls.update();
    if (this.worlds.length > 1) {
      // Second kiln: same camera in its own frame
      const g = this.frames[1], c1 = this.cams[1], a = cam.position.clone().sub(f.origin).applyAxisAngle(this.UP, g.yaw - f.yaw).add(g.origin);
      const b = t.clone().sub(f.origin).applyAxisAngle(this.UP, g.yaw - f.yaw).add(g.origin);
      c1.position.copy(a); c1.lookAt(b);
    }
  }

  private applyClips(): void {
    this.worlds.forEach((w, i) => {
      const L = w.sim.layout, f = this.frames[i];
      w.model.setFill(null);
      if (this.view === 'cutaway') {
        const side = this.sides[i], z = L.islandWidth / 2 + L.W * this.cut;
        w.model.clip(new THREE.Vector4(0, 0, side, -z), null);
      } else if (this.view === 'section') {
        const s = w.sim.front + this.sectionAt, [ax, az] = L.point(s - 0.2, 0.5), [bx, bz] = L.point(s + 0.2, 0.5);
        const l = Math.hypot(bx - ax, bz - az), nx = (bx - ax) / l, nz = (bz - az) / l;
        w.model.clip(new THREE.Vector4(nx, 0, nz, -(nx * f.origin.x + nz * f.origin.z)), null);
        if (Math.abs(nx) > 0.99) w.model.setFill(f.origin.x, Math.sign(nx));
      } else if (this.view === 'process' && this.stageNeedsCut()) {
        const nx = Math.sin(f.yaw), nz = Math.cos(f.yaw);
        w.model.clip(new THREE.Vector4(nx, 0, nz, -(nx * f.origin.x + nz * f.origin.z)), null);
      } else w.model.clip(null, null);
    });
  }

  render(dt: number): void {
    if (!this.worlds.length) return;
    this.frameNo++;
    this.moveCameras(dt);
    this.applyClips();
    const r = this.renderer, w = this.host.clientWidth, h = this.host.clientHeight, n = this.worlds.length;
    const vh = Math.floor(h / n), scale = vh * r.getPixelRatio() / (2 * Math.tan(FOV * Math.PI / 360));
    this.worlds.forEach((wd, i) => {
      wd.update(dt, scale, this.layers.flow, this.view !== 'plan');
      const cam = this.cams[i];
      const [fx, fz] = this.focusPoint(wd, i);
      const near = this.quality === 0 ? 1 : this.quality === 1 ? 2 : this.view === 'site' ? 2 : this.view === 'plan' ? 3 : 6;
      wd.model.bricks.focus(fx, fz, n > 1 ? Math.min(4, near) : near, (s) => wd.sim.loaded[Math.floor(wrap(s, wd.sim.layout.L) / wd.sim.dx) % wd.sim.n] === 1);
      const y = h - (i + 1) * vh;
      r.setViewport(0, y, w, vh); r.setScissor(0, y, w, vh); r.setScissorTest(true);
      if ((this.frameNo + i * 3) % (this.quality > 1 ? 6 : 14) === 1 || this.frameNo < 4) r.shadowMap.needsUpdate = true;
      const fog = wd.scene.fog as THREE.Fog;
      fog.near = this.view === 'plan' ? 2000 : 170; fog.far = this.view === 'plan' ? 4000 : 520;
      r.render(wd.scene, cam);
    });
    this.adapt(dt);
    this.drawLabels();
  }

  private focusPoint(w: World, i: number): [number, number] {
    if (this.view === 'site') { const [x, z] = w.sim.layout.point(w.sim.front + w.sim.head, 0.5); return [x, z]; }
    if (this.view === 'plan') { const [x, z] = w.sim.layout.point(w.sim.front, 0.5); return [x, z]; }
    if (i === 0) return [this.controls.target.x, this.controls.target.z];
    return [this.frames[1].origin.x, this.frames[1].origin.z];
  }

  private ratio(): number { return Math.min([0.8, 1, 1.4, 1.75][this.quality], window.devicePixelRatio || 1); }

  private adapt(dt: number): void {
    if (this.frameNo < 12 || document.hidden) return;
    // Step down one level after about a second below 36 frames per second.
    const w = dt > 0.09 ? 0.2 : 0.04;
    this.slow = this.slow * (1 - w) + (dt > 1 / 36 ? w : 0);
    if (this.slow > 0.62 && this.quality > 0) {
      this.quality--; this.slow = 0;
      this.renderer.setPixelRatio(this.ratio());
      this.resize();
    }
    if (this.frameNo % 30 === 0) this.onStats?.({ fps: 1 / dt, bricks: this.worlds.reduce((a, w) => a + w.model.bricks.drawn, 0) });
  }

  /** Redraw shadows and restart the speed estimate, for example once textures are in. */
  invalidate(): void { this.frameNo = 0; this.slow = 0; }

  select(part: string): void { this.selected = part; }

  private pick(cx: number, cy: number): void {
    const b = this.renderer.domElement.getBoundingClientRect(), n = this.worlds.length, vh = b.height / n;
    const i = Math.min(n - 1, Math.floor((cy - b.top) / vh)), w = this.worlds[i];
    if (!w) return;
    this.ray.setFromCamera(new THREE.Vector2((cx - b.left) / b.width * 2 - 1, -(((cy - b.top) - i * vh) / vh * 2 - 1)), this.cams[i]);
    const sim = w.sim, L = sim.layout.L;
    for (const hit of this.ray.intersectObjects([w.model.group, w.site.group], true)) {
      const part = hit.object.userData.part as string | undefined;
      let node: THREE.Object3D | null = hit.object, shown = true, kiln = false;
      while (node) { shown &&= node.visible; kiln ||= node === w.model.group; node = node.parent; }
      // Only the kiln itself is cut; the ground and the yard are not.
      if (!shown || !part || (kiln && w.model.hidden(hit.point))) continue;
      if (part === 'island' && this.layers.flow) continue;
      if (part === 'bricks' || part === 'ash' || part === 'feedHole') {
        const { s } = w.model.locate(hit.point.x, hit.point.z);
        const d = wrap(s - sim.front - sim.tail, L) + sim.tail;
        const damper = wrap(sim.damperS - sim.front, L);
        if (part === 'bricks' ? d > sim.head : (!this.layers.cover || d < sim.tail + 2.2 || d > damper)) continue;
        this.onPick(part, i, s);
        return;
      }
      this.onPick(part, i);
      return;
    }
  }

  private readonly pool: HTMLButtonElement[] = [];

  private drawLabels(): void {
    let used = 0;
    const show = this.layers.labels && this.view !== 'process';
    if (show) {
      const w = this.host.clientWidth, h = this.host.clientHeight / this.worlds.length, v = new THREE.Vector3();
      this.worlds.forEach((wd, i) => {
        const placed: { x: number; y: number; w: number }[] = [];
        const items = wd.model.anchors()
          .filter((a) => this.wanted(a.part))
          .map((a) => { v.copy(a.position).project(this.cams[i]); return { a, x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, z: v.z }; })
          .filter((o) => o.z < 1 && o.x > 24 && o.x < w - 24 && o.y > 74 && o.y < h - 12)
          .sort((p, q) => p.y - q.y);
        for (const o of items) {
          const tw = o.a.label.length * 7 + 18, x = Math.min(w - tw / 2 - 8, Math.max(tw / 2 + 8, o.x));
          let ly = o.y - 38;
          for (let guard = 0; guard < 14 && placed.some((p) => Math.abs(p.x - x) < (p.w + tw) / 2 + 6 && Math.abs(p.y - ly) < 26); guard++) ly -= 26;
          if (ly < 60) ly = 60;
          if (ly > o.y - 14 || placed.some((p) => Math.abs(p.x - x) < (p.w + tw) / 2 + 4 && Math.abs(p.y - ly) < 25)) continue;
          placed.push({ x, y: ly, w: tw });
          const b = this.pool[used] ?? this.makeLabel();
          used++;
          b.hidden = false; b.dataset.part = o.a.part; b.dataset.world = String(i);
          if (b.firstChild!.textContent !== o.a.label) b.firstChild!.textContent = o.a.label;
          b.setAttribute('aria-pressed', String(this.selected === o.a.part));
          b.style.transform = `translate(${x.toFixed(1)}px, ${(ly + i * h).toFixed(1)}px) translate(-50%, -50%)`;
          b.style.setProperty('--stem', `${Math.max(4, o.y - ly - 12).toFixed(0)}px`);
          b.style.setProperty('--dx', `${(o.x - x).toFixed(0)}px`);
        }
      });
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].hidden = true;
  }

  private wanted(part: string): boolean {
    if (this.view === 'section') return part === 'chimney';
    if (this.view === 'cutaway') return part !== 'chimney' && part !== 'island' && part !== 'fan';
    if (this.view === 'plan') return part !== 'fan';
    return part !== 'island' && part !== 'damper';
  }

  private makeLabel(): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tag'; b.append(document.createElement('span'));
    b.addEventListener('click', () => this.onPick(b.dataset.part!, Number(b.dataset.world)));
    this.labelRoot.append(b); this.pool.push(b);
    return b;
  }

  stageIndex(): number { return STAGES.findIndex((s) => s.key === this.stage); }
}
