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
 * Dodge decision for ?demo=1: given enemy bullets (threats) around the ship,
 * which way should it move? A threat matters when it is above the ship,
 * within `dangerHeight` px vertically and inside a horizontal band of
 * `bandHalfWidth` px around the ship. The ship moves away from the nearest
 * such threat (ties break to the left). Returns 0 when nothing is close.
 * When `worldWidth` is given, the chosen direction is clamped against the
 * world bounds: don't dodge into a wall when the other side is open (in that
 * case flip away from the wall; if both sides are blocked, stand still).
 * @param {number} shipX
 * @param {number} shipY
 * @param {Array<{x: number, y: number}>} threats enemy bullet positions
 * @param {object} [opts]
 * @param {number} [opts.bandHalfWidth=44] horizontal danger band in px
 * @param {number} [opts.dangerHeight=260] how far above the ship counts
 * @param {number} [opts.worldWidth=null] playfield width; null disables the
 *        bounds clamp
 * @param {number} [opts.edgeMargin=12] how close to an edge counts as "wall"
 * @returns {-1|0|1} movement direction
 */
export function dodgeDirection(shipX, shipY, threats, opts = {}) {
  const { bandHalfWidth = 44, dangerHeight = 260,
    worldWidth = null, edgeMargin = 12 } = opts;
  let nearestDy = Infinity;
  let nearestX = null;
  for (const t of threats) {
    if (!t) continue;
    const dy = shipY - t.y; // > 0 means the threat is above the ship
    if (dy <= 0 || dy > dangerHeight) continue;
    if (Math.abs(t.x - shipX) > bandHalfWidth) continue;
    if (dy < nearestDy) {
      nearestDy = dy;
      nearestX = t.x;
    }
  }
  if (nearestX === null) return 0;
  let dir = nearestX >= shipX ? -1 : 1;
  if (worldWidth !== null) {
    const canLeft = shipX - edgeMargin >= 0;
    const canRight = shipX + edgeMargin <= worldWidth;
    if (dir === -1 && !canLeft) dir = canRight ? 1 : 0;
    else if (dir === 1 && !canRight) dir = canLeft ? -1 : 0;
  }
  return dir;
}

/**
 * Full autopilot decision for one frame. Dodging wins over target tracking:
 * when a threat is close, the ship moves out of the way instead of chasing
 * its target (firing continues if aligned).
 * @param {number} shipX
 * @param {number[]} targetXs
 * @param {object} [opts]
 * @param {number} [opts.deadzone=4] movement deadzone in px
 * @param {number} [opts.fireTolerance=16] firing window in px
 * @param {Array<{x: number, y: number}>} [opts.threats=[]] enemy bullets
 * @param {number} [opts.shipY=0] ship y, needed to judge threats
 * @param {number} [opts.worldWidth=null] playfield width for the dodge clamp
 * @param {number} [opts.edgeMargin=12] wall margin for the dodge clamp
 * @param {number} [opts.bandHalfWidth=44] danger band half width (dodge)
 * @param {number} [opts.dangerHeight=260] danger height above ship (dodge)
 * @returns {{targetX: number|null, moveDir: number, fire: boolean, dodge: number}}
 */
export function autopilotDecide(shipX, targetXs, opts = {}) {
  const { deadzone = 4, fireTolerance = 16, threats = [], shipY = 0,
    worldWidth = null, edgeMargin = 12, bandHalfWidth = 44,
    dangerHeight = 260 } = opts;
  const targetX = chooseTargetX(targetXs, shipX);
  const dodge = dodgeDirection(shipX, shipY, threats, {
    worldWidth, edgeMargin, bandHalfWidth, dangerHeight,
  });
  const moveDir = dodge !== 0 ? dodge : moveDirection(shipX, targetX, deadzone);
  return {
    targetX,
    moveDir,
    fire: shouldFire(targetX, shipX, fireTolerance),
    dodge,
  };
}