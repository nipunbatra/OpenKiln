/** Agreement of the simulator with published ranges, and its energy balance, as JSON. */
import { TARGETS } from '../../src/data/provenance';
import { evaluate } from '../../src/sim/evaluate';
import { KILNS, type KilnId } from '../../src/sim/kilns';

const checks: { name: string; value: number; range: readonly number[]; ok: boolean }[] = [];
let sec = 0;
for (const id of Object.keys(KILNS) as KilnId[]) {
  const e = evaluate(id, KILNS[id].defaults), t = TARGETS[id];
  const add = (name: string, value: number, range: readonly number[]) => checks.push({ name: `${KILNS[id].short}, ${name}`, value: +value.toPrecision(3), range, ok: value >= range[0] && value <= range[1] });
  add('energy use', e.sec, t.sec); add('flue gas temperature', e.flueT, t.flueT); add('Class I share', e.classI, t.classI);
  sec = Math.max(sec, Math.abs(e.sec / t.secMean - 1));
}
console.log(JSON.stringify({ met: checks.filter((c) => c.ok).length, of: checks.length, energyError: +(sec * 100).toFixed(1), checks }));
