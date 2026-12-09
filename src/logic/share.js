// Share-text rules (v4-M10): the one-line summary a finished run posts to
// friends. PURE — no Phaser, no navigator, no clock side channels beyond the
// daily fallback below — so Node tests pin the exact format.
//
// Format (segments joined with ' — ', em dash with spaces):
//   normal: HUEBREAKER — WAVE 14 — 48,210 PTS — BEST CHAIN ×9 — WASP
//   daily:  HUEBREAKER DAILY 2026-12-08 — WAVE 14 — 48,210 PTS — ...
// followed by a newline and the page address with the query (and fragment)
// stripped — the href is PASSED IN, never read from window.location here.
//
// Rules decided and documented here (task: "pick one and document"):
// - score: thousands separators, en-US style (48,210), via toLocaleString;
//   missing/hostile → 0.
// - wave: the wave REACHED (the run's bestWave); missing/hostile → 0.
// - best chain: ×N only when N > 0. A run that never chained (×0) OMITS the
//   segment — "BEST CHAIN ×0" says nothing a friend cares about, and the
//   same rule covers a missing chain field.
// - ship: the ship's display name uppercased; missing or unknown id OMITS
//   the segment (never the starter's name for an unknown id).
// - daily date: the run's 'YYYY-MM-DD' key; a daily without a valid key
//   falls back to today's key (same default as src/logic/daily.js callers).
// - never throws, never prints "undefined"/"NaN": every field degrades.

import { isShipId, shipById } from './ships.js';
import { isValidDateKey, dailyKey } from './daily.js';

/** A non-negative integer, or 0 for anything hostile. */
function toCount(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(Math.floor(raw), 0);
}

/**
 * Strip the query string AND the fragment from a page address: everything
 * from the first '?' or '#' onward goes. Non-string/empty/hostile input →
 * '' (the caller then omits the URL line).
 * @param {*} href
 * @returns {string}
 */
export function stripQuery(href) {
  if (typeof href !== 'string') return '';
  const cut = href.search(/[?#]/);
  return (cut === -1 ? href : href.slice(0, cut)).trim();
}

/**
 * The share text for one finished run.
 * @param {object} result {
 *   score?: number, wave?: number, bestChain?: number,
 *   shipId?: string, daily?: boolean, dailyKey?: string }
 *   Every field is optional; hostile/missing values degrade (see header).
 * @param {*} href the page address to append (query stripped); non-string →
 *   no URL line.
 * @returns {string} one or two lines; never throws.
 */
export function shareText(result, href) {
  const r = typeof result === 'object' && result !== null ? result : {};

  const head = r.daily === true
    ? `HUEBREAKER DAILY ${isValidDateKey(r.dailyKey) ? r.dailyKey : dailyKey()}`
    : 'HUEBREAKER';
  const segments = [
    head,
    `WAVE ${toCount(r.wave)}`,
    `${toCount(r.score).toLocaleString('en-US')} PTS`,
  ];
  const chain = toCount(r.bestChain);
  if (chain > 0) segments.push(`BEST CHAIN ×${chain}`);
  if (typeof r.shipId === 'string' && isShipId(r.shipId)) {
    segments.push(shipById(r.shipId).name.toUpperCase());
  }

  let out = segments.join(' — ');
  const url = stripQuery(href);
  if (url) out += `\n${url}`;
  return out;
}