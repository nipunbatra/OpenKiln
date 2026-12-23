import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import quality from '../src/data/quality.json';

const root = resolve(import.meta.dirname, '..'), { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const entry = quality.versions.find((v) => v.version === version);

/** Same as fingerprint() in scripts/quality/measure.py. */
function fingerprint(): string {
  const h = createHash('sha256');
  for (const d of ['src/assets', 'src/scene', 'src/sim']) {
    const files = readdirSync(join(root, d), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(root.length + 1)).sort();
    for (const f of files) { h.update(f); h.update(readFileSync(join(root, f))); }
  }
  return h.digest('hex').slice(0, 16);
}

it('the current version heads the changelog', () => {
  expect(readFileSync(join(root, 'CHANGELOG.md'), 'utf8').match(/^## (\S+) \(\d{4}-\d{2}-\d{2}\)/m)?.[1]).toBe(version);
});
it('the current version has been measured', () => {
  expect(entry, `run: npm run quality`).toBeDefined();
  for (const [view] of quality.views) expect(existsSync(join(root, `public/quality/${version}/${view}.webp`))).toBe(true);
});
it('scene and simulator have not changed since they were measured', () => {
  expect((entry as { source?: string } | undefined)?.source, 'raise the version in package.json, add a changelog entry, then run: npm run quality').toBe(fingerprint());
});
