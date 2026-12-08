// Shard economy rules (v2): drops, values, run totals. Pure and rng-injected
// so tests are deterministic. Drop chance and base value come from
// enemyTypes.js; run upgrades (Scavenger, Wealth) and permanent upgrades
// (Scavenger track) modify them here so the math lives in one place.

import { statsFor, effectiveStats } from './enemyTypes.js';

/**
 * Shards dropped when an enemy of `type` dies.
 * @param {string} type enemy type id
 * @param {() => number} rng uniform [0,1)
 * @param {object} [mods]
 * @param {number} [mods.dropBonus=0] extra drop chance (Scavenger, additive, e.g. 0.1)
 * @param {number} [mods.valueBonus=0] extra shards per drop (Wealth, additive)
 * @param {boolean} [mods.elite=false] the enemy was an ELITE (v3 M5):
 *        dropChance ×1.5 (cap 1) and shardValue +2 on top of the mods
 * @returns {number} shards dropped (0 when nothing drops)
 */
export function rollDrop(type, rng = Math.random, mods = {}) {
  const elite = mods.elite === true;
  const stats = elite ? effectiveStats(type, true) : statsFor(type);
  const chance = Math.min(1, stats.dropChance + (mods.dropBonus ?? 0));
  if (rng() >= chance) return 0;
  return Math.max(1, stats.shardValue + (mods.valueBonus ?? 0));
}

/**
 * Add a run's earned shards to a balance.
 * @param {number} total
 * @param {number} earned non-negative integer
 * @returns {number} new total
 */
export function addShards(total, earned) {
  const t = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const e = Number.isFinite(earned) && earned > 0 ? Math.floor(earned) : 0;
  return t + e;
}

/**
 * Can the player afford something?
 * @param {number} balance
 * @param {number} price
 * @returns {boolean}
 */
export function canAfford(balance, price) {
  return Number.isFinite(balance) && balance >= price;
}

/**
 * Spend if affordable: returns null when the balance can't cover the price,
 * otherwise the new balance (the price is never subtracted twice — callers
 * record the purchase themselves).
 * @param {number} balance
 * @param {number} price
 * @returns {number|null} new balance, or null when unaffordable
 */
export function trySpend(balance, price) {
  if (!canAfford(balance, price)) return null;
  return balance - price;
}
