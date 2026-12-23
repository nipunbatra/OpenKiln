import { describe, expect, it } from 'vitest';
import { CHAMBER, FT, IN } from '../src/sim/layout';
import { KILNS } from '../src/sim/kilns';
import { BRICK, columnPattern, gates, hydraulics, lineGap, placeBricks, type Arrangement, type Setting } from '../src/sim/setting';
import { chambers, chamberItems } from '../src/scene/bricks';

const W = 33 * FT;
const nd = KILNS.ndzz.defaults.setting, id = KILNS.idzz.defaults.setting, fc = KILNS.fcbtk.defaults.setting;

describe('CSE setting tables', () => {
  it('natural draught: 16 columns of 4, 6×6, 10, 10, 6×6, 4 with 5 in line gaps', () => {
    expect(columnPattern(nd, W).widths).toEqual([4, 6, 6, 6, 6, 6, 6, 10, 10, 6, 6, 6, 6, 6, 6, 4]);
    expect(lineGap(nd.lines) / IN).toBeCloseTo(5.4, 1);
  });
  it('induced draught: 102 bricks across with 3 in line gaps', () => {
    expect(columnPattern(id, W).widths.reduce((a, b) => a + b)).toBeGreaterThanOrEqual(101);
    expect(columnPattern(id, W).widths.reduce((a, b) => a + b)).toBeLessThanOrEqual(104);
    expect(lineGap(id.lines) / IN).toBeCloseTo(3, 1);
  });
  it('output matches the 44,000 and 55,000 bricks/day design cases within 5%', () => {
    for (const [s, target] of [[nd, 44000], [id, 55000]] as const) {
      expect(Math.abs(hydraulics(s, W).bricksPerM * CHAMBER * 4 / target - 1)).toBeLessThan(0.05);
    }
  });
});

const cases: Setting[] = (['straight', 'zigzag1', 'zigzag2', 'zigzag3'] as Arrangement[])
  .flatMap((arrangement) => [4, 5, 6, 7].flatMap((lines) => [4, 6, 10].map((g) => ({ arrangement, lines, columnGap: g * IN }))));

describe('generated bricks', () => {
  it('stay inside the chamber and do not overlap, for every setting', () => {
    for (const s of cases) {
      const row = placeBricks(s, W, 0).filter((b) => b.y < BRICK.height);
      const seen = new Map<string, number[]>();
      for (const b of row) {
        expect(b.u - b.w / 2).toBeGreaterThan(-1e-6);
        expect(b.u + b.w / 2).toBeLessThan(W + 1e-6);
        expect(b.s + BRICK.length / 2).toBeLessThanOrEqual(CHAMBER + 1e-6);
        const k = b.s.toFixed(3);
        if (!b.bridge) seen.set(k, [...(seen.get(k) ?? []), b.u]);
      }
      for (const us of seen.values()) {
        us.sort((a, b) => a - b);
        for (let i = 1; i < us.length; i++) expect(us[i] - us[i - 1]).toBeGreaterThan(BRICK.thickness - 1e-6);
      }
    }
  });
  it('zigzag passages alternate from side to side', () => {
    const [a] = gates('zigzag1', W, 0), [b] = gates('zigzag1', W, 1);
    expect(a[1]).toBeCloseTo(W); expect(b[0]).toBeCloseTo(0);
  });
  it('3D placement keeps bricks within the trench walls', () => {
    for (const k of Object.values(KILNS)) {
      const L = k.layout();
      for (const c of chambers(L)) for (const it of chamberItems(L, c, k.defaults.setting, false)) {
        expect(it[8]).toBeGreaterThanOrEqual(0); expect(it[8]).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('hydraulics', () => {
  it('triple zigzag path is about three times the straight path', () => {
    expect(hydraulics(nd, W).tortuosity).toBeGreaterThan(2.2);
    expect(hydraulics(nd, W).tortuosity).toBeLessThan(3.5);
    expect(hydraulics(fc, W).tortuosity).toBe(1);
  });
  it('single zigzag has less flow area than triple', () => {
    expect(hydraulics({ ...nd, arrangement: 'zigzag1' }, W).area).toBeLessThan(hydraulics(nd, W).area);
  });
});
