/** Descriptions of the adjustable parameters. */
import { IN, FT } from '../sim/layout';
import { lineGap } from '../sim/setting';
import type { KilnParams, KilnType } from '../sim/kilns';
import { fmt } from './dom';

export interface RangeControl {
  type: 'range'; label: string; min: number; max: number; step: number; note?: string;
  get: (p: KilnParams) => number; set: (p: KilnParams, v: number) => void; show: (v: number, p: KilnParams) => string;
  enabled?: (p: KilnParams, k: KilnType) => boolean; visible?: (p: KilnParams, k: KilnType) => boolean;
}
export interface ChoiceControl {
  type: 'choice'; label: string; options: [string, string][]; note?: string;
  get: (p: KilnParams) => string; set: (p: KilnParams, v: string) => void;
  visible?: (p: KilnParams, k: KilnType) => boolean;
}
export type Control = RangeControl | ChoiceControl;

/** Zone lengths follow the arrangement, as they do when a kiln is converted. */
export function setArrangement(p: KilnParams, v: string): void {
  const was = p.setting.arrangement === 'straight', now = v === 'straight';
  p.setting.arrangement = v as KilnParams['setting']['arrangement'];
  if (was && !now) { p.setting.columnGap = 6 * IN; p.coolLength = 100 * FT; p.preheatLength = 60 * FT; }
  if (!was && now) { p.setting.columnGap = 7.7 * IN; p.coolLength = 80; p.preheatLength = 40; }
}

const inch = (v: number) => `${fmt(v / IN, 1)} in`;
export const ARRANGEMENTS: [string, string][] = [['straight', 'Straight'], ['zigzag1', 'Single'], ['zigzag2', 'Double'], ['zigzag3', 'Triple']];

export const CONTROLS: { title: string; items: Control[] }[] = [
  { title: 'Brick setting', items: [
    { type: 'choice', label: 'Air path: straight or zigzag', options: ARRANGEMENTS, get: (p) => p.setting.arrangement, set: setArrangement, note: 'Changing between straight and zigzag also sets the usual zone lengths for that practice.' },
    { type: 'range', label: 'Brick lines per 6 ft chamber', min: 4, max: 7, step: 1, get: (p) => p.setting.lines, set: (p, v) => { p.setting.lines = v; }, show: (v) => `${v}, gap ${inch(lineGap(v))}`, visible: (p) => p.setting.arrangement !== 'straight', note: 'Five is usual for natural draught and six for induced draught.' },
    { type: 'range', label: 'Gap between columns', min: 4, max: 10, step: 0.1, get: (p) => p.setting.columnGap / IN, set: (p, v) => { p.setting.columnGap = v * IN; }, show: (v) => `${fmt(v, 1)} in`, note: 'A wider gap lowers flow resistance and places fewer bricks in the kiln.' },
  ] },
  { title: 'Fuel', items: [
    { type: 'choice', label: 'Feeding', options: [['auto', 'Hold temperature'], ['manual', 'Fixed rate']], get: (p) => p.feedMode, set: (p, v) => { p.feedMode = v as 'auto' | 'manual'; }, note: 'Holding temperature imitates firemen who adjust feeding to reach the maturing temperature.' },
    { type: 'range', label: 'Coal feed', min: 100, max: 600, step: 5, get: (p) => p.feedRate, set: (p, v) => { p.feedRate = v; }, show: (v) => `${fmt(v)} kg/h`, visible: (p) => p.feedMode === 'manual' },
    { type: 'range', label: 'Peak brick temperature', min: 900, max: 1080, step: 10, get: (p) => p.targetT, set: (p, v) => { p.targetT = v; }, show: (v) => `${fmt(v)} °C`, visible: (p) => p.feedMode === 'auto' },
    { type: 'range', label: 'Share of time spent feeding', min: 0.2, max: 1, step: 0.05, get: (p) => p.feedDuty, set: (p, v) => { p.feedDuty = v; }, show: (v) => `${fmt(v * 100)}%`, note: 'Intermittent feeding releases more unburnt gas.' },
    { type: 'range', label: 'Length of feeding zone', min: 1.8288, max: 12.8016, step: 1.8288, get: (p) => p.feedLength, set: (p, v) => { p.feedLength = v; }, show: (v) => `${fmt(v / FT)} ft` },
    { type: 'choice', label: 'Coal', options: [['lump', 'Lump'], ['powder', 'Powdered']], get: (p) => (p.powdered ? 'powder' : 'lump'), set: (p, v) => { p.powdered = v === 'powder'; } },
  ] },
  { title: 'Draught', items: [
    { type: 'range', label: 'Chimney height', min: 10, max: 50, step: 0.5, get: (p) => p.chimneyHeight, set: (p, v) => { p.chimneyHeight = v; }, show: (v) => `${fmt(v, 1)} m` },
    { type: 'range', label: 'Fan speed', min: 0, max: 1.4, step: 0.05, get: (p) => p.fanSpeed, set: (p, v) => { p.fanSpeed = v; }, show: (v) => (v === 0 ? 'Off' : `${fmt(v * 495)} rpm`), note: 'A fan can also be added to a natural-draught kiln.' },
    { type: 'choice', label: 'Flue damper', options: [['auto', 'Regulated'], ['manual', 'Fixed']], get: (p) => p.draughtMode, set: (p, v) => { p.draughtMode = v as 'auto' | 'manual'; }, note: 'Regulated: the damper is trimmed to hold the excess air below, if the draught allows.' },
    { type: 'range', label: 'Excess air at the flue', min: 0.8, max: 6, step: 0.1, get: (p) => p.targetExcess, set: (p, v) => { p.targetExcess = v; }, show: (v) => `${fmt(v * 100)}%`, visible: (p) => p.draughtMode === 'auto' },
    { type: 'range', label: 'Damper opening', min: 0.05, max: 1, step: 0.01, get: (p) => p.damper, set: (p, v) => { p.damper = v; }, show: (v) => `${fmt(v * 100)}%`, visible: (p) => p.draughtMode === 'manual' },
  ] },
  { title: 'Heat losses', items: [
    { type: 'range', label: 'Ash cover', min: 2, max: 14, step: 0.5, get: (p) => p.ashDepth / IN, set: (p, v) => { p.ashDepth = v * IN; }, show: (v) => `${fmt(v, 1)} in`, note: 'Efficient practice: 10 in.' },
    { type: 'range', label: 'Cold-air leakage', min: 0, max: 5, step: 0.1, get: (p) => p.leakage, set: (p, v) => { p.leakage = v; }, show: (v) => `${fmt(v, 1)} × baseline` },
    { type: 'range', label: 'Moisture of loaded bricks', min: 0.04, max: 0.2, step: 0.005, get: (p) => p.moisture, set: (p, v) => { p.moisture = v; }, show: (v) => `${fmt(v * 100, 1)}%` },
  ] },
  { title: 'Progress of the fire', items: [
    { type: 'range', label: 'Fire travel', min: 4, max: 11, step: 0.1, get: (p) => p.fireSpeed, set: (p, v) => { p.fireSpeed = v; }, show: (v) => `${fmt(v, 1)} m/day`, note: 'Reported range for the FCBTK: 6 to 10 m/day.' },
  ] },
];
