// v4-M7 first-encounter enemy callouts (DESIGN.md "v4-M7"): the first time
// a SAVE meets each enemy type that needs explaining, a short label pops
// over it — the type's NAME plus one handling line — shown for CALLOUT_MS.
// The met list persists per save as `metEnemies` (rides the v3 payload;
// see src/logic/save.js). Everything here is PURE data + tiny helpers, so
// the table, the starter rule and the sanitization are testable in Node and
// the scene never hardcodes a callout string.
import { ENEMY_TYPES, ENEMY_STATS } from './enemyTypes.js';

/** How long a callout stays on screen (ms) — DESIGN: 2.2 s. */
export const CALLOUT_MS = 2200;

/** The met-list id for the elite callout (elites are a FLAG, not a type). */
export const ELITE_CALLOUT_ID = 'elite';

/**
 * The callout table (DESIGN.md "v4-M7", verbatim). Keyed by the met-list id:
 * an enemy type id, or 'elite' for the first ELITE (elites exist from
 * wave 10 — src/logic/enemyTypes.js rollElite). These strings are ALSO the
 * How To Play "ENEMIES" lines for these types.
 */
export const ENEMY_CALLOUTS = {
  flinker: 'FLINKER — IT FLIPS HUE. SHOOT ON THE MATCH',
  guardian: 'GUARDIAN — SHIELDS ITS ALLY. KILL IT FIRST',
  miner: 'MINER — DROPS MINES. KEEP MOVING',
  [ELITE_CALLOUT_ID]: "ELITE — TOUGHER AND FASTER. IT'S WORTH IT",
};

/**
 * Short lines for the types WITHOUT a callout (the starters): the How To
 * Play "ENEMIES" section lists met types PLUS the starters, so every
 * starter needs a one-liner too. Same format as the callouts.
 */
export const ENEMY_BLURBS = {
  diver: 'DIVER — DIPS OUT AND SWOOPS',
  sniper: 'SNIPER — HOLDS BACK, FIRES AIMED SHOTS',
  tank: 'TANK — ARMORED. TAKES EXTRA HITS',
  splitter: 'SPLITTER — BREAKS INTO SPLITLINGS',
  kamikaze: 'KAMIKAZE — ONE FAST STRAIGHT RAM',
  splitling: 'SPLITLING — A SPLITTER CHILD. QUICK',
};

/**
 * The STARTER rule (documented decision): a starter is a type whose
 * firstWave is <= 5 — with the current balance table that is EXACTLY the
 * original six (diver, splitling, sniper, kamikaze, tank, splitter), the
 * types wave 1-5 already fielded before the v3 M5 trio arrived. Derived
 * from ENEMY_STATS, so a future early type joins the starters for free.
 */
export const STARTER_ENEMY_IDS = ENEMY_TYPES.filter(
  (id) => ENEMY_STATS[id].firstWave <= 5);

/**
 * Display order for the non-starter entries of the How To Play section:
 * the v3 M5 trio in their first-wave order, the elite last.
 */
export const CALLOUT_ORDER = ['flinker', 'guardian', 'miner', ELITE_CALLOUT_ID];

/** Every id the met list may hold: the enemy types plus 'elite'. */
export const KNOWN_MET_IDS = [...ENEMY_TYPES, ELITE_CALLOUT_ID];

/**
 * Sanitise a raw metEnemies value from a save (hostile-safe, pure): must be
 * an array; keep only known ids (enemy type ids + 'elite'), dedupe, first
 * occurrence wins. Anything else (string, number, object, null) → [].
 * @param {*} raw
 * @returns {string[]} a fresh, clean array
 */
export function sanitizeMetEnemies(raw) {
  if (!Array.isArray(raw)) return [];
  const known = new Set(KNOWN_MET_IDS);
  const seen = new Set();
  for (const id of raw) {
    if (typeof id === 'string' && known.has(id)) seen.add(id);
  }
  return [...seen];
}

/**
 * Is this id already marked met? (Hostile-safe: a non-array met list is
 * simply "nothing met".)
 * @param {*} met a save's metEnemies value
 * @param {string} id
 * @returns {boolean}
 */
export function isMet(met, id) {
  return Array.isArray(met) && met.includes(id);
}

/**
 * Mark one id met (pure): returns a NEW sanitised array with `id` in it.
 * An id that is not a known id is dropped (the list comes back unchanged
 * but still clean).
 * @param {*} met a save's metEnemies value
 * @param {string} id an enemy type id or 'elite'
 * @returns {string[]} the new met list
 */
export function markMet(met, id) {
  return sanitizeMetEnemies([...sanitizeMetEnemies(met), id]);
}

/**
 * The callout key for one spawned enemy: an ELITE always reports 'elite'
 * (its ring is the thing to explain, whatever type it rides); otherwise
 * the type's own id, but ONLY for types with a callout line — starters and
 * unknown ids return null (no callout, nothing to mark).
 * @param {string} type enemy type id
 * @param {boolean} [elite=false] the spawn rolled elite
 * @returns {?string} 'flinker' | 'guardian' | 'miner' | 'elite' | null
 */
export function calloutKeyFor(type, elite = false) {
  if (elite === true) return ELITE_CALLOUT_ID;
  return Object.hasOwn(ENEMY_CALLOUTS, type) ? type : null;
}

/**
 * The one-liner shown for a callout / listed for a type: the callout when
 * there is one, the starter blurb otherwise, null for unknown ids.
 * @param {string} id a met-list id
 * @returns {?string}
 */
export function enemyLineFor(id) {
  return ENEMY_CALLOUTS[id] ?? ENEMY_BLURBS[id] ?? null;
}

/**
 * The How To Play "ENEMIES" section lines: the STARTERS (always — see
 * STARTER_ENEMY_IDS) followed by the met non-starters in CALLOUT_ORDER.
 * A met list holding unknown ids (impossible after sanitization, but the
 * section must never show junk) contributes nothing extra.
 * @param {*} metEnemies a save's metEnemies value
 * @returns {string[]} fresh lines
 */
export function enemySectionLines(metEnemies) {
  const met = new Set(sanitizeMetEnemies(metEnemies));
  const ids = [...STARTER_ENEMY_IDS];
  for (const id of CALLOUT_ORDER) {
    if (met.has(id) && !ids.includes(id)) ids.push(id);
  }
  const lines = [];
  for (const id of ids) {
    const line = enemyLineFor(id);
    if (line) lines.push(line);
  }
  return lines;
}