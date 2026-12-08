// Pure behavior math for the v2 enemy roster (M4). Everything here is Phaser
// -free and Node-testable: aim vectors, launch velocities, dive tuning per
// type and the wave's type picks. Timing CONSTANTS live here too so the
// scene never hardcodes balance numbers (stats stay in enemyTypes.js).
import { pickTypeFor, MAX_SNIPERS_PER_FORMATION } from './enemyTypes.js';

// --- Sniper -----------------------------------------------------------------
/** Delay from settling into the formation before a sniper's first shot (ms). */
export const SNIPER_FIRST_SHOT_MS = 1000;
/** Gap between a sniper's aimed shots (ms). DESIGN.md: "about every 2.5s". */
export const SNIPER_COOLDOWN_MS = 2500;
/** Sniper bullet speed (px/s) — matches the divers' enemy-bullet speed. */
export const SNIPER_BULLET_SPEED = 250;

// --- Kamikaze ----------------------------------------------------------------
/** Kamikaze dive speed (px/s): fast and dead straight (DESIGN.md). */
export const KAMIKAZE_SPEED = 520;
/** Kamikaze dive stagger after settling: min + rng()*jitter (ms). */
export const KAMIKAZE_DIVE_DELAY_MIN = 200;
export const KAMIKAZE_DIVE_DELAY_JITTER = 700;

// --- Tank --------------------------------------------------------------------
/** A tank's dive is slow: its duration is the base duration times this. */
export const TANK_DIVE_SLOW_FACTOR = 1.5;
/** Below half hp a tank speeds its dive up by this factor (of the slowed one). */
export const TANK_ENRAGE_FACTOR = 0.75;

// --- Splitling ----------------------------------------------------------------
/** Splitling dive tuning: tight swings and short durations ("quick erratic"). */
const SPLITLING_SWING_MIN = 26;
const SPLITLING_SWING_JITTER = 22;
const SPLITLING_DURATION_MIN = 1100;
const SPLITLING_DURATION_JITTER = 400;
/** Horizontal scatter (px, +- half) of a splitling's dive target. */
const SPLITLING_TARGET_SCATTER = 60;

/**
 * Velocity vector for a projectile fired from one point at another, with a
 * fixed speed: the unit direction times `speed`. Returns null when the two
 * points coincide (a zero vector has no direction). Used for the sniper's
 * aimed shot; pure so the aim rule is testable in Node.
 * @param {number} fromX
 * @param {number} fromY
 * @param {number} toX
 * @param {number} toY
 * @param {number} [speed=SNIPER_BULLET_SPEED]
 * @returns {{vx: number, vy: number}|null}
 */
export function aimVelocity(fromX, fromY, toX, toY, speed = SNIPER_BULLET_SPEED) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  return { vx: (dx / len) * speed, vy: (dy / len) * speed };
}

/**
 * Launch velocity for a kamikaze dive: fast, dead straight from the launch
 * point toward the target (the player's x at launch time, at the dive's end
 * row). Straight means NO bezier and NO swing — just this constant velocity.
 * @param {number} fromX kamikaze x at launch
 * @param {number} fromY kamikaze y at launch
 * @param {number} targetX player x at launch
 * @param {number} targetY the dive's end row (near the player)
 * @param {number} [speed=KAMIKAZE_SPEED]
 * @returns {{vx: number, vy: number}|null} null when start === target
 */
export function kamikazeVelocity(fromX, fromY, targetX, targetY,
  speed = KAMIKAZE_SPEED) {
  return aimVelocity(fromX, fromY, targetX, targetY, speed);
}

/**
 * Dive duration for a tank given the wave's base dive duration and its hp
 * ratio (hp / maxHp, in (0, 1]). Tanks are slow divers; below half hp they
 * get angrier and speed the dive back up (but never faster than a diver).
 * @param {number} baseDurationMs the wave config's dive duration
 * @param {number} hpRatio current hp share in (0, 1]
 * @returns {number} duration in ms
 */
export function tankDiveDurationMs(baseDurationMs, hpRatio) {
  const slowed = baseDurationMs * TANK_DIVE_SLOW_FACTOR;
  return (hpRatio > 0 && hpRatio <= 0.5) ? slowed * TANK_ENRAGE_FACTOR : slowed;
}

/**
 * Kamikaze dive stagger after the fly-in settles: one rng draw so a group of
 * kamikazes fans out instead of all launching on the same frame.
 * @param {() => number} [rng=Math.random]
 * @returns {number} delay in ms
 */
export function kamikazeDiveDelayMs(rng = Math.random) {
  return KAMIKAZE_DIVE_DELAY_MIN + rng() * KAMIKAZE_DIVE_DELAY_JITTER;
}

/**
 * Dive parameters for one splitling (spawned by a dead splitter): tight
 * swings and short, quick dives — erratically dodging the whole way down.
 * Two rng draws (swing, duration) keep the scene's usage deterministic under
 * ?seed=N.
 * @param {() => number} [rng=Math.random]
 * @returns {{swing: number, durationMs: number, targetScatter: number}}
 */
export function splitlingDiveParams(rng = Math.random) {
  return {
    swing: SPLITLING_SWING_MIN + rng() * SPLITLING_SWING_JITTER,
    durationMs: SPLITLING_DURATION_MIN + rng() * SPLITLING_DURATION_JITTER,
    targetScatter: SPLITLING_TARGET_SCATTER,
  };
}

// --- Miner (v3 M5) ----------------------------------------------------------------
/** Where a miner parks: y = this fraction of the playfield height. */
export const MINER_HOVER_RATIO = 0.35;
/** Gap between two mine drops while a miner lives (ms). DESIGN: 1.8 s. */
export const MINER_DROP_MS = 1800;
/** A miner's hover sway: horizontal amplitude in px (small, it holds station). */
export const MINER_SWAY_AMPLITUDE = 26;
/** A miner's hover sway period (ms). */
export const MINER_SWAY_PERIOD_MS = 3200;
/** First mine drop after the miner settles into its hover (ms). */
export const MINER_FIRST_DROP_MS = 900;

/**
 * One type id per enemy of a wave: `count` independent pickTypeFor draws.
 * Deterministic for a given rng stream, so ?seed=N fixes the whole roster.
 * Sniper picks beyond MAX_SNIPERS_PER_FORMATION fall back to a diver, so the
 * fielded aimed-shot pressure is capped no matter how the mix rolls (the rng
 * draw count stays one-per-enemy, keeping seeds reproducible).
 * @param {number} count enemies in the formation
 * @param {number} wave 1-based wave number
 * @param {() => number} [rng=Math.random] dedicated type-pick rng channel
 * @returns {string[]} type ids (never 'splitling')
 */
export function pickWaveTypes(count, wave, rng = Math.random) {
  const types = [];
  let snipers = 0;
  for (let i = 0; i < count; i++) {
    let type = pickTypeFor(wave, rng);
    if (type === 'sniper' && snipers >= MAX_SNIPERS_PER_FORMATION) {
      type = 'diver';
    } else if (type === 'sniper') {
      snipers += 1;
    }
    types.push(type);
  }
  return types;
}