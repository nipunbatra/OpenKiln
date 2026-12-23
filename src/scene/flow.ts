/**
 * Schematic airflow markers and the chimney plume.
 *
 * Markers follow the passages of the brick setting. Their speed scales with the
 * solver's mean channel velocity. This is an illustration of the one-dimensional
 * model, not a resolved velocity field.
 */
import * as THREE from 'three';
import { CHAMBER, wrap } from '../sim/layout';
import { PASSES, STACK_HEIGHT, columnPattern, gates } from '../sim/setting';
import { density } from '../sim/physics';
import type { KilnSim } from '../sim/solver';
import type { KilnModel } from './kilnModel';
import { texture } from './assets';
import { heatColor, rng, sprite } from './textures';

const TRAIL = 7;

interface Marker { q: number; lane: number; y: number; strip: number; seed: number; stage: 0 | 1 | 2 | 3; flue: number; t: number }

const POINT_VERT = /* glsl */`
attribute float size; attribute vec4 tint; varying vec4 vTint; uniform float uScale, uMin;
void main() { vTint = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = size <= 0.0 ? 0.0 : clamp(size * uScale / max(0.1, -mv.z), uMin * (0.55 + 1.6 * size), 160.0); }`;
const POINT_FRAG = /* glsl */`
uniform sampler2D map; varying vec4 vTint;
void main() { vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vTint.rgb, vTint.a * t.a); if (gl_FragColor.a < 0.01) discard;
  #include <colorspace_fragment>
}`;

function points(n: number, blending: THREE.Blending, depthTest: boolean): { obj: THREE.Points; pos: Float32Array; tint: Float32Array; size: Float32Array; mat: THREE.ShaderMaterial } {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3), tint = new Float32Array(n * 4), size = new Float32Array(n);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, transparent: true, depthWrite: false, depthTest, blending,
    uniforms: { map: { value: sprite() }, uScale: { value: 800 }, uMin: { value: 5 } },
  });
  const obj = new THREE.Points(g, mat);
  obj.frustumCulled = false;
  return { obj, pos, tint, size, mat };
}

const linear = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

export class Airflow {
  readonly group = new THREE.Group();
  private readonly markers: Marker[] = [];
  private readonly p: ReturnType<typeof points>;
  private readonly r = rng(41);
  private widths: { key: string; centres: number[] } = { key: '', centres: [] };

  constructor(private readonly sim: KilnSim, private readonly model: KilnModel, readonly count = 900) {
    this.p = points(count * TRAIL, THREE.NormalBlending, false);
    this.p.obj.renderOrder = 10;
    this.group.add(this.p.obj);
    for (let i = 0; i < count; i++) this.markers.push(this.spawn(true));
  }

  private spawn(anywhere: boolean): Marker {
    const r = this.r;
    const m: Marker = { q: 0, lane: 0.02 + 0.96 * r(), y: 0.25 + r() * (STACK_HEIGHT - 0.5), strip: 0, seed: Math.floor(r() * 1e6), stage: 0, flue: r() < 0.5 ? 0 : 1, t: 0 };
    if (anywhere) m.q = r();
    m.strip = Math.floor(m.lane * Math.max(1, PASSES[this.sim.params.setting.arrangement]));
    return m;
  }

  private laneSetting?: unknown;
  private laneGap = 0;
  private laneCentres(): number[] {
    if (this.laneSetting === this.sim.params.setting.arrangement && this.laneGap === this.sim.params.setting.columnGap) return this.widths.centres;
    this.laneSetting = this.sim.params.setting.arrangement; this.laneGap = this.sim.params.setting.columnGap;
    const st = this.sim.params.setting, key = `${st.arrangement}${st.lines}${st.columnGap}`;
    if (key !== this.widths.key) {
      const { widths, gap } = columnPattern({ ...st, arrangement: 'straight', columnGap: st.arrangement === 'straight' ? st.columnGap : 0.196 }, this.sim.layout.W);
      let u = 0; const c: number[] = [];
      for (const w of widths) { c.push(u); u += w * 0.0762 + gap; }
      this.widths = { key, centres: c.map((v) => v / this.sim.layout.W) };
    }
    return this.widths.centres;
  }

  private gateKey = '';
  private gateList: [number, number][][] = [];
  /** Passages at the ends of even and odd chambers. */
  private openings(): [number, number][][] {
    const { arrangement } = this.sim.params.setting;
    if (arrangement !== this.gateKey) { this.gateKey = arrangement; this.gateList = [gates(arrangement, this.sim.layout.W, 0), gates(arrangement, this.sim.layout.W, 1)]; }
    return this.gateList;
  }

  /** Lateral position (0 inner, 1 outer) and s for a distance along the trench. */
  place(d: number, m: Marker, out: THREE.Vector3): void {
    const { layout: L, params: p } = this.sim;
    const s = wrap(d, L.L), seg = L.segmentAt(s), passes = PASSES[p.setting.arrangement];
    const lanes = this.laneCentres(), lane = lanes[Math.floor(m.lane * lanes.length) % lanes.length] + 0.006;
    let r = lane, sOut = s;
    if (passes && seg.kind === 'leg') {
      const n = Math.round(seg.length / CHAMBER), c = seg.length / n;
      const f = (s - seg.s0) / c, i = Math.min(n - 1, Math.floor(f)), t = f - i;
      const k = m.strip % passes;
      const j = ((m.seed >> (i % 13)) & 7) / 8, open = this.openings();
      const g0 = open[(i + 1) % 2][k], g1 = open[i % 2][k];
      const a = i === 0 ? lane : (g0[0] + (g0[1] - g0[0]) * j) / L.W;
      const b = (g1[0] + (g1[1] - g1[0]) * j) / L.W;
      // Cross the trench in one of the gaps between lines, then pass the gate.
      const lines = p.setting.lines, slot = 1 + ((m.seed >> (i % 7)) % (lines - 1));
      const at = slot / lines, tot = 1 + Math.abs(b - a) * L.W / c, x = t * tot;
      if (x < at) { sOut = seg.s0 + (i + x) * c; r = a; }
      else if (x > at + tot - 1) { sOut = seg.s0 + (i + x - (tot - 1)) * c; r = b; }
      else { sOut = seg.s0 + (i + at) * c; r = a + (b - a) * (x - at) / Math.max(1e-6, tot - 1); }
    }
    const [x, z] = L.point(sOut, r);
    out.set(x, m.y, z);
  }

  private odd = 0;
  private readonly v = new THREE.Vector3();

  /** Position for a marker at path distance q back along its own route. */
  private route(m: Marker, back: number, inlet: number, v: THREE.Vector3): number {
    const sim = this.sim, L = sim.layout.L;
    const s = sim.activeFlues[Math.min(m.flue, sim.activeFlues.length - 1)];
    const end = wrap(s - inlet, L), q = m.q - back;
    if (q < end - 1.2) { this.place(inlet + Math.max(0, q), m, v); return 1; }
    const duct = this.model.duct(s);
    if (!duct) { this.place(s, m, v); return 0; }
    const over = q - (end - 1.2);
    const w = Math.min(1, over / 3.5);
    if (w < 1) { this.place(inlet + Math.min(q, end), m, v); v.lerp(duct.from, w * w * (3 - 2 * w)); return 1; }
    let d = over - 3.5;
    const l1 = duct.from.distanceTo(duct.to), l2 = Math.abs(duct.to.x), h = this.model.stackTop.y;
    const wob = ((m.seed % 97) / 97 - 0.5) * 0.5, wob2 = ((m.seed % 89) / 89 - 0.5) * 0.5;
    if (d < l1) { v.lerpVectors(duct.from, duct.to, d / l1); v.x += wob; v.y += wob2; return 2; }
    d -= l1;
    if (d < l2) { v.set(duct.to.x * (1 - d / l2), 1.95 + wob2, wob); return 2; }
    d -= l2;
    if (d < h) { v.set(wob, 1.95 + d, wob2); return 2; }
    return 3;
  }

  update(dt: number, scale: number, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    const sim = this.sim, { layout: L } = sim, h = sim.hyd(Math.floor(sim.front / sim.dx) % sim.n);
    const inlet = wrap(sim.front + sim.tail, L.L);
    const { pos, tint, size } = this.p;
    this.p.mat.uniforms.uScale.value = scale;
    this.laneCentres();
    const span = wrap((sim.activeFlues[0] ?? 0) - inlet, L.L);
    // Half of the markers move in each frame, by twice the step
    this.odd = 1 - this.odd; dt *= 2;
    this.markers.forEach((m, i) => {
      if ((i & 1) !== this.odd && m.t !== 0) return;
      if (m.q > 0 && m.q <= 1 && m.t === 0) { m.q *= span; m.t = 1; }
      const s = wrap(inlet + m.q, L.L), c = Math.floor(s / sim.dx) % sim.n;
      const T = m.q < span ? sim.gasT[c] : sim.metrics.flueT;
      // Trench-wise speed of the stream, exaggerated four times for visibility
      const flow = sim.flow[c] || sim.metrics.airOut;
      const v = m.q < span ? flow / (density(T) * h.area) / h.tortuosity : 2.2;
      const vis = Math.min(9, Math.max(0.35, v * 4));
      m.q += vis * dt;
      const col = heatColor(T), rgb = [linear(col[0] * 0.8 + 50), linear(col[1] * 0.8 + 50), linear(col[2] * 0.8 + 50)];
      const cold = T < 130;
      let gone = false;
      for (let k = 0; k < TRAIL; k++) {
        const j = i * TRAIL + k;
        const stage = this.route(m, k * (0.16 + 0.05 * vis), inlet, this.v);
        if (k === 0 && stage === 3) gone = true;
        const hide = stage === 3 || m.q - k * 0.2 < 0 || this.model.hidden(this.v);
        pos[j * 3] = this.v.x; pos[j * 3 + 1] = this.v.y; pos[j * 3 + 2] = this.v.z;
        const f = 1 - k / TRAIL;
        tint[j * 4] = cold ? 0.03 : rgb[0]; tint[j * 4 + 1] = cold ? 0.30 : rgb[1]; tint[j * 4 + 2] = cold ? 1.0 : rgb[2];
        tint[j * 4 + 3] = hide ? 0 : f * 0.95;
        size[j] = hide ? 0 : 0.08 + 0.17 * f;
      }
      if (gone) { Object.assign(m, this.spawn(false)); m.t = 1; m.q = this.r() * 0.6; }
    });
    for (const k of ['position', 'tint', 'size']) this.p.obj.geometry.attributes[k].needsUpdate = true;
  }

  /** After large jumps in time, spread the markers out again. */
  reset(): void { this.markers.forEach((m) => { Object.assign(m, this.spawn(true)); m.t = 0; }); }
}

const PLUME_VERT = /* glsl */`
attribute float size; attribute vec4 tint; attribute vec2 spin; varying vec4 vTint; varying vec2 vSpin; uniform float uScale;
void main() { vTint = tint; vSpin = spin; vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv; gl_PointSize = clamp(size * uScale / max(0.1, -mv.z), 1.0, 420.0); }`;
const PLUME_FRAG = /* glsl */`
uniform sampler2D map; varying vec4 vTint; varying vec2 vSpin;
void main() {
  vec2 c = gl_PointCoord - 0.5; float s = sin(vSpin.x), k = cos(vSpin.x); c = mat2(k, -s, s, k) * c;
  if (max(abs(c.x), abs(c.y)) > 0.49) discard;
  vec2 cell = vec2(mod(vSpin.y, 2.0), floor(vSpin.y / 2.0));
  vec2 t = texture2D(map, (c + 0.5 + cell) * 0.5).rg;
  // Sunlight from the upper right, softened inside the plume
  float lit = clamp(0.62 + 0.55 * (gl_PointCoord.x - gl_PointCoord.y) * 0.8 + 0.5 * (t.g - 0.5), 0.0, 1.25);
  gl_FragColor = vec4(vTint.rgb * (0.45 + 0.75 * lit), vTint.a * t.r);
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Plume {
  readonly group = new THREE.Group();
  private readonly n = 260;
  private readonly p = points(this.n, THREE.NormalBlending, true);
  private readonly mat: THREE.ShaderMaterial;
  private readonly spin: Float32Array;
  private readonly seed: Float32Array;
  private readonly order: number[];
  private clock = 0;

  constructor(private readonly sim: KilnSim, private readonly model: KilnModel) {
    const r = rng(8);
    this.seed = Float32Array.from({ length: this.n }, () => r());
    this.spin = new Float32Array(this.n * 2);
    this.order = Array.from({ length: this.n }, (_, i) => i);
    this.mat = new THREE.ShaderMaterial({ vertexShader: PLUME_VERT, fragmentShader: PLUME_FRAG, transparent: true, depthWrite: false, uniforms: { map: { value: texture('smoke') }, uScale: { value: 800 } } });
    this.p.obj.material = this.mat;
    this.p.obj.geometry.setAttribute('spin', new THREE.BufferAttribute(this.spin, 2));
    this.group.add(this.p.obj);
  }

  update(dt: number, scale: number): void {
    const { pos, tint, size } = this.p, top = this.model.stackTop, life = 26;
    this.mat.uniforms.uScale.value = scale;
    this.clock += dt;
    const e = this.sim.metrics.emissions;
    // Opacity follows the particulate emission factor; darkness follows its black-carbon share.
    const strength = Math.min(1, e.pm / 0.9), dark = Math.min(1, e.bc / 0.12), lit = this.sim.metrics.peakT > 500 ? 1 : 0.12;
    // Oldest first, so that fresh smoke is drawn over it
    this.order.forEach((_, j) => {
      const phase = (this.clock / life + j / this.n) % 1, slot = (this.n - 1 - j + Math.floor(this.clock / life * this.n)) % this.n, s = this.seed[slot], q = (s * 57.3) % 1, w = (s * 131.7) % 1;
      const a = phase, t = a * life, i = Math.min(this.n - 1, Math.floor((1 - a) * this.n));
      const wind = 1.5 * t + 0.055 * t * t, meander = Math.sin(this.clock * 0.13 + t * 0.32) * a * 3.2;
      pos[i * 3] = top.x + wind * 0.96 + (s - 0.5) * a * 9;
      pos[i * 3 + 1] = top.y + 8.5 * (1 - Math.exp(-t * 0.30)) + t * 0.28 + meander * 0.4 + (q - 0.5) * a * 7;
      pos[i * 3 + 2] = top.z - wind * 0.28 + meander + (w - 0.5) * a * 9;
      size[i] = 1.5 + 17 * Math.pow(a, 0.72) * (0.8 + 0.4 * q);
      this.spin[i * 2] = s * 6.28 + this.clock * (q - 0.5) * 0.25; this.spin[i * 2 + 1] = Math.floor(w * 4);
      const g = 0.62 - 0.50 * dark + a * (0.10 + 0.18 * dark);
      tint[i * 4] = g; tint[i * 4 + 1] = g * 0.965; tint[i * 4 + 2] = g * 0.92;
      tint[i * 4 + 3] = lit * (0.05 + 0.52 * strength) * Math.min(1, a * 22 + 0.25) * Math.pow(1 - a, 1.7);
    });
    for (const k of ['position', 'tint', 'size', 'spin']) this.p.obj.geometry.attributes[k].needsUpdate = true;
  }
}
