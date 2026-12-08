// Warp Drive dodge roll (v3 M3): the PURE decision behind "enemy shots pass
// harmlessly through you". No Phaser here so the roll is Node-testable; the
// scene (src/scenes/game/hits.js) only caches the result on the bullet.

/**
 * Roll the Warp Drive dodge for one enemy bullet contact. A non-positive /
 * non-finite chance never dodges (and never draws the rng — a spec can tell
 * "no roll happened" from "the roll missed").
 * @param {number} dodgeChance probability in [0, 1] (run effect)
 * @param {() => number} [rng=Math.random] injected randomness
 * @returns {boolean} true = the shot passes harmlessly through
 */
export function rollDodge(dodgeChance, rng = Math.random) {
  if (!Number.isFinite(dodgeChance) || dodgeChance <= 0) return false;
  return rng() < dodgeChance;
}