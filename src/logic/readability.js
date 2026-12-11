// Readability under fire (v5-M12, DESIGN: "Readable in the busiest waves").
// Pure math, no Phaser — unit-tested in Node.
//
// The rule: while enemy bullets fly NEAR the ship, the cosmetic layers
// (particle bursts and the sector backdrop motif) DIM slightly so the white
// danger dots stay the loudest thing on screen. Bullets themselves are never
// touched — the dim only ever scales emitters and motif alphas DOWN, and the
// whole thing lifts back to full the moment the nearest bullet leaves the
// radius.

/**
 * The proximity radius (game px): an enemy bullet within this distance of
 * the ship counts toward the danger level; beyond it, no dim at all.
 */
export const PROX_BULLET_RADIUS_PX = 240;

/** How far the motif alphas scale down at maximum danger (1 = untouched). */
export const PROX_MOTIF_DIM = 0.5;

/** How far the particle emitters' alphas scale down at maximum danger. */
export const PROX_PARTICLE_DIM = 0.55;

/**
 * The danger intensity (0..1) for one distance: 0 at or beyond `radius`,
 * 1 at distance 0, smoothstep in between (no hard edge — the dim eases in
 * and out as bullets stream past, so nothing can flicker).
 * @param {number} dist px distance from the ship to the nearest bullet
 * @param {number} [radius=PROX_BULLET_RADIUS_PX]
 * @returns {number} 0..1
 */
export function dangerFromDistance(dist, radius = PROX_BULLET_RADIUS_PX) {
  if (!Number.isFinite(dist) || dist >= radius) return 0;
  const t = 1 - Math.max(0, dist) / radius;
  return t * t * (3 - 2 * t); // smoothstep
}

/**
 * The alpha MULTIPLIER for a cosmetic layer at a given danger intensity:
 * 1 (untouched) at danger 0, `1 - maxDim` at danger 1, linear between.
 * @param {number} danger 0..1 (dangerFromDistance)
 * @param {number} maxDim how far the layer may dim at full danger
 * @returns {number} multiplier in (0..1]
 */
export function dimFactor(danger, maxDim) {
  const d = Math.min(1, Math.max(0, danger));
  return 1 - d * Math.min(1, Math.max(0, maxDim));
}