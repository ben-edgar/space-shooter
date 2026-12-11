#!/usr/bin/env node
// related-specs.mjs - pick the e2e specs related to what changed, so a
// milestone can run a targeted e2e pass instead of the whole (slow) suite.
// No dependencies. Prints spec paths on stdout (space-separated, ready for
// play.mjs) and the reason for each pick on stderr.
//
//   node scripts/related-specs.mjs                 # uncommitted + untracked changes
//   node scripts/related-specs.mjs --since <ref>   # everything since <ref> too
//                                                  # (e.g. the milestone's first commit^)
//   node scripts/related-specs.mjs src/a.js src/b.js   # exactly these files
//   node scripts/play.mjs $(node scripts/related-specs.mjs --since abc123) \
//     >shots/e2e-related.log 2>&1; tail -1 shots/e2e-related.log
//
// How it picks (a heuristic: add any other spec you think is related):
//   - every changed or new spec in tests/e2e/;
//   - specs that mention a changed source file's name (chain.js -> "chain"),
//     its scene key (src/scenes/Hangar.js -> "Hangar"), or one of its
//     exported names (a word that matches more than a third of all specs
//     is too common to mean anything and is skipped);
//   - the smoke set, always (SMOKE below).
// Broad files (main.js, save.js, layout, input, waves, ...) print
// "FULL SUITE RECOMMENDED" on stderr and exit code 10, because almost every
// spec depends on them.

import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, extname, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_DIR = join(ROOT, 'tests', 'e2e');
const SMOKE = ['smoke.json', 'menus.json', 'save.json', 'playthrough.json'];
// Files almost every spec depends on (page shell, sizing, saves, seeded
// randomness, wave tables and the seed-pinned upgrade pool). Game.js is not
// here: nearly every milestone touches it for wiring, and the smoke set plus
// the checkpoint full runs cover it.
const BROAD = [
  'index.html', 'src/main.js', 'src/logic/save.js',
  'src/logic/layout.js', 'src/logic/playfield.js', 'src/logic/viewport.js',
  'src/ui/viewportSizing.js', 'src/scenes/game/input.js',
  'src/logic/waves.js', 'src/logic/rng.js', 'src/logic/upgrades.js',
  'src/logic/enemyTypes.js', 'src/logic/formation.js',
];
// Words too common to mean anything when matched against spec text.
const STOP = new Set(['index', 'main', 'game', 'utils', 'util', 'data',
  'state', 'config', 'scene', 'scenes', 'logic', 'entities', 'audio', 'ui']);

if (process.argv.includes('--help')) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8')
    .split('\n').slice(1).filter((l, i, a) => a.slice(0, i + 1).every((x) => x.startsWith('//')))
    .map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(0);
}

function git(cmd) {
  try {
    return execSync(`git ${cmd}`, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

const args = process.argv.slice(2);
const sinceIdx = args.indexOf('--since');
const since = sinceIdx >= 0 ? args[sinceIdx + 1] : null;
const explicit = args.filter((a, i) => !a.startsWith('--') && !(sinceIdx >= 0 && i === sinceIdx + 1));
const changed = new Set();
const add = (out) => out.split('\n').map((s) => s.trim()).filter(Boolean)
  .forEach((f) => changed.add(f));
if (explicit.length) {
  explicit.forEach((f) => changed.add(f));
} else {
  add(git('diff --name-only HEAD'));
  add(git('ls-files --others --exclude-standard'));
  if (since) add(git(`diff --name-only ${since} HEAD`));
}

const specs = readdirSync(SPEC_DIR).filter((f) => f.endsWith('.json')).sort();
const specText = new Map(specs.map((f) => [f, readFileSync(join(SPEC_DIR, f), 'utf8')]));
const TOO_COMMON = Math.ceil(specs.length / 3);
const picked = new Map(); // spec -> reason
const pick = (spec, why) => { if (!picked.has(spec)) picked.set(spec, why); };

let broad = [];
for (const file of changed) {
  if (file.startsWith('tests/e2e/') && file.endsWith('.json')) {
    const spec = basename(file);
    if (specText.has(spec)) pick(spec, `changed spec ${file}`);
    continue;
  }
  if (BROAD.includes(file)) broad.push(file);
  if (!/^src\/.*\.js$/.test(file) || !existsSync(join(ROOT, file))) continue;

  const stem = basename(file, extname(file));
  const words = new Set();
  // File name, and its camelCase parts (viewportSizing -> viewport, sizing).
  if (!STOP.has(stem.toLowerCase())) words.add(stem.toLowerCase());
  for (const part of stem.split(/(?=[A-Z])/)) {
    if (part.length >= 5 && !STOP.has(part.toLowerCase())) words.add(part.toLowerCase());
  }
  // Exported names (functions, consts, classes) of 6+ characters.
  const src = readFileSync(join(ROOT, file), 'utf8');
  const exported = [...src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/g)]
    .map((m) => m[1]).filter((n) => n.length >= 6);
  // Scene files: the scene key as specs use it (scene=Hangar, getScene('Hangar')).
  const sceneKey = /^src\/scenes\/[^/]+\.js$/.test(file) ? stem : null;

  if (sceneKey && sceneKey !== 'Game') {
    for (const [spec, text] of specText) {
      if (text.includes(`scene=${sceneKey}`) || text.includes(`'${sceneKey}'`)) {
        pick(spec, `scene ${sceneKey} (${file})`);
      }
    }
  }
  const terms = [
    ...[...words].map((w) => ({ label: `"${w}"`, re: new RegExp(`\\b${w}`, 'i') })),
    ...exported.map((n) => ({ label: n, re: new RegExp(`\\b${n}\\b`) })),
  ];
  for (const { label, re } of terms) {
    const hits = specs.filter((spec) => re.test(specText.get(spec)));
    if (hits.length > TOO_COMMON) {
      console.error(`  (skipped ${label} from ${file}: in ${hits.length} specs, too common)`);
      continue;
    }
    for (const spec of hits) pick(spec, `${label} (${file})`);
  }
}
for (const s of SMOKE) if (specText.has(s)) pick(s, 'smoke set');

for (const [spec, why] of picked) console.error(`  ${spec.padEnd(26)} <- ${why}`);
console.error(`${picked.size} of ${specs.length} specs from ${changed.size} changed file(s)`
  + (since ? ` (since ${since})` : ''));
console.log([...picked.keys()].map((s) => `tests/e2e/${s}`).join(' '));
if (broad.length) {
  console.error(`FULL SUITE RECOMMENDED: broad file(s) changed: ${broad.join(', ')}`);
  process.exit(10);
}
