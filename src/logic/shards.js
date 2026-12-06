// Shard pickup rules (v2 M6): the pure half of the currency loop — merging
// the run's and the SAVE's drop modifiers before they reach
// economy.rollDrop, the pickup/drift/sweep geometry, and the wave-sweep
// target list. Phaser-free and Node-testable; the scene owns the sprites.
//
// Permanent track rates mirror src/logic/shop.js descriptions: Scavenger is
// +5% shard drop chance per tier, Magnetism is +20% pickup radius per tier.

/** Permanent Scavenger tier rate: extra drop chance per tier. */
export const SCAVENGER_PERM_BONUS = 0.05;
/** Permanent Magnetism tier rate: extra pickup radius per tier. */
export const MAGNETISM_PERM_RATE = 0.2;
/** Magnet drift radius = pickup radius * this factor (gentle pull band). */
export const SHARD_DRIFT_FACTOR = 1.6;
/** Wave-end sweep: ms a leftover shard takes to fly to the player. */
export const SHARD_SWEEP_MS = 600;
/** Magnet drift speed in px/s once a shard is inside the drift band. */
export const SHARD_DRIFT_SPEED = 340;

/** A non-negative integer tier, or 0 for anything hostile. */
function tier(raw) {
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

/**
 * Drop modifiers from the SAVE's permanent tracks: only Scavenger contributes
 * (drop chance); Wealth is a run-only upgrade. Unknown/missing perm degrades
 * to no bonus.
 * @param {{scavenger?: number}} [perm] save.perm
 * @returns {{dropBonus: number, valueBonus: number}}
 */
export function permDropMods(perm) {
  return {
    dropBonus: SCAVENGER_PERM_BONUS * tier(perm?.scavenger),
    valueBonus: 0,
  };
}

/**
 * Merge the run's drop modifiers (runEffects dropBonus/valueBonus, or
 * runEffects.dropMods(stacks)) with the permanent ones into the single
 * mods object economy.rollDrop takes. Additive, both inputs optional.
 * @param {{dropBonus?: number, valueBonus?: number}} [run]
 * @param {{dropBonus?: number, valueBonus?: number}} [perm]
 * @returns {{dropBonus: number, valueBonus: number}}
 */
export function mergeDropMods(run, perm) {
  return {
    dropBonus: (run?.dropBonus ?? 0) + (perm?.dropBonus ?? 0),
    valueBonus: (run?.valueBonus ?? 0) + (perm?.valueBonus ?? 0),
  };
}

/**
 * Pickup-radius multiplier from the permanent Magnetism track:
 * 1 + 20% per tier.
 * @param {number} permTier
 * @returns {number} multiplier >= 1
 */
export function permPickupMultiplier(permTier) {
  return 1 + MAGNETISM_PERM_RATE * tier(permTier);
}

/**
 * Effective pickup radius: the run's (magnet-stack) radius times the
 * permanent Magnetism multiplier.
 * @param {number} runRadius px (runEffects.pickupRadius)
 * @param {number} permTier save.perm.magnetism
 * @returns {number} px
 */
export function effectivePickupRadius(runRadius, permTier) {
  const r = Number.isFinite(runRadius) && runRadius > 0 ? runRadius : 0;
  return r * permPickupMultiplier(permTier);
}

/**
 * The gentle-magnet drift band: shards inside this radius drift toward the
 * player; inside the pickup radius itself they collect (see shouldCollect).
 * @param {number} pickupR px
 * @returns {number} px, >= pickupR
 */
export function driftRadius(pickupR) {
  const r = Number.isFinite(pickupR) && pickupR > 0 ? pickupR : 0;
  return r * SHARD_DRIFT_FACTOR;
}

/**
 * Collection geometry: a shard collects when the player is within `radius`
 * px of it. Hostile inputs (NaN/Infinity/negative) never collect.
 * @param {number} dist px between shard and player
 * @param {number} radius px pickup radius
 * @returns {boolean}
 */
export function shouldCollect(dist, radius) {
  if (!Number.isFinite(dist) || !Number.isFinite(radius)) return false;
  if (dist < 0 || radius < 0) return false;
  return dist <= radius;
}

/**
 * Wave-end sweep list: the shard records that still need sweeping (not
 * collected, not already flying to the player). The scene passes its live
 * records; this is pure filtering so the "what gets swept" rule is testable.
 * @param {Array<{collected?: boolean, sweeping?: boolean}>} records
 * @returns {Array<object>} the records to sweep (same objects, in order)
 */
export function sweepTargets(records) {
  return records.filter((r) => r && !r.collected && !r.sweeping);
}