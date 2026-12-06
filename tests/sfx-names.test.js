// M5 review fix: every playSfx('name') literal in src/ must name a real entry
// in the SFX table. A typo'd call would be a silent no-op in game, so scan the
// sources in Node and assert membership (fs is fine here — tests only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SFX } from '../src/audio/Sfx.js';

const srcRoot = join(fileURLToPath(new URL('..', import.meta.url)), 'src');

function* jsFiles(dir) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) yield* jsFiles(p);
    else if (p.endsWith('.js')) yield p;
  }
}

test('every playSfx("...") literal in src/ names a real SFX entry', () => {
  const re = /playSfx\(\s*['"]([^'"]+)['"]\s*\)/g;
  let found = 0;
  for (const file of jsFiles(srcRoot)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(re)) {
      found++;
      assert.ok(
        Object.hasOwn(SFX, m[1]),
        `${file}: playSfx('${m[1]}') has no entry in the SFX table`,
      );
    }
  }
  // Guard against a silently broken scan (renamed dir, changed call style).
  assert.ok(found > 0, 'scan should find at least one playSfx call site');
});
