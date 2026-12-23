/**
 * Transient, one-dimensional moving-fire kiln model.
 *
 * Bricks and structure are stationary and hold heat; gas is quasi-steady and is
 * marched from the unloading end to the open side flues at every step. The fuel
 * zone travels round the circuit. See docs/MODEL.md for equations and limits.
 */
import { ringDelta, wrap, type Layout } from './layout';
import { BRICK, type Hydraulics } from './setting';
import {
  AIR_PER_J, CAL, CP_BRICK, CP_GAS, DRY, H_FG, LHV, REACT, REACTION, SIGMA,
  chimneyDraught, classIShare, contact, density, emissionFactors, fanPressure, gasBrickU,
  pressureGradient, settingHydraulics, unburntGas, type Emissions,
} from './physics';
import { KILNS, cloneParams, type KilnId, type KilnParams } from './kilns';

export interface HeatBalance {
  flue: number; moisture: number; reaction: number; surface: number;
  ground: number; bricks: number; unburntGas: number; unburntSolid: number;
}
export const BALANCE_KEYS: (keyof HeatBalance)[] =
  ['moisture', 'reaction', 'surface', 'ground', 'flue', 'bricks', 'unburntGas', 'unburntSolid'];

export interface Metrics {
  /** Specific energy consumption, MJ/kg fired. */
  sec: number;
  fuelKW: number; coalKgH: number; coalPerLakh: number;
  bricksPerDay: number;
  peakT: number; flueT: number; stackT: number;
  airIn: number; airOut: number; excessAir: number;
  /** Draught available at the side flue and pressure drop through the setting, Pa. */
  draught: number; settingDrop: number; flueDrop: number;
  heatToBricksKW: number; preheatRecoveryKW: number; coolingRecoveryKW: number;
  hMean: number; velocity: number; reynolds: number;
  unburnt: number; classI: number; fanKW: number;
  /** g per kg of fired brick. */
  emissions: Emissions;
  balance: HeatBalance;
}

export interface SimState {
  time: number; front: number; inflow: number; power: number; integral: number; trapped: number;
  avg: Record<string, number>; metrics: Metrics; rates: HeatBalance;
  damper: number; damperS: number; activeFlues: number[]; arrays: Float64Array[]; loaded: Uint8Array;
}

export class KilnSim {
  readonly id: KilnId;
  readonly layout: Layout;
  params: KilnParams;
  readonly n: number;
  readonly dx: number;
  /** Simulated time, s, and fire front position (leading edge of the fuel zone), m. */
  time = 0;
  front: number;

  readonly brickT: Float64Array;
  readonly gasT: Float64Array;
  readonly maxT: Float64Array;
  readonly wallT: Float64Array;
  readonly suction: Float64Array;
  readonly flow: Float64Array;
  readonly heatFlux: Float64Array;
  readonly loaded: Uint8Array;
  private readonly char: Float64Array;
  private readonly steam: Float64Array;
  private readonly dT: Float64Array;
  private readonly widths: Float64Array;
  private readonly straight: Uint8Array;
  private assist = 0;
  private inflow = 2;
  private power: number;
  private integral = 0;
  /** Lagged averages for reporting (time constant two days). */
  private avg: Record<string, number> = {};
  metrics!: Metrics;
  /** Instantaneous heat sinks, fuel input and steam sensible heat, W. */
  rates!: HeatBalance;
  fuelW = 0;
  steamW = 0;
  activeFlues: number[] = [];
  damperS = 0;
  /** Damper opening in use, 0 to 1. */
  damper = 1;

  constructor(id: KilnId, params?: KilnParams, spinUpDays = 14) {
    this.id = id;
    this.layout = KILNS[id].layout();
    this.params = params ? cloneParams(params) : cloneParams(KILNS[id].defaults);
    const L = this.layout.L;
    this.n = Math.round(L / 0.6096);
    this.dx = L / this.n;
    const make = () => new Float64Array(this.n);
    this.brickT = make().fill(this.params.ambientT); this.gasT = make().fill(this.params.ambientT);
    this.maxT = make().fill(this.params.ambientT); this.wallT = make().fill(this.params.ambientT + 40);
    this.suction = make(); this.flow = make(); this.heatFlux = make();
    this.char = make(); this.steam = make(); this.dT = make(); this.widths = make();
    this.loaded = new Uint8Array(this.n); this.straight = new Uint8Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const s = (i + 0.5) * this.dx;
      this.widths[i] = this.layout.widthAt(s);
      // Bricks in the galis are set straight in every kiln (CSE 2017, p. 27).
      const k = this.layout.segmentAt(s).kind;
      this.straight[i] = k === 'gali' || k === 'corner' ? 1 : 0;
    }
    this.power = 1.8e6;
    // Start so that the fire is on the front leg two days after spin-up.
    const target = this.layout.leg * 0.62 - 2 * this.params.fireSpeed;
    this.front = wrap(target - this.params.fireSpeed * spinUpDays, L);
    this.initialise();
    // A kiln is lit with assisted draught; the chimney or fan then takes over.
    this.assist = 60;
    this.advance(spinUpDays * 86400 * 0.6, 600);
    this.assist = 0;
    this.advance(spinUpDays * 86400 * 0.4, 600);
    this.time = 0;
  }

  /** Trailing and leading ends of the stacked bricks relative to the fire front, m. */
  get tail(): number { return -(this.params.feedLength + this.params.coolLength); }
  get head(): number { return Math.min(this.layout.L + this.tail - 14, this.params.preheatLength + 26); }

  private cells: Hydraulics[] = [];
  private cellKey = '';
  /** Rebuild per-cell hydraulics when the brick arrangement changes. */
  private refreshSetting(): void {
    const { arrangement, lines, columnGap } = this.params.setting;
    const key = `${arrangement}|${lines}|${columnGap}`;
    if (key === this.cellKey) return;
    this.cellKey = key;
    this.cells = Array.from({ length: this.n }, (_, i) =>
      settingHydraulics(this.params.setting, this.widths[i], this.straight[i] === 1));
  }
  hyd(i: number): Hydraulics { return this.cells[i]; }

  private initialise(): void {
    this.refreshSetting();
    const { ambientT: Ta, feedLength, coolLength, preheatLength, targetT } = this.params;
    for (let i = 0; i < this.n; i++) {
      const d = ringDelta(this.front, (i + 0.5) * this.dx, this.layout.L);
      let T = Ta;
      if (d > 0 && d < preheatLength) T = Ta + (targetT - Ta) * Math.exp(-d / (preheatLength / 4));
      else if (d <= 0 && d >= -feedLength) T = targetT;
      else if (d < -feedLength) T = Ta + (targetT - Ta) * Math.exp((d + feedLength) / (coolLength / 3));
      this.loaded[i] = this.isLoaded(i) ? 1 : 0;
      this.brickT[i] = this.loaded[i] ? T : Ta;
      this.maxT[i] = d <= 0 && this.loaded[i] ? targetT : this.brickT[i];
      this.wallT[i] = Ta + 0.5 * (T - Ta) + 40;
    }
  }

  private isLoaded(i: number): boolean {
    const L = this.layout.L;
    const offset = wrap((i + 0.5) * this.dx - this.front - this.tail, L);
    return offset < this.head - this.tail;
  }

  /** Side flues in use: the last ones inside the preheating length. */
  private selectFlues(): void {
    const L = this.layout.L;
    const span = this.params.preheatLength;
    const spacing = L / this.layout.flues.length;
    const ahead = this.layout.flues
      .map((s) => ({ s, d: wrap(s - this.front, L) }))
      .filter((f) => f.d > 4 && f.d <= span + spacing / 2)
      .sort((a, b) => b.d - a.d);
    this.activeFlues = ahead.slice(0, Math.max(1, this.params.openFlues)).map((f) => f.s);
    this.damperS = wrap(this.activeFlues[0] + spacing / 2, L);
  }

  advance(seconds: number, maxStep = 600): void {
    const steps = Math.max(1, Math.ceil(seconds / maxStep));
    for (let k = 0; k < steps; k++) this.step(seconds / steps);
  }

  private track(key: string, value: number, dt: number): number {
    const a = 1 - Math.exp(-dt / (2 * 86400));
    const prev = this.avg[key];
    return (this.avg[key] = prev === undefined || !Number.isFinite(prev) ? value : prev + a * (value - prev));
  }

  step(dt: number): void {
    const p = this.params, { L } = this.layout, n = this.n, dx = this.dx;
    const Ta = p.ambientT;
    this.refreshSetting();
    this.time += dt;
    this.front = wrap(this.front + p.fireSpeed / 86400 * dt, L);
    this.selectFlues();

    // Loading and unloading
    let bricksOut = 0;
    for (let i = 0; i < n; i++) {
      const now = this.isLoaded(i) ? 1 : 0;
      if (now === this.loaded[i]) continue;
      if (!now) {
        const h = this.hyd(i);
        bricksOut += h.bricksPerM * BRICK.mass * dx * CP_BRICK * (this.brickT[i] - Ta);
        this.trapped += this.char[i];
      }
      this.loaded[i] = now;
      this.brickT[i] = Ta; this.gasT[i] = Ta; this.maxT[i] = Ta; this.char[i] = 0; this.steam[i] = 0;
    }

    const feedStart = Math.floor(wrap(this.front - p.feedLength, L) / dx);
    const feedCells = Math.max(1, Math.round(p.feedLength / dx));
    const inlet = Math.floor(wrap(this.front + this.tail, L) / dx) + 1;
    const exit = Math.floor(this.activeFlues[0] / dx);
    const exit2 = this.activeFlues.length > 1 ? Math.floor(this.activeFlues[1] / dx) : -1;
    const marchCells = wrap(exit - inlet, n) + 1;

    // Fuel control
    let peak = Ta;
    for (let k = -8; k < feedCells + 3; k++) peak = Math.max(peak, this.brickT[wrap(feedStart + k, n)]);
    const lambdaZone = this.inflow / Math.max(1e-6, this.power * AIR_PER_J);
    if (p.feedMode === 'auto') {
      const e = (p.targetT - peak) / 1000;
      this.integral = Math.min(3e6, Math.max(2e5, this.integral + e * 1.2e6 * dt / 3600));
      this.power = Math.min(4.5e6, Math.max(1e5, this.integral + 9e6 * e));
      this.power = Math.min(this.power, this.inflow / (1.1 * AIR_PER_J));
    } else {
      this.power = p.feedRate * LHV / 3600;
      this.integral = this.power;
    }
    const hRef = settingHydraulics(p.setting, this.layout.W, false);
    const fGas = unburntGas(hRef, this.inflow, p.targetT, p.feedLength, p.feedDuty, lambdaZone);
    const fSolid = p.powdered ? CAL.trappedPowder : CAL.trappedLump;
    const volatileShare = 0.45;
    // Feed is weighted towards the middle chambers of the zone.
    let wsum = 0;
    const weight = (k: number) => 0.55 + 0.45 * Math.sin(Math.PI * (k + 0.5) / feedCells);
    for (let k = 0; k < feedCells; k++) wsum += weight(k);
    const tauChar = p.powdered ? 1.0 * 3600 : 4 * 3600;

    // Gas march
    let m = this.inflow, T = Ta, water = 0, suction = 0, products = 0;
    let gasToBrick = 0, coolRec = 0, preRec = 0, hSum = 0, hN = 0, charHeat = 0;
    let sideFlow = 0, sideHeat = 0, sideWater = 0, burning = 0, steamHeat = 0;
    this.dT.fill(0); this.heatFlux.fill(0);
    const axial = (i: number, j: number) => {
      const hi = this.hyd(i), hj = this.hyd(j);
      const Tm = (this.brickT[i] + this.brickT[j]) / 2 + 273.15;
      const open = (hi.sightLength * (1 - hi.solid) + hj.sightLength * (1 - hj.solid)) / 2;
      const kr = 4 * SIGMA * Tm ** 3 * open * 0.8;
      return (kr + 0.3) * Math.min(this.widths[i], this.widths[j]) * 2.5 / dx * (this.brickT[j] - this.brickT[i]);
    };
    for (let k = 0; k < marchCells; k++) {
      const i = wrap(inlet + k, n);
      const h = this.hyd(i);
      const Ts = this.brickT[i];
      // Cold air drawn through the cover and gates
      const leak = CAL.leak * p.leakage * this.widths[i] / this.layout.W * Math.sqrt(suction) * dx;
      T = (T * m + Ta * leak) / (m + leak); m += leak;
      // Combustion
      const fk = wrap(i - feedStart, n);
      let q = 0;
      if (fk < feedCells) {
        const fed = this.power * weight(fk) / wsum;
        const vol = fed * volatileShare;
        q += Math.max(0, vol - fed * fGas);
        this.char[i] += fed * (1 - volatileShare) * dt;
      }
      if (this.char[i] > 0 && Ts > 500) {
        const frac = 1 - Math.exp(-dt / tauChar * Math.min(1, (Ts - 500) / 250));
        const burned = this.char[i] * frac;
        this.char[i] -= burned;
        q += burned * (1 - fSolid) / dt;
        charHeat += burned * fSolid / dt;
      }
      burning += q;
      products = Math.min(1, burning * AIR_PER_J / m * 2);
      const cap = m * CP_GAS + water * 1900;
      const U = gasBrickU(h, m, Math.min(1300, T), products);
      const Tin = T + q / cap;
      const ntu = U * h.wetted * contact(h.tortuosity) * dx / cap;
      const Tout = Ts + (Tin - Ts) * Math.exp(-ntu);
      const Q = cap * (Tin - Tout); // gas to bricks, W
      this.dT[i] = Q; this.heatFlux[i] = Q / dx / 1000;
      if (Q > 0) { gasToBrick += Q; if (wrap(i - feedStart, n) >= feedCells) preRec += Q; } else coolRec -= Q;
      T = Tout; this.gasT[i] = T;
      const st = this.steam[i]; // steam leaves the brick at brick temperature
      if (st > 0) { T = (T * cap + Ts * st * 1900) / (cap + st * 1900); steamHeat += st * 1900 * (Ts - Ta); }
      water += st; this.steam[i] = 0; this.gasT[i] = T;
      suction += pressureGradient(h, m + water, T) * dx;
      this.suction[i] = suction; this.flow[i] = m;
      hSum += U; hN++;
      if (i === exit2 && exit2 !== exit) { sideFlow = m * 0.5; sideWater = water * 0.5; sideHeat = (sideFlow * CP_GAS + sideWater * 1900) * (T - Ta); m *= 0.5; water *= 0.5; }
    }
    const mOut = m + sideFlow;
    const flueHeat = (m * CP_GAS + water * 1900) * (T - Ta) + sideHeat;
    const Tflue = Ta + flueHeat / (mOut * CP_GAS + (water + sideWater) * 1900);
    for (let k = marchCells; k < n; k++) {
      const i = wrap(inlet + k, n);
      this.suction[i] = 0; this.flow[i] = 0;
      this.gasT[i] = this.loaded[i] ? this.brickT[i] : Ta;
    }

    // Draught balance
    const Tstack = Ta + (Tflue - Ta) * 0.93;
    const Qv = mOut / density(Tstack);
    const flueArea = 0.576 * Math.max(1, this.activeFlues.length);
    const openDrop = 5 * 0.5 * density(Tstack) * (Qv / flueArea) ** 2;
    const buoyancy = chimneyDraught(p.chimneyHeight, Tstack, Ta);
    const fan = fanPressure(p.fanSpeed, Qv);
    const available = buoyancy + fan + this.assist;
    const spare = available - suction;
    if (p.draughtMode === 'auto') this.damper = spare > openDrop ? Math.sqrt(openDrop / spare) : 1;
    else this.damper = Math.max(0.04, p.damper);
    const flueDrop = openDrop / this.damper ** 2;
    let ratio = Math.sqrt(Math.max(0.05, available) / Math.max(0.05, suction + flueDrop));
    if (p.draughtMode === 'auto') {
      // The operator closes the damper when more air than needed is drawn.
      const wanted = (1 + p.targetExcess) * (this.avg.power ?? this.power) * AIR_PER_J;
      const limit = Math.sqrt(Math.max(0.05, available) / Math.max(0.05, suction + openDrop));
      ratio = Math.min(limit, wanted / mOut);
    }
    this.inflow = Math.min(12, Math.max(0.05, this.inflow * Math.pow(ratio, 0.35)));

    // Solids
    const Rtop = p.ashDepth / 0.25 + 0.08 + 1 / 12;
    let surface = 0, ground = 0, moistureQ = 0, reactionQ = 0;
    const Tnew = this.dT;
    for (let i = 0; i < n; i++) {
      const w = this.widths[i];
      const wallArea = (w + 2 * this.layout.H) * dx;
      const Cw = 0.25 * 1800 * 900 * wallArea;
      const Tw = this.wallT[i];
      const lossDeep = CAL.deepLoss * wallArea * (Tw - Ta);
      ground += lossDeep;
      if (!this.loaded[i]) {
        // Open trench cools to the air.
        const conv = 8 * wallArea * 0.35 * (Tw - Ta);
        ground += conv;
        this.wallT[i] += (-lossDeep - conv) * dt / Cw;
        Tnew[i] = Ta;
        continue;
      }
      const h = this.hyd(i);
      const mass = h.bricksPerM * BRICK.mass * dx;
      const Ts = this.brickT[i];
      const top = (Ts - Ta) / Rtop * w * dx;
      const toWall = 5 * wallArea * (Ts - Tw);
      surface += top;
      const j0 = wrap(i - 1, n), j1 = wrap(i + 1, n);
      const ax = (this.loaded[j0] ? axial(i, j0) : 0) + (this.loaded[j1] ? axial(i, j1) : 0);
      const net = this.dT[i] - top - toWall + ax;
      let c = CP_BRICK, latent = 0, react = 0;
      if (net > 0 && Ts >= this.maxT[i] - 0.5) {
        if (Ts >= DRY[0] && Ts < DRY[1]) { latent = p.moisture * H_FG / (DRY[1] - DRY[0]); c += latent; }
        if (Ts >= REACT[0] && Ts < REACT[1]) { react = REACTION / (REACT[1] - REACT[0]); c += react; }
      }
      const dTs = net * dt / (mass * c);
      if (latent) { moistureQ += latent * mass * dTs / dt; this.steam[i] = latent * mass * dTs / dt / H_FG; }
      if (react) reactionQ += react * mass * dTs / dt;
      Tnew[i] = Ts + dTs;
      this.wallT[i] = Tw + (toWall - lossDeep) * dt / Cw;
    }
    for (let i = 0; i < n; i++) {
      this.brickT[i] = Tnew[i];
      if (Tnew[i] > this.maxT[i]) this.maxT[i] = Tnew[i];
    }

    // Reporting
    const fired = hRef.bricksPerM * p.fireSpeed; // bricks per day on the main trench
    const massRate = fired * BRICK.mass / 86400;
    const trappedNow = charHeat + this.trapped / dt; this.trapped = 0;
    this.rates = {
      flue: flueHeat, moisture: moistureQ, reaction: reactionQ, surface, ground, bricks: bricksOut / dt,
      unburntGas: this.power * fGas, unburntSolid: trappedNow,
    };
    this.fuelW = this.power; this.steamW = steamHeat;
    const t = (k: string, v: number) => this.track(k, v, dt);
    const power = t('power', this.power), unb = t('unburnt', fGas);
    const ef = emissionFactors(unb, hRef.tortuosity);
    const local = this.massPerM() * p.fireSpeed / 86400; // kg/s through the fire at this position
    const mass = t('mass', local);
    const sec = power / mass / 1e6;
    const em = {} as Emissions;
    for (const k of Object.keys(ef) as (keyof Emissions)[]) em[k] = ef[k] * sec;
    const fv = this.inflow / density(p.targetT) / hRef.area;
    this.metrics = {
      sec, fuelKW: this.power / 1000, coalKgH: this.power / LHV * 3600,
      coalPerLakh: sec * 1e6 * BRICK.mass / LHV * 1e5 / 1000,
      bricksPerDay: massRate * 86400 / BRICK.mass,
      peakT: peak, flueT: Tflue, stackT: Tstack,
      airIn: this.inflow, airOut: mOut, excessAir: mOut / Math.max(1e-6, power * AIR_PER_J) - 1,
      draught: available, settingDrop: suction, flueDrop,
      heatToBricksKW: gasToBrick / 1000, preheatRecoveryKW: preRec / 1000, coolingRecoveryKW: coolRec / 1000,
      hMean: hSum / Math.max(1, hN), velocity: fv,
      reynolds: density(p.targetT) * fv * hRef.Dh / 4.9e-5,
      unburnt: unb, classI: classIShare(t('peak', peak), hRef.tortuosity),
      fanKW: fan * Qv / 0.6 / 1000,
      emissions: em,
      balance: {
        flue: t('flue', flueHeat) / mass / 1e6, moisture: t('moist', moistureQ) / mass / 1e6,
        reaction: t('react', reactionQ) / mass / 1e6, surface: t('surf', surface) / mass / 1e6,
        ground: t('ground', ground) / mass / 1e6, bricks: t('bricks', bricksOut / dt) / mass / 1e6,
        unburntGas: t('ug', this.power * fGas) / mass / 1e6, unburntSolid: t('us', trappedNow) / mass / 1e6,
      },
    };
  }
  private trapped = 0;

  massPerM(): number {
    const i = Math.floor(wrap(this.front - this.params.feedLength / 2, this.layout.L) / this.dx) % this.n;
    return this.hyd(i).bricksPerM * BRICK.mass;
  }

  /** Complete state, for moving back along the timeline. */
  snapshot(): SimState {
    return {
      time: this.time, front: this.front, inflow: this.inflow, power: this.power, integral: this.integral,
      trapped: this.trapped, avg: { ...this.avg }, metrics: structuredClone(this.metrics), rates: { ...this.rates },
      damper: this.damper, damperS: this.damperS, activeFlues: [...this.activeFlues],
      arrays: this.fields().map((a) => a.slice()), loaded: this.loaded.slice(),
    };
  }
  restore(s: SimState): void {
    Object.assign(this, {
      time: s.time, front: s.front, inflow: s.inflow, power: s.power, integral: s.integral, trapped: s.trapped,
      avg: { ...s.avg }, metrics: structuredClone(s.metrics), rates: { ...s.rates },
      damper: s.damper, damperS: s.damperS, activeFlues: [...s.activeFlues],
    });
    this.fields().forEach((a, i) => a.set(s.arrays[i]));
    this.loaded.set(s.loaded);
  }
  private fields(): Float64Array[] {
    return [this.brickT, this.gasT, this.maxT, this.wallT, this.suction, this.flow, this.heatFlux, this.char, this.steam];
  }

  /** Sensible heat in bricks and structure plus unburnt char, J, for conservation checks. */
  storedEnergy(): number {
    const Ta = this.params.ambientT;
    let e = 0;
    for (let i = 0; i < this.n; i++) {
      const wall = 0.25 * 1800 * 900 * (this.widths[i] + 2 * this.layout.H) * this.dx;
      e += wall * (this.wallT[i] - Ta) + this.char[i];
      if (this.loaded[i]) e += this.hyd(i).bricksPerM * BRICK.mass * this.dx * CP_BRICK * (this.brickT[i] - Ta);
    }
    return e;
  }

  /** Temperature profile relative to the fire front, for plotting. */
  profile(from: number, to: number): { d: number; brick: number; gas: number; loaded: boolean }[] {
    const out = [];
    const i0 = Math.ceil((this.front + from) / this.dx), i1 = Math.floor((this.front + to) / this.dx);
    for (let k = i0; k <= i1; k++) {
      const i = wrap(k, this.n);
      out.push({ d: (k + 0.5) * this.dx - this.front, brick: this.brickT[i], gas: this.gasT[i], loaded: this.loaded[i] === 1 });
    }
    return out;
  }
}
