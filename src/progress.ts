import '@fontsource-variable/ibm-plex-sans';
import './style.css';
import './progress.css';
import changelog from '../CHANGELOG.md?raw';
import quality from './data/quality.json';
import { fmt, h } from './ui/dom';

type Entry = (typeof quality.versions)[number] & { speed?: { site?: number; plan?: number } };
const versions = quality.versions as Entry[], now = versions[versions.length - 1], before = versions[versions.length - 2] ?? now;
const photo = quality.photographs, page = document.getElementById('page')!;
const img = (version: string, view: string) => `./quality/${version}/${view}.webp`;

// Before and after
let view = 'site', left = before.version, right = now.version;
const a = h('img', { class: 'old', alt: '' }) as HTMLImageElement, b = h('img', { alt: '' }) as HTMLImageElement;
const pair = h('div', { class: 'pair', style: '--at:50%' }, b, a, h('i', {}), h('input', { type: 'range', min: 0, max: 100, step: 0.5, value: 50, 'aria-label': 'Position of the divider between the two versions', oninput: (e: Event) => pair.style.setProperty('--at', `${(e.target as HTMLInputElement).value}%`) }));
const tabs = h('div', { class: 'views' });
const show = () => {
  const name = quality.views.find(([k]) => k === view)![1];
  a.src = img(left, view); a.alt = `${name}, version ${left}`; b.src = img(right, view); b.alt = `${name}, version ${right}`;
  tabs.replaceChildren(...quality.views.map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === view), onclick: () => { view = k; show(); } }, t)));
};
const choose = (label: string, value: string, set: (v: string) => void) => h('select', { 'aria-label': label, onchange: (e: Event) => { set((e.target as HTMLSelectElement).value); show(); } }, ...versions.map((v) => h('option', { value: v.version, selected: v.version === value }, `Version ${v.version}`)));

// Table
const typical = (k: 'distance' | 'contrast' | 'flat' | 'slope' | 'colour', d = 0) => [`${photo[k][0].toFixed(d)} to ${photo[k][2].toFixed(d)}`, `typical ${photo[k][1].toFixed(d)}`];
const million = (v: number) => `${(v / 1e6).toFixed(1)} M`;
const distances = (e: Entry) => Object.values(e.views).map((v) => v.distance), newest = [...versions].reverse();
type Row = [string, string, (e: Entry) => string, string[]?];
const rows: (string | Row)[] = [
  'Closeness to photographs; median of eight views unless stated',
  ['Distance from photographs', 'Main measure. 1 is a typical photograph; lower is better.', (e) => e.image.distance.toFixed(2), typical('distance', 1)],
  ['Average of the eight views', '', (e) => { const d = distances(e); return (d.reduce((x, y) => x + y, 0) / d.length).toFixed(2); }],
  ['Worst view', '', (e) => Math.max(...distances(e)).toFixed(2)],
  ['Contrast', 'Standard deviation of brightness, 0 to 255.', (e) => e.image.contrast.toFixed(0), typical('contrast')],
  ['Plain areas', 'Share of the image with almost no texture.', (e) => `${e.image.flat.toFixed(0)}%`, typical('flat').map((t) => `${t}%`)],
  ['Balance of coarse and fine detail', 'Slope of the amplitude spectrum. Low values mean too much fine grain.', (e) => e.image.slope.toFixed(2), typical('slope', 1)],
  ['Colourfulness', 'Spread and strength of colour.', (e) => e.image.colour.toFixed(0), typical('colour')],
  'Detail',
  ['Triangles in the scene', 'One kiln with its surroundings.', (e) => million(e.geometry.triangles)],
  ['Texture pixels', '', (e) => million(e.geometry.texels)],
  'Speed',
  ['Draw calls', 'Site view, one kiln. Fewer is faster.', (e) => fmt(e.geometry.calls)],
  ['Frames per second, site view', 'Two kilns in Chrome on one laptop. 60 is the maximum.', (e) => (e.speed?.site ? e.speed.site.toFixed(0) : 'not measured')],
  ['Frames per second, plan view', '', (e) => (e.speed?.plan ? e.speed.plan.toFixed(0) : 'not measured')],
  ['Download', '', (e) => `${e.download.toFixed(1)} MB`],
  'Correctness',
  ['Simulator results within published ranges', 'Energy use, flue gas temperature and Class I share of three kilns. Several were used for calibration.', (e) => `${e.model.met} of ${e.model.of}`],
  ['Automated tests passed', 'Geometry, brick setting, physics and solver.', (e) => `${e.tests.passed} of ${e.tests.of}`],
];
const table = h('table', {},
  h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Measure'), ...newest.map((v) => h('th', { scope: 'col' }, v.version)), h('th', { scope: 'col' }, 'Photographs'))),
  h('tbody', {}, ...rows.map((r) => (typeof r === 'string'
    ? h('tr', {}, h('th', { colspan: versions.length + 2, scope: 'rowgroup' }, r))
    : h('tr', {}, h('td', {}, r[0], r[1] ? h('small', {}, r[1]) : ''), ...newest.map((v) => h('td', { class: v === now ? 'now' : '' }, r[2](v))), h('td', {}, ...(r[3] ? [r[3][0], h('small', {}, r[3][1])] : [])))))));

// Distance by view
const shade = (i: number) => (i === versions.length - 1 ? 'var(--a)' : `color-mix(in srgb, var(--ink) ${Math.round(22 + 30 * (versions.length > 2 ? i / (versions.length - 2) : 1))}%, var(--bg))`);
const chart = () => {
  const W = Math.min(1080, page.clientWidth - 40), L = W < 600 ? 118 : 190, R = 16, rowH = 38, H = quality.views.length * rowH, most = Math.max(...versions.flatMap((v) => Object.values(v.views).map((q) => q.distance)));
  const top = Math.ceil(most * 2) / 2, X = (v: number) => L + (v / top) * (W - L - R), ns = 'http://www.w3.org/2000/svg';
  const s = (tag: string, at: Record<string, string | number>, text?: string, tip?: string) => { const o = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(at)) o.setAttribute(k, String(v)); if (text) o.textContent = text; if (tip) { const t = document.createElementNS(ns, 'title'); t.textContent = tip; o.append(t); } return o; };
  const root = s('svg', { viewBox: `0 0 ${W} ${H + 46}`, class: 'dots', role: 'img', 'aria-label': 'Distance from photographs for each view and version' });
  root.append(s('rect', { x: X(photo.distance[0]), y: 0, width: X(photo.distance[2]) - X(photo.distance[0]), height: H, fill: 'var(--fill)' }));
  for (let v = 0; v <= top; v += 0.5) root.append(s('line', { x1: X(v), x2: X(v), y1: 0, y2: H, stroke: 'var(--line)', 'stroke-width': 1 }), s('text', { x: X(v), y: H + 18, 'text-anchor': 'middle', 'font-size': 13, fill: 'var(--soft)' }, v.toFixed(1)));
  root.append(s('text', { x: X(top), y: H + 40, 'text-anchor': 'end', 'font-size': 13, fill: 'var(--soft)' }, 'Distance from photographs, lower is better'));
  quality.views.forEach(([k, t], i) => {
    const y = (i + 0.5) * rowH;
    root.append(s('text', { x: 0, y: y + 5, 'font-size': W < 600 ? 13 : 15, fill: 'var(--ink)' }, t));
    versions.forEach((v, j) => {
      const d = (v.views as Record<string, { distance: number }>)[k].distance, last = j === versions.length - 1;
      root.append(s('circle', { cx: X(d), cy: y, r: last ? 7 : 5, fill: shade(j), stroke: 'var(--bg)', 'stroke-width': 2 }, undefined, `${t}, version ${v.version}: ${d.toFixed(2)}`));
    });
  });
  return root;
};
const holder = h('div', {});
const draw = () => holder.replaceChildren(chart());

// Changelog
const text = (s: string): (Node | string)[] => s.split(/(`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((q) => {
  const link = q.match(/^\[(.+)\]\((.+)\)$/);
  return link ? h('a', { href: link[2] }, link[1]) : q.startsWith('`') ? h('code', {}, q.slice(1, -1)) : q;
});
const releases = changelog.split(/^## /m).slice(1).map((block) => {
  const [head, ...rest] = block.split('\n'), [, version, date] = head.match(/^(\S+) \((.+)\)/) ?? ['', head, ''], out: HTMLElement[] = [];
  let list: HTMLElement | null = null;
  for (const line of rest) {
    if (line.startsWith('### ')) { out.push(h('h4', {}, line.slice(4))); list = null; }
    else if (line.startsWith('- ')) { if (!list) out.push((list = h('ul', {}))); list.append(h('li', {}, ...text(line.slice(2)))); }
    else if (line.trim()) { out.push(h('p', {}, ...text(line))); list = null; }
  }
  return h('section', { class: 'release', id: `v${version}` }, h('div', {}, h('h3', {}, version), h('time', { datetime: date }, date)), h('div', {}, ...out));
});

const change = (1 - now.image.distance / versions[0].image.distance) * 100;
page.append(
  h('h2', {}, 'How each version looks'),
  h('p', {}, 'Drag across the picture to compare two versions of the same view.'),
  tabs, pair, h('div', { class: 'pick' }, choose('Version on the left', left, (v) => { left = v; }), choose('Version on the right', right, (v) => { right = v; })),
  h('h2', {}, change > 0 ? `By image statistics, version ${now.version} is ${change.toFixed(0)}% closer to photographs than the first version` : 'Measurements'),
  h('p', {}, `Eight fixed views are rendered for every version. Forty-six statistics of each image, such as local contrast, colour and texture at several scales, are compared with those of ${photo.n} ordinary photographs.`),
  h('p', { class: 'soft' }, 'The distance detects rendering faults such as grain, blur and flat colour. It cannot tell what a scene contains, whether a kiln is built correctly, or whether someone who knows kilns would believe it. The photographs show general outdoor scenes, people and animals, not kilns.'),
  h('div', { class: 'wide' }, table),
  h('h2', {}, 'Which views need the most work'),
  h('p', {}, 'Each dot is one version of one view. The shaded band holds nine in ten photographs.'),
  h('div', { class: 'key' }, ...versions.map((v, i) => h('span', {}, h('i', { style: `background:${shade(i)}` }), v.version)), h('span', {}, h('i', { class: 'band' }), 'Photographs')),
  holder,
  h('h2', {}, 'Changelog'), ...releases,
  h('h2', {}, 'How this is measured'),
  h('p', {}, 'The script is ', h('a', { href: 'https://github.com/nipunbatra/openkiln/tree/main/scripts/quality' }, 'scripts/quality'), '. The photographs are the 500 images of the Berkeley Segmentation Dataset; only their statistics are stored. A new version cannot pass the tests until it has a changelog entry and has been measured.'),
);
show(); draw();
addEventListener('resize', draw);
