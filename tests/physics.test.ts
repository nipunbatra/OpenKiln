import { describe, expect, it } from 'vitest';
import { CAL, chimneyDraught, classIShare, emissionFactors, fanPressure, unburntGas } from '../src/sim/physics';
import { hydraulics } from '../src/sim/setting';
import { KILNS } from '../src/sim/kilns';
import { FT } from '../src/sim/layout';

describe('draught', () => {
  it('reproduces 8.24 mm water for 35 m and 75 °C difference (Nepal manual, 11.1.2)', () => {
    const mm = chimneyDraught(35, 95, 20) / 9.80665;
    expect(Math.abs(mm / 8.24 - 1)).toBeLessThan(0.06);
  });
  it('fan passes through 436 Pa at 5.06 m³/s', () => { expect(fanPressure(1, 5.06)).toBeCloseTo(436, 6); });
  it('gives no draught without a temperature difference or a fan', () => {
    expect(chimneyDraught(40, 20, 20)).toBe(0); expect(fanPressure(0, 1)).toBe(0);
  });
});

describe('combustion closure against GKS 2012 heat balances', () => {
  const at = (s: Parameters<typeof hydraulics>[0], flow: number, len: number, duty: number) => unburntGas(hydraulics(s, 33 * FT), flow, 1010, len, duty, 3);
  it('FCBTK loses 2–4%, natural zigzag about 1%', () => {
    expect(at(KILNS.fcbtk.defaults.setting, 1.8, 6 * FT, 25 / 60)).toBeGreaterThan(0.02);
    expect(at(KILNS.fcbtk.defaults.setting, 1.8, 6 * FT, 25 / 60)).toBeLessThan(0.04);
    expect(at(KILNS.ndzz.defaults.setting, 1.8, 36 * FT, 0.9)).toBeLessThan(0.0125);
  });
  it('single-chamber intermittent feeding in a zigzag kiln is as poor as the FCBTK', () => {
    expect(at(KILNS.idzz.defaults.setting, 2, 6 * FT, 0.3)).toBeGreaterThan(0.025);
  });
  it('increases when air is short', () => {
    const h = hydraulics(KILNS.fcbtk.defaults.setting, 33 * FT);
    expect(unburntGas(h, 0.6, 1010, 2, 0.5, 1)).toBeGreaterThan(unburntGas(h, 0.6, 1010, 2, 0.5, 2));
  });
});

it('emission factors rise with unburnt gas and fall with a longer path', () => {
  const a = emissionFactors(0.03, 1), b = emissionFactors(0.008, 1), c = emissionFactors(0.03, 3);
  for (const k of ['co', 'pm', 'pm25', 'bc'] as const) expect(a[k]).toBeGreaterThan(b[k]);
  expect(c.pm).toBeLessThan(a.pm);
  expect(Object.values(CAL).every(Number.isFinite)).toBe(true);
});

it('class I share matches reported ranges at the ideal temperature', () => {
  expect(classIShare(1010, 1)).toBeGreaterThan(0.5); expect(classIShare(1010, 1)).toBeLessThan(0.6);
  expect(classIShare(1010, 2.5)).toBeGreaterThan(0.8); expect(classIShare(900, 2.5)).toBeLessThan(0.2);
});
