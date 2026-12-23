/** Write docs/PARAMETERS.md from src/data. Run after editing provenance.ts. */
import { writeFileSync } from 'node:fs';
import { PROVENANCE } from '../src/data/provenance';
import { SOURCES } from '../src/data/sources';

const cell = (s: string) => s.replace(/\|/g, '\\|');
const groups = [...new Set(PROVENANCE.map((p) => p.group))];
const lines = [
  '# Parameters and their origin', '',
  'This file is generated from `src/data/provenance.ts` by `npm run docs:parameters`.', '',
  '| Label | Meaning |', '|---|---|',
  '| measured | Reported from field monitoring of operating kilns |',
  '| design | Recommended or typical value in a manual or guidance document |',
  '| derived | Arithmetic on measured or design values |',
  '| calibrated | Tuned here so that baseline kilns reproduce published values |',
  '| assumed | Engineering estimate or illustrative choice without a kiln-specific source |', '',
  ...groups.flatMap((g) => [`## ${g}`, '', '| Parameter | Value | Label | Source | Note |', '|---|---|---|---|---|',
    ...PROVENANCE.filter((p) => p.group === g).map((p) => `| ${cell(p.name)} | ${cell(p.value)} | ${p.evidence} | ${p.source ? `${SOURCES[p.source].short}${p.where ? `, ${p.where}` : ''}` : ''} | ${cell(p.note ?? '')} |`), '']),
  '## References', '', ...Object.values(SOURCES).map((s) => `- **${s.short}.** ${s.full} <${s.url}>`), '',
];
writeFileSync('docs/PARAMETERS.md', lines.join('\n'));
console.log(`${PROVENANCE.length} parameters written`);
