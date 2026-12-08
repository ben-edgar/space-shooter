// Save data shape AND persistence (v2, milestone 3). This file owns the
// FORMAT: the localStorage key, the version number, a defensive default save,
// and the load/save/migrate logic. Storage is injected (like highscore.js) so
// every read and write is wrapped and Node tests never need localStorage:
// missing keys, corrupt JSON, wrong/old versions and hostile field values all
// degrade to sane defaults, never a crash. The v1 'huebreaker.highscore' key
// is read once (via parseHighScore) and folded into the save's highScore; the
// old key is never written to or deleted.

import { STARTER_SHIP_ID, normalizeUnlocked } from './ships.js';
import { PERM_TRACKS, COSMETICS, DEFAULT_COSMETICS } from './shop.js';
import { HIGH_SCORE_KEY, parseHighScore } from './highscore.js';

/** localStorage key for the v2 save. */
export const SAVE_KEY = 'huebreaker.save.v2';

/** v1's high-score key (re-exported from highscore.js; fold-in reads it). */
export const V1_HIGH_SCORE_KEY = HIGH_SCORE_KEY;

/** Current save format version. */
export const SAVE_VERSION = 2;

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
    settings: { volume: 0.8, musicVolume: 0.6, screenShake: true },
    // Best hue chain ever (v3-M7): rides the v2 format (no version bump —
    // older saves simply sanitize to 0).
    bestChain: 0,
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

  // Settings: volume and musicVolume real numbers clamped to 0..1;
  // screenShake a real boolean. musicVolume (v3-M9) rides the v2 format
  // (no version bump): saves without the field sanitise to the default.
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
    screenShake: typeof rawSettings.screenShake === 'boolean'
      ? rawSettings.screenShake
      : fresh.settings.screenShake,
  };

  // highScore is folded in by the caller (it depends on the v1 key).
  save.highScore = toCount(raw.highScore);
  // Best hue chain (v3-M7): a non-negative integer like every other count;
  // saves without the field (all v2 saves written before M7) get 0.
  save.bestChain = toCount(raw.bestChain);
  return save;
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
 * bestChain (v3-M7) only rises too.
 * @param {object} save the current save
 * @param {{score?: number, shardsEarned?: number, bestChain?: number}} result
 *        the run's results
 * @returns {object} the updated save
 */
export function recordRunResult(save, result) {
  const score = toCount(result && result.score);
  const earned = toCount(result && result.shardsEarned);
  const bestChain = toCount(result && result.bestChain);
  const next = { ...save };
  next.highScore = Math.max(toCount(save.highScore), score);
  next.shards = toCount(save.shards) + earned;
  next.bestChain = Math.max(toCount(save.bestChain), bestChain);
  return next;
}
