/** Shared clock for one or two kilns, with history for plots and rewinding. */
import type { KilnSim, SimState } from './solver';

export const DAY = 86400;
export const WINDOW_DAYS = 30;
const SAMPLE = 2 * 3600;
const KEYFRAME = 12 * 3600;

export interface Sample {
  t: number; coal: number; heat: number; drop: number; air: number; peak: number; flue: number;
  pm: number; pm25: number; bc: number; co: number; co2: number;
}

function sample(sim: KilnSim): Sample {
  const m = sim.metrics, bricks = m.bricksPerDay * 3 / 24; // kg fired per hour
  const e = m.emissions, k = bricks / 1000; // g/kg × kg/h → kg/h
  return {
    t: sim.time, coal: m.coalKgH, heat: m.heatToBricksKW, drop: m.settingDrop, air: m.airOut, peak: m.peakT, flue: m.flueT,
    pm: e.pm * k, pm25: e.pm25 * k, bc: e.bc * k, co: e.co * k, co2: e.co2 * k,
  };
}

interface Track { sim: KilnSim; samples: Sample[]; keys: SimState[] }

export class Timeline {
  time = 0;
  playing = true;
  /** Simulated hours per second of real time. */
  speed = 2;
  private tracks: Track[] = [];

  setSims(sims: KilnSim[]): void {
    this.tracks = sims.map((sim) => this.tracks.find((t) => t.sim === sim) ?? { sim, samples: [sample(sim)], keys: [sim.snapshot()] });
    for (const t of this.tracks) this.advanceTrack(t, this.time);
  }

  /** Later states are no longer valid after a parameter change. */
  invalidate(sim: KilnSim): void {
    const t = this.tracks.find((x) => x.sim === sim);
    if (!t) return;
    t.keys = t.keys.filter((k) => k.time < sim.time);
    t.keys.push(sim.snapshot());
    t.samples = t.samples.filter((s) => s.t <= sim.time);
  }

  history(sim: KilnSim): Sample[] {
    return (this.tracks.find((t) => t.sim === sim)?.samples ?? []).filter((s) => s.t <= this.time + 1);
  }

  tick(dt: number): void {
    if (!this.playing) return;
    this.time += Math.min(dt, 0.1) * this.speed * 3600;
    for (const t of this.tracks) this.advanceTrack(t, this.time);
  }

  private advanceTrack(t: Track, target: number): void {
    const { sim } = t;
    while (sim.time < target - 1e-3) {
      // Steps end on a fixed 10-minute grid, so replays follow the same path.
      const next = Math.min(target, (Math.floor(sim.time / 600 + 1e-6) + 1) * 600);
      sim.step(next - sim.time);
      const last = t.samples[t.samples.length - 1];
      if (!last || sim.time >= last.t + SAMPLE - 1) {
        t.samples.push(sample(sim));
        if (t.samples.length > 480) t.samples.shift();
      }
      const key = t.keys[t.keys.length - 1];
      if (!key || sim.time >= key.time + KEYFRAME) {
        t.keys.push(sim.snapshot());
        if (t.keys.length > 2 * WINDOW_DAYS + 4) t.keys.shift();
      }
    }
  }

  seek(target: number): void {
    const time = Math.max(0, target);
    for (const t of this.tracks) {
      if (time < t.sim.time) {
        const k = [...t.keys].reverse().find((s) => s.time <= time) ?? t.keys[0];
        t.sim.restore(k);
      }
      this.advanceTrack(t, time);
    }
    this.time = Math.max(...this.tracks.map((t) => t.sim.time));
  }

  /** Start of the 30-day span shown by the slider. */
  get windowStart(): number { return Math.floor(this.time / (WINDOW_DAYS * DAY)) * WINDOW_DAYS * DAY; }
}
