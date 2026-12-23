/** Small SVG line charts with a crosshair. */
import { fmt, h, svg } from './dom';

export interface Series { name: string; color: string; dash?: boolean; points: [number, number][] }
export interface ChartOptions {
  title: string; unit: string; xLabel: string;
  xFormat: (x: number) => string; yFormat?: (y: number) => string;
  xDomain?: [number, number]; yMin?: number; height?: number;
  bands?: { from: number; to: number; label: string }[];
}

function ticks(min: number, max: number, n: number): number[] {
  const span = max - min || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}

export class LineChart {
  readonly el: HTMLElement;
  private readonly plot: SVGElement;
  private readonly tip: HTMLElement;
  private readonly legend: HTMLElement;
  private series: Series[] = [];
  private map?: { x0: number; x1: number; y0: number; y1: number; l: number; r: number; t: number; b: number };
  private hover: number | null = null;
  private legendKey = '';

  constructor(private opt: ChartOptions) {
    this.plot = svg('svg', { role: 'img', 'aria-label': `${opt.title}, ${opt.unit}` });
    this.tip = h('div', { class: 'tip', hidden: true });
    this.legend = h('div', { class: 'legend' });
    this.el = h('figure', { class: 'chart' }, h('figcaption', {}, h('b', {}, opt.title), h('span', {}, opt.unit)), this.legend, h('div', { class: 'plot' }, this.plot as unknown as HTMLElement, this.tip));
    this.plot.addEventListener('pointermove', (e) => {
      const r = this.plot.getBoundingClientRect(), m = this.map;
      if (!m) return;
      const f = ((e as PointerEvent).clientX - r.left - m.l) / Math.max(1, r.width - m.l - m.r);
      this.hover = f < -0.02 || f > 1.02 ? null : m.x0 + Math.min(1, Math.max(0, f)) * (m.x1 - m.x0);
      this.draw();
    });
    this.plot.addEventListener('pointerleave', () => { this.hover = null; this.draw(); });
  }

  update(series: Series[], opt: Partial<ChartOptions> = {}): void {
    this.series = series; Object.assign(this.opt, opt);
    const key = series.map((s) => s.name + s.color + s.dash).join('|');
    if (key !== this.legendKey) {
      this.legendKey = key;
      this.legend.replaceChildren(...(series.length > 1 ? series.map((s) => h('span', {}, h('i', { style: `border-top:2px ${s.dash ? 'dashed' : 'solid'} ${s.color}` }), s.name)) : []));
    }
    this.draw();
  }

  private draw(): void {
    const W = this.plot.clientWidth || this.plot.parentElement?.clientWidth || 0;
    if (!W) return;
    const H = this.opt.height ?? 140, l = 42, r = 10, t = 8, b = 34;
    const all = this.series.flatMap((s) => s.points).filter((p) => Number.isFinite(p[1]));
    const xs = this.opt.xDomain ?? [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
    let y1 = Math.max(...all.map((p) => p[1]), 1e-6) * 1.08;
    const y0 = this.opt.yMin ?? 0, yt = ticks(y0, y1, 4);
    if (!Number.isFinite(y1)) y1 = 1;
    y1 = Math.max(y1, yt[yt.length - 1] ?? y1);
    const [x0, x1] = xs, X = (v: number) => l + (v - x0) / ((x1 - x0) || 1) * (W - l - r), Y = (v: number) => t + (1 - (v - y0) / ((y1 - y0) || 1)) * (H - t - b);
    this.map = { x0, x1, y0, y1, l, r, t, b };
    const yf = this.opt.yFormat ?? ((v: number) => fmt(v, y1 < 1 ? 2 : y1 < 10 ? 1 : 0));
    const kids: Node[] = [];
    for (const band of this.opt.bands ?? []) {
      const a = Math.max(l, X(band.from)), z = Math.min(W - r, X(band.to));
      if (z <= a) continue;
      kids.push(svg('rect', { x: a, y: t, width: z - a, height: H - t - b, class: 'band' }));
      if (z - a > band.label.length * 6) kids.push(svg('text', { x: (a + z) / 2, y: t + 10, class: 'bandlabel' }, band.label));
    }
    for (const v of yt) kids.push(svg('line', { x1: l, x2: W - r, y1: Y(v), y2: Y(v), class: 'grid' }), svg('text', { x: l - 6, y: Y(v) + 4, class: 'yt' }, yf(v)));
    const xt = ticks(x0, x1, Math.max(2, Math.floor(W / 80)));
    for (const v of xt) kids.push(svg('text', { x: X(v), y: H - 19, class: 'xt' }, this.opt.xFormat(v)));
    kids.push(svg('text', { x: (l + W - r) / 2, y: H - 4, class: 'xl' }, this.opt.xLabel));
    for (const s of this.series) {
      let d = '', pen = false;
      for (const [x, y] of s.points) {
        if (!Number.isFinite(y) || x < x0 - 1e-6 || x > x1 + 1e-6) { pen = false; continue; }
        d += `${pen ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`; pen = true;
      }
      kids.push(svg('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.dash ? 1.5 : 2, 'stroke-dasharray': s.dash ? '4 3' : undefined, 'stroke-linejoin': 'round' }));
    }
    if (this.hover !== null && all.length) {
      const hx = this.hover, rows: HTMLElement[] = [];
      kids.push(svg('line', { x1: X(hx), x2: X(hx), y1: t, y2: H - b, class: 'cross' }));
      for (const s of this.series) {
        if (!s.points.length) continue;
        const p = s.points.reduce((a, c) => (Math.abs(c[0] - hx) < Math.abs(a[0] - hx) ? c : a));
        if (!Number.isFinite(p[1])) continue;
        kids.push(svg('circle', { cx: X(p[0]), cy: Y(p[1]), r: 4, fill: s.color, class: 'dot' }));
        rows.push(h('div', {}, h('i', { style: `border-top:2px ${s.dash ? 'dashed' : 'solid'} ${s.color}` }), h('b', {}, yf(p[1])), ` ${s.name}`));
      }
      this.tip.hidden = false;
      this.tip.replaceChildren(h('div', { class: 'tx' }, `${this.opt.xFormat(hx)}, ${this.opt.xLabel}`), ...rows);
      const right = X(hx) > W / 2;
      this.tip.style.left = right ? '' : `${X(hx) + 10}px`; this.tip.style.right = right ? `${W - X(hx) + 10}px` : '';
    } else this.tip.hidden = true;
    this.plot.setAttribute('viewBox', `0 0 ${W} ${H}`); this.plot.setAttribute('height', String(H));
    this.plot.replaceChildren(...kids);
  }
}
