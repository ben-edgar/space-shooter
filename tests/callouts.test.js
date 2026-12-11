// v4-M7 first-encounter enemy callouts (src/logic/callouts.js): the table
// must match DESIGN.md verbatim, the starter rule must be the original six,
// the met-list helpers must dedupe + survive hostile values, and the How To
// ENEMIES section must list starters plus met types only.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CALLOUT_MS, ELITE_CALLOUT_ID, ENEMY_CALLOUTS, ENEMY_BLURBS,
  STARTER_ENEMY_IDS, CALLOUT_ORDER, KNOWN_MET_IDS,
  sanitizeMetEnemies, isMet, markMet, calloutKeyFor, enemyLineFor,
  enemySectionLines,
  wrapEnemyLine, enemySectionPages, enemyPageAt,
} from '../src/logic/callouts.js';
import { ENEMY_TYPES, ENEMY_STATS } from '../src/logic/enemyTypes.js';

test('the callout table matches DESIGN.md "v4-M7" verbatim', () => {
  assert.equal(CALLOUT_MS, 2200);
  assert.equal(ELITE_CALLOUT_ID, 'elite');
  assert.equal(ENEMY_CALLOUTS.flinker,
    'FLINKER — IT FLIPS HUE. SHOOT ON THE MATCH');
  assert.equal(ENEMY_CALLOUTS.guardian,
    'GUARDIAN — SHIELDS ITS ALLY. KILL IT FIRST');
  assert.equal(ENEMY_CALLOUTS.miner, 'MINER — DROPS MINES. KEEP MOVING');
  assert.equal(ENEMY_CALLOUTS.elite,
    "ELITE — TOUGHER AND FASTER. IT'S WORTH IT");
  // v5-M7: the four harder types join the explained table (DESIGN v5-M7);
  // the v4-M7 lines above stay verbatim.
  assert.equal(ENEMY_CALLOUTS.binary,
    'BINARY — KILL BOTH FAST, OR ONE REBUILDS');
  assert.equal(ENEMY_CALLOUTS.bastion,
    'BASTION — FLIP HUE: SHELL FIRST, THEN CORE');
  assert.equal(ENEMY_CALLOUTS.lancer, 'LANCER — SEE THE LINE? GET OFF IT');
  assert.equal(ENEMY_CALLOUTS.weaver,
    'WEAVER — ITS CURTAIN LEAVES A GAP. USE IT');
  // Exactly the explained ids — no starters sneak a callout in.
  assert.deepEqual(Object.keys(ENEMY_CALLOUTS).sort(),
    ['bastion', 'binary', 'elite', 'flinker', 'guardian', 'lancer',
      'miner', 'weaver']);
});

test('starter rule: firstWave <= 5 is exactly the original six types', () => {
  assert.deepEqual(STARTER_ENEMY_IDS,
    ['diver', 'splitling', 'sniper', 'kamikaze', 'tank', 'splitter']);
  // The rule is derived, not hardcoded: every starter really does enter at
  // wave <= 5 and every NON-starter is a later type.
  for (const id of STARTER_ENEMY_IDS) {
    assert.ok(ENEMY_STATS[id].firstWave <= 5, `${id} enters early`);
  }
  for (const id of ENEMY_TYPES) {
    if (!STARTER_ENEMY_IDS.includes(id)) {
      assert.ok(ENEMY_STATS[id].firstWave > 5, `${id} enters late`);
    }
  }
});

test('every starter and callout id has a display line; blurbs cover no callout ids', () => {
  for (const id of [...STARTER_ENEMY_IDS, ...CALLOUT_ORDER]) {
    assert.ok(enemyLineFor(id), `${id} has a line`);
  }
  for (const id of Object.keys(ENEMY_BLURBS)) {
    assert.equal(ENEMY_CALLOUTS[id], undefined,
      `${id} has a blurb but must not have a callout`);
  }
  assert.equal(enemyLineFor('nonexistent'), null);
});

test('calloutKeyFor: types with lines only; elites always report "elite"', () => {
  assert.equal(calloutKeyFor('flinker'), 'flinker');
  assert.equal(calloutKeyFor('guardian'), 'guardian');
  assert.equal(calloutKeyFor('miner'), 'miner');
  // Starters and unknown types never call out.
  for (const id of STARTER_ENEMY_IDS) {
    assert.equal(calloutKeyFor(id), null, `${id} is a starter`);
  }
  assert.equal(calloutKeyFor('ghost-drone'), null);
  // An elite reports 'elite' whatever type it rides (the ring is the
  // thing to explain), including for callout types.
  assert.equal(calloutKeyFor('flinker', true), 'elite');
  assert.equal(calloutKeyFor('diver', true), 'elite');
  assert.equal(calloutKeyFor('diver', false), null);
  // Hostile elite flags are not the boolean true: no callout.
  assert.equal(calloutKeyFor('diver', 'yes'), null);
});

test('sanitizeMetEnemies: known ids only, deduped, hostile values → []', () => {
  assert.deepEqual(
    sanitizeMetEnemies(['flinker', 'bogus', 5, null, 'flinker', {}, 'elite']),
    ['flinker', 'elite'],
    'unknown ids and non-strings dropped, duplicates collapsed');
  // First occurrence wins the (stable) order.
  assert.deepEqual(sanitizeMetEnemies(['miner', 'flinker', 'miner']),
    ['miner', 'flinker']);
  for (const hostile of ['flinker', 42, null, undefined, {}, { 0: 'miner' },
    true, () => {}]) {
    assert.deepEqual(sanitizeMetEnemies(hostile), [],
      `${JSON.stringify(hostile) ?? String(hostile)} degrades to []`);
  }
  // The result is a fresh array every call.
  const a = sanitizeMetEnemies(['miner']);
  const b = sanitizeMetEnemies(['miner']);
  assert.notEqual(a, b);
  assert.deepEqual(a, b);
});

test('KNOWN_MET_IDS covers every enemy type plus the elite', () => {
  for (const id of ENEMY_TYPES) assert.ok(KNOWN_MET_IDS.includes(id));
  assert.ok(KNOWN_MET_IDS.includes('elite'));
  assert.equal(new Set(KNOWN_MET_IDS).size, KNOWN_MET_IDS.length);
});

test('isMet / markMet: pure, deduped, hostile-safe', () => {
  assert.equal(isMet([], 'flinker'), false);
  assert.equal(isMet(['flinker'], 'flinker'), true);
  assert.equal(isMet('flinker', 'flinker'), false, 'a string is not a list');
  assert.equal(isMet(null, 'elite'), false);

  const fresh = [];
  const once = markMet(fresh, 'flinker');
  assert.deepEqual(fresh, [], 'the input list is never mutated');
  assert.deepEqual(once, ['flinker']);
  const twice = markMet(once, 'flinker');
  assert.deepEqual(twice, ['flinker'], 'marking twice does not duplicate');
  // markMet sanitises the input too and drops unknown ids.
  assert.deepEqual(markMet(['bogus', 7], 'miner'), ['miner']);
  assert.deepEqual(markMet(['miner'], 'nope'), ['miner']);
});

test('enemySectionLines: starters always, met non-starters in order', () => {
  const starters = enemySectionLines([]);
  assert.equal(starters.length, STARTER_ENEMY_IDS.length);
  assert.ok(starters.every((l) => !l.startsWith('FLINKER')
    && !l.startsWith('GUARDIAN') && !l.startsWith('MINER')
    && !l.startsWith('BINARY') && !l.startsWith('BASTION')
    && !l.startsWith('LANCER') && !l.startsWith('WEAVER')
    && !l.startsWith('ELITE')), 'a fresh save lists starters only');

  const some = enemySectionLines(['elite', 'flinker']);
  // Starters first (in table order), then the met ones in CALLOUT_ORDER.
  assert.deepEqual(some.slice(0, STARTER_ENEMY_IDS.length), starters);
  assert.deepEqual(some.slice(STARTER_ENEMY_IDS.length),
    [ENEMY_CALLOUTS.flinker, ENEMY_CALLOUTS.elite]);

  // Full met list: every non-starter in CALLOUT_ORDER (v3-M5 trio, v5-M7
  // quartet, elite last).
  const all = enemySectionLines([
    'miner', 'elite', 'guardian', 'flinker',
    'binary', 'bastion', 'lancer', 'weaver',
  ]);
  assert.deepEqual(all.slice(STARTER_ENEMY_IDS.length),
    CALLOUT_ORDER.map((id) => ENEMY_CALLOUTS[id]));

  // Hostile / unknown met ids contribute nothing (sanitized away).
  assert.deepEqual(enemySectionLines(['bogus', 5, null]), starters);
  // Fresh copies every call.
  const a = enemySectionLines(['miner']);
  a.push('BOGUS');
  assert.deepEqual(enemySectionLines(['miner']).length,
    starters.length + 1);
});
// --- v5-M2e: the How To Play ENEMIES section wraps and paginates ------------------

test('wrapEnemyLine: short lines pass through, long ones wrap on word boundaries', () => {
  assert.deepEqual(wrapEnemyLine('TANK — ARMORED. TAKES EXTRA HITS', 32),
    ['TANK — ARMORED. TAKES EXTRA HITS']);
  assert.deepEqual(
    wrapEnemyLine('FLINKER — IT FLIPS HUE. SHOOT ON THE MATCH', 32),
    ['FLINKER — IT FLIPS HUE. SHOOT ON', 'THE MATCH']);
  assert.deepEqual(wrapEnemyLine('', 32), []);
  assert.deepEqual(wrapEnemyLine(null, 32), []);
});

test('enemySectionPages: starters + met lines wrap into pages of at most 8', () => {
  const fresh = enemySectionPages([]);
  assert.ok(fresh.length >= 1);
  assert.ok(fresh[0].length <= 8);
  assert.ok(fresh[0].some((l) => l.startsWith('DIVER')));
  // Every visual line respects the column budget.
  for (const page of enemySectionPages(KNOWN_MET_IDS)) {
    for (const line of page) {
      assert.ok(line.length <= 32, `line over budget: ${line}`);
    }
  }
});

test('enemyPageAt wraps hostile indexes into range', () => {
  const pages = [['a'], ['b'], ['c']];
  assert.deepEqual(enemyPageAt(pages, 0), ['a']);
  assert.deepEqual(enemyPageAt(pages, 3), ['a']);
  assert.deepEqual(enemyPageAt(pages, -1), ['c']);
  assert.deepEqual(enemyPageAt(pages, undefined), ['a']);
  assert.deepEqual(enemyPageAt([], 0), []);
});
