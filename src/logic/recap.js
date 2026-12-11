// The Game Over run recap (v5-M13): PURE rules for the count-up summary the
// GameOver screen lands line by line — the recap lines themselves, the
// mid-animation text while a line's numbers are still counting up, and the
// "progress toward the next Hangar unlock" line. No Phaser, no storage, no
// clock: everything is a function of the run's payload and the folded save,
// so Node tests pin the exact formats.
//
// Line order (the contract): wave reached, kills by hue, best chain, damage
// taken, upgrades taken (icons), shards earned, time played. The Hangar
// unlock line lands after them.

import { SHIPS, isUnlocked, normalizeUnlocked } from './ships.js';
import { PERM_TRACKS, nextTierPrice } from './shop.js';

/** A plain object, or {} for anything hostile. */
function obj(raw) {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw : {};
}

/** A non-negative integer, or 0 for anything hostile. */
function toCount(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(Math.floor(raw), 0);
}

/** Clamp 0..1 (animation progress). */
function unit(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(Math.max(raw, 0), 1);
}

/**
 * Seconds as mm:ss (minutes zero-padded): 92 -> '01:32', 0/NaN/-5 -> '00:00'.
 * @param {*} totalSeconds
 * @returns {string}
 */
export function formatTime(totalSeconds) {
  const s = toCount(totalSeconds);
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

/**
 * The icon string for the upgrades line: one glyph per pick (repeat picks
 * repeat the glyph), capped so a long run cannot overflow the 540-wide base
 * — beyond the cap the row reads '<glyphs> +N' for the overflow. No picks:
 * 'UPGRADES  NONE'. `iconFor(id)` maps a card id to its glyph (the caller
 * supplies it from the card ICON_GLYPHS table so this module stays pure);
 * a null/missing glyph renders as '•'.
 * @param {object} picks card id -> count (a plain object)
 * @param {(id: string) => (string|null|undefined)} iconFor
 * @param {number} [cap=12] the most glyphs the row shows in full
 * @returns {string}
 */
export function upgradesText(picks, iconFor, cap = 12) {
  const ids = [];
  for (const [id, count] of Object.entries(obj(picks))) {
    const n = toCount(count);
    for (let i = 0; i < n; i += 1) ids.push(id);
  }
  if (ids.length === 0) return 'UPGRADES  NONE';
  const shown = ids.slice(0, cap);
  const glyphs = shown.map((id) => {
    const g = typeof iconFor === 'function' ? iconFor(id) : null;
    return typeof g === 'string' && g !== '' ? g : '\u2022';
  });
  const extra = ids.length - shown.length;
  return `UPGRADES  ${glyphs.join(' ')}${extra > 0 ? ` +${extra}` : ''}`;
}

/**
 * The recap lines for one finished run, in landing order. Every field is
 * optional and hostile input degrades to the zero/empty form — a partially
 * populated payload (an e2e goto, an old Game payload) still recaps.
 * @param {object} data {
 *   wave?, bestChain?, killsByHue? {magenta, cyan}, livesLost?,
 *   picks? {cardId: count}, shardsEarned?, totalShards?, runSeconds? }
 * @param {object} [opts] { iconFor?, iconCap? }
 * @returns {Array<{key: string, text: string, numbers: number[],
 *                  static?: boolean}>}
 *   `numbers` are the values the animation counts up (in text order);
 *   `static: true` rows render their final text immediately.
 */
export function buildRecap(data, opts) {
  const d = obj(data);
  const o = obj(opts);
  const kills = obj(d.killsByHue);
  const magenta = toCount(kills.magenta);
  const cyan = toCount(kills.cyan);
  const chain = toCount(d.bestChain);
  const livesLost = toCount(d.livesLost);
  const shards = toCount(d.shardsEarned);
  const seconds = toCount(d.runSeconds);
  const total = toCount(d.totalShards);
  const wave = toCount(d.wave);
  return [
    { key: 'wave', text: `WAVE REACHED ${wave}`, numbers: [wave] },
    {
      key: 'kills',
      text: `KILLS  MAGENTA ${magenta} / CYAN ${cyan}`,
      numbers: [magenta, cyan],
    },
    { key: 'chain', text: `RUN BEST CHAIN \u00D7${chain}`, numbers: [chain] },
    livesLost > 0
      ? { key: 'damage', text: `DAMAGE TAKEN \u00D7${livesLost}`, numbers: [livesLost] }
      : { key: 'damage', text: 'FLAWLESS \u2014 NO DAMAGE', numbers: [] },
    {
      key: 'upgrades',
      text: upgradesText(d.picks, o.iconFor, o.iconCap),
      numbers: [],
      static: true,
    },
    {
      key: 'shards',
      text: `SHARDS EARNED +${shards}`,
      numbers: [],
      static: true, // the shards e2e specs read this text right away
    },
    {
      key: 'total',
      text: `TOTAL: ${total}`,
      numbers: [],
      static: true,
    },
    { key: 'time', text: `TIME ${formatTime(seconds)}`, numbers: [seconds] },
  ];
}

/**
 * The row's text while it is still counting up: every number in the text is
 * scaled by the progress t (rounded), which lands exactly on the final text
 * at t = 1. Static rows and t >= 1 return the final text untouched.
 * @param {{text: string, numbers?: number[], static?: boolean}} row
 * @param {number} t 0..1
 * @returns {string}
 */
export function recapTextAt(row, t) {
  const r = obj(row);
  const text = typeof r.text === 'string' ? r.text : '';
  if (r.static === true || unit(t) >= 1) return text;
  const p = unit(t);
  // The TIME row scales the TOTAL SECONDS and re-formats, so the mm:ss
  // stays zero-padded and the minutes roll correctly mid-count.
  if (r.key === 'time') {
    const total = toCount(Array.isArray(r.numbers) ? r.numbers[0] : 0);
    return `TIME ${formatTime(Math.round(total * p))}`;
  }
  return text.replace(/\d+/g, (m) => String(Math.round(Number(m) * p)));
}

/**
 * The next thing to unlock in the Hangar: the CHEAPEST locked ship or
 * unmaxed permanent tier of the save (ships considered before perms on a
 * price tie; within a kind, catalog order). Pure — reads only the save's
 * shards/unlockedShips/perm.
 * @param {object} save the folded save
 * @returns {?{kind: 'ship'|'perm', id: string, name: string, price: number,
 *             remaining: number, shards: number}} null when everything is
 *   unlocked; `remaining` is the price minus the shards held (floored at 0).
 */
export function nextUnlock(save) {
  const s = obj(save);
  const shards = toCount(s.shards);
  const unlocked = normalizeUnlocked(s.unlockedShips);
  const perm = obj(s.perm);
  let best = null;
  const consider = (cand) => {
    if (cand && (best === null || cand.price < best.price)) best = cand;
  };
  for (const ship of SHIPS) {
    if (isUnlocked(unlocked, ship.id)) continue;
    consider({ kind: 'ship', id: ship.id, name: ship.name, price: ship.price });
  }
  for (const track of PERM_TRACKS) {
    const price = nextTierPrice(track.id, toCount(perm[track.id]));
    if (price === null) continue;
    consider({ kind: 'perm', id: track.id, name: track.name, price });
  }
  if (!best) return null;
  return { ...best, remaining: Math.max(best.price - shards, 0), shards };
}

/**
 * The GameOver unlock line: 'N SHARDS TO <NAME>' toward the cheapest locked
 * thing, 'READY TO UNLOCK <NAME>' when the save can already afford it, and
 * 'ALL UNLOCKED' when nothing is left to buy.
 * @param {object} save the folded save
 * @returns {string}
 */
export function nextUnlockLine(save) {
  const u = nextUnlock(save);
  if (!u) return 'ALL UNLOCKED';
  if (u.remaining <= 0) return `READY TO UNLOCK ${u.name.toUpperCase()}`;
  return `${u.remaining} SHARDS TO ${u.name.toUpperCase()}`;
}