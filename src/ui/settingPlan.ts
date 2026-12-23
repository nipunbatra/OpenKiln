/** Plan drawing of two chambers, produced from the same brick positions as the 3D model. */
import { CHAMBER } from '../sim/layout';
import { BRICK, PASSES, gates, placeBricks, type Setting } from '../sim/setting';
import { svg } from './dom';

export function settingPlan(setting: Setting, width: number, color: string): SVGElement {
  const n = 2, W = CHAMBER * n, k = 100;
  const root = svg('svg', { viewBox: `-14 -4 ${W * k + 28} ${width * k + 8}`, class: 'plan', role: 'img', 'aria-label': 'Plan of the brick setting in two chambers with the air path' });
  root.append(svg('rect', { x: 0, y: 0, width: W * k, height: width * k, class: 'pit' }));
  const put = svg('g', { class: 'b' });
  for (let c = 0; c < n; c++) {
    const seen = new Set<string>();
    for (const b of placeBricks(setting, width, c)) {
      if (b.y > BRICK.height * 1.6) continue;
      const key = `${b.s.toFixed(3)}|${b.u.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      put.append(svg('rect', { x: ((c * CHAMBER + b.s - BRICK.length / 2) * k).toFixed(1), y: ((width - b.u - b.w / 2) * k).toFixed(1), width: BRICK.length * k, height: Math.max(0.5, b.w * k - 0.8) }));
    }
  }
  root.append(put);
  // Representative air paths
  const passes = PASSES[setting.arrangement], g = svg('g', { fill: 'none', stroke: color, 'stroke-width': 9, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
  const Y = (u: number) => ((width - u) * k).toFixed(1), X = (s: number) => (s * k).toFixed(1);
  const head = (s: number, u: number) => g.append(svg('path', { d: `M${X(s - 0.16)} ${Y(u + 0.15)}L${X(s)} ${Y(u)}L${X(s - 0.16)} ${Y(u - 0.15)}` }));
  if (!passes) {
    for (const f of [0.12, 0.31, 0.5, 0.69, 0.88]) {
      const pitch = width / Math.round(width / (2.5 * BRICK.thickness + setting.columnGap)), u = Math.round(f * width / pitch) * pitch;
      g.append(svg('path', { d: `M0 ${Y(u)}L${X(W)} ${Y(u)}` })); head(W, u);
    }
  } else {
    const mid = (c: number, p: number) => { const q = gates(setting.arrangement, width, c)[p]; return (q[0] + q[1]) / 2; };
    for (let p = 0; p < passes; p++) {
      const pitch = CHAMBER / setting.lines, at = Math.max(1, Math.floor(setting.lines / 2)) * pitch;
      let d = `M0 ${Y(mid(1, p))}`;
      for (let c = 0; c < n; c++) d += `L${X(c * CHAMBER + at)} ${Y(mid(c + 1, p))}L${X(c * CHAMBER + at)} ${Y(mid(c, p))}L${X((c + 1) * CHAMBER)} ${Y(mid(c, p))}`;
      g.append(svg('path', { d })); head(W, mid(n - 1, p));
    }
  }
  root.append(g);
  return root;
}
