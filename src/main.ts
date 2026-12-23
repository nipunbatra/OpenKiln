import '@fontsource-variable/ibm-plex-sans';
import './style.css';
import { World } from './scene/world';
import { texturesReady } from './scene/assets';
import { Stage, type Layers, type ViewId } from './scene/stage';
import { KilnSim } from './sim/solver';
import { KILNS, cloneParams, type KilnId, type KilnParams } from './sim/kilns';
import { DAY, Timeline, WINDOW_DAYS } from './sim/timeline';
import { STAGES } from './data/parts';
import { HEAT_MAX, heatColor } from './scene/textures';
import { Panel, type TabId } from './ui/panel';
import { fmt, h, segmented } from './ui/dom';

export interface Slot { id: KilnId; params: KilnParams; sim: KilnSim; world: World }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class App {
  readonly stage = new Stage($('stage'), $('labels'));
  readonly clock = new Timeline();
  slots: Slot[] = [];
  compare = true;
  /** Set false to stop the draw loop, for example when capturing frames. */
  running = false;
  private readonly panel: Panel;
  private tour = 0;
  private lastFrame = 0;
  private slow = 0;
  private viewSeg!: { set(v: ViewId): void };

  constructor() {
    this.panel = new Panel($('tabs'), $('body'), this);
    this.buildHeader();
    this.buildTime();
    this.buildScale();
    this.stage.onPick = (part, i, s) => {
      this.stage.select(part);
      this.panel.explain(part, i, s);
    };
    this.load(['fcbtk', 'ndzz']);
    this.clock.seek(2 * DAY); // plots open with some history
    const view = location.hash.slice(1) as ViewId;
    this.setView(['site', 'cutaway', 'section', 'plan', 'process'].includes(view) ? view : 'site', true);
    void texturesReady().then(() => { $('loading').remove(); this.stage.invalidate(); this.running = true; });
    addEventListener('hashchange', () => { const v = location.hash.slice(1) as ViewId; if (v !== this.stage.view && ['site', 'cutaway', 'section', 'plan', 'process'].includes(v)) this.setView(v); });
    addEventListener('keydown', (e) => {
      if (e.code !== 'Space' || /INPUT|SELECT|BUTTON|A|SUMMARY/.test((e.target as HTMLElement).tagName)) return;
      e.preventDefault(); this.toggle();
    });
    requestAnimationFrame(this.frame);
  }

  private make(id: KilnId): Slot {
    const params = cloneParams(KILNS[id].defaults), sim = new KilnSim(id, params);
    sim.params = params;
    return { id, params, sim, world: new World(sim) };
  }

  private load(ids: KilnId[]): void {
    this.slots = ids.map((id) => this.make(id));
    this.sync();
  }

  get active(): Slot[] { return this.compare ? this.slots : this.slots.slice(0, 1); }

  private sync(): void {
    this.clock.setSims(this.slots.map((s) => s.sim));
    this.stage.setWorlds(this.active.map((s) => s.world));
    this.buildHeads(); this.buildStrips();
    this.panel.refresh();
  }

  setKiln(i: number, id: KilnId): void {
    this.slots[i] = this.make(id);
    this.sync();
  }

  setCompare(on: boolean): void { this.compare = on; ($('compare') as HTMLInputElement).checked = on; this.sync(); }

  /** Called after any parameter of a slot has been edited in place. */
  changed(slot: Slot): void {
    this.clock.invalidate(slot.sim);
    this.panel.parametersChanged();
  }

  reset(slot: Slot): void {
    Object.assign(slot.params, cloneParams(KILNS[slot.id].defaults));
    this.changed(slot);
    this.panel.refresh();
  }

  label(slot: Slot): string {
    const same = JSON.stringify(slot.params) === JSON.stringify(KILNS[slot.id].defaults);
    return KILNS[slot.id].short + (same ? '' : ', modified');
  }

  color(i: number): string { return i === 0 ? 'var(--a)' : 'var(--b)'; }

  private buildHeader(): void {
    const views: [ViewId, string][] = [['site', 'Site'], ['cutaway', 'Cutaway'], ['section', 'Section'], ['plan', 'Plan'], ['process', 'Process']];
    const seg = segmented<ViewId>('View', views, 'site', (v) => this.setView(v));
    this.viewSeg = seg;
    $('views').append(...seg.children);
    const base = import.meta.env.MODE === 'single' ? 'https://nipunbatra.github.io/OpenKiln/' : './';
    $('mode').append(h('a', { class: 'more-link', href: `${base}progress.html` }, 'Progress'), h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'compare', checked: true, onchange: (e: Event) => this.setCompare((e.target as HTMLInputElement).checked) }), 'Compare two kilns'));
    const layers: [keyof Layers, string][] = [['heat', 'Temperature'], ['flow', 'Airflow'], ['cover', 'Ash cover'], ['labels', 'Labels']];
    $('layers').append(...layers.map(([k, t]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: `layer-${k}`, checked: this.stage.layers[k], onchange: (e: Event) => { this.setLayer(k, (e.target as HTMLInputElement).checked); } }), t)));
  }

  setLayer(k: keyof Layers, on: boolean): void {
    this.stage.setLayers({ [k]: on });
    ($(`layer-${k}`) as HTMLInputElement).checked = on;
    this.showScale();
  }

  setView(v: ViewId, instant = false): void {
    // Each view opens with the layers that explain it best.
    const preset: Record<ViewId, Partial<Layers>> = {
      site: { heat: false, flow: false, cover: true }, cutaway: { heat: true, flow: false, cover: true },
      section: { heat: false, flow: false, cover: true }, plan: { heat: false, flow: true, cover: false }, process: { heat: false, flow: false, cover: true },
    };
    for (const [k, on] of Object.entries(preset[v])) this.setLayer(k as keyof Layers, on as boolean);
    this.stage.go(v, instant);
    this.viewSeg.set(v);
    if (location.hash.slice(1) !== v) history.replaceState(null, '', `#${v}`);
    this.buildCut(); this.buildProcess();
    $('process').hidden = v !== 'process';
    this.tour = 0;
    this.showScale();
  }

  private showScale(): void { $('scale').hidden = this.stage.view === 'process' || !(this.stage.layers.heat || this.stage.layers.flow); }

  private buildScale(): void {
    const stops = Array.from({ length: 12 }, (_, i) => `rgb(${heatColor(i / 11 * HEAT_MAX).map(Math.round).join(',')}) ${(i / 11 * 100).toFixed(0)}%`);
    $('scale').append('Temperature, °C', h('i', { style: `background:linear-gradient(90deg,${stops.join(',')})` }), h('div', {}, ...[0, 275, 550, 825, 1100].map((v) => h('span', {}, String(v)))));
  }

  private buildCut(): void {
    const el = $('cutctl'), v = this.stage.view;
    el.replaceChildren();
    if (v === 'cutaway') {
      el.append(h('label', { for: 'cut' }, 'Depth of cut across the trench'), h('input', { id: 'cut', type: 'range', min: 5, max: 100, value: this.stage.cut * 100, oninput: (e: Event) => { this.stage.cut = Number((e.target as HTMLInputElement).value) / 100; } }));
    } else if (v === 'section') {
      const text = () => `Section ${fmt(Math.abs(this.stage.sectionAt), 1)} m ${this.stage.sectionAt < 0 ? 'behind' : 'ahead of'} the fire front`;
      const lab = h('label', { for: 'sec' }, text());
      el.append(lab, h('input', { id: 'sec', type: 'range', min: -25, max: 15, step: 0.5, value: this.stage.sectionAt, oninput: (e: Event) => { this.stage.sectionAt = Number((e.target as HTMLInputElement).value); lab.textContent = text(); } }));
    }
  }

  setStage(i: number): void {
    const s = STAGES[(i + STAGES.length) % STAGES.length];
    this.stage.go('process', false, s.key);
    this.setLayer('heat', s.key === 'preheating' || s.key === 'cooling');
    this.buildProcess();
    this.panel.explain(s.part, 0, undefined, false);
  }

  private buildProcess(): void {
    const el = $('process'), i = this.stage.stageIndex();
    el.replaceChildren(
      h('ol', {}, ...STAGES.map((s, k) => h('li', {}, h('button', { type: 'button', 'aria-pressed': String(k === i), onclick: () => { this.tour = 0; this.setStage(k); } }, s.title)))),
      h('div', { class: 'row' }, h('p', {}, h('b', {}, `${STAGES[i].title}. `), STAGES[i].text),
        h('button', { type: 'button', class: 'btn', onclick: () => { this.tour = this.tour ? 0 : 8; this.buildProcess(); } }, this.tour ? 'Stop tour' : 'Play tour')),
    );
  }

  // Viewport headings
  private heads: { chip: HTMLElement; warn: HTMLElement }[] = [];
  private buildHeads(): void {
    this.heads = [];
    const n = this.active.length;
    $('heads').replaceChildren(...this.active.map((slot, i) => {
      const chip = h('span', { class: 'chip' }), warn = h('span', { class: 'chip warn', hidden: true }, 'Fire not sustained');
      this.heads.push({ chip, warn });
      return h('div', { class: 'head', style: `top:calc(${i * 100 / n}% + 14px)` },
        h('span', { class: 'swatch', style: `background:${this.color(i)}` }),
        h('select', { 'aria-label': n > 1 ? `Kiln ${i + 1}` : 'Kiln', id: `kiln-${i}`, onchange: (e: Event) => this.setKiln(i, (e.target as HTMLSelectElement).value as KilnId) },
          ...(Object.keys(KILNS) as KilnId[]).map((id) => h('option', { value: id, selected: id === slot.id }, KILNS[id].short === 'FCBTK' ? 'Fixed chimney (FCBTK)' : KILNS[id].short + ' kiln'))),
        chip, warn);
    }));
  }

  // Timeline
  private strips: HTMLCanvasElement[] = [];
  private slider!: HTMLInputElement;
  private now!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private buildTime(): void {
    this.playBtn = h('button', { type: 'button', class: 'btn play', onclick: () => this.toggle() }, 'Pause');
    this.now = h('span', { class: 'now' });
    this.slider = h('input', { type: 'range', id: 'clock', min: 0, max: WINDOW_DAYS, step: 0.02, 'aria-label': 'Simulated time in days', oninput: () => { this.clock.seek(this.clock.windowStart + Number(this.slider.value) * DAY); } });
    const speed = segmented<string>('Speed', [['0.25', '15 min/s'], ['2', '2 h/s'], ['12', '12 h/s'], ['48', '2 days/s']], '2', (v) => { this.clock.speed = Number(v); });
    $('time').append(this.playBtn,
      h('div', {}, h('div', { class: 'strip', id: 'strips' }), this.slider),
      h('div', { class: 'right' }, this.now, speed));
  }
  private buildStrips(): void {
    this.strips = this.active.map((s) => h('canvas', { width: s.sim.n, height: 1, title: `${KILNS[s.id].short}: brick temperature along the whole circuit. White is empty trench.` }));
    $('strips').replaceChildren(...this.strips);
  }
  toggle(): void { this.clock.playing = !this.clock.playing; this.playBtn.textContent = this.clock.playing ? 'Pause' : 'Play'; }

  private drawStrips(): void {
    const pale = Number(getComputedStyle(document.body).backgroundColor.match(/\d+/)?.[0] ?? 255) > 128;
    this.active.forEach((slot, i) => {
      const c = this.strips[i], g = c.getContext('2d')!, { sim } = slot, img = g.createImageData(sim.n, 1);
      for (let k = 0; k < sim.n; k++) {
        const col = sim.loaded[k] ? heatColor(sim.brickT[k]) : pale ? [226, 226, 224] : [58, 60, 63];
        img.data.set([col[0], col[1], col[2], 255], k * 4);
      }
      g.putImageData(img, 0, 0);
    });
  }

  private readonly frame = (t: number): void => {
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (t - this.lastFrame) / 1000 || 0.016);
    this.lastFrame = t;
    if (this.running) this.tick(dt);
  };

  tick(dt: number): void {
    this.clock.tick(dt);
    if (this.tour > 0) { this.tour -= dt; if (this.tour <= 0) { this.tour = 8; this.setStage(this.stage.stageIndex() + 1); } }
    this.stage.render(dt);
    this.slow += dt;
    if (this.slow > 0.2) { this.slow = 0; this.readouts(); }
  }

  readouts(): void {
    this.active.forEach((s, i) => {
      const m = s.sim.metrics, out = m.peakT < 700;
      this.heads[i].chip.replaceChildren(`Peak ${fmt(m.peakT)} °C`, out ? '' : h('span', { class: 'more' }, `, coal ${fmt(m.coalKgH)} kg/h, flue gas ${fmt(m.flueT)} °C`));
      this.heads[i].warn.hidden = !out;
    });
    const t = this.clock.time, d = Math.floor(t / DAY), hr = Math.floor((t % DAY) / 3600);
    this.now.textContent = `Day ${d + 1}, ${String(hr).padStart(2, '0')}:00`;
    if (document.activeElement !== this.slider || this.clock.playing) this.slider.value = String((t - this.clock.windowStart) / DAY);
    this.drawStrips();
    this.panel.live();
  }

  openTab(t: TabId): void { this.panel.open(t); }
}

declare global { interface Window { openkiln: App } }
window.openkiln = new App();
export { texturesReady };
(window as unknown as { openkilnReady: Promise<void> }).openkilnReady = texturesReady();
