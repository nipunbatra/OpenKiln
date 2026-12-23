/** Averages over one complete circuit, so results do not depend on fire position. */
import { KilnSim, BALANCE_KEYS, type HeatBalance } from './solver';
import type { Emissions } from './physics';
import { LHV, classIShare, emissionFactors } from './physics';
import { BRICK, hydraulics } from './setting';
import { cloneParams, type KilnId, type KilnParams } from './kilns';

export interface Evaluation {
  id: KilnId;
  sec: number;
  coalPerLakh: number;
  bricksPerDay: number;
  peakT: number;
  flueT: number;
  excessAir: number;
  settingDrop: number;
  heatTransfer: number;
  unburnt: number;
  classI: number;
  emissions: Emissions;
  balance: HeatBalance;
  /** out: the fire dies; cool: it burns but misses the target by over 40 °C. */
  status: 'ok' | 'cool' | 'out';
}

export function evaluate(id: KilnId, params: KilnParams, dt = 900): Evaluation {
  const sim = new KilnSim(id, cloneParams(params), 10);
  const days = sim.layout.L / params.fireSpeed;
  const steps = Math.ceil(days * 86400 / dt);
  let E = 0, M = 0;
  const sum = { peakT: 0, flueT: 0, excessAir: 0, settingDrop: 0, heatTransfer: 0, unburnt: 0 };
  const bal = Object.fromEntries(BALANCE_KEYS.map((k) => [k, 0])) as unknown as HeatBalance;
  for (let i = 0; i < steps; i++) {
    sim.step(dt);
    const m = sim.metrics;
    const mass = sim.massPerM() * params.fireSpeed / 86400;
    E += m.fuelKW * 1000 * dt; M += mass * dt;
    sum.peakT += m.peakT; sum.flueT += m.flueT; sum.excessAir += m.excessAir;
    sum.settingDrop += m.settingDrop; sum.heatTransfer += m.hMean; sum.unburnt += m.unburnt;
    for (const k of BALANCE_KEYS) bal[k] += sim.rates[k] * dt / 1e6;
  }
  for (const k of BALANCE_KEYS) bal[k] /= M;
  const mean = (k: keyof typeof sum) => sum[k] / steps;
  const h = hydraulics(params.setting, sim.layout.W);
  const sec = E / M / 1e6, unburnt = mean('unburnt'), peakT = mean('peakT');
  const ef = emissionFactors(unburnt, h.tortuosity);
  const emissions = Object.fromEntries(Object.entries(ef).map(([k, v]) => [k, v * sec])) as unknown as Emissions;
  return {
    id, sec, coalPerLakh: sec * 1e6 * BRICK.mass / LHV * 100, bricksPerDay: h.bricksPerM * params.fireSpeed,
    peakT, flueT: mean('flueT'), excessAir: mean('excessAir'), settingDrop: mean('settingDrop'),
    heatTransfer: mean('heatTransfer'), unburnt, classI: classIShare(peakT, h.tortuosity),
    emissions, balance: bal,
    status: peakT < 700 ? 'out' : params.feedMode === 'auto' && peakT < params.targetT - 40 ? 'cool' : 'ok',
  };
}
