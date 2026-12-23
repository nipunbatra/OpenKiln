/** Side panel: explanations, controls, live plots, comparison and model notes. */
import type { App, Slot } from '../main';
import { PARTS } from '../data/parts';
import { PROVENANCE, TARGETS, type Provenance } from '../data/provenance';
import { SOURCES, type SourceKey } from '../data/sources';
import { KILNS, cloneParams, type KilnId, type KilnParams } from '../sim/kilns';
import type { Evaluation } from '../sim/evaluate';
import type { HeatBalance } from '../sim/solver';
import type { Sample } from '../sim/timeline';
import { FT, IN, ringDelta } from '../sim/layout';
import EvalWorker from '../sim/worker?worker&inline';
import type { EvalResponse } from '../sim/worker';
import { ARRANGEMENTS, CONTROLS, setArrangement, type Control } from './controls';
import { LineChart, type Series } from './charts';
import { settingPlan } from './settingPlan';
import { fmt, h, segmented, sig } from './dom';

export type TabId = 'compare' | 'explain' | 'controls' | 'plots' | 'model';
const TABS: [TabId, string][] = [['compare', 'Compare'], ['controls', 'Controls'], ['plots', 'Plots'], ['explain', 'Explain'], ['model', 'Model']];

const PROFILE: [number, number] = [-95, 45];
type PollutantKey = 'pm' | 'pm25' | 'bc' | 'co' | 'co2';
const POLLUTANTS: [PollutantKey, string][] = [['pm', 'PM'], ['pm25', 'PM2.5'], ['bc', 'Black carbon'], ['co', 'CO'], ['co2', 'CO₂']];

const STEP_KILNS: { label: string; edit: (p: KilnParams) => void }[] = [
  { label: 'FCBTK as operated', edit: () => {} },
  { label: 'Triple zigzag setting, with zigzag zone lengths', edit: (p) => setArrangement(p, 'zigzag3') },
  { label: 'Powdered coal, fed almost continuously over 36 ft', edit: (p) => { p.powdered = true; p.feedDuty = 0.9; p.feedLength = 36 * FT; } },
  { label: 'Ash cover raised from 8 to 10 in', edit: (p) => { p.ashDepth = 10 * IN; } },
];

export class Panel {
  private tab: TabId = 'compare';
  private slot = 0;
  private part = 'feedZone';
  private partKiln = 0;
  private partS?: number;
  private pollutant: PollutantKey = 'pm';
  private readonly worker = new EvalWorker();
  private readonly results = new Map<string, Evaluation>();
  private readonly pending = new Set<string>();
  private timer = 0;
  private charts: { profile: LineChart; coal: LineChart; heat: LineChart; drop: LineChart; em: LineChart } | null = null;
  private partLive: HTMLElement | null = null;

  constructor(private readonly tabs: HTMLElement, private readonly body: HTMLElement, private readonly app: App) {
    this.worker.onmessage = (e: MessageEvent<EvalResponse>) => {
      this.results.set(e.data.key, e.data.result); this.pending.delete(e.data.key);
      if (this.tab === 'compare') this.fillCompare();
      if (this.tab === 'model') this.fillCheck();
    };
    this.tabs.append(...TABS.map(([id, t]) => h('button', { type: 'button', role: 'tab', 'data-t': id, id: `tab-${id}`, 'aria-controls': 'body', onclick: () => this.open(id) }, t)));
    this.body.setAttribute('role', 'tabpanel');
  }

  open(t: TabId): void { this.tab = t; this.body.scrollTop = 0; this.refresh(); }

  refresh(): void {
    this.tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === this.tab)));
    this.charts = null; this.partLive = null;
    this.body.replaceChildren(...({ compare: () => this.compareTab(), explain: () => this.explainTab(), controls: () => this.controlsTab(), plots: () => this.plotsTab(), model: () => this.modelTab() }[this.tab])());
    if (this.tab === 'compare') this.fillCompare();
    if (this.tab === 'model') this.fillCheck();
    this.live();
  }

  explain(part: string, kiln: number, s?: number, open = true): void {
    this.part = PARTS[part] ? part : 'yard'; this.partKiln = kiln; this.partS = s;
    if (open || this.tab === 'explain') { this.tab = 'explain'; this.refresh(); }
  }

  parametersChanged(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { if (this.tab === 'compare') this.fillCompare(); }, 260);
  }

  private request(id: KilnId, params: KilnParams): Evaluation | undefined {
    const key = id + JSON.stringify(params), hit = this.results.get(key);
    if (!hit && !this.pending.has(key)) { this.pending.add(key); this.worker.postMessage({ key, id, params: cloneParams(params) }); }
    return hit;
  }

  private key(): HTMLElement {
    return h('div', { class: 'key' }, ...this.app.slots.map((s, i) => h('span', {}, h('i', { style: `background:${this.app.color(i)}` }), this.app.label(s))));
  }

  // ---- Compare -------------------------------------------------------------
  private outcome!: HTMLElement;
  private bars!: HTMLElement;
  private balance!: HTMLElement;
  private steps!: HTMLElement;
  private last: (Evaluation | undefined)[] = [];

  private compareTab(): Node[] {
    this.outcome = h('div'); this.bars = h('div'); this.balance = h('div'); this.steps = h('div');
    const plans = h('div', { class: 'plans' }, ...this.app.slots.map((slot, i) => this.settingEditor(slot, i)));
    return [
      this.outcome, this.key(), this.bars,
      h('h3', {}, 'Change the brick arrangement'),
      h('p', { class: 'note' }, 'Plan of two 6 ft chambers. The fire travels to the right.'), plans,
      h('p', { class: 'note' }, 'More settings for fuel, draught and heat losses are under Controls.'),
      h('h3', {}, 'Where the heat goes, MJ per kg fired'), this.balance,
      h('h3', {}, 'Converting an FCBTK, one step at a time'), this.steps,
    ];
  }

  private settingEditor(slot: Slot, i: number): HTMLElement {
    const box = h('figure', {}), draw = () => {
      const { params: p } = slot, zig = p.setting.arrangement !== 'straight';
      box.replaceChildren(...[
        h('figcaption', {}, KILNS[slot.id].short),
        settingPlan(p.setting, slot.sim.layout.W, this.app.color(i)) as unknown as HTMLElement,
        h('div', { class: 'ctl' }, h('label', { for: `arr-${i}` }, 'Air path'),
          h('select', { id: `arr-${i}`, style: 'width:100%;height:32px;background:none;border:1px solid var(--ink);padding:0 6px', onchange: (e: Event) => { setArrangement(p, (e.target as HTMLSelectElement).value); this.app.changed(slot); draw(); } },
            ...ARRANGEMENTS.map(([v, t]) => h('option', { value: v, selected: v === p.setting.arrangement }, v === 'straight' ? t : `${t} zigzag`)))),
        zig ? this.range(CONTROLS[0].items[1], slot, `lines-${i}`, draw, true) : null,
        this.range(CONTROLS[0].items[2], slot, `gap-${i}`, draw, true),
      ].filter((n): n is HTMLElement => n !== null));
    };
    draw();
    return box;
  }

  private fillCompare(): void {
    const [a, b] = this.app.slots, ra = this.request(a.id, a.params), rb = this.request(b.id, b.params);
    this.last = [ra ?? this.last[0], rb ?? this.last[1]];
    const [x, y] = this.last, busy = !ra || !rb;
    this.bars.style.opacity = busy ? '0.45' : '1';
    if (!x || !y) {
      this.outcome.replaceChildren(h('h2', {}, 'Simulating one full circuit of the fire…'));
    } else {
      const na = this.app.label(a), nb = this.app.label(b), diff = 1 - y.sec / x.sec;
      const out = x.status === 'out' || y.status === 'out', cool = x.status === 'cool' || y.status === 'cool';
      const title = out ? `${y.status === 'out' ? nb : na}: the fire is not sustained`
        : cool ? `${y.status === 'cool' ? nb : na}: bricks do not reach the target temperature`
        : Math.abs(diff) < 0.01 ? 'Both kilns use about the same fuel per brick'
          : `${nb} uses ${fmt(Math.abs(diff) * 100)}% ${diff > 0 ? 'less' : 'more'} fuel per brick than ${na}`;
      const why = out
        ? 'The draught, the fuel or the fire travel cannot support firing with these settings, so no results are given for that kiln.'
        : 'Reduced-order model, averaged over one full circuit of the fire. Baselines are calibrated to published energy use, so read the differences as estimates.';
      this.outcome.replaceChildren(h('h2', {}, title), h('p', { class: 'note', style: 'margin-bottom:14px' }, why));
      const rows: [string, string, (e: Evaluation) => number, (v: number) => string][] = [
        ['Energy use', 'MJ/kg fired', (e) => e.sec, (v) => fmt(v, 2)],
        ['Coal', 't per 100,000 bricks', (e) => e.coalPerLakh, (v) => fmt(v, 1)],
        ['CO₂', 'g/kg fired', (e) => e.emissions.co2, (v) => fmt(v)],
        ['Particulate matter', 'g/kg fired', (e) => e.emissions.pm, (v) => fmt(v, 2)],
        ['Black carbon', 'g/kg fired', (e) => e.emissions.bc, (v) => fmt(v, 3)],
        ['Carbon monoxide', 'g/kg fired', (e) => e.emissions.co, (v) => fmt(v, 2)],
        ['Gas-to-brick heat transfer', 'W/m² K', (e) => e.heatTransfer, (v) => fmt(v, 1)],
        ['Pressure drop in the setting', 'Pa', (e) => e.settingDrop, (v) => sig(v)],
        ['Output', 'bricks/day', (e) => e.bricksPerDay, (v) => fmt(v)],
        ['Class I bricks', 'illustrative', (e) => e.classI * 100, (v) => `${fmt(v)}%`],
      ];
      this.bars.replaceChildren(...rows.map(([name, unit, get, show]) => this.pair(name, unit, [x, y].map(get), [x, y].map((e) => (e.status === 'out' ? '–' : show(get(e)))))));
      const terms: [keyof HeatBalance, string][] = [['moisture', 'Evaporating moisture'], ['reaction', 'Clay reactions'], ['surface', 'Through the ash cover'], ['ground', 'To floor, walls and ground'], ['flue', 'In flue gas'], ['bricks', 'In unloaded bricks'], ['unburntGas', 'Unburnt gases'], ['unburntSolid', 'Unburnt solid fuel']];
      const top = Math.max(...terms.flatMap(([k]) => [x.balance[k], y.balance[k]]));
      this.balance.replaceChildren(...terms.map(([k, t]) => this.pair(t, '', [x.balance[k], y.balance[k]], [x, y].map((e) => (e.status === 'out' ? '–' : fmt(e.balance[k], 2))), top)));
    }
    this.fillSteps();
  }

  private pair(name: string, unit: string, v: number[], text: string[], max = Math.max(...v)): HTMLElement {
    return h('div', { class: 'pair' }, h('div', { class: 'lab' }, h('span', {}, name), h('span', {}, unit)),
      ...v.map((q, i) => h('div', { class: 'bar' }, h('i', { style: `width:${text[i] === '–' ? 0 : Math.max(0, q / (max || 1)) * 100}%;background:${this.app.color(i)}` }), h('b', {}, text[i]))));
  }

  private fillSteps(): void {
    const p = cloneParams(KILNS.fcbtk.defaults), done: { label: string; e?: Evaluation }[] = [];
    for (const s of STEP_KILNS) { s.edit(p); done.push({ label: s.label, e: this.request('fcbtk', p) }); }
    if (done.some((d) => !d.e)) { this.steps.replaceChildren(h('p', { class: 'note' }, 'Simulating four kilns…')); return; }
    const base = done[0].e!, cell = (v: number, max: number, text: string) => h('div', {}, h('b', {}, text), h('i', { style: `width:${v / max * 100}%` }));
    const end = done[done.length - 1].e!;
    this.steps.replaceChildren(
      h('p', { style: 'margin-bottom:8px' }, `In the model, the brick setting gives most of the fuel saving. Fine, continuous feeding mainly cuts incomplete combustion. Together the steps save ${fmt((1 - end.sec / base.sec) * 100)}% of the fuel. The size of the saving from the setting rests on one calibrated constant, described under Model.`),
      h('div', { class: 'steps' },
        h('span', { class: 'th' }, 'Each row adds to the one above'), h('span', { class: 'th' }, 'Energy, MJ/kg'), h('span', { class: 'th' }, 'Black carbon, g/kg'), h('span', { class: 'th' }, 'CO, g/kg'),
        ...done.flatMap(({ label, e }) => [h('span', {}, label), cell(e!.sec, base.sec, fmt(e!.sec, 2)), cell(e!.emissions.bc, base.emissions.bc, fmt(e!.emissions.bc, 3)), cell(e!.emissions.co, base.emissions.co, fmt(e!.emissions.co, 2))])));
  }

  // ---- Controls ------------------------------------------------------------
  private controlsTab(): Node[] {
    if (!this.app.compare) this.slot = 0;
    const slot = this.app.slots[this.slot], type = KILNS[slot.id], out: Node[] = [];
    if (this.app.compare) {
      const seg = segmented('Kiln to adjust', this.app.slots.map((s, i) => [String(i), `${i ? 'Lower' : 'Upper'}: ${KILNS[s.id].short}`] as [string, string]), String(this.slot), (v) => { this.slot = Number(v); this.refresh(); });
      seg.classList.add('ab'); out.push(seg);
    }
    out.push(h('p', {}, type.summary), h('p', { class: 'note' }, 'Changes act on the running kiln. Bricks hold heat, so temperatures respond over hours to days of simulated time.'));
    for (const g of CONTROLS) {
      out.push(h('h3', {}, g.title));
      g.items.forEach((c, j) => { if (c.visible?.(slot.params, type) ?? true) out.push(this.control(c, slot, `c-${g.title.length}${j}`)); });
    }
    out.push(h('button', { type: 'button', class: 'btn', style: 'margin-top:18px', onclick: () => this.app.reset(slot) }, 'Restore baseline values'));
    return out;
  }

  private control(c: Control, slot: Slot, id: string): HTMLElement {
    if (c.type === 'range') return this.range(c, slot, id);
    const seg = segmented(c.label, c.options, c.get(slot.params), (v) => {
      c.set(slot.params, v); this.app.changed(slot);
      const y = this.body.scrollTop; this.refresh(); this.body.scrollTop = y;
    });
    return h('div', { class: 'ctl' }, h('div', { class: 'lab' }, h('span', {}, c.label)), seg, c.note && h('span', { class: 'note' }, c.note));
  }

  private range(c: Control, slot: Slot, id: string, after?: () => void, brief = false): HTMLElement {
    if (c.type !== 'range') throw new Error('Expected a range control');
    const out = h('output', { for: id }, c.show(c.get(slot.params), slot.params));
    const label = brief ? c.label.replace('Brick lines per 6 ft chamber', 'Lines').replace('Gap between columns', 'Column gap') : c.label;
    return h('div', { class: 'ctl' }, h('label', { for: id }, h('span', {}, label), out),
      h('input', {
        id, type: 'range', min: c.min, max: c.max, step: c.step, value: c.get(slot.params),
        oninput: (e: Event) => { c.set(slot.params, Number((e.target as HTMLInputElement).value)); out.textContent = c.show(c.get(slot.params), slot.params); this.app.changed(slot); },
        onchange: () => after?.(),
      }), !brief && c.note && h('span', { class: 'note' }, c.note));
  }

  // ---- Plots ---------------------------------------------------------------
  private plotsTab(): Node[] {
    const day = (t: number) => fmt(t, Number.isInteger(t) ? 0 : 1);
    const mk = (title: string, unit: string) => new LineChart({ title, unit, xLabel: 'days', xFormat: day });
    this.charts = {
      profile: new LineChart({ title: 'Temperature along the kiln', unit: '°C', xLabel: 'm from the fire front', xFormat: (v) => fmt(v), xDomain: PROFILE, height: 190 }),
      coal: mk('Fuel consumption', 'kg coal per hour'), heat: mk('Heat passed from gas to bricks', 'kW'),
      drop: mk('Pressure drop through the setting', 'Pa'), em: mk('Estimated emissions', 'kg per hour'),
    };
    const choose = segmented('Pollutant', POLLUTANTS, this.pollutant, (v) => { this.pollutant = v; this.live(); });
    const c = this.charts;
    const el = [c.profile.el, h('p', { class: 'note', style: 'margin:-8px 0 20px' }, 'Air flows from left to right and the fire advances to the right. Solid lines show bricks and dashed lines show gas.'), c.coal.el, c.heat.el, c.drop.el, c.em.el, choose,
      h('p', { class: 'note', style: 'margin-top:10px' }, 'Emission factors are interpolated between a few monitored kilns, with reported scatter close to 100%. Steps in the curves follow the opening of the next side flue.')];
    requestAnimationFrame(() => this.live());
    return el;
  }

  /** Refresh everything that follows the clock. */
  live(): void {
    if (this.tab === 'plots' && this.charts) {
      const c = this.charts, act = this.app.active, name = (s: Slot) => KILNS[s.id].short, col = (i: number) => this.app.color(i);
      const prof: Series[] = act.flatMap((s, i) => {
        const p = s.sim.profile(...PROFILE);
        return [
          { name: `${name(s)}, bricks`, color: col(i), points: p.map((q) => [q.d, q.loaded ? q.brick : NaN] as [number, number]) },
          { name: `${name(s)}, gas`, color: col(i), dash: true, points: p.map((q) => [q.d, q.loaded && s.sim.flow[Math.floor((((s.sim.front + q.d) % s.sim.layout.L) + s.sim.layout.L) % s.sim.layout.L / s.sim.dx) % s.sim.n] > 0 ? q.gas : NaN] as [number, number]) },
        ];
      });
      c.profile.update(prof);
      const t1 = Math.max(this.app.clock.time / 86400, 0.5), dom: [number, number] = [Math.max(0, t1 - 30), t1];
      const hist = act.map((s) => this.app.clock.history(s.sim));
      const line = (k: keyof Sample) => act.map((s, i) => ({ name: name(s), color: col(i), points: hist[i].map((q) => [q.t / 86400, q[k]] as [number, number]) }));
      c.coal.update(line('coal'), { xDomain: dom }); c.heat.update(line('heat'), { xDomain: dom }); c.drop.update(line('drop'), { xDomain: dom });
      c.em.update(line(this.pollutant), { xDomain: dom, title: `Estimated emissions, ${POLLUTANTS.find((p) => p[0] === this.pollutant)![1]}` });
    }
    if (this.partLive) this.partLive.textContent = this.reading();
  }

  // ---- Explain -------------------------------------------------------------
  private reading(): string {
    const slot = this.app.active[Math.min(this.partKiln, this.app.active.length - 1)], { sim } = slot, m = sim.metrics;
    if ((this.part === 'bricks' || this.part === 'ash' || this.part === 'feedHole') && this.partS !== undefined) {
      const i = Math.floor(this.partS / sim.dx) % sim.n, d = ringDelta(sim.front, this.partS, sim.layout.L);
      if (!sim.loaded[i]) return 'This part of the trench is now empty.';
      return `Bricks here: ${fmt(sim.brickT[i])} °C now, ${fmt(sim.maxT[i])} °C at their peak. Position: ${fmt(Math.abs(d))} m ${d < 0 ? 'behind' : 'ahead of'} the fire front.`;
    }
    switch (this.part) {
      case 'chimney': return `Now: ${fmt(m.draught)} Pa of draught available, flue gas at ${fmt(m.stackT)} °C, height ${fmt(slot.params.chimneyHeight, 1)} m.`;
      case 'fan': return `Now: ${fmt(m.draught)} Pa from fan and chimney together, about ${fmt(m.fanKW, 1)} kW at the shaft.`;
      case 'feedZone': return `Now: peak ${fmt(m.peakT)} °C, coal ${fmt(m.coalKgH)} kg/h.`;
      case 'preheat': return `Now: ${fmt(m.preheatRecoveryKW)} kW passes from gas to bricks in this zone.`;
      case 'cooling': return `Now: ${fmt(m.coolingRecoveryKW)} kW returns from bricks to air in this zone.`;
      case 'sideFlue': case 'mainFlue': case 'shunt': return `Now: ${fmt(m.airOut, 2)} kg/s of flue gas at ${fmt(m.flueT)} °C. The damper is ${fmt(sim.damper * 100)}% open.`;
      default: return '';
    }
  }

  private explainTab(): Node[] {
    const p = PARTS[this.part], slot = this.app.active[Math.min(this.partKiln, this.app.active.length - 1)], extra = p.only?.[slot.id];
    this.partLive = h('p', { style: 'font-weight:600;margin-top:10px;font-variant-numeric:tabular-nums' }, this.reading());
    this.app.stage.select(this.part);
    const list = ['feedZone', 'preheat', 'cooling', 'bricks', 'feedHole', 'ash', 'damper', 'sideFlue', 'mainFlue', 'shunt', 'chimney', ...(KILNS[slot.id].hasFan ? ['fan'] : []), 'trench', 'island', 'outerWall', 'gate', 'loading', 'unloading', 'clay', 'moulding', 'drying', 'coal', 'stock'];
    return [
      h('h2', {}, p.title), h('p', {}, p.body), extra ? h('p', {}, `${KILNS[slot.id].short}: ${extra}`) : null, this.partLive,
      p.sources ? this.cite(p.sources) : null,
      h('h3', {}, 'Components'), h('p', { class: 'note', style: 'margin-bottom:10px' }, 'Click any component in the model, or choose one here.'),
      h('div', { class: 'parts' }, ...list.map((k) => h('button', { type: 'button', 'aria-pressed': String(k === this.part), onclick: () => this.explain(k, this.partKiln) }, PARTS[k].title.replace(/ \(.*\)/, '')))),
    ].filter((n): n is NonNullable<typeof n> => n !== null);
  }

  private cite(keys: SourceKey[]): HTMLElement {
    return h('p', { class: 'src' }, keys.length > 1 ? 'Sources: ' : 'Source: ', ...keys.flatMap((k, i) => [i ? ', ' : '', h('a', { href: SOURCES[k].url, target: '_blank', rel: 'noopener', title: SOURCES[k].full }, SOURCES[k].short)]));
  }

  // ---- Model ---------------------------------------------------------------
  private check!: HTMLElement;
  private modelTab(): Node[] {
    this.check = h('div');
    const groups = [...new Set(PROVENANCE.map((p) => p.group))];
    const row = (p: Provenance) => h('div', { class: 'prov' },
      h('div', {}, h('b', {}, p.name), h('span', { class: `ev ${p.evidence}` }, p.evidence)),
      h('div', {}, p.value),
      (p.source || p.note) && h('div', { class: 'note' }, p.source && h('a', { href: SOURCES[p.source].url, target: '_blank', rel: 'noopener', title: SOURCES[p.source].full }, SOURCES[p.source].short), p.where ? `, ${p.where}` : '', p.source ? '. ' : '', p.note ?? ''));
    return [
      h('h2', {}, 'A reduced-order model for teaching, not a validated kiln design tool'),
      h('p', {}, 'Heat and air are solved along the circuit in one dimension, with stationary bricks and a moving fire. Brick, gas and wall temperatures, fuel, draught and air flow are coupled. Energy is conserved to within 0.1%.'),
      h('h3', {}, 'What it does not show'),
      h('ul', { class: 'plain' },
        h('li', {}, 'Airflow markers are schematic. They follow the passages in the setting and are not computational fluid dynamics.'),
        h('li', {}, 'Temperature is uniform across each section of the trench. Real kilns are cooler near the walls and the floor.'),
        h('li', {}, 'Emissions and class I share are interpolations. They are not predictions for a specific kiln.')),
      h('h3', {}, 'Baselines against published values'), this.check,
      h('h3', {}, 'Origin of each parameter'),
      h('p', { class: 'note' }, 'Measured and design values come from the cited reports. Derived values are arithmetic on them. Calibrated and assumed values, with dashed labels, have no direct source.'),
      ...groups.flatMap((g) => [h('h3', {}, g), ...PROVENANCE.filter((p) => p.group === g).map(row)]),
      h('h3', {}, 'References'),
      h('ul', { class: 'plain note' }, ...Object.values(SOURCES).map((s) => h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.full)))),
    ];
  }

  private fillCheck(): void {
    const ids: KilnId[] = ['fcbtk', 'ndzz', 'idzz'], e = ids.map((id) => this.request(id, KILNS[id].defaults));
    const val = (i: number, f: (x: Evaluation) => string) => (e[i] ? f(e[i]!) : '…');
    const r = (t: readonly number[], d = 2) => `${fmt(t[0], d)}–${fmt(t[1], d)}`;
    this.check.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Kiln'), h('th', { class: 'n' }, 'Model'), h('th', { class: 'n' }, 'Published'))),
      h('tbody', {}, ...ids.flatMap((id, i) => [
        h('tr', {}, h('td', {}, `${KILNS[id].short}, MJ/kg`), h('td', { class: 'n' }, val(i, (x) => fmt(x.sec, 2))), h('td', { class: 'n' }, r(TARGETS[id].sec))),
        h('tr', {}, h('td', {}, `${KILNS[id].short}, flue gas °C`), h('td', { class: 'n' }, val(i, (x) => fmt(x.flueT))), h('td', { class: 'n' }, r(TARGETS[id].flueT, 0))),
      ]))), h('p', { class: 'note', style: 'margin-top:8px' }, 'Energy use of the FCBTK and the natural-draught zigzag kiln was used for calibration. The induced-draught kiln uses the same constants; its average flue gas temperature is too high because the fire crosses the wide-open end passages less efficiently in the model.'));
  }
}
