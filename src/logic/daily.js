// Daily run rules (v3-M10, DESIGN.md "v3-M10"): one fixed challenge per
// calendar day. PURE — no Phaser, no Date side channels beyond the callers'
// own clock: the seed, the fixed ship and the per-date best-score bookkeeping
// are all plain functions of the 'YYYY-MM-DD' key, so Node tests pin them
// exactly. The seed is a stable 32-bit FNV-1a hash of the date string (never
// a platform hash — the same date must seed the same run everywhere).

import { SHIPS, STARTER_SHIP_ID } from './ships.js';

/** How many past daily bests the save keeps (DESIGN: "last 7 kept"). */
export const DAILY_BESTS_KEPT = 7;

/** The 'YYYY-MM-DD' key shape (no stricter real-date check here). */
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A non-negative integer, or 0 for anything hostile (same doctrine as
 * save.js: NaN, Infinity, negatives, fractions and non-numbers all → 0).
 */
function toCount(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(Math.max(Math.floor(raw), 0), Number.MAX_SAFE_INTEGER);
}

/**
 * The daily key for a date: 'YYYY-MM-DD' in the LOCAL calendar (a daily must
 * flip at local midnight — the player's day, not UTC's). Accepts a Date or
 * anything Date-coercible; invalid values fall back to today.
 * @param {Date} [date=new Date()]
 * @returns {string} 'YYYY-MM-DD'
 */
export function dailyKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const t = Number.isFinite(d.getTime()) ? d : new Date();
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, '0');
  const day = String(t.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Is `s` a well-formed 'YYYY-MM-DD' key (real month/day ranges)? Used to
 * sanitise stored dailyBests keys — anything else is dropped.
 * @param {*} s
 * @returns {boolean}
 */
export function isValidDateKey(s) {
  if (typeof s !== 'string' || !DATE_KEY_RE.test(s)) return false;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  const d = Number(s.slice(8, 10));
  return m >= 1 && m <= 12 && d >= 1 && d <= 31;
}

/**
 * The day of year (1..366) for a 'YYYY-MM-DD' key, computed in UTC so no
 * local timezone or DST rule can shift the index. Invalid keys → 1.
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {number}
 */
export function dayOfYear(dateStr) {
  if (!isValidDateKey(dateStr)) return 1;
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  const dayStart = Date.UTC(y, m - 1, d);
  const yearStart = Date.UTC(y, 0, 1);
  if (!Number.isFinite(dayStart) || !Number.isFinite(yearStart)) return 1;
  return Math.round((dayStart - yearStart) / 86400000) + 1;
}

/**
 * A stable 32-bit FNV-1a hash of a string, as an unsigned integer. Same
 * input → same output on every platform (unlike any built-in hash).
 * @param {string} str
 * @returns {number} 0 .. 2^32-1
 */
export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The daily seed: hash(YYYY-MM-DD). The run's randomness (and anything else
 * that wants "today's number") derives from this, never from the clock.
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {number} an unsigned 32-bit integer
 */
export function dailySeed(dateStr) {
  return hashString(dateStr);
}

/**
 * Resolve the seed for a run's RNG channels (pure, so the selection rule is
 * unit-tested): an explicit debug seed (?seed=N) ALWAYS wins; otherwise a
 * DAILY run falls back to the stable dailySeed(dateKey) — every player gets
 * the SAME run that day; otherwise null (the run uses Math.random).
 * @param {*} explicitSeed the ?seed= value as a number, or null/undefined
 * @param {boolean} isDaily is this run a daily?
 * @param {string} [dateKey] the run's 'YYYY-MM-DD' key (invalid/absent → today)
 * @returns {number|null} the seed, or null when the run is unseeded
 */
export function resolveRunSeed(explicitSeed, isDaily, dateKey) {
  if (typeof explicitSeed === 'number' && Number.isFinite(explicitSeed)) {
    return Math.floor(explicitSeed);
  }
  if (isDaily) {
    return dailySeed(isValidDateKey(dateKey) ? dateKey : dailyKey());
  }
  return null;
}

/**
 * The ship today's daily flies: the four hulls rotate by day of year
 * (`dayOfYear % 4`, DESIGN v3-M10) — every hull is considered owned FOR the
 * daily (no unlock check, nothing persisted).
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {string} a src/logic/ships.js id
 */
export function dailyShipId(dateStr) {
  if (!isValidDateKey(dateStr)) return STARTER_SHIP_ID;
  return SHIPS[dayOfYear(dateStr) % SHIPS.length].id;
}

/**
 * Sanitise a stored dailyBests object: keep only well-formed date keys with
 * non-negative-integer scores (hostile values → 0), then keep the LAST
 * DAILY_BESTS_KEPT dates (lexicographic order IS chronological for
 * 'YYYY-MM-DD').
 * @param {*} raw whatever the save held
 * @returns {Object<string, number>}
 */
export function sanitizeDailyBests(raw) {
  const out = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return out;
  }
  const keys = Object.keys(raw)
    .filter(isValidDateKey)
    .sort()
    .slice(-DAILY_BESTS_KEPT);
  for (const key of keys) {
    out[key] = toCount(raw[key]);
  }
  return out;
}

/**
 * Fold one finished daily run's score into the dailyBests map (pure):
 * the date's entry only ever rises, and the map never grows past the last
 * DAILY_BESTS_KEPT dates.
 * @param {Object<string, number>} bests the current dailyBests
 * @param {string} dateStr 'YYYY-MM-DD'
 * @param {number} score the run's score (sanitised here too)
 * @returns {Object<string, number>} the updated map (new object)
 */
export function recordDailyBest(bests, dateStr, score) {
  const key = isValidDateKey(dateStr) ? dateStr : dailyKey();
  const next = sanitizeDailyBests(bests);
  next[key] = Math.max(toCount(next[key]), toCount(score));
  return sanitizeDailyBests(next);
}