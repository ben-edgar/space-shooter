// v5-M14 CODEX tests: the entry table, the save-field sanitization
// (defaults, hostile values, clamps), the pure recording helpers (boss
// victory / modifier met / kill fold / best-time formatting) and the save.js
// integration (defaults ride the current format, foldRun banks the kills,
// an older save loads with nothing lost).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  defaultSave, loadSave, saveGame, foldRun, SAVE_KEY, SAVE_VERSION,
} from '../src/logic/save.js';
import {
  codexEntries, codexView, formatKillTime, isEnemyMet,
  sanitizeMetBosses, sanitizeMetModifiers, sanitizeKills,
  sanitizeBossBestTimes, recordBossVictory, withModifierMet,
  foldCodexKills, markBossMet, markModifierMet,
  KNOWN_KILL_IDS, CODEX_PAGE_SIZE, BOSS_TIME_CAP_S,
} from '../src/logic/codex.js';
import { ENEMY_TYPES } from '../src/logic/enemyTypes.js';
import { BOSS_ROTATION, BOSS_DEFS } from '../src/logic/bosses.js';
import { MODIFIER_IDS } from '../src/logic/modifiers.js';
import { STARTER_ENEMY_IDS } from '../src/logic/callouts.js';

/** Minimal in-memory storage double (the save.test.js pattern). */
function mockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
  };
}

// --- the entry table ----------------------------------------------------------

test('codexEntries: every enemy (+elite), all eight bosses, all four modifiers, each with a name and a one-line', () => {
  const entries = codexEntries();
  // 13 types + the elite flag + 8 bosses + 4 modifiers = 26.
  assert.equal(entries.length, ENEMY_TYPES.length + 1 + BOSS_ROTATION.length
    + MODIFIER_IDS.length);
  assert.equal(entries.length, 26);
  // Order: the roster, then the elite, then the boss rotation, then the mods.
  assert.deepEqual(entries.slice(0, ENEMY_TYPES.length).map((e) => e.id),
    ENEMY_TYPES);
  assert.equal(entries[ENEMY_TYPES.length].id, 'elite');
  assert.deepEqual(
    entries.slice(ENEMY_TYPES.length + 1, ENEMY_TYPES.length + 9)
      .map((e) => e.id),
    BOSS_ROTATION);
  assert.deepEqual(entries.slice(-MODIFIER_IDS.length).map((e) => e.id),
    MODIFIER_IDS);
  for (const e of entries) {
    assert.ok(typeof e.name === 'string' && e.name.length > 0, `${e.id} name`);
    assert.ok(typeof e.line === 'string' && e.line.length > 0,
      `${e.id} has its one line on how to beat it`);
    assert.ok(['enemy', 'boss', 'modifier'].includes(e.kind));
  }
  // Boss lines ARE the WARNING-card hints (one source of truth).
  const boss = entries.find((e) => e.id === 'twinGate');
  assert.equal(boss.name, BOSS_DEFS.twinGate.name);
});

test('CODEX_PAGE_SIZE pages the 26 entries into 5 pages', () => {
  assert.equal(CODEX_PAGE_SIZE, 6);
  assert.equal(Math.ceil(codexEntries().length / CODEX_PAGE_SIZE), 5);
});

// --- save defaults: the codex fields ride the CURRENT format -------------------

test('defaultSave + a fresh load: the codex fields default empty, SAVE_VERSION unchanged', () => {
  const fresh = defaultSave();
  assert.deepEqual(fresh.metBosses, []);
  assert.deepEqual(fresh.metModifiers, []);
  assert.deepEqual(fresh.kills, sanitizeKills({}));
  assert.deepEqual(fresh.bossBestTimes, {});
  assert.equal(SAVE_VERSION, 3); // no bump — the fields ride v3 with defaults
  assert.equal(SAVE_KEY, 'huebreaker.save.v2');
  const loaded = loadSave(mockStorage());
  assert.deepEqual(loaded.metBosses, []);
  assert.deepEqual(loaded.metModifiers, []);
  assert.deepEqual(loaded.kills, defaultSave().kills); // zeroed per id
  assert.deepEqual(loaded.bossBestTimes, {});
});

test('a pre-M14 save (no codex fields) loads with the defaults, nothing lost', () => {
  // The v3 shape as written before the codex existed (this is the v4 live
  // shape modulo version): shards/metEnemies/stats survive, codex defaults.
  const storage = mockStorage({
    [SAVE_KEY]: JSON.stringify({
      version: 3, shards: 120, highScore: 900, metEnemies: ['flinker'],
      bestChain: 9,
    }),
  });
  const save = loadSave(storage);
  assert.equal(save.shards, 120);
  assert.equal(save.highScore, 900);
  assert.equal(save.bestChain, 9);
  assert.deepEqual(save.metEnemies, ['flinker']);
  assert.deepEqual(save.metBosses, []);
  assert.deepEqual(save.metModifiers, []);
  assert.deepEqual(save.bossBestTimes, {});
  assert.equal(save.kills.diver, 0); // sanitized to a full zeroed map
});

// --- sanitizers -------------------------------------------------------------------

test('sanitizeMetBosses / sanitizeMetModifiers: known ids only, deduped, hostile degrades', () => {
  assert.deepEqual(
    sanitizeMetBosses(['twinGate', 'bogus', 5, null, 'twinGate', {}]),
    ['twinGate']);
  assert.deepEqual(sanitizeMetBosses(['warden', 'coil']), ['warden', 'coil']);
  for (const hostile of ['twinGate', 7, {}, null, undefined]) {
    assert.deepEqual(sanitizeMetBosses(hostile), [],
      `${String(hostile)} degrades to []`);
  }
  assert.deepEqual(
    sanitizeMetModifiers(['swiftWinds', 'nope', 'swiftWinds']),
    ['swiftWinds']);
  assert.deepEqual(sanitizeMetModifiers('mirrorHue'), []);
});

test('sanitizeKills: one clamped non-negative integer per known id, unknown keys dropped', () => {
  const kills = sanitizeKills({
    diver: 7.9, tank: -3, weaver: 1e30, elite: 'x', bogus: 5,
  });
  assert.equal(kills.diver, 7); // fractional floors
  assert.equal(kills.tank, 0); // negative clamps
  assert.equal(kills.weaver, Number.MAX_SAFE_INTEGER); // huge clamps
  assert.equal(kills.elite, 0); // hostile value degrades
  assert.equal('bogus' in kills, false);
  for (const id of KNOWN_KILL_IDS) {
    assert.equal(typeof kills[id], 'number', `${id} present`);
  }
  assert.equal(KNOWN_KILL_IDS.length, ENEMY_TYPES.length + 1);
  for (const hostile of ['x', 3, [], null]) {
    const out = sanitizeKills(hostile);
    for (const id of KNOWN_KILL_IDS) assert.equal(out[id], 0);
  }
});

test('sanitizeBossBestTimes: finite seconds in range ride, hostile values and unknown ids drop', () => {
  assert.deepEqual(
    sanitizeBossBestTimes({
      twinGate: 42.5, warden: 0, coil: -1, mirror: Number.NaN,
      hiveQueen: Infinity, conductor: '12', bogus: 3, eclipse: BOSS_TIME_CAP_S + 1,
    }),
    { twinGate: 42.5, warden: 0 });
  // Absent ids stay absent ("never beaten"), hostile maps degrade empty.
  assert.deepEqual(sanitizeBossBestTimes('nope'), {});
  assert.deepEqual(sanitizeBossBestTimes(null), {});
  assert.deepEqual(sanitizeBossBestTimes({ loom: 30 }), { loom: 30 });
});

// --- the pure recording helpers ---------------------------------------------------

test('recordBossVictory: first win records, slower rematches never lower the best, unknown ids no-op', () => {
  let save = defaultSave();
  save = recordBossVictory(save, 'twinGate', 90);
  assert.deepEqual(save.metBosses, ['twinGate']);
  assert.equal(save.bossBestTimes.twinGate, 90);
  // A slower second win keeps the best.
  const slower = recordBossVictory(save, 'twinGate', 140);
  assert.equal(slower.bossBestTimes.twinGate, 90);
  // A faster one raises it — and adds the second boss.
  const faster = recordBossVictory(slower, 'twinGate', 61.25);
  assert.equal(faster.bossBestTimes.twinGate, 61.25);
  const both = recordBossVictory(faster, 'warden', 75);
  assert.deepEqual(both.metBosses, ['twinGate', 'warden']);
  // The input save was never mutated.
  assert.deepEqual(save.metBosses, ['twinGate']);
  assert.equal(save.bossBestTimes.twinGate, 90);
  // Unknown boss ids and hostile times: the met list still sanitizes, the
  // time is refused.
  const junk = recordBossVictory(save, 'notABoss', 10);
  assert.deepEqual(junk.metBosses, ['twinGate']);
  const noTime = recordBossVictory(save, 'coil', null);
  assert.deepEqual(noTime.metBosses, ['twinGate', 'coil']);
  assert.equal(noTime.bossBestTimes.coil, undefined);
  const badTime = recordBossVictory(save, 'coil', -5);
  assert.equal(badTime.bossBestTimes.coil, undefined);
});

test('markBossMet / markModifierMet / withModifierMet: dedupe, unknown ids drop', () => {
  assert.deepEqual(markBossMet(['twinGate'], 'twinGate'), ['twinGate']);
  assert.deepEqual(markModifierMet(['swiftWinds'], 'swiftWinds'),
    ['swiftWinds']);
  assert.deepEqual(markModifierMet([], 'ironRain'), ['ironRain']);
  assert.deepEqual(markModifierMet([], 'nope'), []);
  const save = withModifierMet(defaultSave(), 'shardRush');
  assert.deepEqual(save.metModifiers, ['shardRush']);
  assert.deepEqual(defaultSave().metModifiers, []); // the input is untouched
});

test('foldCodexKills: run tallies add per type, the elite counter lands on kills.elite, unknown ids drop', () => {
  const kills = foldCodexKills(
    { diver: 10, bogus: 99 },
    { diver: 5, tank: 2, weaver: 1 },
    3,
  );
  assert.equal(kills.diver, 15);
  assert.equal(kills.tank, 2);
  assert.equal(kills.weaver, 1);
  assert.equal(kills.elite, 3);
  assert.equal('bogus' in kills, false);
  // Hostile inputs count as zero and never throw.
  const safe = foldCodexKills(null, undefined, 'x');
  for (const id of KNOWN_KILL_IDS) assert.equal(safe[id], 0);
});

test('formatKillTime: "42s" under a minute, "m:ss" from there, "—" for nothing', () => {
  assert.equal(formatKillTime(null), '—');
  assert.equal(formatKillTime(undefined), '—');
  assert.equal(formatKillTime('x'), '—');
  assert.equal(formatKillTime(-1), '—');
  assert.equal(formatKillTime(BOSS_TIME_CAP_S + 1), '—');
  assert.equal(formatKillTime(0), '0s');
  assert.equal(formatKillTime(42), '42s');
  assert.equal(formatKillTime(59.9), '59s');
  assert.equal(formatKillTime(60), '1:00');
  assert.equal(formatKillTime(95.4), '1:35');
  assert.equal(formatKillTime(3661), '61:01');
});

// --- the met rules and the view -----------------------------------------------------

test('isEnemyMet: the starters are met by definition, the rest ride metEnemies', () => {
  const save = { metEnemies: ['flinker', 'elite'] };
  for (const id of STARTER_ENEMY_IDS) {
    assert.equal(isEnemyMet(save, id), true, `${id} is a starter`);
  }
  assert.equal(isEnemyMet(save, 'flinker'), true);
  assert.equal(isEnemyMet(save, 'weaver'), false);
  assert.equal(isEnemyMet(save, 'elite'), true);
  assert.equal(isEnemyMet({ metEnemies: 'junk' }, 'flinker'), false);
});

test('codexView annotates every entry: met flags, kill counts, boss best times', () => {
  const save = {
    ...defaultSave(),
    metEnemies: ['flinker', 'elite'],
    kills: { flinker: 7, elite: 3, diver: 42 },
    metBosses: ['twinGate'],
    bossBestTimes: { twinGate: 84 },
    stats: { ...defaultSave().stats, bosses: { ...defaultSave().stats.bosses, twinGate: 2 } },
    metModifiers: ['swiftWinds'],
  };
  const view = codexView(save);
  assert.equal(view.length, 26);
  const by = (id) => view.find((e) => e.id === id);
  assert.equal(by('diver').met, true);
  assert.equal(by('diver').count, 42);
  assert.equal(by('flinker').met, true);
  assert.equal(by('flinker').count, 7);
  assert.equal(by('weaver').met, false);
  assert.equal(by('elite').met, true);
  assert.equal(by('elite').count, 3);
  assert.equal(by('twinGate').met, true);
  assert.equal(by('twinGate').count, 2);
  assert.equal(by('twinGate').best, 84);
  assert.equal(by('warden').met, false);
  assert.equal(by('warden').best, undefined);
  assert.equal(by('swiftWinds').met, true);
  assert.equal(by('swiftWinds').count, null); // modifiers carry no count
  assert.equal(by('ironRain').met, false);
  // A fresh save: starters met, everything else not.
  const fresh = codexView(defaultSave());
  assert.equal(fresh.find((e) => e.id === 'diver').met, true);
  assert.equal(fresh.find((e) => e.id === 'twinGate').met, false);
  assert.equal(fresh.find((e) => e.id === 'ironRain').met, false);
});

// --- save.js integration --------------------------------------------------------------

test('foldRun banks the run kills into the codex kills map, every run end accumulating', () => {
  const save = defaultSave();
  const run = {
    score: 100, shardsEarned: 5,
    runStats: {
      killsByType: { diver: 4, tank: 1 },
      eliteKills: 2,
    },
  };
  const first = foldRun(save, run).save;
  assert.equal(first.kills.diver, 4);
  assert.equal(first.kills.tank, 1);
  assert.equal(first.kills.elite, 2);
  const second = foldRun(first, run).save;
  assert.equal(second.kills.diver, 8);
  assert.equal(second.kills.elite, 4);
  // The input save was not mutated.
  assert.equal(save.kills.diver, 0);
  assert.equal(save.kills.elite, 0);
  // A null result folds nothing (the historical contract).
  assert.deepEqual(foldRun(first, null).save.kills, first.kills);
});

test('codex fields survive a save/load round-trip', () => {
  const storage = mockStorage();
  let save = defaultSave();
  save = recordBossVictory(save, 'warden', 55);
  save = withModifierMet(save, 'mirrorHue');
  save = foldRun(save, {
    runStats: { killsByType: { sniper: 6 }, eliteKills: 1 },
  }).save;
  assert.equal(saveGame(storage, save), true);
  const back = loadSave(storage);
  assert.deepEqual(back.metBosses, ['warden']);
  assert.equal(back.bossBestTimes.warden, 55);
  assert.deepEqual(back.metModifiers, ['mirrorHue']);
  assert.equal(back.kills.sniper, 6);
  assert.equal(back.kills.elite, 1);
  assert.equal(back.version, SAVE_VERSION);
});