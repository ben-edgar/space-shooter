// Pure "fair shots" rules for v3 M1b (DESIGN.md "v3-M1"): no unfair shots
// from low on the screen. The player only moves left/right, so a bullet
// fired near the player's row is undodgeable — enemy shots must originate
// from ABOVE the fire line (top 90% of the playfield), and aimed shots must
// stay inside a cone of at most MAX_AIM_ANGLE_DEG from straight down.
// No Phaser here so it can be tested in Node.

/** No enemy of any type may fire from below this fraction of playfield height. */
export const MIN_FIRE_Y_RATIO = 0.90;
/** Aimed shots are clamped to at most this many degrees from straight down. */
export const MAX_AIM_ANGLE_DEG = 60;

/**
 * The fire line: the lowest y (relative to the playfield top) a shot may be
 * fired from, for a playfield of `height` px. y = height * 0.90.
 * @param {number} height playfield height in px
 * @returns {number} fire-line y, relative to the playfield top
 */
export function fireLineY(height) {
  return height * MIN_FIRE_Y_RATIO;
}

/**
 * Whether a shot may originate from y (relative to the playfield top).
 * @param {number} y shot origin y, relative to the playfield top
 * @param {number} height playfield height in px
 * @returns {boolean} true when at or above the fire line
 */
export function canFireY(y, height) {
  return y <= height * MIN_FIRE_Y_RATIO;
}

/**
 * Deviation of a velocity vector from straight down (+y), in degrees.
 * 0 = dead down; horizontal = 90; straight up = 180. Symmetric left/right.
 * @param {number} vx
 * @param {number} vy
 * @returns {number} deviation in degrees, 0..180
 */
export function aimAngleDeg(vx, vy) {
  return Math.abs(Math.atan2(vx, vy)) * (180 / Math.PI);
}

/**
 * CLAMP (never skip) an aimed shot's velocity into the fair-aim cone: the
 * direction is rotated to at most `maxAngleDeg` from straight down while the
 * SPEED is preserved, so an aimed shot is always still fired — just never
 * from an undodgeable near-horizontal angle. Radial/sweep patterns do NOT
 * go through this (their direction passes through unclamped; only their
 * ORIGIN obeys the fire-line rule).
 * @param {number} vx requested velocity x (px/s)
 * @param {number} vy requested velocity y (px/s; +y is down)
 * @param {number} [maxAngleDeg=MAX_AIM_ANGLE_DEG] cone half-angle in degrees
 * @returns {{vx: number, vy: number}} clamped velocity, same speed
 */
export function clampAimVelocity(vx, vy, maxAngleDeg = MAX_AIM_ANGLE_DEG) {
  if (!Number.isFinite(vx) || !Number.isFinite(vy)) return { vx, vy };
  const speed = Math.hypot(vx, vy);
  if (speed === 0) return { vx: 0, vy: 0 };
  const max = Math.abs(maxAngleDeg) * (Math.PI / 180);
  // Signed deviation from straight down: 0 when dead down, +pi/2 when
  // horizontal-right, -pi/2 horizontal-left, beyond +-pi/2 when aimed up.
  const angle = Math.atan2(vx, vy);
  if (Math.abs(angle) <= max) return { vx, vy };
  const clamped = angle >= 0 ? max : -max;
  return {
    vx: Math.sin(clamped) * speed,
    vy: Math.cos(clamped) * speed,
  };
}