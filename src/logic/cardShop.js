// Card-screen shop rules (v3 M3): REROLL and LOCK as PURE functions over
// plain state, so the card screen wiring (src/scenes/game/cards.js +
// src/ui/upgradeCards.js) stays thin and everything here is Node-testable.
//
// Rules (DESIGN.md v3-M3):
// - REROLL costs 10 x 2^uses shards in the run: 10, 20, 40, 80 — capped
//   at 80 from the 4th use on. It redraws the 3 offered cards (fresh
//   draft, rng-injected) and bumps the run's use counter.
// - LOCK costs 10 shards and keeps ONE offered card until the next pick
//   screen: the locked card is carried to the front of the next draft and
//   the remaining slots refill around it.
// Both need shards; the scene wires buttons + R/L keys onto these.

import { draftUpgrades, cardFor, takeUpgrade } from './upgrades.js';

/** Shards a LOCK costs (flat). */
export const LOCK_COST = 10;
/** First REROLL price; each use doubles it. */
export const REROLL_BASE = 10;
/** Reroll price ceiling (10, 20, 40, 80, 80, ...). */
export const REROLL_CAP = 80;

/**
 * The reroll price for the `usesInRun`-th previous reroll of this run:
 * min(80, 10 x 2^uses).
 * @param {number} [usesInRun=0] rerolls already used this run
 * @returns {number}
 */
export function rerollCost(usesInRun = 0) {
  const u = Math.max(0, Math.floor(Number(usesInRun)) || 0);
  return Math.min(REROLL_CAP, REROLL_BASE * 2 ** u);
}

/** True when `shards` can pay for the next reroll of this run. */
export function canReroll(shards, usesInRun = 0) {
  return Number.isFinite(shards) && shards >= rerollCost(usesInRun);
}

/** True when `shards` can pay for a lock. */
export function canLock(shards) {
  return Number.isFinite(shards) && shards >= LOCK_COST;
}

/**
 * Apply a reroll: redraw `count` cards on the given rng channel and spend
 * the reroll cost. Returns null when the player can't afford it or the
 * pool is empty (nothing to redraw into) — the scene keeps the old cards.
 * @param {object} opts
 * @param {number} opts.shards the run's shard balance
 * @param {number} [opts.usesInRun=0] rerolls used so far this run
 * @param {Object<string, number>} [opts.stacks] run upgrade levels
 * @param {number} [opts.wave=0] current wave (rarity curve)
 * @param {() => number} [opts.rng=Math.random] the card-rng channel
 * @param {number} [opts.count=3]
 * @param {boolean} [opts.touch=false] v5-M4: touch run — speedOnly cards
 *        (Thrust) stay out of the redrawn draft for the whole run
 * @returns {{cards: object[], shards: number, usesInRun: number,
 *            cost: number}|null}
 */
export function applyReroll({
  shards, usesInRun = 0, stacks = {}, wave = 0, rng = Math.random, count = 3,
  touch = false,
} = {}) {
  const cost = rerollCost(usesInRun);
  if (!canReroll(shards, usesInRun)) return null;
  const cards = draftUpgrades({ count, stacks, wave, rng, touch });
  if (cards.length === 0) return null;
  return {
    cards,
    shards: shards - cost,
    usesInRun: usesInRun + 1,
    cost,
  };
}

/**
 * Apply a lock on offered card `index`: spend LOCK_COST and return the
 * locked card so the screen can carry it to the next pick screen. Null
 * when the index is bogus or the player can't afford it.
 * @param {object} opts
 * @param {object[]} opts.cards the currently offered cards
 * @param {number} opts.index which offered card to lock
 * @param {number} opts.shards the run's shard balance
 * @returns {{card: object, lockedId: string, shards: number}|null}
 */
export function applyLock({ cards, index, shards } = {}) {
  const card = Array.isArray(cards) ? cards[index] : null;
  if (!card) return null;
  if (!canLock(shards)) return null;
  return { card, lockedId: card.id, shards: shards - LOCK_COST };
}

/**
 * Carry a locked card into the NEXT pick screen: the locked card leads and
 * the remaining slots refill from a fresh draft (locked id excluded, same
 * rng channel), deduped. If the locked id is somehow no longer in the pool
 * the rest simply fills the screen.
 * @param {object} opts
 * @param {string} opts.lockedId the carried card's id
 * @param {Object<string, number>} [opts.stacks] run upgrade levels
 * @param {number} [opts.wave=0]
 * @param {() => number} [opts.rng=Math.random]
 * @param {number} [opts.count=3]
 * @param {boolean} [opts.touch=false] v5-M4: touch run — the refill draft
 *        keeps speedOnly cards out
 * @returns {object[]} `count` distinct cards, locked one first
 */
export function carryLockedCard({
  lockedId, stacks = {}, wave = 0, rng = Math.random, count = 3, touch = false,
} = {}) {
  const locked = cardFor(lockedId, stacks);
  const rest = locked
    ? draftUpgrades({ count, stacks, wave, rng, touch }).filter((c) => c.id !== lockedId)
    : draftUpgrades({ count, stacks, wave, rng, touch });
  const cards = locked ? [locked, ...rest] : rest;
  return cards.slice(0, count);
}

/**
 * Convenience for the scene: the whole card-screen shard bookkeeping in
 * one pure step — take the pick (level up) and return the new shard
 * balance after optional reroll/lock spends that already happened. Pure
 * passthrough so the scene never re-implements the clamp.
 * @param {Object<string, number>} stacks
 * @param {string} id the picked card's id
 * @returns {Object<string, number>}
 */
export function applyPick(stacks, id) {
  return takeUpgrade(stacks, id);
}