/**
 * Brick setting: how green bricks are stacked in one 6 ft chamber.
 *
 * `placeBricks` returns every brick of a chamber. `hydraulics` reduces the same
 * arrangement to flow area, hydraulic diameter, path length and wetted surface.
 */
import { CHAMBER, IN } from './layout';

export const BRICK = { length: 9 * IN, height: 4.5 * IN, thickness: 3 * IN, mass: 3.0 } as const;
export const COURSES = 22;
export const STACK_HEIGHT = COURSES * BRICK.height;

export type Arrangement = 'straight' | 'zigzag1' | 'zigzag2' | 'zigzag3';
export const PASSES: Record<Arrangement, number> = { straight: 0, zigzag1: 1, zigzag2: 2, zigzag3: 3 };

export interface Setting {
  arrangement: Arrangement;
  /** Zigzag only: brick lines per chamber (4 to 7). Gaps between lines follow. */
  lines: number;
  /** Clear gap between columns, m. */
  columnGap: number;
}

export interface Brick {
  /** Offset along the chamber from its trailing edge, m (centre). */
  s: number;
  /** Position across the trench from the inner wall, m (centre). */
  u: number;
  /** Height of centre above floor, m. */
  y: number;
  /** Thickness across the trench, m. Bridging bricks are cut to fit. */
  w: number;
  /** True for bricks that bridge column gaps at a chamber end. */
  bridge: boolean;
}

/** Straight setting has seven bricks per chamber along the travel direction. */
const STRAIGHT_ROWS = 7;
const BASE_ND = [4, 6, 6, 6, 6, 6, 6, 10, 10, 6, 6, 6, 6, 6, 6, 4];

/** Bricks in each column across the trench, inner wall to outer wall. */
export function columnPattern(setting: Setting, width: number): { widths: number[]; gap: number } {
  const t = BRICK.thickness;
  if (setting.arrangement === 'straight') {
    const n = Math.max(4, Math.round(width / (2.5 * t + setting.columnGap)));
    const widths = Array.from({ length: n }, (_, i) => (i % 2 ? 2 : 3));
    const gap = (width - widths.reduce((a, b) => a + b, 0) * t) / n;
    return { widths, gap };
  }
  // Zigzag: 16 columns on a 33 ft trench, following the CSE manual.
  const n = Math.max(6, Math.round(16 * width / 10.0584));
  const total = Math.max(n * 2, Math.round((width - n * setting.columnGap) / t));
  const base = Array.from({ length: n }, (_, i) => (n === 16 ? BASE_ND[i] : 6));
  let diff = total - base.reduce((a, b) => a + b, 0);
  for (let k = 0; diff !== 0 && k < 400; k++) {
    // Adjust from the centre outwards, symmetrically, leaving the wall columns alone.
    const j = Math.floor((k % (n - 2)) / 2);
    const i = k % 2 ? n / 2 - 1 - j : n / 2 + j;
    const idx = Math.min(n - 2, Math.max(1, Math.floor(i)));
    if (diff > 0) { base[idx]++; diff--; } else if (base[idx] > 2) { base[idx]--; diff++; }
  }
  const gap = (width - base.reduce((a, b) => a + b, 0) * t) / n;
  return { widths: base, gap };
}

export const lineGap = (lines: number): number => CHAMBER / lines - BRICK.length;
export const gateWidth = (arrangement: Arrangement, width: number): number =>
  Math.min(1.0, 0.2 * width / Math.max(1, PASSES[arrangement]));

/** Gate interval(s) across the trench at the leading end of a chamber. */
export function gates(arrangement: Arrangement, width: number, parity: number): [number, number][] {
  const p = PASSES[arrangement];
  if (!p) return [[0, width]];
  const strip = width / p, g = gateWidth(arrangement, width);
  const out: [number, number][] = [];
  for (let k = 0; k < p; k++) {
    // Neighbouring strips are mirrored, so adjacent gates merge.
    const far = (parity + k) % 2 === 0;
    out.push(far ? [(k + 1) * strip - g, (k + 1) * strip] : [k * strip, k * strip + g]);
  }
  return out;
}

/** All bricks in one straight chamber of the given width. */
export function placeBricks(setting: Setting, width: number, parity: number): Brick[] {
  const { widths, gap } = columnPattern(setting, width);
  const t = BRICK.thickness, h = BRICK.height;
  const out: Brick[] = [];
  const straight = setting.arrangement === 'straight';
  const rows = straight ? STRAIGHT_ROWS : setting.lines;
  const pitch = CHAMBER / rows;
  const openings = gates(setting.arrangement, width, parity);
  let u = gap / 2;
  const edges: [number, number][] = [];
  for (const w of widths) {
    for (let row = 0; row < rows; row++) {
      const s = (row + 0.5) * pitch;
      for (let b = 0; b < w; b++) {
        const ub = u + (b + 0.5) * t;
        const inGate = !straight && row === rows - 1 && openings.some(([a, z]) => ub > a && ub < z);
        for (let c = 0; c < COURSES; c++) {
          // Openings at chamber ends are spanned by the top courses.
          if (inGate && c < COURSES - 5) continue;
          // Fuel shafts: the straight setting leaves a slot under each feed row.
          if (straight && row === 3 && w === 3 && b === 1 && c > 1) continue;
          out.push({ s, u: ub, y: (c + 0.5) * h, w: t, bridge: false });
        }
      }
    }
    edges.push([u, u + w * t]);
    u += w * t + gap;
  }
  if (!straight) {
    // The last line is closed between columns, except at the gates.
    const s = (rows - 0.5) * pitch;
    for (let i = 0; i <= edges.length; i++) {
      const a = i === 0 ? 0 : edges[i - 1][1];
      const z = i === edges.length ? width : edges[i][0];
      const n = Math.max(1, Math.round((z - a) / t)), w = (z - a) / n;
      for (let b = 0; b < n; b++) {
        const ub = a + (b + 0.5) * w;
        if (openings.some(([p, q]) => ub > p && ub < q)) continue;
        for (let c = 0; c < COURSES; c += 1) out.push({ s, u: ub, y: (c + 0.5) * h, w, bridge: true });
      }
    }
  }
  return out;
}

export interface Hydraulics {
  /** Bricks per metre of trench. */
  bricksPerM: number;
  /** Solid volume fraction of the stacked section. */
  solid: number;
  /** Channel area carrying the whole flow, m². */
  area: number;
  /** Hydraulic diameter, m. */
  Dh: number;
  /** Air path length divided by trench length. */
  tortuosity: number;
  /** Minor-loss coefficient per metre of trench, on channel velocity. */
  minorPerM: number;
  /** Brick surface swept by the gas, m² per metre of trench. */
  wetted: number;
  /** Length over which the boundary layer develops, m. */
  runLength: number;
  /** Half thickness of brickwork heated by each channel, m. */
  halfThickness: number;
  /** Axial see-through length for radiation, m. */
  sightLength: number;
}

const cache = new Map<string, Hydraulics>();

export function hydraulics(setting: Setting, width: number): Hydraulics {
  const key = `${setting.arrangement}|${setting.lines}|${setting.columnGap.toFixed(4)}|${width.toFixed(3)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const H = STACK_HEIGHT;
  const { widths, gap } = columnPattern(setting, width);
  const n = widths.length;
  const count = (placeBricks(setting, width, 0).length + placeBricks(setting, width, 1).length) / 2;
  const bricksPerM = count / CHAMBER;
  const solid = bricksPerM * BRICK.length * BRICK.height * BRICK.thickness / (width * H);
  const slot = (g: number) => 2 * g * H / (g + H);
  let out: Hydraulics;
  if (setting.arrangement === 'straight') {
    out = {
      bricksPerM, solid,
      area: n * gap * H, Dh: slot(gap), tortuosity: 1,
      minorPerM: 2.0, // staggered columns, joints and a fuel shaft in each chamber
      wetted: 2 * n * H, runLength: CHAMBER,
      halfThickness: 2.5 * BRICK.thickness / 2,
      sightLength: 2 * gap,
    };
  } else {
    const p = PASSES[setting.arrangement];
    const g = lineGap(setting.lines);
    const strip = width / p, gate = gateWidth(setting.arrangement, width);
    const area = p * setting.lines * g * H;
    const gateArea = p * gate * (H - 5 * BRICK.height);
    const cross = Math.max(0.2, strip - gate);
    const ratio = (area / gateArea) ** 2;
    out = {
      bricksPerM, solid, area, Dh: slot(g),
      tortuosity: 1 + cross / CHAMBER,
      // Two right-angle turns per chamber plus the contraction at the gate.
      minorPerM: (2 * 1.0 + 1.0 * ratio) / CHAMBER,
      // Line faces in full, plus half of the slots between columns.
      wetted: (2 * setting.lines * widths.reduce((a, b) => a + b, 0) * BRICK.thickness * H
        + 0.5 * 2 * n * setting.lines * BRICK.length * H) / CHAMBER,
      runLength: cross,
      halfThickness: BRICK.length / 2,
      sightLength: g,
    };
  }
  cache.set(key, out);
  return out;
}
