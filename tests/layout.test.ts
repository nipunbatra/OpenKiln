import { describe, expect, it } from 'vitest';
import { FT, ringDelta } from '../src/sim/layout';
import { KILNS, type KilnId } from '../src/sim/kilns';

const ids = Object.keys(KILNS) as KilnId[];

describe.each(ids)('%s circuit', (id) => {
  const L = KILNS[id].layout();
  it('is closed and continuous at every radius', () => {
    for (const r of [0, 0.5, 1]) {
      let prev = L.point(0, r), largest = 0;
      for (let s = 0.05; s <= L.L; s += 0.05) {
        const p = L.point(s, r);
        largest = Math.max(largest, Math.hypot(p[0] - prev[0], p[1] - prev[1]));
        prev = p;
      }
      const start = L.point(0, r);
      expect(Math.hypot(start[0] - prev[0], start[1] - prev[1])).toBeLessThan(0.25);
      expect(largest).toBeLessThan(0.25);
    }
  });
  it('keeps the trench 33 ft wide on the legs', () => {
    const s = L.leg / 2, a = L.point(s, 0), b = L.point(s, 1);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(33 * FT, 3);
  });
  it('spaces side flues by about 18 ft', () => {
    expect(L.L / L.flues.length / FT).toBeGreaterThan(17);
    expect(L.L / L.flues.length / FT).toBeLessThan(19);
  });
});

describe('published overall dimensions', () => {
  it('FCBTK centreline lies in the reported 180–220 m', () => {
    expect(KILNS.fcbtk.layout().L).toBeCloseTo(200, 6);
  });
  it('26-chamber zigzag kiln is 189 ft long and 84 ft broad (CSE 2017, p. 12)', () => {
    const L = KILNS.idzz.layout();
    expect(2 * L.halfX / FT).toBeCloseTo(189, 6);
    expect(2 * L.halfZ / FT).toBeCloseTo(84, 6);
  });
});

it('ringDelta returns the shortest signed distance', () => {
  expect(ringDelta(190, 10, 200)).toBeCloseTo(20);
  expect(ringDelta(10, 190, 200)).toBeCloseTo(-20);
});
