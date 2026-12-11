// v5-M14 CODEX (DESIGN "M14"): the catalog of everything the player has met
// — every enemy type (including M7's four) plus the elite flag, all eight
// bosses of the rotation, and every wave modifier. The screen
// (src/scenes/Codex.js) is a pure renderer over this module: the entry
// order, the one-liners, the met rules and the save-field sanitization all
// live here so they stay Node-testable and the scene never hardcodes a
// string or a rule.
//
// SAVE CONTRACT (AGENTS.md "Saves are sacred"): the codex fields RIDE the
// current save format with per-field defaults — no SAVE_KEY change, no
// version bump:
// - `metBosses`: boss ids this save has beaten (same shape as metEnemies);
// - `metModifiers`: modifier ids a wave has run with;
// - `kills`: lifetime kill counts keyed by enemy type id (plus 'elite');
// - `bossBestTimes`: best kill time in SECONDS keyed by boss id (absent =
//   never beaten).
// A save written before M14 sanitizes to the defaults (empty lists/maps)
// with nothing lost; hostile values degrade field by field like everything
// else in src/logic/save.js.
import { ENEMY_TYPES } from './enemyTypes.js';
import { BOSS_ROTATION, BOSS_DEFS, BOSS_HINTS } from './bosses.js';
import { MODIFIER_IDS, MODIFIERS } from './modifiers.js';
import { ELITE_CALLOUT_ID, STARTER_ENEMY_IDS, enemyLineFor } from './callouts.js';

/** Codex entries per page on every screen (3 columns x 2 rows). */
export const CODEX_PAGE_SIZE = 6;

/** Upper bound for a stored best kill time (seconds): 24 h — a real fight
 *  is measured in tens of seconds; anything past the cap is hostile. */
export const BOSS_TIME_CAP_S = 86400;

/**
 * The modifier one-liners (the boss lines come from BOSS_HINTS and the
 * enemy lines from src/logic/callouts.js — no new tables there). Kept to
 * the ~32-char budget with original wording.
 */
export const MODIFIER_LINES = {
  swiftWinds: 'DIVES RUN 40% FASTER — REACT FASTER',
  mirrorHue: 'HUE ROLES SWAP — TRUST THE COLORS',
  shardRush: 'DOUBLE SHARDS — BIGGER HAUL, SAME RISK',
  ironRain: 'FASTER ENEMY FIRE — STAY ALWAYS MOVING',
};

/** The ids the `kills` map may hold: every enemy type plus 'elite'. */
export const KNOWN_KILL_IDS = [...ENEMY_TYPES, ELITE_CALLOUT_ID];

/**
 * The full codex entry list, in display order: the enemy types (roster
 * order) with the elite entry after them, then the eight-boss rotation,
 * then the four modifiers. Pure data — the scene pages over it.
 * @returns {Array<{kind: string, id: string, name: string,
 *                  line: ?string}>}
 */
export function codexEntries() {
  const entries = [];
  for (const id of ENEMY_TYPES) {
    entries.push({
      kind: 'enemy', id, name: id.toUpperCase(),
      line: enemyLineFor(id),
    });
  }
  entries.push({
    kind: 'enemy', id: ELITE_CALLOUT_ID, name: 'ELITE',
    line: enemyLineFor(ELITE_CALLOUT_ID),
  });
  for (const id of BOSS_ROTATION) {
    entries.push({
      kind: 'boss', id, name: BOSS_DEFS[id].name,
      line: BOSS_HINTS[id] ?? null,
    });
  }
  for (const id of MODIFIER_IDS) {
    entries.push({
      kind: 'modifier', id, name: MODIFIERS[id].name,
      line: MODIFIER_LINES[id] ?? null,
    });
  }
  return entries;
}

// --- sanitizers (hostile-safe, pure — the same doctrine as save.js) --------

/** Non-negative integer, or 0 for anything hostile (local copy: save.js
 *  keeps its own private toCount; the codex must not reach into it). */
function toCount(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(Math.max(Math.floor(raw), 0), Number.MAX_SAFE_INTEGER);
}

/** Plain-object check (arrays and null are not objects here). */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Sanitize a raw id list against a known-id set (the metEnemies pattern):
 * must be an array, keep known ids only, dedupe, first occurrence wins.
 * @param {*} raw
 * @param {Set<string>} known
 * @returns {string[]}
 */
function sanitizeIdList(raw, known) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  for (const id of raw) {
    if (typeof id === 'string' && known.has(id)) seen.add(id);
  }
  return [...seen];
}

/** Known boss ids (the rotation). */
export const KNOWN_BOSS_CODEX_IDS = new Set(BOSS_ROTATION);

/** Known modifier ids. */
export const KNOWN_MODIFIER_IDS = new Set(MODIFIER_IDS);

/**
 * Sanitize a raw `metBosses` value: known boss ids, deduped (anything else
 * — string, number, object, unknown id — degrades away).
 * @param {*} raw
 * @returns {string[]}
 */
export function sanitizeMetBosses(raw) {
  return sanitizeIdList(raw, KNOWN_BOSS_CODEX_IDS);
}

/**
 * Sanitize a raw `metModifiers` value: known modifier ids, deduped.
 * @param {*} raw
 * @returns {string[]}
 */
export function sanitizeMetModifiers(raw) {
  return sanitizeIdList(raw, KNOWN_MODIFIER_IDS);
}

/**
 * Sanitize a raw `kills` map: one non-negative integer per known kill id
 * (every enemy type + 'elite'), unknown keys dropped, missing keys 0.
 * @param {*} raw
 * @returns {Object<string, number>}
 */
export function sanitizeKills(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const out = {};
  for (const id of KNOWN_KILL_IDS) out[id] = toCount(src[id]);
  return out;
}

/**
 * Sanitize a raw `bossBestTimes` map: per boss id keep a FINITE number in
 * [0, BOSS_TIME_CAP_S] (fractional seconds ride through — a kill can land
 * mid-frame); hostile values (negative, NaN, Infinity, strings, unknown
 * ids) are dropped so "absent" keeps meaning "never beaten". Missing ids
 * stay absent (an empty map = no recorded times).
 * @param {*} raw
 * @returns {Object<string, number>}
 */
export function sanitizeBossBestTimes(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const out = {};
  for (const id of BOSS_ROTATION) {
    const v = src[id];
    if (typeof v === 'number' && Number.isFinite(v)
      && v >= 0 && v <= BOSS_TIME_CAP_S) {
      out[id] = v;
    }
  }
  return out;
}

// --- recording (pure: every function returns a NEW save-shaped object) -----

/**
 * Mark one boss id met (pure, metEnemies pattern): unknown ids are
 * dropped, a duplicate is a no-op copy.
 * @param {string[]} met a save's metBosses value
 * @param {string} id a boss id
 * @returns {string[]} the new list
 */
export function markBossMet(met, id) {
  const next = sanitizeMetBosses([...sanitizeMetBosses(met), id]);
  return next;
}

/**
 * Mark one modifier id met (pure): unknown ids are dropped.
 * @param {string[]} met a save's metModifiers value
 * @param {string} id a modifier id
 * @returns {string[]} the new list
 */
export function markModifierMet(met, id) {
  return sanitizeIdList([...sanitizeIdList(met, KNOWN_MODIFIER_IDS), id],
    KNOWN_MODIFIER_IDS);
}

/**
 * Fold one run's kill tallies into a save's lifetime `kills` map (pure):
 * the per-type counts from runStats.killsByType (every kill pipeline —
 * bullets, chain arcs, overflow carries, shockwaves, rams, the binary
 * pair partner, the debug seams — feeds it, see combat.js) plus the elite
 * tally. Unknown ids are dropped; missing inputs count as zero.
 * @param {Object<string, number>} kills a save's kills value
 * @param {Object<string, number>} killsByType runStats.killsByType
 * @param {number} eliteKills runStats.eliteKills
 * @returns {Object<string, number>} the new kills map
 */
export function foldCodexKills(kills, killsByType, eliteKills) {
  const base = sanitizeKills(kills);
  const byType = isPlainObject(killsByType) ? killsByType : {};
  for (const id of ENEMY_TYPES) {
    base[id] += toCount(byType[id]);
  }
  base[ELITE_CALLOUT_ID] += toCount(eliteKills);
  return base;
}

/**
 * Record a won boss fight (pure): the id joins metBosses and its time
 * becomes the new best when it BEATS the stored one (first win always
 * records; a slower rematch never lowers the best). An unknown boss id
 * records nothing. `seconds` may be null/undefined (the fight was not
 * timed — e.g. an odd debug path): the met mark still lands.
 * @param {object} save a save-shaped object
 * @param {string} id a boss id
 * @param {?number} seconds the fight duration in seconds
 * @returns {object} the updated save (a new object; input untouched)
 */
export function recordBossVictory(save, id, seconds) {
  if (!KNOWN_BOSS_CODEX_IDS.has(id)) return { ...save };
  const next = { ...save };
  next.metBosses = markBossMet(save.metBosses, id);
  const times = sanitizeBossBestTimes(save.bossBestTimes);
  if (typeof seconds === 'number' && Number.isFinite(seconds)
    && seconds >= 0 && seconds <= BOSS_TIME_CAP_S) {
    const prev = times[id];
    if (prev === undefined || seconds < prev) times[id] = seconds;
    next.bossBestTimes = times;
  }
  return next;
}

/**
 * Mark a modifier met on a save-shaped object (pure).
 * @param {object} save
 * @param {string} id a modifier id
 * @returns {object} the updated save
 */
export function withModifierMet(save, id) {
  return { ...save, metModifiers: markModifierMet(save.metModifiers, id) };
}

// --- display helpers ---------------------------------------------------------

/**
 * Format a boss best-kill time: whole seconds under a minute read "42s",
 * a minute or more "1:24" (m:ss). Null / hostile / over-cap reads "—".
 * @param {?number} seconds
 * @returns {string}
 */
export function formatKillTime(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)
    || seconds < 0 || seconds > BOSS_TIME_CAP_S) {
    return '—';
  }
  const total = Math.floor(seconds);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Is an ENEMY entry met on this save? The six starter types are met BY
 * DEFINITION (How To Play lists them on a fresh save too — the same
 * doctrine); every other type rides the save's `metEnemies` list (the
 * first-encounter callout list), and 'elite' is a metEnemies id.
 * @param {object} save
 * @param {string} id an enemy type id or 'elite'
 * @returns {boolean}
 */
export function isEnemyMet(save, id) {
  if (id === ELITE_CALLOUT_ID) {
    return Array.isArray(save.metEnemies) && save.metEnemies.includes(id);
  }
  if (STARTER_ENEMY_IDS.includes(id)) return true;
  return Array.isArray(save.metEnemies) && save.metEnemies.includes(id);
}

/**
 * The codex as a VIEW: every entry annotated with its met state and its
 * counters — `count` (destroyed N; bosses read the lifetime stats.bosses
 * tally, modifiers carry none) and `best` (the boss best kill time in
 * seconds, or undefined). Pure: the scene renders this verbatim.
 * @param {object} save
 * @returns {Array<{kind: string, id: string, name: string, line: ?string,
 *                  met: boolean, count: ?number, best: ?number}>}
 */
export function codexView(save) {
  const kills = sanitizeKills(save.kills);
  const times = sanitizeBossBestTimes(save.bossBestTimes);
  return codexEntries().map((e) => {
    if (e.kind === 'enemy') {
      return { ...e, met: isEnemyMet(save, e.id), count: kills[e.id],
        best: undefined };
    }
    if (e.kind === 'boss') {
      return {
        ...e,
        met: Array.isArray(save.metBosses) && save.metBosses.includes(e.id),
        count: toCount(save.stats?.bosses?.[e.id]),
        best: times[e.id],
      };
    }
    return {
      ...e,
      met: Array.isArray(save.metModifiers)
        && save.metModifiers.includes(e.id),
      count: null, best: undefined,
    };
  });
}