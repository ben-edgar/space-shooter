// Pure autopilot decision functions used by ?demo=1 attract mode (and later
// the Title background). No Phaser: given ship and target positions, decide
// where to move and whether to fire.

/**
 * Pick the x of the nearest target to fromX.
 * @param {number[]} targetXs x positions of alive targets (may be empty)
 * @param {number} fromX ship x
 * @returns {number|null} nearest target x, or null when there are no targets
 */
export function chooseTargetX(targetXs, fromX) {
  let best = null;
  let bestDist = Infinity;
  for (const tx of targetXs) {
    const d = Math.abs(tx - fromX);
    if (d < bestDist) {
      bestDist = d;
      best = tx;
    }
  }
  return best;
}

/**
 * Horizontal movement direction toward a target: -1, 0 or +1.
 * 0 when the ship is already within the deadzone (or there is no target).
 */
export function moveDirection(currentX, targetX, deadzone = 4) {
  if (targetX == null) return 0;
  const dx = targetX - currentX;
  if (Math.abs(dx) <= deadzone) return 0;
  return dx > 0 ? 1 : -1;
}

/**
 * Should the autopilot fire right now? True when a target exists and the
 * ship is within the firing tolerance of its x.
 */
export function shouldFire(targetX, shipX, fireTolerance = 16) {
  if (targetX == null) return false;
  return Math.abs(targetX - shipX) <= fireTolerance;
}

/**
 * Full autopilot decision for one frame.
 * @param {number} shipX
 * @param {number[]} targetXs
 * @param {object} [opts]
 * @param {number} [opts.deadzone=4] movement deadzone in px
 * @param {number} [opts.fireTolerance=16] firing window in px
 * @returns {{targetX: number|null, moveDir: number, fire: boolean}}
 */
export function autopilotDecide(shipX, targetXs, opts = {}) {
  const { deadzone = 4, fireTolerance = 16 } = opts;
  const targetX = chooseTargetX(targetXs, shipX);
  return {
    targetX,
    moveDir: moveDirection(shipX, targetX, deadzone),
    fire: shouldFire(targetX, shipX, fireTolerance),
  };
}