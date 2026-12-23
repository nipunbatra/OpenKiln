/**
 * Writes the kiln circuits of the shared OpenKiln core as JSON for the Blender world.
 *   npx tsx satellite/world/core.ts kilns.json
 */
import { writeFileSync } from 'node:fs';
import { KILNS, type KilnId } from '../../src/sim/kilns';
import { BRICK, COURSES, STACK_HEIGHT, placeBricks } from '../../src/sim/setting';
import { CHAMBER } from '../../src/sim/layout';

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const circuits = Object.fromEntries((Object.keys(KILNS) as KilnId[]).map((id) => {
  const type = KILNS[id], L = type.layout(), n = Math.round(L.L / 0.25);
  const ring = (r: number) => Array.from({ length: n }, (_, i) => { const [x, z] = L.point(i / n * L.L, r); return [r4(x), r4(-z)]; });
  return [id, {
    length: L.L, width: L.W, height: L.H, leg: L.leg, island: L.islandWidth, halfX: L.halfX, halfY: L.halfZ,
    chimney: type.defaults.chimneyHeight, round: id === 'fcbtk', inner: ring(0), outer: ring(1), flues: L.flues.map(r4),
    // Brick positions of two neighbouring chambers: along, across, height, thickness
    chambers: [0, 1].map((c) => placeBricks(type.defaults.setting, L.W, c).map((b) => [b.s, b.u, b.y, b.w].map(r4))),
  }];
}));
writeFileSync(process.argv[2] ?? 'kilns.json', JSON.stringify({ brick: { ...BRICK, courses: COURSES, stack: STACK_HEIGHT, chamber: CHAMBER }, circuits }));
