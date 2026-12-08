// Pure mine physics for the Miner's mines (v3 M5, DESIGN.md "v3-M5"):
// "inherits the miner's hue, 1 hp, drifts down 70 px/s with ±20 px/s sway,
// hurts on contact, expires off screen". The drift is CLOSED-FORM (a pure
// function of the mine's age and its seeded sway phase), not integrated
// per frame, so the position is identical at any frame rate and a paused
// frame can never teleport a mine.
//
// DESIGN CHOICE (documented): mines are their own entity (src/entities/
// Mines.js), NOT enemy bullets. Enemy bullets are white, hue-blind,
// undestructible and go through the fair-fire fire() chokepoint; mines are
// hue-colored, destructible by a matching shot and DROPPED by a miner that
// hovers at ~35% playfield height — far above the fire line, falling
// straight down with a small sway. Contact damage is not a "shot" (it
// behaves like a diver contact), so the fair-aim cone does not apply; the
// DROP obeys the fair-fire spirit because the miner that drops it always
// sits in the top of the playfield.

/** Mine fall speed (px/s, straight down). DESIGN: 70 px/s. */
export const MINE_FALL_SPEED = 70;
/** Mine sway speed amplitude (px/s, horizontal). DESIGN: ±20 px/s. */
export const MINE_SWAY_SPEED = 20;
/** Mine sway period (ms): one full sine cycle. */
export const MINE_SWAY_PERIOD_MS = 2000;

// Sway position amplitude in px: velocity amplitude / angular frequency
// (v = A·ω·cos → A = 20 px/s ÷ (2π/2000 ms) in px/s units). ~6.37 px, so
// the mine wanders ±~12.7 px around its drop column while its velocity
// peaks at exactly ±MINE_SWAY_SPEED.
const SWAY_OMEGA = (2 * Math.PI) / MINE_SWAY_PERIOD_MS; // rad per ms
export const MINE_SWAY_AMPLITUDE = (MINE_SWAY_SPEED / 1000) / SWAY_OMEGA; // px

/**
 * Where a mine is after `elapsedMs` of flight: the closed-form drift.
 * y advances at MINE_FALL_SPEED; x is baseX plus the integral of the sway
 * velocity (peaking at ±MINE_SWAY_SPEED, starting from the phase).
 * @param {number} baseX the x the mine was dropped at
 * @param {number} baseY the y the mine was dropped at
 * @param {number} elapsedMs age of the mine in ms (>= 0)
 * @param {number} phase seeded phase offset in radians [0, 2π)
 * @returns {{x: number, y: number}}
 */
export function mineDrift(baseX, baseY, elapsedMs, phase) {
  const t = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const p = Number.isFinite(phase) ? phase : 0;
  const x = baseX + MINE_SWAY_AMPLITUDE * (Math.cos(p) - Math.cos(SWAY_OMEGA * t + p));
  const y = baseY + (MINE_FALL_SPEED / 1000) * t;
  return { x, y };
}

/**
 * Horizontal sway velocity of a mine at one instant (px/s) — the derivative
 * of mineDrift's x, exported so tests can pin the ±20 px/s bound.
 * @param {number} elapsedMs age in ms
 * @param {number} phase radians
 * @returns {number} px/s in [-MINE_SWAY_SPEED, +MINE_SWAY_SPEED]
 */
export function mineSwayVelocity(elapsedMs, phase) {
  const t = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const p = Number.isFinite(phase) ? phase : 0;
  return MINE_SWAY_AMPLITUDE * SWAY_OMEGA * 1000
    * Math.sin(SWAY_OMEGA * t + p);
}