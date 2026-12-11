// Save data shape AND persistence (format v3, v3-M11). This file owns the
// FORMAT: the localStorage key, the version number, a defensive default save,
// and the load/save/migrate logic. Storage is injected (like highscore.js) so
// every read and write is wrapped and Node tests never need localStorage:
// missing keys, corrupt JSON, wrong/old versions and hostile field values all
// degrade to sane defaults, never a crash. The v1 'huebreaker.highscore' key
// is read once (via parseHighScore) and folded into the save's highScore; the
// old key is never written to or deleted.
//
// v3-M11 format notes:
// - The localStorage KEY keeps its historical 'huebreaker.save.v2' name on
//   purpose: saves already on disk under that key are exactly what the v2→v3
//   migration folds, and every tool/test that plants a save uses that key.
//   The FORMAT VERSION inside the payload ({ version: 3 }) is authoritative.
// - v2→v3 migration (migrateV2): settings.screenShake (boolean) folds into
//   settings.shakeStrength (false → 0, anything else → 80); the new
//   accessibility fields (colorblind, reducedFlash) take their defaults; and
//   tutorialDone is set TRUE (a v2 save is a player who already played — the
//   first-run tutorial must not ambush them). Everything else (stats,
//   missions, dailyBests, highScore, ships, shards, settings) survives the
//   fold through the same per-field sanitize as a native v3 save.
// - Writes always stamp version 3 (saveGame) and still refuse to clobber a
//   NEWER-version save.

import { STARTER_SHIP_ID, normalizeUnlocked, SHIPS } from './ships.js';
import { PERM_TRACKS, COSMETICS, DEFAULT_COSMETICS } from './shop.js';
import { HIGH_SCORE_KEY, parseHighScore } from './highscore.js';
import {
  freshMissions, sanitizeMissions, advanceMissions,
  KNOWN_KILL_TYPES, KNOWN_BOSS_IDS, KNOWN_RARITIES,
} from './missions.js';
import {
  dailyKey, isValidDateKey, sanitizeDailyBests, recordDailyBest,
} from './daily.js';
import {
  DEFAULT_SHAKE_STRENGTH, clampShakeStrength,
  shakeStrengthFromLegacyScreenShake,
} from './settings.js';
import { sanitizeMetEnemies } from './callouts.js';
import {
  sanitizeMetBosses, sanitizeMetModifiers, sanitizeKills,
  sanitizeBossBestTimes, foldCodexKills,
} from './codex.js';

/** localStorage key for the save. Historical v2 name, kept on purpose:
 *  v2 saves already on disk under this key are what the v3 migration folds
 *  (the version inside the payload is authoritative — see the header). */
export const SAVE_KEY = 'huebreaker.save.v2';

/** v1's high-score key (re-exported from highscore.js; fold-in reads it). */
export const V1_HIGH_SCORE_KEY = HIGH_SCORE_KEY;

/** Current save format version (v3-M11: accessibility + tutorial fields). */
export const SAVE_VERSION = 3;

/**
 * A brand-new save: starter ship unlocked and equipped, nothing else.
 * @returns {object} the save object
 */
export function defaultSave() {
  return {
    version: SAVE_VERSION,
    shards: 0,
    highScore: 0,
    equippedShip: STARTER_SHIP_ID,
    unlockedShips: [STARTER_SHIP_ID],
    perm: { hull: 0, precision: 0, magnetism: 0, scavenger: 0, coolant: 0 },
    ownedCosmetics: [...DEFAULT_COSMETICS],
    equippedCosmetics: { color: 'color.neon', trail: 'trail.dot', boom: 'boom.burst' },
    settings: {
      volume: 0.8,
      musicVolume: 0.6,
      // v3-M11 accessibility: shake STRENGTH replaces the v2 screenShake
      // boolean (true → 80, false → 0 in the migration), plus the colorblind
      // sigils and reduced-flashing toggles (both default off).
      shakeStrength: DEFAULT_SHAKE_STRENGTH,
      colorblind: false,
      reducedFlash: false,
      // v4-M9 haptics: default ON. The "default ON for touch devices" rule
      // needs NO device sniffing here (sanitize must stay deterministic in
      // Node): vibration can ONLY happen where navigator.vibrate exists,
      // and every fire site + the Settings row feature-detect it, so true
      // is inert on desktops and means "on" on phones — the same outcome.
      vibration: true,
    },
    // v3-M11 first-run tutorial: false on a fresh save (the first Game runs
    // the three gated hints); v2 saves migrate to true, and the HowTo
    // TUTORIAL button resets it to replay.
    tutorialDone: false,
    // Best hue chain ever (v3-M7): rides the v2 format (no version bump —
    // older saves simply sanitize to 0).
    bestChain: 0,
    // v4-M7 first-encounter enemy callouts: the enemy type ids (plus
    // 'elite') this save has already met. Rides the v3 format — saves
    // written before M7 sanitize to the empty list, no migration.
    metEnemies: [],
    // v5-M14 CODEX fields (all ride the v3 format with per-field defaults —
    // saves written before M14 sanitize to these, nothing is lost, no
    // version bump): the boss ids beaten (metBosses, like metEnemies), the
    // wave modifiers seen (metModifiers), the lifetime kill counts per
    // enemy id (kills — folded from runStats at every run end) and the best
    // boss kill time in seconds per boss id (bossBestTimes; absent = never
    // beaten, recorded the moment a boss fight is won).
    metBosses: [],
    metModifiers: [],
    // Zeroed per known id (the sanitize round-trip shape — an empty map
    // and a zeroed map must be the SAME shape or deepEqual comparisons of
    // a loaded save against defaultSave() would never agree).
    kills: sanitizeKills({}),
    bossBestTimes: {},
    // v3-M10 blocks (all ride the v2 format — no version bump; saves from
    // before M10 simply sanitise to these defaults):
    // lifetime counters for the Stats screen (src/scenes/Stats.js),
    // the missions block (src/logic/missions.js) and the per-date daily
    // best scores (src/logic/daily.js, last 7 kept).
    stats: defaultStats(),
    missions: freshMissions(),
    dailyBests: {},
  };
}

/**
 * A brand-new stats block: zeroed counters. `bosses` counts kills per boss
 * id (the rotation), `ships` counts runs flown per ship id (the favourite
 * ship is the highest count).
 * @returns {object}
 */
export function defaultStats() {
  const bosses = {};
  for (const id of KNOWN_BOSS_IDS) bosses[id] = 0;
  const ships = {};
  for (const s of SHIPS) ships[s.id] = 0;
  return { runs: 0, bestWave: 0, bosses, ships };
}

// --- v2 → v3 migration ---------------------------------------------------------

/**
 * Fold a v2 save object into the v3 shape BEFORE sanitising (pure): the
 * screenShake boolean becomes shakeStrength (false → 0, otherwise the 80%
 * default — see shakeStrengthFromLegacyScreenShake), the legacy field is
 * dropped, the new accessibility fields take their defaults through
 * sanitize, and tutorialDone becomes TRUE unless the v2 save somehow already
 * carries it (a v2 player already played — the tutorial must not ambush
 * them). Every other field rides through untouched.
 * @param {object} raw a parsed v2 save (version-checked by the caller)
 * @returns {object} a v3-shaped object ready for sanitize
 */
export function migrateV2(raw) {
  const settings = isPlainObject(raw.settings) ? { ...raw.settings } : {};
  if (typeof settings.shakeStrength !== 'number'
    || !Number.isFinite(settings.shakeStrength)) {
    settings.shakeStrength = shakeStrengthFromLegacyScreenShake(
      settings.screenShake);
  }
  delete settings.screenShake;
  return {
    ...raw,
    version: SAVE_VERSION,
    settings,
    tutorialDone: typeof raw.tutorialDone === 'boolean'
      ? raw.tutorialDone
      : true,
  };
}

// --- internal helpers --------------------------------------------------------

/** Read a key without ever throwing (missing storage, private mode, quota). */
function safeGet(storage, key) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const value = storage.getItem(key);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

/**
 * A non-negative integer, or 0 for anything hostile (NaN, Infinity, negative,
 * fractional, string, object...). Huge values clamp to MAX_SAFE_INTEGER.
 * @param {*} raw
 * @returns {number}
 */
function toCount(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(Math.max(Math.floor(raw), 0), Number.MAX_SAFE_INTEGER);
}

/** Plain-object check (arrays and null are not objects here). */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Sanitise one save object's fields, each independently: a bad field falls
 * back to its default while the rest of the save survives.
 * @param {object} raw the parsed (version-checked) stored object
 * @returns {object} a fully valid save
 */
function sanitize(raw) {
  const fresh = defaultSave();
  const save = { version: SAVE_VERSION };

  // Currency: non-negative integers.
  save.shards = toCount(raw.shards);

  // Ships: unlocked list first (deduped/filtered, starter always present),
  // then the equipped ship must be a real, unlocked id.
  save.unlockedShips = normalizeUnlocked(raw.unlockedShips);
  save.equippedShip = save.unlockedShips.includes(raw.equippedShip)
    ? raw.equippedShip
    : STARTER_SHIP_ID;

  // Permanent upgrades: one integer tier per known track, clamped 0..maxTier;
  // unknown keys are dropped, missing tracks default to 0. The v3 M4 Coolant
  // track rides this same loop, so v2 saves without the field sanitize to
  // coolant: 0 — no save-version bump needed.
  const perm = {};
  const rawPerm = isPlainObject(raw.perm) ? raw.perm : {};
  for (const track of PERM_TRACKS) {
    let tier = toCount(rawPerm[track.id]);
    if (tier > track.maxTier) tier = track.maxTier;
    perm[track.id] = tier;
  }
  save.perm = perm;

  // Cosmetics: owned list filtered to real catalog ids, deduped, defaults
  // always present; equipped entries must be owned AND the right category.
  const realIds = new Set(COSMETICS.map((c) => c.id));
  const categoryOf = new Map(COSMETICS.map((c) => [c.id, c.category]));
  const owned = new Set(DEFAULT_COSMETICS);
  if (Array.isArray(raw.ownedCosmetics)) {
    for (const id of raw.ownedCosmetics) {
      if (realIds.has(id)) owned.add(id);
    }
  }
  save.ownedCosmetics = [...owned];
  const equipped = {};
  const rawEquipped = isPlainObject(raw.equippedCosmetics)
    ? raw.equippedCosmetics
    : {};
  for (const [category, defaultId] of Object.entries(fresh.equippedCosmetics)) {
    const id = rawEquipped[category];
    equipped[category] = (owned.has(id) && categoryOf.get(id) === category)
      ? id
      : defaultId;
  }
  save.equippedCosmetics = equipped;

  // Settings (v3-M11): volume and musicVolume real numbers clamped to 0..1;
  // shakeStrength a whole percent 0..100; colorblind and reducedFlash real
  // booleans. The v2 screenShake boolean is NOT read here — the v2→v3
  // migration (migrateV2) already folded it into shakeStrength before this
  // runs, so a v3 save carrying a stray screenShake field simply drops it.
  const rawSettings = isPlainObject(raw.settings) ? raw.settings : {};
  const volume = typeof rawSettings.volume === 'number' && Number.isFinite(rawSettings.volume)
    ? Math.min(Math.max(rawSettings.volume, 0), 1)
    : fresh.settings.volume;
  const musicVolume = typeof rawSettings.musicVolume === 'number'
    && Number.isFinite(rawSettings.musicVolume)
    ? Math.min(Math.max(rawSettings.musicVolume, 0), 1)
    : fresh.settings.musicVolume;
  save.settings = {
    volume,
    musicVolume,
    shakeStrength: clampShakeStrength(rawSettings.shakeStrength),
    colorblind: typeof rawSettings.colorblind === 'boolean'
      ? rawSettings.colorblind
      : fresh.settings.colorblind,
    reducedFlash: typeof rawSettings.reducedFlash === 'boolean'
      ? rawSettings.reducedFlash
      : fresh.settings.reducedFlash,
    // v4-M9 haptics: a real boolean or the fresh default (true — see
    // defaultSave for why the deterministic default is the touch default).
    // Hostile values (strings, numbers, null, objects) degrade to the
    // default; no version bump — pre-M9 saves sanitize to true.
    vibration: typeof rawSettings.vibration === 'boolean'
      ? rawSettings.vibration
      : fresh.settings.vibration,
  };

  // v3-M11 first-run tutorial flag: a real boolean or the fresh default.
  save.tutorialDone = typeof raw.tutorialDone === 'boolean'
    ? raw.tutorialDone
    : fresh.tutorialDone;

  // highScore is folded in by the caller (it depends on the v1 key).
  save.highScore = toCount(raw.highScore);
  // Best hue chain (v3-M7): a non-negative integer like every other count;
  // saves without the field (all v2 saves written before M7) get 0.
  save.bestChain = toCount(raw.bestChain);
  // v4-M7 met-enemy list (rides v3): sanitised to known ids, deduped —
  // hostile values (string, objects, unknown ids) degrade to a clean list.
  save.metEnemies = sanitizeMetEnemies(raw.metEnemies);
  // v5-M14 codex fields: every map/list sanitizes independently (unknown
  // ids dropped, hostile values degrade to the defaults), so a save written
  // before the codex existed loads with empty lists and zeroed counts.
  save.metBosses = sanitizeMetBosses(raw.metBosses);
  save.metModifiers = sanitizeMetModifiers(raw.metModifiers);
  save.kills = sanitizeKills(raw.kills);
  save.bossBestTimes = sanitizeBossBestTimes(raw.bossBestTimes);
  // v3-M10 blocks: every field sanitises independently, so a save written
  // before missions/dailies/stats existed (any v2 save) sanitises to the
  // fresh defaults for all three while the rest of the save survives.
  save.stats = sanitizeStats(raw.stats);
  save.missions = sanitizeMissions(raw.missions);
  save.dailyBests = sanitizeDailyBests(raw.dailyBests);
  return save;
}

/**
 * Sanitise the stats block: non-negative integers per known key, unknown
 * keys dropped, missing ones defaulted (same doctrine as the perm tracks).
 * @param {*} raw
 * @returns {object}
 */
function sanitizeStats(raw) {
  const fresh = defaultStats();
  const obj = (typeof raw === 'object' && raw !== null && !Array.isArray(raw))
    ? raw : {};
  const bosses = {};
  for (const id of KNOWN_BOSS_IDS) {
    bosses[id] = toCount(obj.bosses?.[id] ?? fresh.bosses[id]);
  }
  const ships = {};
  for (const s of SHIPS) {
    ships[s.id] = toCount(obj.ships?.[s.id] ?? fresh.ships[s.id]);
  }
  return {
    runs: toCount(obj.runs),
    bestWave: toCount(obj.bestWave),
    bosses,
    ships,
  };
}

/**
 * Sanitise a run's observable stats (the recordRunResult `runStats` input):
 * counters to non-negative integers, per-type maps filtered to the known
 * ids, bestSector at least 1, shipId only when it names a real ship.
 * @param {*} raw
 * @returns {object}
 */
function sanitizeRunStats(raw) {
  const obj = (typeof raw === 'object' && raw !== null && !Array.isArray(raw))
    ? raw : {};
  const byType = (map, known) => {
    const out = {};
    const src = (typeof map === 'object' && map !== null && !Array.isArray(map))
      ? map : {};
    for (const id of known) out[id] = toCount(src[id]);
    return out;
  };
  return {
    shipId: typeof obj.shipId === 'string' && SHIPS.some((s) => s.id === obj.shipId)
      ? obj.shipId : null,
    bestWave: toCount(obj.bestWave),
    bestSector: Math.max(1, toCount(obj.bestSector)),
    bestChain: toCount(obj.bestChain),
    shardsEarned: toCount(obj.shardsEarned),
    shotsFired: toCount(obj.shotsFired),
    abilityUses: toCount(obj.abilityUses),
    cleanWaves: toCount(obj.cleanWaves),
    bossesClean: toCount(obj.bossesClean),
    killsByType: byType(obj.killsByType, KNOWN_KILL_TYPES),
    // v5-M14: the elite flag is a kill COUNTER, not a type — foldCodexKills
    // banks it into kills['elite'] at every run end.
    eliteKills: toCount(obj.eliteKills),
    bossesKilled: byType(obj.bossesKilled, KNOWN_BOSS_IDS),
    picksByRarity: byType(obj.picksByRarity, KNOWN_RARITIES),
  };
}

/** The v1 key's value parsed into a high score (0 when absent/corrupt). */
function v1HighScore(storage) {
  return parseHighScore(safeGet(storage, V1_HIGH_SCORE_KEY));
}

// --- public API ---------------------------------------------------------------

/**
 * Load the save, degrading gracefully:
 * - missing key or corrupt JSON → a fresh defaultSave();
 * - missing/broken storage → the same default, in memory, no crash;
 * - version 1 or older/unknown-low → treated as fresh, with v1's
 *   'huebreaker.highscore' folded into highScore (whichever is higher);
 * - version 2 → migrated to v3 in memory (migrateV2: screenShake folds into
 *   shakeStrength, tutorialDone becomes true) then sanitised — nothing is
 *   lost; the stored key is only rewritten when the game saves next;
 * - current version → every field sanitised independently, then the v1 key
 *   folded in if it holds a HIGHER high score than the save (the fold can
 *   only raise it; the old key is never rewritten or deleted);
 * - version > SAVE_VERSION → defaultSave(), and the stored key is left
 *   untouched so a future version's data survives an app downgrade's read.
 * Never throws, never writes.
 * @param {{getItem?: Function, setItem?: Function}} [storage]
 * @returns {object} a valid save object
 */
export function loadSave(storage) {
  const raw = safeGet(storage, SAVE_KEY);
  if (raw === null) {
    // No save yet: fresh save, v1 high score folded in.
    const save = defaultSave();
    save.highScore = v1HighScore(storage);
    return save;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const save = defaultSave(); // corrupt JSON: fresh, v1 folded below
    save.highScore = v1HighScore(storage);
    return save;
  }
  if (!isPlainObject(parsed)) {
    const save = defaultSave(); // e.g. `[1,2]` or `"text"`: not a save
    save.highScore = v1HighScore(storage);
    return save;
  }

  // Unknown FUTURE version: hand back a fresh save but do not touch the key.
  if (typeof parsed.version === 'number' && parsed.version > SAVE_VERSION) {
    return defaultSave();
  }

  // Version 2: fold the legacy shape into v3 in memory, then sanitise.
  if (parsed.version === 2) {
    const save = sanitize(migrateV2(parsed));
    save.highScore = Math.max(save.highScore, v1HighScore(storage));
    return save;
  }

  // Version 1 / missing / non-numeric: v1 never wrote a save object, so
  // treat it as fresh and fold the v1 high score in.
  if (parsed.version !== SAVE_VERSION) {
    const save = defaultSave();
    save.highScore = Math.max(save.highScore, v1HighScore(storage));
    return save;
  }

  const save = sanitize(parsed);
  // Fold the v1 key in when it still holds the better score; never lower.
  save.highScore = Math.max(save.highScore, v1HighScore(storage));
  return save;
}

/**
 * Write the save back, stamped with the current version.
 * @param {{getItem?: Function, setItem?: Function}} storage
 * @param {object} save
 * @returns {boolean} true when persisted, false on any failure
 */
export function saveGame(storage, save) {
  if (!storage || typeof storage.setItem !== 'function' || !isPlainObject(save)) {
    return false;
  }
  try {
    // Never clobber a NEWER-version save (e.g. an older build opened on a
    // machine that has since run a newer one): load already refuses to read
    // it, so writing would destroy data this build can't understand.
    const existing = storage.getItem(SAVE_KEY);
    if (existing !== null && existing !== undefined) {
      let parsed;
      try {
        parsed = JSON.parse(existing);
      } catch {
        parsed = null; // corrupt stored value: not newer, safe to overwrite
      }
      if (isPlainObject(parsed) &&
          typeof parsed.version === 'number' && parsed.version > SAVE_VERSION) {
        return false;
      }
    }
    storage.setItem(SAVE_KEY, JSON.stringify({ ...save, version: SAVE_VERSION }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Fold a finished run's results into a save — pure, returns a NEW object.
 * highScore only rises; shards accumulate (sanitised, never below 0);
 * bestChain (v3-M7) only rises too. v3-M10 extends the same fold: the
 * stats counters (runs, best wave, bosses per type, ship plays), the mission
 * progress (crossings pay their shard reward once and refill the slot), and
 * — for a DAILY run (result.daily) — the per-date best score instead of the
 * global high score. Decisions (documented in README):
 * - dailies DO count toward stats.runs / bestWave and toward missions
 *   (a daily is a run);
 * - dailies do NOT touch the global highScore — their record lives in
 *   dailyBests (last 7 dates kept);
 * - bestChain is the all-time stat and dailies raise it like any run.
 * @param {object} save the current save
 * @param {{score?: number, shardsEarned?: number, bestChain?: number,
 *          runStats?: object, daily?: boolean, dailyKey?: string}} result
 *        the run's results
 * @returns {object} the updated save
 */
export function recordRunResult(save, result) {
  return foldRun(save, result).save;
}

/**
 * The full v3-M10 run fold (pure): same math as recordRunResult, PLUS the
 * missions completed by this run and their shard bonus, so the GameOver
 * screen can show "MISSION COMPLETE" lines with exact arithmetic. A null /
 * non-object result folds nothing (the save comes back field-for-field
 * unchanged, matching the historical recordRunResult contract).
 * @param {object} save the current save
 * @param {?object} result the run's results (see recordRunResult)
 * @returns {{save: object,
 *            completedMissions: Array<{id: string, text: string,
 *                                      reward: number}>,
 *            missionBonus: number}}
 */
export function foldRun(save, result) {
  const unchanged = { ...save };
  if (typeof result !== 'object' || result === null) {
    return { save: unchanged, completedMissions: [], missionBonus: 0 };
  }
  const score = toCount(result.score);
  const earned = toCount(result.shardsEarned);
  const bestChain = toCount(result.bestChain);
  const daily = result.daily === true;
  const runStats = sanitizeRunStats(result.runStats);

  // Stats: one more run, the wave record only rises, bosses and ship plays
  // accumulate per known id.
  const stats = sanitizeStats(save.stats);
  stats.runs = toCount(stats.runs) + 1;
  stats.bestWave = Math.max(stats.bestWave, runStats.bestWave);
  for (const id of Object.keys(stats.bosses)) {
    stats.bosses[id] += runStats.bossesKilled[id];
  }
  if (runStats.shipId) {
    stats.ships[runStats.shipId] = toCount(stats.ships[runStats.shipId]) + 1;
  }

  // Missions: progress advances with this run's observables (runs = the
  // lifetime count AFTER this one); crossings pay once and refill.
  const missionInput = {
    ...runStats,
    runs: stats.runs,
    // The run's collected shards also feed the shard mission; fold in the
    // top-level result value when runStats didn't carry one.
    shardsEarned: Math.max(runStats.shardsEarned, earned),
    bestChain: Math.max(runStats.bestChain, bestChain),
  };
  const missionsOut = advanceMissions(save.missions, missionInput);

  const next = { ...save };
  next.stats = stats;
  next.missions = missionsOut.missions;
  // v5-M14 codex: the run's per-type kill tallies (every kill pipeline
  // feeds killsByType — see combat.js) and the elite counter bank into the
  // lifetime kills map here, so the CODEX counts survive every run end.
  next.kills = foldCodexKills(save.kills, runStats.killsByType,
    runStats.eliteKills);
  // Shards: the run's haul PLUS any mission rewards crossed this run (paid
  // exactly once here — a completed mission leaves the active list, so no
  // later fold can pay it again).
  next.shards = toCount(save.shards) + earned + missionsOut.bonusShards;
  next.bestChain = Math.max(toCount(save.bestChain), bestChain);
  if (daily) {
    // Daily: its own per-date record; the GLOBAL high score is untouched.
    const key = isValidDateKey(result.dailyKey) ? result.dailyKey : dailyKey();
    next.dailyBests = recordDailyBest(save.dailyBests, key, score);
  } else {
    next.highScore = Math.max(toCount(save.highScore), score);
  }
  return {
    save: next,
    completedMissions: missionsOut.completed,
    missionBonus: missionsOut.bonusShards,
  };
}
