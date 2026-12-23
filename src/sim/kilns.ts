import { FT, IN, ovalLayout, rectLayout, type Layout } from './layout';
import type { Setting } from './setting';

export type KilnId = 'fcbtk' | 'ndzz' | 'idzz';

export interface KilnParams {
  setting: Setting;
  /** Fire travel, m/day. */
  fireSpeed: number;
  /** Fuel control. In automatic mode the feed holds `targetT`. */
  feedMode: 'auto' | 'manual';
  /** Manual coal feed, kg/h. */
  feedRate: number;
  /** Target peak brick temperature, °C. */
  targetT: number;
  /** Fraction of time during which fuel is being fed. */
  feedDuty: number;
  /** Powdered (true) or lump coal. */
  powdered: boolean;
  /** Length of the fuel-feeding zone, m. */
  feedLength: number;
  /** Cooling and preheating lengths, m. */
  coolLength: number;
  preheatLength: number;
  chimneyHeight: number;
  /** Fan speed relative to 495 rpm; 0 when there is no fan. */
  fanSpeed: number;
  /**
   * Draught control. In automatic mode the damper is trimmed to hold `targetExcess`;
   * if the chimney or fan cannot supply that air, the damper is fully open.
   */
  draughtMode: 'auto' | 'manual';
  /** Target excess air at the flue, as a fraction (2 means 200%). */
  targetExcess: number;
  /** Damper opening in manual mode, 0 to 1. */
  damper: number;
  /** Side flues open at the same time. */
  openFlues: number;
  /** Ash cover, m. */
  ashDepth: number;
  /** Relative leakage of cold air through the cover and gates. */
  leakage: number;
  /** Water in loaded bricks, kg per kg fired. */
  moisture: number;
  ambientT: number;
}

export interface KilnType {
  id: KilnId;
  name: string;
  short: string;
  summary: string;
  hasFan: boolean;
  layout: () => Layout;
  defaults: KilnParams;
}

const common = {
  fireSpeed: 7.32, feedMode: 'auto' as const, feedRate: 280, targetT: 1010,
  draughtMode: 'auto' as const, targetExcess: 2.0, damper: 1, ashDepth: 8 * IN, leakage: 1, moisture: 0.10, ambientT: 28,
};

export const KILNS: Record<KilnId, KilnType> = {
  fcbtk: {
    id: 'fcbtk', name: 'Fixed Chimney Bull’s Trench Kiln', short: 'FCBTK', hasFan: false,
    summary: 'Air passes straight between columns of bricks. Lump coal is fed intermittently over a short zone.',
    layout: () => ovalLayout(),
    defaults: {
      ...common, setting: { arrangement: 'straight', lines: 5, columnGap: 7.7 * IN },
      feedDuty: 25 / 60, powdered: false, feedLength: 6 * FT, coolLength: 80, preheatLength: 40,
      chimneyHeight: 30, fanSpeed: 0, openFlues: 2,
    },
  },
  ndzz: {
    id: 'ndzz', name: 'Natural-draught zigzag kiln', short: 'Natural zigzag', hasFan: false,
    summary: 'Chamber setting turns the air from side to side. Powdered coal is fed almost continuously in six chambers.',
    layout: () => rectLayout(192 * FT, 26.5 * FT),
    defaults: {
      ...common, setting: { arrangement: 'zigzag3', lines: 5, columnGap: 6 * IN },
      feedDuty: 0.9, powdered: true, feedLength: 36 * FT, coolLength: 100 * FT, preheatLength: 60 * FT,
      chimneyHeight: 145 * FT, fanSpeed: 0, openFlues: 2,
    },
  },
  idzz: {
    id: 'idzz', name: 'Induced-draught zigzag kiln', short: 'Induced zigzag', hasFan: true,
    summary: 'A denser single zigzag setting. A fan supplies the higher draught that it needs.',
    layout: () => rectLayout(156 * FT, 18 * FT),
    defaults: {
      ...common, setting: { arrangement: 'zigzag1', lines: 6, columnGap: 5.6 * IN },
      feedDuty: 0.6, powdered: true, feedLength: 36 * FT, coolLength: 100 * FT, preheatLength: 60 * FT,
      chimneyHeight: 90 * FT, fanSpeed: 1, openFlues: 2, targetExcess: 4.5,
    },
  },
};

export const cloneParams = (p: KilnParams): KilnParams => ({ ...p, setting: { ...p.setting } });
