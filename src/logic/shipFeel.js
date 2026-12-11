// v5-M11 "a ship that feels alive" — PURE math, no Phaser (Node-testable):
// the banking tilt from horizontal velocity, its settle easing, the
// thruster-trail length from speed, the hue-flip swirl timing/recolor and
// the respawn shield shimmer's alpha wave (Reduced-Flashing aware).
//
// Everything here is feedback only: the bank is a sprite rotation and the
// trail/swirl/shimmer are cosmetics — no hitbox, rule or scoring reads any
// of this state.

/** The most the ship banks toward a direction, in DEGREES ("a few"). */
export const MAX_BANK_DEG = 7;
/** Time constant (ms) of the bank's exponential settle toward its target. */
export const BANK_SETTLE_TAU_MS = 90;
/** Below this distance (deg) the settle snaps exactly onto the target. */
const BANK_SNAP_DEG = 0.01;

/**
 * The bank target (DEGREES) for a horizontal velocity: positive tilts the
 * hull toward the RIGHT (screen-clockwise), negative toward the left,
 * proportional to vx / maxSpeed and clamped to ±MAX_BANK_DEG. A resting
 * ship (vx = 0) banks 0. Hostile input never throws.
 * @param {number} vx px/s (signed)
 * @param {number} maxSpeed the ship's full speed (px/s), for normalization
 * @returns {number} degrees (-MAX_BANK_DEG .. +MAX_BANK_DEG)
 */
export function bankAngleDeg(vx, maxSpeed) {
  const v = Number.isFinite(vx) ? vx : 0;
  const m = Number.isFinite(maxSpeed) && maxSpeed > 1 ? maxSpeed : 300;
  const t = Math.max(-1, Math.min(1, v / m));
  return MAX_BANK_DEG * t;
}

/**
 * One frame of settle easing: move `current` toward `target` by an
 * exponential approach with time constant `tauMs` — frame-rate independent,
 * never overshoots, and snaps onto the target once within BANK_SNAP_DEG so
 * an idle ship settles to EXACTLY 0 (the e2e contract). Hostile input
 * falls back safely (dt <= 0 holds, NaN target snaps to current).
 * @param {number} current
 * @param {number} target
 * @param {number} dtMs elapsed ms since the last frame
 * @param {number} [tauMs=BANK_SETTLE_TAU_MS]
 * @returns {number} the eased value
 */
export function settleToward(current, target, dtMs, tauMs = BANK_SETTLE_TAU_MS) {
  if (!Number.isFinite(target)) return Number.isFinite(current) ? current : 0;
  const cur = Number.isFinite(current) ? current : target;
  const dt = Number.isFinite(dtMs) ? dtMs : 0;
  if (dt <= 0) return cur;
  const tau = Number.isFinite(tauMs) && tauMs > 0 ? tauMs : 1;
  const next = target + (cur - target) * Math.exp(-dt / tau);
  return Math.abs(target - next) < BANK_SNAP_DEG ? target : next;
}

/** The trail's length (px) at a standstill: a short idle plume. */
export const TRAIL_IDLE_PX = 7;
/** The longest the trail stretches at full speed. */
export const TRAIL_MAX_PX = 46;

/**
 * The thruster-trail length (px) for a speed: TRAIL_IDLE_PX at rest up to
 * TRAIL_MAX_PX at maxSpeed, growing linearly between (the "stretches with
 * speed" contract). |vx| is used, so a reversed drag still stretches it.
 * Hostile input never throws.
 * @param {number} speed px/s (signed; the magnitude is used)
 * @param {number} maxSpeed the reference full speed (px/s)
 * @returns {number} px (TRAIL_IDLE_PX .. TRAIL_MAX_PX)
 */
export function trailLengthPx(speed, maxSpeed) {
  const s = Number.isFinite(speed) ? Math.abs(speed) : 0;
  const m = Number.isFinite(maxSpeed) && maxSpeed > 1 ? maxSpeed : 300;
  const t = Math.max(0, Math.min(1, s / m));
  return TRAIL_IDLE_PX + (TRAIL_MAX_PX - TRAIL_IDLE_PX) * t;
}

/** How long the hue-flip swirl sweep plays (ms) — DESIGN: ~150 ms. */
export const SWIRL_MS = 150;

/**
 * The swirl's progress 0..1 `elapsedMs` after it started (0 = just fired,
 * 1 = finished; held at 1 afterwards). NaN reads as finished.
 * @param {number} elapsedMs
 * @returns {number} 0..1
 */
export function swirlProgress(elapsedMs) {
  if (!Number.isFinite(elapsedMs)) return 1;
  return Math.max(0, Math.min(1, elapsedMs / SWIRL_MS));
}

/**
 * The trail color `t` (0..1) through a hue flip: a channel-wise lerp from
 * `fromHue` (0 = the OLD hue) to `toHue` (1 = the NEW hue), so the trail
 * visibly recolors through the swirl. t outside 0..1 clamps; NaN clamps to
 * the new hue. Colors are 0xRRGGBB.
 * @param {number} fromHue
 * @param {number} toHue
 * @param {number} t 0..1
 * @returns {number} 0xRRGGBB
 */
export function mixHueColors(fromHue, toHue, t) {
  const u = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
  const a = Number.isFinite(fromHue) ? fromHue : 0;
  const b = Number.isFinite(toHue) ? toHue : 0;
  const mix = (sh) => {
    const ca = (a >> sh) & 0xff;
    const cb = (b >> sh) & 0xff;
    return Math.round(ca + (cb - ca) * u);
  };
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

/**
 * The trail's color right now during a flip: the swirl lerp while it
 * plays, the new hue once it is over.
 * @param {number} fromHue the hue the trail had before the flip
 * @param {number} toHue the hue after the flip
 * @param {number} elapsedMs ms since the flip
 * @returns {number} 0xRRGGBB
 */
export function swirlTrailColor(fromHue, toHue, elapsedMs) {
  return mixHueColors(fromHue, toHue, swirlProgress(elapsedMs));
}

// --- respawn shimmer -------------------------------------------------------

/** Shimmer alpha wave period (ms), normal flashing. */
export const SHIMMER_PERIOD_MS = 420;
/** Shimmer alpha wave period (ms) with Reduced Flashing: slower. */
export const SHIMMER_REDUCED_PERIOD_MS = 900;
/** Floor of the ship-alpha dip, normal (never a hard blink-out). */
export const SHIMMER_MIN_ALPHA = 0.55;
/** Floor with Reduced Flashing: the ship stays clearly visible. */
export const SHIMMER_REDUCED_MIN_ALPHA = 0.85;

/**
 * The ship's alpha during the respawn shield shimmer at `elapsedMs` after
 * the respawn: a SOFT sine wave between SHIMMER_MIN_ALPHA and 1 — a gentle
 * breathing, never the old hard 0.2 blink. With Reduced Flashing the wave
 * is slower (SHIMMER_REDUCED_PERIOD_MS) and shallower (floor
 * SHIMMER_REDUCED_MIN_ALPHA), so nothing flashes. Hostile input reads as a
 * fresh shimmer at full alpha.
 * @param {number} elapsedMs ms since the respawn
 * @param {boolean} [reduced=false] Reduced Flashing on
 * @returns {number} alpha (SHIMMER floor .. 1)
 */
export function shimmerAlpha(elapsedMs, reduced = false) {
  const el = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const period = reduced ? SHIMMER_REDUCED_PERIOD_MS : SHIMMER_PERIOD_MS;
  const floor = reduced ? SHIMMER_REDUCED_MIN_ALPHA : SHIMMER_MIN_ALPHA;
  const phase = (el % period) / period; // 0..1, starts at full alpha
  const wave = 0.5 + 0.5 * Math.cos(phase * Math.PI * 2); // 1 -> floor -> 1
  return floor + (1 - floor) * wave;
}