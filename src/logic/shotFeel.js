// v5-M10 "shots that feel good" — PURE math, no Phaser (Node-testable):
// the ship's recoil settle curve and the wrong-hue GLANCE deflection.
//
// Both are feedback-only: the recoil never moves the ship's collision box
// any further than a couple of transient px, and a glanced bullet is a
// separate cosmetic bolt — the chain rules (src/logic/chain.js) are
// untouched by either.

/** How far the ship nudges DOWN on a volley (px; settles back). */
export const RECOIL_KICK_PX = 3;
/** How long the recoil nudge takes to settle back to rest (ms). */
export const RECOIL_SETTLE_MS = 120;

/**
 * The recoil offset (px below rest) `elapsed` ms after a volley kicked.
 * Starts at RECOIL_KICK_PX and eases out to exactly 0 at RECOIL_SETTLE_MS
 * (quadratic ease-out: a sharp kick, a soft settle). Hostile input (NaN,
 * negative, non-finite) never throws: a negative elapsed reads as a fresh
 * kick, a non-finite one as fully settled.
 * @param {number} elapsedMs ms since the kick
 * @returns {number} px (0 .. RECOIL_KICK_PX)
 */
export function recoilOffsetY(elapsedMs) {
  if (!Number.isFinite(elapsedMs)) return 0;
  const t = Math.max(0, Math.min(1, elapsedMs / RECOIL_SETTLE_MS));
  const k = 1 - t;
  return RECOIL_KICK_PX * k * k;
}

/** A glanced bullet lives this long (ms) before it fades out. */
export const GLANCE_LIFETIME_MS = 450;
/** A glance never leaves slower than this (px/s). */
export const GLANCE_MIN_SPEED = 260;
/** After the bounce, the away-component is at least this fraction of speed. */
export const GLANCE_AWAY_FRACTION = 0.35;

/**
 * The velocity of the GLANCE bolt when a wrong-hue shot skips off an
 * enemy: the incoming velocity reflected around the normal from the enemy
 * centre to the bullet (a physical skip), then guaranteed to actually move
 * AWAY from the enemy (the reflected vector is blended with the normal
 * until its away-component is at least GLANCE_AWAY_FRACTION of its speed)
 * and to stay at least GLANCE_MIN_SPEED fast. Degenerate cases (bullet
 * exactly at the enemy centre, hostile input) fall back to a straight
 * downward skip so the result is always finite.
 * @param {number} vx incoming bullet velocity x (px/s)
 * @param {number} vy incoming bullet velocity y (px/s)
 * @param {number} ex enemy x
 * @param {number} ey enemy y
 * @param {number} bx bullet x at the touch
 * @param {number} by bullet y at the touch
 * @returns {{vx: number, vy: number}} the glance velocity (px/s)
 */
export function glanceVelocity(vx, vy, ex, ey, bx, by) {
  const safeVx = Number.isFinite(vx) ? vx : 0;
  const safeVy = Number.isFinite(vy) ? vy : 0;
  // Normal: enemy -> bullet. A degenerate touch skips straight down
  // (bullets come from below the enemy).
  let nx = bx - ex;
  let ny = by - ey;
  let len = Math.hypot(nx, ny);
  if (!Number.isFinite(len) || len < 1e-3) {
    nx = 0; ny = 1; len = 1;
  }
  nx /= len;
  ny /= len;
  // Reflect the incoming velocity around the normal (v - 2(v·n)n) — but
  // only when the bullet is actually heading AT the enemy (dot < 0);
  // a bullet already moving away keeps its course (the floor below still
  // guarantees a minimum separation).
  const dot = safeVx * nx + safeVy * ny;
  let rx = safeVx;
  let ry = safeVy;
  if (dot < 0) {
    rx = safeVx - 2 * dot * nx;
    ry = safeVy - 2 * dot * ny;
  }
  let speed = Math.hypot(rx, ry);
  if (!Number.isFinite(speed) || speed < 1e-3) {
    rx = nx; ry = ny; speed = 1;
  }
  // Never let the skip curve back INTO the enemy: split the reflected
  // velocity into away (normal) and tangential parts and lift the away
  // part to at least GLANCE_AWAY_FRACTION of the speed, so the final
  // ratio is exactly at or above the floor.
  const away = rx * nx + ry * ny;
  const tx = rx - away * nx; // tangential remainder
  const ty = ry - away * ny;
  const tanMag = Math.hypot(tx, ty);
  // The smallest away-component whose ratio to the FINAL speed still clears
  // the floor: away / sqrt(tan^2 + away^2) >= f  =>  away >= f*tan/sqrt(1-f^2).
  const f = GLANCE_AWAY_FRACTION;
  const minAway = (f * tanMag) / Math.sqrt(1 - f * f);
  if (away < minAway) {
    rx = tx + minAway * nx;
    ry = ty + minAway * ny;
    speed = Math.hypot(rx, ry) || speed;
  }
  const out = Math.max(GLANCE_MIN_SPEED, speed);
  return { vx: (rx / speed) * out, vy: (ry / speed) * out };
}

/**
 * The pitch step (semitones) of the punchy tick layered on the LAST hit
 * before a kill (a short bright step up over the chain-pitched explosion —
 * the kill sound's own chain pitch lives in src/logic/chain.js).
 */
export const KILL_HIT_PITCH_SEMIS = 3;