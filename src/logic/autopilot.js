// Pure autopilot decision functions used by ?demo=1 attract mode (and later
// the Title background). No Phaser: given ship and target positions, decide
// where to move, when to fire, when to flip hue and whether to dodge.
import { canDamage, flipHue } from './hues.js';

/**
 * Normalize a target list: entries may be plain x numbers (pre-M4 callers)
 * or {x, hue} objects. Plain numbers become {x, hue: null}. The `shielded`
 * flag (v3 M5: a living guardian's linked ally) is preserved when present.
 * @param {Array<number|{x: number, hue?: number|null, shielded?: boolean}>} targets
 * @returns {Array<{x: number, hue: number|null, shielded: boolean}>}
 */
function normalizeTargets(targets) {
  return (targets ?? []).map((t) => (
    typeof t === 'number' ? { x: t, hue: null, shielded: false }
      : {
        x: t.x,
        hue: t.hue ?? null,
        shielded: t.shielded === true,
      }
  ));
}

/**
 * Pick the nearest target to fromX.
 * @param {Array<number|{x: number, hue?: number|null}>} targetXs x positions of alive targets (may be empty)
 * @param {number} fromX ship x
 * @returns {number|null} nearest target x, or null when there are no targets
 */
export function chooseTargetX(targetXs, fromX) {
  const targets = normalizeTargets(targetXs);
  let best = null;
  let bestDist = Infinity;
  for (const t of targets) {
    const d = Math.abs(t.x - fromX);
    if (d < bestDist) {
      bestDist = d;
      best = t.x;
    }
  }
  return best;
}

/**
 * Pick the nearest target entry (x and hue) to fromX.
 * @param {Array<number|{x: number, hue?: number|null}>} targets
 * @param {number} fromX ship x
 * @returns {{x: number, hue: number|null}|null}
 */
export function chooseTarget(targets, fromX) {
  let best = null;
  let bestDist = Infinity;
  for (const t of normalizeTargets(targets)) {
    const d = Math.abs(t.x - fromX);
    if (d < bestDist) {
      bestDist = d;
      best = t;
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
 * ship is within the firing tolerance of its x. When hue info is available,
 * firing also needs the (possibly post-flip) hue to match the target, so the
 * demo never wastes volleys on pass-through shots.
 * @param {number|null} targetX
 * @param {number} shipX
 * @param {number} [fireTolerance=16]
 * @param {number|null} [targetHue=null] hue of the target, or null when the
 *        caller has no hue information (hue-blind: always allowed)
 * @param {number|null} [effectiveHue=null] hue the ship will have this frame
 */
export function shouldFire(targetX, shipX, fireTolerance = 16,
  targetHue = null, effectiveHue = null) {
  if (targetX == null) return false;
  if (targetHue != null && effectiveHue != null
    && !canDamage(effectiveHue, targetHue)) return false;
  return Math.abs(targetX - shipX) <= fireTolerance;
}

/**
 * Hue-flip decision: flip when the engagement target's hue differs from the
 * ship's current hue and the flip cooldown has elapsed (so the demo cannot
 * flicker between hues frame to frame). Callers must add their own "nothing
 * matching to fire at" gate (see autopilotDecide) before acting on this.
 * @param {number|null} currentHue ship's hue, or null when hue-blind
 * @param {number|null} targetHue engagement target's hue, or null
 * @param {number} now scene time in ms
 * @param {number|null} lastFlipAt scene time of the last flip, or null
 * @param {number} [cooldownMs=600] minimum gap between flips
 * @returns {boolean}
 */
export function flipDecision(currentHue, targetHue, now, lastFlipAt,
  cooldownMs = 600) {
  if (currentHue == null || targetHue == null) return false;
  if (targetHue === currentHue) return false;
  if (lastFlipAt != null && now - lastFlipAt < cooldownMs) return false;
  return true;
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
 * @param {number} [opts.worldLeft=0] left edge of the playfield in the same
 *        coordinate space as shipX (the base rect may sit inside a wider
 *        EXPAND canvas); 0 for a full-canvas playfield
 * @param {number} [opts.edgeMargin=12] how close to an edge counts as "wall"
 * @returns {-1|0|1} movement direction
 */
export function dodgeDirection(shipX, shipY, threats, opts = {}) {
  const { bandHalfWidth = 44, dangerHeight = 260,
    worldWidth = null, worldLeft = 0, edgeMargin = 12 } = opts;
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
    const canLeft = shipX - edgeMargin >= worldLeft;
    const canRight = shipX + edgeMargin <= worldLeft + worldWidth;
    if (dir === -1 && !canLeft) dir = canRight ? 1 : 0;
    else if (dir === 1 && !canRight) dir = canLeft ? -1 : 0;
  }
  return dir;
}

/**
 * Pick the engagement target by a small priority rule:
 * - When the caller has committed to a hue (`committedHue`), engage the
 *   nearest target of that hue and stay committed until none are left.
 *   This is what stops the flip strobe when opposite-hue targets flank the
 *   ship: pick one hue and see it through.
 * - Otherwise engage the nearest target (hue-blind fallback).
 * @param {Array<{x: number, hue: number|null}>} normalized targets
 * @param {number} fromX ship x
 * @param {number|null} committedHue hue the autopilot is committed to, or null
 * @returns {{x: number, hue: number|null}|null}
 */
function chooseEngagement(targets, fromX, committedHue) {
  if (committedHue != null) {
    let best = null;
    let bestDist = Infinity;
    for (const t of targets) {
      if (t.hue !== committedHue) continue;
      const d = Math.abs(t.x - fromX);
      if (d < bestDist) {
        bestDist = d;
        best = t;
      }
    }
    if (best) return best;
  }
  return chooseTarget(targets, fromX);
}

/**
 * Should the ship fire right now? True when ANY alive target is within the
 * firing tolerance and can be damaged by the effective hue (targets without
 * hue information are always fair game). Judging the whole target list —
 * not just the engagement target — means the ship never refuses to fire at a
 * matching-hue target just because a nearer opposite-hue one exists.
 * @param {Array<{x: number, hue: number|null}>} normalized targets
 * @param {number} shipX
 * @param {number} fireTolerance
 * @param {number|null} effectiveHue hue the ship will have this frame
 *        (null = hue-blind: any aligned target may be fired at)
 * @returns {boolean}
 */
function shouldFireAtAny(targets, shipX, fireTolerance, effectiveHue) {
  for (const t of targets) {
    if (Math.abs(t.x - shipX) > fireTolerance) continue;
    if (effectiveHue == null || t.hue == null) return true;
    if (canDamage(effectiveHue, t.hue)) return true;
  }
  return false;
}

/**
 * Full autopilot decision for one frame. Dodging wins over target tracking:
 * when a threat is close, the ship moves out of the way instead of chasing
 * its target.
 *
 * Hue policy (targets carrying hues): the engagement target is the nearest
 * committed-hue target when a commitment exists, else the nearest target.
 * The ship flips only when that target's hue differs, the flip cooldown has
 * elapsed, AND no target matching the current hue is in the firing window
 * ("nothing else matching to fire at"). Firing is judged against every alive
 * target, so a matching target in the window is always shot even when a
 * nearer opposite-hue target is the engagement target. `commitHue` in the
 * result is the hue the caller should commit to and pass back as
 * `committedHue` next frame (null when there is nothing to commit to); the
 * commitment holds until all targets of that hue are gone.
 * @param {number} shipX
 * @param {Array<number|{x: number, hue?: number|null}>} targetXs targets
 *        (plain x numbers, or {x, hue} entries)
 * @param {object} [opts]
 * @param {number} [opts.deadzone=4] movement deadzone in px
 * @param {number} [opts.fireTolerance=16] firing window in px
 * @param {Array<{x: number, y: number}>} [opts.threats=[]] enemy bullets
 * @param {number} [opts.shipY=0] ship y, needed to judge threats
 * @param {number|null} [opts.worldWidth=null] playfield width for the dodge clamp
 * @param {number} [opts.worldLeft=0] playfield left edge for the dodge clamp
 * @param {number} [opts.edgeMargin=12] wall margin for the dodge clamp
 * @param {number} [opts.bandHalfWidth=44] danger band half width (dodge)
 * @param {number} [opts.dangerHeight=260] danger height above ship (dodge)
 * @param {number|null} [opts.currentHue=null] ship's hue; null disables hue play
 * @param {number} [opts.now=0] scene time in ms (flip cooldown)
 * @param {number|null} [opts.lastFlipAt=null] last flip time (flip cooldown)
 * @param {number} [opts.flipCooldownMs=600] min gap between flips
 * @param {number|null} [opts.committedHue=null] hue committed to on an
 *        earlier frame (engagement + anti-strobe), or null
 * @returns {{targetX: number|null, targetHue: number|null, moveDir: number,
 *            fire: boolean, dodge: number, flip: boolean,
 *            commitHue: number|null}}
 */
export function autopilotDecide(shipX, targetXs, opts = {}) {
  const { deadzone = 4, fireTolerance = 16, threats = [], shipY = 0,
    worldWidth = null, worldLeft = 0, edgeMargin = 12, bandHalfWidth = 44,
    dangerHeight = 260, currentHue = null, now = 0, lastFlipAt = null,
    flipCooldownMs = 600, committedHue = null } = opts;
  const all = normalizeTargets(targetXs);
  // Guardian links (v3 M5): a shielded target takes NO damage while its
  // guardian lives — engage around it while any unshielded target exists
  // (and fall back to the full list when nothing else is left, so the demo
  // never stalls on an empty target pool).
  const unshielded = all.filter((t) => !t.shielded);
  const targets = unshielded.length > 0 ? unshielded : all;
  const target = chooseEngagement(targets, shipX, committedHue);
  const targetX = target ? target.x : null;
  const targetHue = target ? target.hue : null;
  const dodge = dodgeDirection(shipX, shipY, threats, {
    worldWidth, worldLeft, edgeMargin, bandHalfWidth, dangerHeight,
  });
  const moveDir = dodge !== 0 ? dodge : moveDirection(shipX, targetX, deadzone);
  // "Nothing else matching to fire at": hold off the flip while a target of
  // the current hue is in the firing window — shoot what matches first.
  const canShootMatchingNow = currentHue != null && targets.some((t) =>
    t.hue === currentHue && Math.abs(t.x - shipX) <= fireTolerance);
  const flip = flipDecision(currentHue, targetHue, now, lastFlipAt,
    flipCooldownMs) && !canShootMatchingNow;
  // The hue the ship will have once this frame's (optional) flip is applied.
  const effectiveHue = currentHue == null ? null
    : (flip ? flipHue(currentHue) : currentHue);
  return {
    targetX,
    targetHue,
    moveDir,
    fire: shouldFireAtAny(targets, shipX, fireTolerance, effectiveHue),
    dodge,
    flip,
    // Commit to the hue we'll engage with (only when there is a real target
    // of some known hue and the ship itself is playing hues).
    commitHue: target && target.hue != null && currentHue != null
      ? effectiveHue : null,
  };
}
