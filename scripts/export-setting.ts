/**
 * Write the brick positions of a few chambers as JSON for Blender.
 *   npm run export:setting -- ndzz 3 chamber.json
 */
import { writeFileSync } from 'node:fs';
import { KILNS, type KilnId } from '../src/sim/kilns';
import { CHAMBER, FT } from '../src/sim/layout';
import { BRICK, placeBricks } from '../src/sim/setting';

const [id = 'ndzz', count = '2', out = 'chamber.json'] = process.argv.slice(2);
const kiln = KILNS[id as KilnId];
if (!kiln) throw new Error(`Unknown kiln "${id}". Use one of: ${Object.keys(KILNS).join(', ')}`);
const width = 33 * FT;
const bricks = Array.from({ length: Number(count) }, (_, c) =>
  placeBricks(kiln.defaults.setting, width, c).map((b) => [+(c * CHAMBER + b.s).toFixed(4), +b.u.toFixed(4), +b.y.toFixed(4), +b.w.toFixed(4)])).flat();
writeFileSync(out, JSON.stringify({ kiln: id, width, length: CHAMBER * Number(count), brick: BRICK, bricks }));
console.log(`${bricks.length} bricks written to ${out}`);
