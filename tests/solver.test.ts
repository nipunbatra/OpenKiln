import { beforeAll, describe, expect, it } from 'vitest';
import { KilnSim } from '../src/sim/solver';
import { evaluate, type Evaluation } from '../src/sim/evaluate';
import { KILNS, cloneParams, type KilnId, type KilnParams } from '../src/sim/kilns';
import { Timeline, DAY } from '../src/sim/timeline';
import { TARGETS } from '../src/data/provenance';
import { FT, IN } from '../src/sim/layout';
import { setArrangement } from '../src/ui/controls';

const run = (id: KilnId, edit: (p: KilnParams) => void = () => {}): Evaluation => {
  const p = cloneParams(KILNS[id].defaults); edit(p); return evaluate(id, p);
};
const base = {} as Record<KilnId, Evaluation>;
beforeAll(() => { for (const id of ['fcbtk', 'ndzz', 'idzz'] as const) base[id] = run(id); });

describe('conservation', () => {
  it.each(['fcbtk', 'ndzz', 'idzz'] as const)('%s balances energy to 0.1% over 15 days', (id) => {
    const s = new KilnSim(id), e0 = s.storedEnergy();
    let fuel = 0, sinks = 0, steam = 0;
    for (let k = 0; k < 144 * 15; k++) {
      s.step(600); fuel += s.fuelW * 600; steam += s.steamW * 600;
      sinks += Object.values(s.rates).reduce((a, b) => a + b, 0) * 600;
    }
    // Steam sensible heat is supplied by the bricks and leaves in the flue gas.
    expect(Math.abs(fuel + steam - sinks - (s.storedEnergy() - e0)) / fuel).toBeLessThan(0.001);
  });
});

describe('baselines', () => {
  it.each(['fcbtk', 'ndzz', 'idzz'] as const)('%s energy use lies in the published range', (id) => {
    expect(base[id].status).toBe('ok');
    expect(base[id].sec).toBeGreaterThan(TARGETS[id].sec[0]);
    expect(base[id].sec).toBeLessThan(TARGETS[id].sec[1]);
  });
  it('calibrated kilns are within 3% of the BEE 2022 benchmarks', () => {
    expect(Math.abs(base.fcbtk.sec / 1.34 - 1)).toBeLessThan(0.03);
    expect(Math.abs(base.ndzz.sec / 1.11 - 1)).toBeLessThan(0.03);
  });
  it('natural-draught flue gas temperatures lie in the reported ranges', () => {
    for (const id of ['fcbtk', 'ndzz'] as const) {
      expect(base[id].flueT).toBeGreaterThan(TARGETS[id].flueT[0]); expect(base[id].flueT).toBeLessThan(TARGETS[id].flueT[1]);
    }
  });
  it('emissions are within a factor of two of the monitored means', () => {
    const near = (v: number, t: number) => { expect(v / t).toBeGreaterThan(0.5); expect(v / t).toBeLessThan(2); };
    near(base.fcbtk.emissions.co, 2.25); near(base.fcbtk.emissions.pm, 0.86); near(base.fcbtk.emissions.pm25, 0.18);
    near(base.fcbtk.emissions.bc, 0.13); near(base.fcbtk.emissions.co2, 115);
    near(base.ndzz.emissions.co, 0.35); near(base.ndzz.emissions.pm, 0.22); near(base.ndzz.emissions.bc, 0.04); near(base.ndzz.emissions.co2, 103);
  });
});

describe('responses', () => {
  it('a zigzag setting in the FCBTK saves fuel and passes more heat', () => {
    const z = run('fcbtk', (p) => setArrangement(p, 'zigzag3'));
    expect(z.status).toBe('ok');
    expect(1 - z.sec / base.fcbtk.sec).toBeGreaterThan(0.12); expect(1 - z.sec / base.fcbtk.sec).toBeLessThan(0.3);
    expect(z.heatTransfer).toBeGreaterThan(base.fcbtk.heatTransfer);
    expect(z.settingDrop).toBeGreaterThan(base.fcbtk.settingDrop);
  });
  it('better feeding cuts carbon monoxide much more than it cuts fuel', () => {
    const f = run('fcbtk', (p) => { p.powdered = true; p.feedDuty = 0.9; p.feedLength = 36 * FT; });
    expect(f.emissions.co / base.fcbtk.emissions.co).toBeLessThan(0.5);
    expect(f.sec / base.fcbtk.sec).toBeGreaterThan(0.93);
  });
  it('a thicker ash cover and drier bricks save fuel', () => {
    expect(run('fcbtk', (p) => { p.ashDepth = 12 * IN; }).sec).toBeLessThan(base.fcbtk.sec);
    expect(run('fcbtk', (p) => { p.moisture = 0.06; }).sec).toBeLessThan(base.fcbtk.sec);
  });
  it('the fire holds at the reported travel of 6 and 10 m/day', () => {
    for (const v of [6, 10]) expect(run('fcbtk', (p) => { p.fireSpeed = v; }).status).toBe('ok');
  });
  it('the dense single zigzag needs its fan', () => {
    expect(run('idzz', (p) => { p.fanSpeed = 0; }).status).toBe('out');
  });
  it('too little fuel lets the fire die', () => {
    expect(run('fcbtk', (p) => { p.feedMode = 'manual'; p.feedRate = 150; }).status).toBe('out');
  });
  it('stays finite at the extremes of the controls', () => {
    for (const id of ['fcbtk', 'ndzz', 'idzz'] as const) for (const hi of [0, 1]) {
      const p = cloneParams(KILNS[id].defaults);
      p.setting.lines = hi ? 7 : 4; p.setting.columnGap = (hi ? 4 : 10) * IN; p.fireSpeed = hi ? 11 : 4;
      p.ashDepth = (hi ? 14 : 2) * IN; p.leakage = hi ? 5 : 0; p.moisture = hi ? 0.2 : 0.04; p.chimneyHeight = hi ? 10 : 50; p.targetExcess = hi ? 6 : 0.8;
      const s = new KilnSim(id, p, 6); s.advance(5 * DAY);
      expect([...s.brickT, ...s.gasT, ...s.wallT, s.metrics.sec].every(Number.isFinite)).toBe(true);
      expect(Math.max(...s.brickT)).toBeLessThan(1700);
    }
  });
});

describe('timeline', () => {
  it('rewinding and replaying gives the same state', () => {
    const s = new KilnSim('ndzz'), t = new Timeline();
    t.setSims([s]); t.seek(3 * DAY);
    const T = Array.from(s.brickT), front = s.front;
    t.seek(0.7 * DAY); expect(s.time).toBeCloseTo(0.7 * DAY, 3);
    t.seek(3 * DAY);
    expect(s.front).toBeCloseTo(front, 6);
    s.brickT.forEach((v, i) => expect(Math.abs(v - T[i])).toBeLessThan(3));
  });
});
