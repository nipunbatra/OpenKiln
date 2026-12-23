/**
 * Kiln circuits. A circuit maps curvilinear coordinates to plan coordinates:
 *   s  distance along the centreline, in the direction the fire travels
 *   r  0 at the inner (island) wall, 1 at the outer wall
 * The solver and the 3D geometry both use this mapping, so they cannot disagree.
 */
export const FT = 0.3048;
export const IN = 0.0254;
export const CHAMBER = 6 * FT;

export type SegmentKind = 'leg' | 'corner' | 'gali' | 'arc';

export interface Segment { kind: SegmentKind; s0: number; length: number }

export interface Layout {
  shape: 'oval' | 'rect';
  /** Centreline length, m. */
  L: number;
  /** Trench width on the long legs, m. */
  W: number;
  /** Width of the end passages, m (equal to W for the oval). */
  G: number;
  /** Wall height, m. */
  H: number;
  /** Straight leg length, m. */
  leg: number;
  /** Island width, m. */
  islandWidth: number;
  segments: Segment[];
  /** Side flue positions along s, m. */
  flues: number[];
  halfX: number;
  halfZ: number;
  point(s: number, r: number): [number, number];
  widthAt(s: number): number;
  segmentAt(s: number): Segment;
}

export const wrap = (s: number, L: number): number => ((s % L) + L) % L;
/** Signed shortest distance from a to b on a ring of length L. */
export const ringDelta = (a: number, b: number, L: number): number => {
  const d = wrap(b - a, L);
  return d > L / 2 ? d - L : d;
};

const FLUE_SPACING = 18 * FT;

function finish(
  shape: 'oval' | 'rect', W: number, G: number, H: number, leg: number, islandWidth: number,
  parts: [SegmentKind, number][],
  local: (index: number, d: number, r: number) => [number, number],
): Layout {
  const segments: Segment[] = [];
  let s0 = 0;
  for (const [kind, length] of parts) { segments.push({ kind, s0, length }); s0 += length; }
  const L = s0;
  const find = (s: number) => {
    const w = wrap(s, L);
    let i = segments.length - 1;
    while (i > 0 && segments[i].s0 > w) i--;
    return { i, d: w - segments[i].s0 };
  };
  const nFlues = Math.round(L / FLUE_SPACING);
  const flues = Array.from({ length: nFlues }, (_, i) => (i + 0.5) * (L / nFlues));
  return {
    shape, L, W, G, H, leg, islandWidth, segments, flues,
    halfX: leg / 2 + (shape === 'oval' ? islandWidth / 2 + W : G),
    halfZ: islandWidth / 2 + W,
    point(s, r) { const { i, d } = find(s); return local(i, d, r); },
    widthAt(s) {
      const { kind } = segments[find(s).i];
      return kind === 'gali' ? G : kind === 'corner' ? (W + G) / 2 : W;
    },
    segmentAt(s) { return segments[find(s).i]; },
  };
}

/** Stadium circuit of the fixed chimney Bull's trench kiln. */
export function ovalLayout(L = 200, W = 33 * FT, islandWidth = 12, H = 10.5 * FT): Layout {
  const Rc = islandWidth / 2 + W / 2;
  const arc = Math.PI * Rc;
  const leg = L / 2 - arc;
  const Ri = islandWidth / 2;
  return finish('oval', W, W, H, leg, islandWidth,
    [['leg', leg], ['arc', arc], ['leg', leg], ['arc', arc]],
    (i, d, r) => {
      const rad = Ri + r * W;
      if (i === 0) return [-leg / 2 + d, rad];
      if (i === 2) return [leg / 2 - d, -rad];
      const phi = (d / arc) * Math.PI;
      const sgn = i === 1 ? 1 : -1;
      return [sgn * (leg / 2 + rad * Math.sin(phi)), sgn * rad * Math.cos(phi)];
    });
}

/** Rectangular circuit of the zigzag kiln: two trenches (dugs) joined by two galis. */
export function rectLayout(islandLength: number, islandWidth: number, W = 33 * FT, G = 16.5 * FT, H = 10.5 * FT): Layout {
  const a = islandLength, b = islandWidth;
  const corner = (Math.PI / 2) * (W + G) / 4 * 1.12;
  const quad = (t: number): [number, number] => {
    // Superellipse of order 4: square corner with a small radius.
    const phi = t * Math.PI / 2, c = Math.cos(phi), s = Math.sin(phi);
    const rho = Math.pow(c ** 4 + s ** 4, -0.25);
    return [rho * s, rho * c];
  };
  return finish('rect', W, G, H, a, b,
    [['leg', a], ['corner', corner], ['gali', b], ['corner', corner],
      ['leg', a], ['corner', corner], ['gali', b], ['corner', corner]],
    (i, d, r) => {
      const half = i >= 4 ? -1 : 1;
      const j = i % 4;
      let x = 0, z = 0;
      if (j === 0) { x = -a / 2 + d; z = b / 2 + r * W; }
      else if (j === 1) { const [q, p] = quad(d / corner); x = a / 2 + q * r * G; z = b / 2 + p * r * W; }
      else if (j === 2) { x = a / 2 + r * G; z = b / 2 - d; }
      else { const [q, p] = quad(d / corner); x = a / 2 + p * r * G; z = -b / 2 - q * r * W; }
      return [half * x, half * z];
    });
}
