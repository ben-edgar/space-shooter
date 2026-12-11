// Tests for the v2 save system (load/save/migrate/sanitize), milestone 3.
// Storage is a pure mock — Node never touches localStorage.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SAVE_KEY, V1_HIGH_SCORE_KEY, SAVE_VERSION,
  defaultSave, loadSave, saveGame, recordRunResult, foldRun,
} from '../src/logic/save.js';
import { STARTER_SHIP_ID, SHIPS } from '../src/logic/ships.js';
import { sanitizeKills } from '../src/logic/codex.js';
import {
  DEFAULT_COSMETICS, COSMETICS, PERM_TRACKS,
} from '../src/logic/shop.js';

/** Minimal in-memory storage double. */
function mockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

/** Write a save (already a JSON string's worth of object) under SAVE_KEY. */
function stored(obj) {
  return JSON.stringify(obj);
}

// --- keys and shape -----------------------------------------------------------

test('keys are stable and the version is stamped', () => {
  assert.equal(SAVE_KEY, 'huebreaker.save.v2'); // historical key, on purpose
  assert.equal(V1_HIGH_SCORE_KEY, 'huebreaker.highscore');
  assert.equal(SAVE_VERSION, 3); // v3-M11: accessibility + tutorial fields
});

test('fresh load: missing key gives a default save, v1 folded', () => {
  const save = loadSave(mockStorage());
  assert.deepEqual(save, defaultSave());
});

test('fresh load folds a higher v1 high score in', () => {
  const save = loadSave(mockStorage({ [V1_HIGH_SCORE_KEY]: '4321' }));
  assert.equal(save.highScore, 4321);
  assert.equal(save.shards, 0);
  // The v1 key itself is never touched by loading.
});

test('round-trip: saveGame then loadSave returns the same save', () => {
  const storage = mockStorage();
  const save = {
    ...defaultSave(),
    shards: 275,
    highScore: 990,
    equippedShip: 'wasp',
    unlockedShips: ['whisper', 'wasp'],
    perm: { hull: 1, precision: 2, magnetism: 0, scavenger: 3, coolant: 1 },
    ownedCosmetics: [...DEFAULT_COSMETICS, 'color.amber', 'trail.plasma'],
    equippedCosmetics: { color: 'color.amber', trail: 'trail.plasma', boom: 'boom.ring' },
    settings: { volume: 0.35, musicVolume: 0.6, shakeStrength: 40,
      colorblind: true, reducedFlash: false, vibration: true },
    tutorialDone: true,
    // v5-M14: the codex kills map sanitizes to one entry per known id.
    kills: sanitizeKills({}),
  };
  save.ownedCosmetics.push('boom.ring'); // owned so the equipped id is valid
  assert.equal(saveGame(storage, save), true);
  assert.deepEqual(loadSave(storage), save);
});

test('saveGame stamps the current version and returns false on failure', () => {
  const storage = mockStorage();
  const legacy = { ...defaultSave(), version: 1 };
  assert.equal(saveGame(storage, legacy), true);
  assert.equal(JSON.parse(storage.getItem(SAVE_KEY)).version, SAVE_VERSION);
  assert.equal(saveGame(null, defaultSave()), false);
  assert.equal(saveGame({}, defaultSave()), false);
  const thrower = {
    getItem() { throw new Error('nope'); },
    setItem() { throw new Error('quota'); },
  };
  assert.equal(saveGame(thrower, defaultSave()), false); // never throws
});

// --- corrupt and hostile storage ------------------------------------------------

test('corrupt JSON degrades to a fresh save (v1 folded), never throws', () => {
  const save = loadSave(mockStorage({
    [SAVE_KEY]: '{{{not json',
    [V1_HIGH_SCORE_KEY]: '77',
  }));
  assert.deepEqual(save, { ...defaultSave(), highScore: 77 });
});

test('non-object JSON (array, string, number, null literal) is not a save', () => {
  for (const raw of ['[1,2,3]', '"hello"', '42', 'null', 'true']) {
    const save = loadSave(mockStorage({ [SAVE_KEY]: raw }));
    assert.deepEqual(save, defaultSave(), `raw ${raw}`);
  }
});

test('missing or throwing storage still yields a usable in-memory save', () => {
  assert.deepEqual(loadSave(null), defaultSave());
  assert.deepEqual(loadSave({}), defaultSave());
  const thrower = {
    getItem() { throw new Error('private mode'); },
    setItem() { throw new Error('private mode'); },
  };
  assert.deepEqual(loadSave(thrower), defaultSave());
});

test('missing fields fall back to defaults, the rest of the save survives', () => {
  const partial = { version: SAVE_VERSION, shards: 50, highScore: 800 };
  const save = loadSave(mockStorage({ [SAVE_KEY]: stored(partial) }));
  const d = defaultSave();
  assert.equal(save.shards, 50);
  assert.equal(save.highScore, 800);
  assert.equal(save.equippedShip, d.equippedShip);
  assert.deepEqual(save.unlockedShips, d.unlockedShips);
  assert.deepEqual(save.perm, d.perm);
  assert.deepEqual(save.ownedCosmetics, d.ownedCosmetics);
  assert.deepEqual(save.equippedCosmetics, d.equippedCosmetics);
  assert.deepEqual(save.settings, d.settings);
});

// --- per-field sanitization ------------------------------------------------------

test('shards and highScore sanitize to non-negative integers', () => {
  const bad = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION, shards: -5, highScore: 'oops', perm: {}, // bad types
    }),
  }));
  assert.equal(bad.shards, 0);
  assert.equal(bad.highScore, 0);

  const floaty = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, shards: 12.9, highScore: 99.7 }),
  }));
  assert.equal(floaty.shards, 12);
  assert.equal(floaty.highScore, 99);

  const huge = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, shards: 1e30, highScore: Infinity }),
  }));
  assert.equal(huge.shards, Number.MAX_SAFE_INTEGER);
  assert.equal(huge.highScore, 0); // Infinity is not a number we trust
});

test('equippedShip must be a real, unlocked ship id', () => {
  const notUnlocked = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      equippedShip: 'prism',
      unlockedShips: [STARTER_SHIP_ID],
    }),
  }));
  assert.equal(notUnlocked.equippedShip, STARTER_SHIP_ID);

  const bogus = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, equippedShip: 'ghost-ship' }),
  }));
  assert.equal(bogus.equippedShip, STARTER_SHIP_ID);

  const legit = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      equippedShip: 'wasp',
      unlockedShips: [STARTER_SHIP_ID, 'wasp'],
    }),
  }));
  assert.equal(legit.equippedShip, 'wasp');
});

test('unlockedShips are deduped, filtered and always include the starter', () => {
  const save = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      unlockedShips: ['wasp', 'wasp', 'fake', 42, 'prism'],
    }),
  }));
  assert.deepEqual(save.unlockedShips, [STARTER_SHIP_ID, 'wasp', 'prism']);
  const notArray = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, unlockedShips: 'wasp' }),
  }));
  assert.deepEqual(notArray.unlockedShips, [STARTER_SHIP_ID]);
  // every real id survives
  const all = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      unlockedShips: SHIPS.map((s) => s.id),
    }),
  }));
  assert.deepEqual(all.unlockedShips, SHIPS.map((s) => s.id));
});

test('perm tiers clamp to 0..maxTier per track; unknown tracks dropped', () => {
  const raw = { version: SAVE_VERSION, perm: { bogus: 99 } };
  for (const track of PERM_TRACKS) raw.perm[track.id] = track.maxTier + 5;
  const save = loadSave(mockStorage({ [SAVE_KEY]: stored(raw) }));
  for (const track of PERM_TRACKS) assert.equal(save.perm[track.id], track.maxTier);
  assert.equal(save.perm.bogus, undefined);

  const nasty = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      perm: { hull: -3, precision: 1.9, magnetism: 'x', scavenger: null },
    }),
  }));
  // v3 M4: Coolant rides the same per-track sanitization — a save without
  // the field (every v2 save written before M4) loads as coolant: 0.
  assert.deepEqual(nasty.perm,
    { hull: 0, precision: 1, magnetism: 0, scavenger: 0, coolant: 0 });

  const noPerm = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, perm: 'nope' }),
  }));
  assert.deepEqual(noPerm.perm, defaultSave().perm);
});

test('ownedCosmetics filter to real ids; defaults always owned', () => {
  const save = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      ownedCosmetics: ['color.amber', 'color.amber', 'bogus.item', 7, 'trail.dot'],
    }),
  }));
  for (const id of DEFAULT_COSMETICS) {
    assert.ok(save.ownedCosmetics.includes(id), `missing default ${id}`);
  }
  assert.ok(save.ownedCosmetics.includes('color.amber'));
  assert.ok(!save.ownedCosmetics.includes('bogus.item'));
  // deduped
  assert.equal(new Set(save.ownedCosmetics).size, save.ownedCosmetics.length);

  const wiped = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, ownedCosmetics: [] }),
  }));
  for (const id of DEFAULT_COSMETICS) {
    assert.ok(wiped.ownedCosmetics.includes(id));
  }
  // every catalog id is a valid real id
  const allReal = COSMETICS.map((c) => c.id);
  assert.ok(allReal.every((id) => save.ownedCosmetics.includes(id) === (id === 'color.amber' || DEFAULT_COSMETICS.includes(id))));
});

test('equippedCosmetics must be owned AND the right category', () => {
  const base = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      ownedCosmetics: ['color.amber', 'trail.sparks'],
      equippedCosmetics: { color: 'color.amber', trail: 'trail.sparks', boom: 'boom.burst' },
    }),
  }));
  assert.deepEqual(base.equippedCosmetics, { color: 'color.amber', trail: 'trail.sparks', boom: 'boom.burst' });

  // unowned equipped id falls back to default
  const unowned = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      ownedCosmetics: [...DEFAULT_COSMETICS],
      equippedCosmetics: { color: 'color.void', trail: 'trail.dot', boom: 'boom.burst' },
    }),
  }));
  assert.equal(unowned.equippedCosmetics.color, 'color.neon');

  // right id but wrong category falls back too
  const wrongCat = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      ownedCosmetics: [...DEFAULT_COSMETICS, 'color.amber'],
      equippedCosmetics: { color: 'trail.dot' },
    }),
  }));
  assert.equal(wrongCat.equippedCosmetics.color, 'color.neon');
});

test('settings: volume clamps to 0..1; shakeStrength/colorblind/reducedFlash sanitise', () => {
  const save = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      settings: { volume: 5, shakeStrength: 'strong', colorblind: 'yes' },
    }),
  }));
  assert.equal(save.settings.volume, 1);
  assert.equal(save.settings.shakeStrength, 80); // bad type → default
  assert.equal(save.settings.colorblind, false); // bad type → default
  assert.equal(save.settings.reducedFlash, false);

  const clamp = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      settings: { volume: -2, shakeStrength: 400, colorblind: true,
        reducedFlash: true },
    }),
  }));
  assert.equal(clamp.settings.volume, 0);
  assert.equal(clamp.settings.shakeStrength, 100);
  assert.equal(clamp.settings.colorblind, true);
  assert.equal(clamp.settings.reducedFlash, true);

  // A stray v2 screenShake field on a v3 save is dropped, not honoured.
  const stray = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION, settings: { shakeStrength: 55, screenShake: false },
    }),
  }));
  assert.equal(stray.settings.shakeStrength, 55);
  assert.equal(stray.settings.screenShake, undefined);

  const junk = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, settings: 12 }),
  }));
  assert.deepEqual(junk.settings, defaultSave().settings);
});

test('tutorialDone: a real boolean or the fresh default', () => {
  const on = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, tutorialDone: true }),
  }));
  assert.equal(on.tutorialDone, true);
  const hostile = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, tutorialDone: 'yes' }),
  }));
  assert.equal(hostile.tutorialDone, false);
});

// --- v3-M11: the v2 → v3 migration ---------------------------------------------

test('v2 → v3 migration: every v2 field survives the fold', () => {
  const v2 = {
    version: 2,
    shards: 12345,
    highScore: 12345,
    bestChain: 9,
    equippedShip: 'wasp',
    unlockedShips: ['whisper', 'wasp'],
    perm: { hull: 2, precision: 1, magnetism: 0, scavenger: 0, coolant: 1 },
    ownedCosmetics: ['color.neon', 'trail.dot', 'boom.burst', 'color.amber'],
    equippedCosmetics: { color: 'color.amber', trail: 'trail.dot', boom: 'boom.burst' },
    settings: { volume: 0.35, musicVolume: 0.25, screenShake: true },
    stats: { runs: 7, bestWave: 12 },
    missions: { active: ['runs3'], progress: { runs3: 0.4 }, completed: ['tanks10'] },
    dailyBests: { '2026-02-14': 800 },
  };
  const save = loadSave(mockStorage({ [SAVE_KEY]: stored(v2) }));
  // Nothing lost: currency, records, ships, perm, cosmetics all ride through.
  assert.equal(save.shards, 12345);
  assert.equal(save.highScore, 12345);
  assert.equal(save.bestChain, 9);
  assert.equal(save.equippedShip, 'wasp');
  assert.deepEqual(save.unlockedShips, ['whisper', 'wasp']);
  assert.deepEqual(save.perm, v2.perm);
  assert.ok(save.ownedCosmetics.includes('color.amber'));
  assert.equal(save.equippedCosmetics.color, 'color.amber');
  assert.equal(save.settings.volume, 0.35);
  assert.equal(save.settings.musicVolume, 0.25);
  assert.equal(save.stats.runs, 7);
  assert.equal(save.stats.bestWave, 12);
  assert.ok(save.missions.active.includes('runs3'));
  assert.equal(save.missions.progress.runs3, 0.4);
  assert.deepEqual(save.missions.completed, ['tanks10']);
  assert.equal(save.dailyBests['2026-02-14'], 800);
  // The migration itself: screenShake true → 80, tutorial already done.
  assert.equal(save.settings.shakeStrength, 80);
  assert.equal(save.settings.screenShake, undefined);
  assert.equal(save.tutorialDone, true);
  // New accessibility fields take their defaults.
  assert.equal(save.settings.colorblind, false);
  assert.equal(save.settings.reducedFlash, false);
  assert.equal(save.version, 3);
  // The stored key is NOT rewritten by a load (only the next save does).
});

test('v2 → v3 migration: screenShake false folds to 0, hostile v2 degrades', () => {
  const off = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: 2, settings: { screenShake: false } }),
  }));
  assert.equal(off.settings.shakeStrength, 0);
  assert.equal(off.tutorialDone, true);
  // A v2 save with a missing settings block still folds sanely.
  const junk = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: 2, shards: 3 }),
  }));
  assert.equal(junk.shards, 3);
  assert.equal(junk.settings.shakeStrength, 80);
  assert.equal(junk.tutorialDone, true);
});

test('v3 loads as-is (no migration path)', () => {
  const v3 = { ...defaultSave(), shards: 77, highScore: 900,
    settings: { ...defaultSave().settings, shakeStrength: 30,
      colorblind: true } };
  v3.tutorialDone = true;
  // v5-M14: sanitize expands the kills map to one clamped entry per known
  // id — the round-tripped shape, not the raw {} the literal carries.
  v3.kills = sanitizeKills(v3.kills);
  const save = loadSave(mockStorage({ [SAVE_KEY]: stored(v3) }));
  assert.deepEqual(save, v3);
});

test('settings: musicVolume (v3-M9) clamps to 0..1, missing/hostile → default', () => {
  const save = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      settings: { volume: 0.8, musicVolume: 4, shakeStrength: 80 },
    }),
  }));
  assert.equal(save.settings.musicVolume, 1);

  const neg = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION, settings: { musicVolume: -2 },
    }),
  }));
  assert.equal(neg.settings.musicVolume, 0);

  // A save written before M9 has no musicVolume: the default stands, the
  // rest of the settings survive.
  const legacy = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION, settings: { volume: 0.4, shakeStrength: 0 },
    }),
  }));
  assert.equal(legacy.settings.musicVolume, defaultSave().settings.musicVolume);
  assert.equal(legacy.settings.volume, 0.4);

  const bad = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, settings: { musicVolume: 'loud' } }),
  }));
  assert.equal(bad.settings.musicVolume, defaultSave().settings.musicVolume);
});

// --- version migration ---------------------------------------------------------

test('version 1 is treated as fresh, with the v1 high score folded in', () => {
  const save = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: 1, shards: 500 }),
    [V1_HIGH_SCORE_KEY]: '1500',
  }));
  assert.deepEqual(save, { ...defaultSave(), highScore: 1500 });
});

test('missing or non-numeric version is an old save, not a crash', () => {
  const noVersion = loadSave(mockStorage({
    [SAVE_KEY]: stored({ shards: 10 }),
  }));
  assert.equal(noVersion.shards, 0);
  assert.deepEqual(noVersion, defaultSave());
  const stringVersion = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: '2', shards: 10 }),
  }));
  assert.deepEqual(stringVersion, defaultSave());
});

test('a current save folds a HIGHER v1 high score but never lowers it', () => {
  const higherV1 = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, highScore: 100 }),
    [V1_HIGH_SCORE_KEY]: '900',
  }));
  assert.equal(higherV1.highScore, 900);

  const saveBetter = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, highScore: 5000 }),
    [V1_HIGH_SCORE_KEY]: '900',
  }));
  assert.equal(saveBetter.highScore, 5000);

  // loading never rewrites or deletes either key
  const storage = mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, highScore: 100 }),
    [V1_HIGH_SCORE_KEY]: '900',
  });
  loadSave(storage);
  assert.equal(storage.getItem(V1_HIGH_SCORE_KEY), '900');
});

test('future version: default save returned, stored data left untouched', () => {
  const future = { version: 99, shards: 12345, highScore: 4242, equippedShip: 'prism' };
  const raw = stored(future);
  const storage = mockStorage({ [SAVE_KEY]: raw, [V1_HIGH_SCORE_KEY]: '7' });
  const save = loadSave(storage);
  assert.deepEqual(save, defaultSave());
  assert.equal(storage.getItem(SAVE_KEY), raw); // not overwritten, not deleted
});

// --- recordRunResult -------------------------------------------------------------

test('recordRunResult is pure: raises highScore, adds shards', () => {
  const save = defaultSave();
  const next = recordRunResult(save, { score: 250, shardsEarned: 27 });
  assert.equal(save.highScore, 0); // original untouched
  assert.equal(save.shards, 0);
  assert.equal(next.highScore, 250);
  assert.equal(next.shards, 27);

  const lower = recordRunResult(next, { score: 100, shardsEarned: 3 });
  assert.equal(lower.highScore, 250); // high score never drops
  assert.equal(lower.shards, 30);
});

test('recordRunResult sanitises hostile run results', () => {
  const save = defaultSave();
  // M10 behaviour change: a folded run ALWAYS counts as one more play in
  // stats.runs (a scoreless run is still a run — the 'play 3 runs' mission
  // depends on it), but every hostile value still sanitises to no change
  // in score/shards/chain/highScore.
  const hostile = recordRunResult(save, { score: NaN, shardsEarned: -10 });
  assert.equal(hostile.highScore, save.highScore);
  assert.equal(hostile.shards, save.shards);
  assert.equal(hostile.bestChain, save.bestChain);
  assert.equal(hostile.stats.runs, save.stats.runs + 1);
  const floaty = recordRunResult(save, { score: 99.9, shardsEarned: 2.7 });
  assert.equal(floaty.score === undefined, true);
  assert.equal(floaty.highScore, 99);
  assert.equal(floaty.shards, 2);
  assert.deepEqual(recordRunResult(save, undefined), save);
  assert.deepEqual(recordRunResult(save, null), save);
});

test('recordRunResult output survives a full save/load round-trip', () => {
  const storage = mockStorage();
  const updated = recordRunResult(loadSave(storage), { score: 640, shardsEarned: 31 });
  assert.equal(saveGame(storage, updated), true);
  assert.deepEqual(loadSave(storage), updated);
});
test('saveGame refuses to clobber a newer-version save (downgrade guard)', () => {
  const store = new Map([[SAVE_KEY, JSON.stringify({ version: 99, shards: 50000 })]]);
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };
  assert.equal(saveGame(storage, defaultSave()), false);
  // the newer data is untouched
  assert.equal(JSON.parse(store.get(SAVE_KEY)).version, 99);
  // same-version writes still work
  const store2 = new Map([[SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, shards: 5 })]]);
  const storage2 = {
    getItem: (k) => (store2.has(k) ? store2.get(k) : null),
    setItem: (k, v) => store2.set(k, v),
  };
  assert.equal(saveGame(storage2, { ...defaultSave(), shards: 7 }), true);
  assert.equal(JSON.parse(store2.get(SAVE_KEY)).shards, 7);
  // corrupt stored value doesn't block writes
  const store3 = new Map([[SAVE_KEY, '{{{not json']]);
  const storage3 = {
    getItem: (k) => (store3.has(k) ? store3.get(k) : null),
    setItem: (k, v) => store3.set(k, v),
  };
  assert.equal(saveGame(storage3, defaultSave()), true);
});

// --- v3-M10: the mission/stats/daily fold ---------------------------------------

test('v2 saves from before M10 load with fresh stats/missions/dailyBests', () => {
  const legacy = stored({
    version: 2, shards: 300, highScore: 4321, equippedShip: 'whisper',
    unlockedShips: ['whisper'], perm: { hull: 0 }, ownedCosmetics: [],
    settings: { volume: 0.8 },
  });
  const storage = mockStorage({ [SAVE_KEY]: legacy });
  const save = loadSave(storage);
  const fresh = defaultSave();
  assert.deepEqual(save.stats, fresh.stats);
  assert.deepEqual(save.missions, fresh.missions);
  assert.deepEqual(save.dailyBests, {});
  assert.equal(save.shards, 300); // nothing else lost
});

test('foldRun folds runStats into the stats counters', () => {
  const save = defaultSave();
  const { save: next } = foldRun(save, {
    score: 500, shardsEarned: 10, bestChain: 4,
    runStats: {
      shipId: 'wasp', bestWave: 3, bestSector: 2,
      killsByType: { tank: 3, ghost: 99 },
      bossesKilled: { warden: 1, nope: 5 },
      picksByRarity: { rare: 2, epic: 9 },
      shotsFired: 50, abilityUses: 1, cleanWaves: 1, bossesClean: 0,
    },
  });
  assert.equal(next.stats.runs, 1);
  assert.equal(next.stats.bestWave, 3);
  assert.equal(next.stats.bosses.warden, 1);
  assert.equal(next.stats.bosses.twinGate, 0);
  assert.equal(next.stats.ships.wasp, 1);
  assert.equal(next.stats.ships.whisper, 0);
  assert.equal(next.highScore, 500);
  // bestWave 3 keeps every default mission under 1 — no bonus here.
  assert.equal(next.shards, 10);
});

test('v5-M8: stats.bosses knows the five NEW boss ids; old ids and counts untouched', () => {
  const fresh = defaultSave();
  // The new rotation ids are known from day one, zeroed on a fresh save.
  for (const id of ['eclipse', 'loom', 'mirror', 'coil', 'conductor']) {
    assert.equal(fresh.stats.bosses[id], 0, `${id} defaults to 0`);
  }
  // The old three keep their keys — a save that counts them still loads.
  for (const id of ['twinGate', 'warden', 'hiveQueen']) {
    assert.ok(id in fresh.stats.bosses, `${id} still known`);
  }
  // An old-format count folds through untouched, and a kill of a new
  // boss counts under its new id (unknown ids still drop).
  const { save: next } = foldRun(defaultSave(), {
    score: 0, shardsEarned: 0,
    runStats: {
      bossesKilled: { hiveQueen: 2, eclipse: 1, phantom: 9 },
    },
  });
  assert.equal(next.stats.bosses.hiveQueen, 2);
  assert.equal(next.stats.bosses.eclipse, 1);
  assert.equal('phantom' in next.stats.bosses, false);
});

test('foldRun pays a crossed mission once, adds the bonus, replaces it', () => {
  // 'runs3' is a BEST mission over the lifetime run count: two runs banked,
  // stored progress 2/3, and the third fold (stats.runs 2 → 3) crosses 1.
  const save = {
    ...defaultSave(),
    stats: { ...defaultSave().stats, runs: 2 },
    missions: { active: ['runs3'], progress: { runs3: 2 / 3 }, completed: [] },
  };
  const fold = foldRun(save, { score: 0, shardsEarned: 5 });
  assert.deepEqual(fold.completedMissions.map((c) => c.id), ['runs3']);
  assert.equal(fold.missionBonus, 20);
  assert.equal(fold.save.shards, 25); // 5 earned + 20 reward, paid once
  assert.equal(fold.save.missions.completed.join(','), 'runs3');
  assert.equal(fold.save.missions.active.length, 3);
  assert.equal(fold.save.missions.active.includes('runs3'), false);
  // A second fold never pays it again.
  const again = foldRun(fold.save, { score: 0, shardsEarned: 1 });
  assert.deepEqual(again.completedMissions, []);
  assert.equal(again.save.shards, 26);
});

test('a daily run banks dailyBests and leaves the global high score alone', () => {
  const save = { ...defaultSave(), highScore: 5000 };
  const fold = foldRun(save, {
    score: 900, shardsEarned: 3, daily: true, dailyKey: '2026-02-14',
    runStats: { bestWave: 4 },
  });
  assert.equal(fold.save.highScore, 5000); // untouched by the daily
  assert.equal(fold.save.dailyBests['2026-02-14'], 900);
  // Dailies DO count for stats (runs, bestWave) — documented decision.
  assert.equal(fold.save.stats.runs, 1);
  assert.equal(fold.save.stats.bestWave, 4);
  // A worse daily never lowers the record; the date key defaults to today.
  const worse = foldRun(fold.save, { score: 100, daily: true, dailyKey: '2026-02-14' });
  assert.equal(worse.save.dailyBests['2026-02-14'], 900);
  const noKey = foldRun(save, { score: 700, daily: true });
  assert.equal(Object.keys(noKey.save.dailyBests).length, 1);
});

test('recordRunResult and foldRun agree, and hostile inputs never throw', () => {
  const save = defaultSave();
  const result = { score: 42, shardsEarned: 2, bestChain: 1 };
  assert.deepEqual(recordRunResult(save, result), foldRun(save, result).save);
  assert.deepEqual(recordRunResult(save, undefined), { ...save });
  assert.deepEqual(recordRunResult(save, null), { ...save });
  const hostile = foldRun(save, {
    runStats: 'garbage', dailyKey: 42, score: Infinity,
  });
  // Infinity sanitises to 0 (toCount), so nothing moves.
  assert.equal(hostile.save.highScore, save.highScore);
  assert.equal(hostile.save.shards, save.shards);
  assert.deepEqual(hostile.completedMissions, []);
});

// --- v4-M7: the met-enemy list (rides the v3 format) -----------------------------

test('metEnemies: a fresh save starts empty', () => {
  assert.deepEqual(defaultSave().metEnemies, []);
  const fresh = loadSave(mockStorage());
  assert.deepEqual(fresh.metEnemies, []);
});

test('metEnemies: sanitised to known ids, deduped, hostile values degrade', () => {
  const keep = loadSave(mockStorage({
    [SAVE_KEY]: stored({
      version: SAVE_VERSION,
      metEnemies: ['flinker', 'elite', 'bogus', 5, null, 'flinker', {}],
    }),
  }));
  assert.deepEqual(keep.metEnemies, ['flinker', 'elite']);
  for (const hostile of ['flinker', 42, { 0: 'miner' }, null, true]) {
    const bad = loadSave(mockStorage({
      [SAVE_KEY]: stored({ version: SAVE_VERSION, metEnemies: hostile }),
    }));
    assert.deepEqual(bad.metEnemies, [], `${String(hostile)} degrades to []`);
  }
  // A save written before M7 (no field at all) gets the fresh default.
  const pre = loadSave(mockStorage({
    [SAVE_KEY]: stored({ version: SAVE_VERSION, shards: 10 }),
  }));
  assert.deepEqual(pre.metEnemies, []);
});

test('metEnemies survives a save/load round-trip and a run fold', () => {
  const storage = mockStorage();
  const save = loadSave(storage);
  save.metEnemies = ['elite', 'miner'];
  assert.equal(saveGame(storage, save), true);
  assert.deepEqual(loadSave(storage).metEnemies, ['elite', 'miner']);
  // The run-end fold carries the list through untouched.
  const folded = foldRun(loadSave(storage), { score: 300, shardsEarned: 4 });
  assert.deepEqual(folded.save.metEnemies, ['elite', 'miner']);
  assert.equal(saveGame(storage, folded.save), true);
  assert.deepEqual(loadSave(storage).metEnemies, ['elite', 'miner']);
});
