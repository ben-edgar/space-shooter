// v5-M7 "harder enemy types" (DESIGN.md "v5-M7"): the PURE timing and
// geometry rules behind the four new enemy types — BINARY (linked pair with
// a rebuild window), BASTION (shell/core phases), LANCER (telegraphed
// charge) and WEAVER (sine-wave bullet curtains with a guaranteed gap).
// Nothing here touches Phaser: the scenes only render what these functions
// decide, so every rule is unit-testable in Node (tests/v5enemies.test.js).

import { aimVelocity } from './roster.js';

// --- BINARY ------------------------------------------------------------------
/** Rebuild window (ms): kill the partner within this long of a kill or the
 *  downed orb REBUILDS. DESIGN: 1.5 s. */
export const BINARY_REBUILD_MS = 1500;
/** The hp a rebuilt orb comes back at (DESIGN: "rebuilds at 1 hp"). */
export const BINARY_REBUILD_HP = 1;
/** Beam draw distance guard (px): pairs further apart than this on spawn
 *  still link, but the beam is only drawn while both orbs are alive. */

/**
 * Is a downed orb still inside its rebuild window? Pure clock check on the
 * orb's own accumulated (clamped, slowed) down clock.
 * @param {number} downTMs the orb's accumulated down time (ms, >= 0)
 * @returns {boolean} true while the rebuild has not happened yet
 */
export function binaryInWindow(downTMs) {
  const t = Number.isFinite(downTMs) ? Math.max(0, downTMs) : 0;
  return t < BINARY_REBUILD_MS;
}

/**
 * Did the two kills of a binary pair land inside ONE rebuild window (the
 * pair died for good)? `firstDeathMs` is the first orb's death clock,
 * `secondDeathMs` the partner's; the pair is cleared when the second kill
 * lands within BINARY_REBUILD_MS of the first. Pure — tested.
 * @param {number} firstDeathMs
 * @param {number} secondDeathMs
 * @returns {boolean}
 */
export function binaryPairCleared(firstDeathMs, secondDeathMs) {
  const d = secondDeathMs - firstDeathMs;
  return Number.isFinite(d) && d >= 0 && d <= BINARY_REBUILD_MS;
}

// --- BASTION -----------------------------------------------------------------
/** Base shell hp (BEFORE the M3 wave curve / build pressure — the scene
 *  scales it like every other hp). DESIGN: shell 3 + core 3. */
export const BASTION_SHELL_HP = 3;

/**
 * The bastion's current phase from its shell hp: while the shell holds,
 * matching shots (the shell's hue) soak into it; once it is gone the CORE
 * (the opposite hue) is exposed and the player must flip. Pure — tested.
 * @param {number} shellHp remaining shell hp
 * @returns {'shell' | 'core'}
 */
export function bastionPhase(shellHp) {
  return (Number.isFinite(shellHp) && shellHp > 0) ? 'shell' : 'core';
}

// --- LANCER --------------------------------------------------------------------
/** Telegraph duration (ms): the line shows for this long BEFORE the charge.
 *  DESIGN: 0.5 s. */
export const LANCER_TELEGRAPH_MS = 500;
/** The lancer's cruise speed (px/s) — the charge is a multiple of it. */
export const LANCER_CRUISE_SPEED = 260;
/** Charge speed multiple (DESIGN: "~3x speed"). */
export const LANCER_CHARGE_MUL = 3;
/** The charge speed in px/s (260 x 3 = 780). */
export const LANCER_CHARGE_SPEED = LANCER_CRUISE_SPEED * LANCER_CHARGE_MUL;
/** Charge-launch stagger after settling: min + rng()*jitter (ms), so a
 *  group of lancers fans out like the kamikazes (seeded channel). */
export const LANCER_DELAY_MIN = 400;
export const LANCER_DELAY_JITTER = 1200;

/**
 * The lancer's telegraph phase from its own accumulated (clamped, slowed)
 * clock since the charge decision: the LINE telegraph is open for the first
 * LANCER_TELEGRAPH_MS, then the charge launches. A solid line, never a
 * strobe — readable under Reduced Flashing by construction. Pure — tested.
 * @param {number} telegraphTMs accumulated ms since the telegraph opened
 * @returns {{telegraph: boolean, chargeAtMs: number}}
 */
export function lancerTelegraphPhase(telegraphTMs) {
  const t = Math.max(0, Number.isFinite(telegraphTMs) ? telegraphTMs : 0);
  return { telegraph: t < LANCER_TELEGRAPH_MS, chargeAtMs: LANCER_TELEGRAPH_MS };
}

/**
 * The lancer's charge velocity: dead straight from the telegraph's origin
 * toward the LOCKED point (the player's position when the telegraph opened,
 * like the kamikaze's launch x), at LANCER_CHARGE_SPEED. Pure — tested.
 * @param {number} fromX
 * @param {number} fromY
 * @param {number} toX locked target x (player x at telegraph start)
 * @param {number} toY locked target y
 * @returns {{vx: number, vy: number}|null} null when the points coincide
 */
export function lancerChargeVelocity(fromX, fromY, toX, toY) {
  const v = aimVelocity(fromX, fromY, toX, toY, LANCER_CHARGE_SPEED);
  if (!v) return null;
  return { vx: v.vx, vy: v.vy };
}

/**
 * One lancer's launch stagger after settling (one seeded rng draw).
 * @param {() => number} [rng=Math.random]
 * @returns {number} ms
 */
export function lancerDelayMs(rng = Math.random) {
  return LANCER_DELAY_MIN + rng() * LANCER_DELAY_JITTER;
}

// --- WEAVER --------------------------------------------------------------------
/** Weaver bullet fall speed (px/s) — SLOW (DESIGN: "slow ... curtains"). */
export const WEAVER_BULLET_SPEED = 105;
/** First curtain after the weaver settles (ms). */
export const WEAVER_FIRST_SHOT_MS = 1000;
/** Gap between curtains (ms), before the v5-M5 width scaling. */
export const WEAVER_CURTAIN_MS = 2600;
/** The guaranteed gap (px): the WIDEST ship body is the Bulwark at 44 px
 *  drawn (53 px physics body with its 1.2x hitbox) — 64 px clears every
 *  ship with room to steer. */
export const WEAVER_MIN_GAP_PX = 64;
/** Sine-shape amplitude of the curtain (px): bullets ride a static sine
 *  curve across the field (the SHAPE is in y, so the horizontal gap is
 *  untouched at every distance). */
export const WEAVER_SINE_AMP_Y = 22;
/** Wavelength of the curtain's sine shape (px). */
export const WEAVER_SINE_WAVELENGTH = 260;
/** Keep-out margin (px) at each field edge: no bullet (or gap edge) within
 *  this of the walls, and the sine sway stays on screen. */
export const WEAVER_EDGE_MARGIN = 46;
/** Shared-curtain horizontal sway amplitude (px): EVERY bullet of one
 *  curtain gets the SAME offset at a given clock, so the gap never closes. */
export const WEAVER_SWAY_AMP = 13;
/** Shared-curtain sway period (ms). */
export const WEAVER_SWAY_PERIOD_MS = 1500;

/**
 * How many bullets a curtain fields on a playfield of `width` px: evenly
 * spaced at >= WEAVER_MIN_GAP_PX, clamped to [4, 12] so a phone gets a
 * readable curtain and a desktop doesn't turn it into a wall.
 * @param {number} fieldWidth px
 * @param {number} [minGap=WEAVER_MIN_GAP_PX]
 * @returns {number} bullet count
 */
export function weaverBulletCount(fieldWidth, minGap = WEAVER_MIN_GAP_PX) {
  const w = Number.isFinite(fieldWidth) ? Math.max(0, fieldWidth) : 0;
  const g = Number.isFinite(minGap) && minGap > 0 ? minGap : WEAVER_MIN_GAP_PX;
  const span = Math.max(0, w - 2 * WEAVER_EDGE_MARGIN);
  return Math.min(12, Math.max(4, Math.floor(span / g)));
}

/**
 * The gap centre for one curtain (px, field-relative): a seeded draw that
 * keeps the whole gap (width minGap) inside the playable span. Pure —
 * tested; the scene draws it on the seeded enemy channel so ?seed=N holds.
 * @param {number} fieldWidth px
 * @param {() => number} [rng=Math.random]
 * @param {number} [minGap=WEAVER_MIN_GAP_PX]
 * @returns {number} gap centre x (field-relative)
 */
export function weaverGapCenter(fieldWidth, rng = Math.random,
  minGap = WEAVER_MIN_GAP_PX) {
  const w = Number.isFinite(fieldWidth) ? Math.max(0, fieldWidth) : 0;
  const span = Math.max(0, w - 2 * WEAVER_EDGE_MARGIN - minGap);
  const r = Number.isFinite(rng()) ? Math.min(Math.max(rng(), 0), 1) : 0;
  return WEAVER_EDGE_MARGIN + minGap / 2 + r * span;
}

/**
 * The curtain's bullet x positions (field-relative), evenly spaced with the
 * gap segment removed: bullets whose centre falls within minGap/2 of
 * `gapCenter` are skipped, so the OPENING is at least minGap wide and every
 * remaining neighbour pair keeps its full spacing (>= WEAVER_MIN_GAP_PX —
 * removing bullets only ever widens gaps). The sine SHAPE rides in y (see
 * weaverCurtainY), and the whole curtain sways in x by ONE shared phase
 * (weaverSwayX), so the gap guarantee holds at every firing distance.
 * Pure — tested (the ship-width guarantee lives in tests/v5enemies.test.js).
 * @param {{fieldWidth: number, gapCenter: number,
 *          count?: number, minGap?: number}} o
 * @returns {number[]} bullet x positions (field-relative, ascending)
 */
export function weaverCurtainXs(o) {
  const w = Number.isFinite(o.fieldWidth) ? Math.max(0, o.fieldWidth) : 0;
  const minGap = Number.isFinite(o.minGap) && o.minGap > 0
    ? o.minGap : WEAVER_MIN_GAP_PX;
  const count = Number.isFinite(o.count)
    ? Math.max(0, Math.floor(o.count)) : weaverBulletCount(w, minGap);
  const spacing = w / (count + 1);
  const gap = Number.isFinite(o.gapCenter) ? o.gapCenter : w / 2;
  const xs = [];
  for (let i = 1; i <= count; i++) {
    const x = i * spacing;
    if (Math.abs(x - gap) < minGap / 2) continue; // the gap segment
    xs.push(x);
  }
  return xs;
}

/**
 * The curtain's sine shape: the bullet's y at field-relative x — a static
 * sine curve across the field (the "wave" read) that never changes the
 * horizontal spacing, so the gap survives at every firing distance.
 * @param {number} x field-relative x
 * @param {number} baseY the curtain row (absolute y)
 * @param {number} [amp=WEAVER_SINE_AMP_Y]
 * @param {number} [wavelength=WEAVER_SINE_WAVELENGTH]
 * @returns {number} absolute y
 */
export function weaverCurtainY(x, baseY, amp = WEAVER_SINE_AMP_Y,
  wavelength = WEAVER_SINE_WAVELENGTH) {
  const wl = Number.isFinite(wavelength) && wavelength > 0
    ? wavelength : WEAVER_SINE_WAVELENGTH;
  const a = Number.isFinite(amp) ? amp : WEAVER_SINE_AMP_Y;
  const y = Number.isFinite(baseY) ? baseY : 0;
  const xx = Number.isFinite(x) ? x : 0;
  return y + a * Math.sin((2 * Math.PI * xx) / wl);
}

/**
 * The curtain's shared horizontal sway offset (px) at one clock value:
 * EVERY bullet of one curtain gets the SAME offset, so neighbours never
 * drift toward each other and the gap width is invariant over time. Pure —
 * tested (the guarantee is checked against the ship width in the tests).
 * @param {number} elapsedMs the curtain's age (ms)
 * @param {number} [periodMs=WEAVER_SWAY_PERIOD_MS] sway period
 * @returns {number} x offset, within +/- WEAVER_SWAY_AMP
 */
export function weaverSwayX(elapsedMs, periodMs = WEAVER_SWAY_PERIOD_MS) {
  const t = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const p = Number.isFinite(periodMs) && periodMs > 0
    ? periodMs : WEAVER_SWAY_PERIOD_MS;
  return WEAVER_SWAY_AMP * Math.sin((2 * Math.PI * t) / p);
}