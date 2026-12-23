import { expect, it } from 'vitest';
import { PROVENANCE } from '../src/data/provenance';
import { PARTS, STAGES } from '../src/data/parts';
import { SOURCES } from '../src/data/sources';

it('every measured or design value names a source', () => {
  for (const p of PROVENANCE) if (p.evidence === 'measured' || p.evidence === 'design') expect(p.source, p.name).toBeTruthy();
});
it('source keys and stage references resolve', () => {
  for (const p of PROVENANCE) if (p.source) expect(SOURCES[p.source]).toBeTruthy();
  for (const p of Object.values(PARTS)) for (const s of p.sources ?? []) expect(SOURCES[s]).toBeTruthy();
  for (const s of STAGES) expect(PARTS[s.part]).toBeTruthy();
});
it('names are unique', () => { expect(new Set(PROVENANCE.map((p) => p.name)).size).toBe(PROVENANCE.length); });
