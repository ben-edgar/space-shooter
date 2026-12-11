// Screen-transition math (v5-M15). PURE — no Phaser, no DOM: the scene
// wrapper lives in src/ui/sceneFlow.js and the unit tests here check the
// contract numbers (total under 250 ms) and the curves.
//
// A screen change fades the whole screen OUT over TRANSITION_OUT_MS, the
// scene swap happens at the black frame, and the new scene fades IN over
// TRANSITION_IN_MS — 220 ms total, under the 250 ms contract. While a
// transition runs, a TransitionLock swallows every further request, so a
// double-tap can never stack two scene changes.

/** Fade-out duration (ms): the old screen dims to the backdrop colour. */
export const TRANSITION_OUT_MS = 90;
/** Fade-in duration (ms): the new screen brightens from the backdrop. */
export const TRANSITION_IN_MS = 100;
/** Full out+in budget (ms) — the contract caps a screen change at 250. */
export const TRANSITION_TOTAL_MS = TRANSITION_OUT_MS + TRANSITION_IN_MS;
/** Contract ceiling (ms) a full transition must stay under. */
export const TRANSITION_MAX_MS = 250;
/** Overlay close (ms): a quick dim before an overlay stops. */
export const OVERLAY_CLOSE_MS = 80;

/** Backdrop colour the fade lands on: the game's background #05010f. */
export const FADE_RGB = [5, 1, 15];

/**
 * Normalised progress of a fade: 0 at the start, 1 at the end, clamped —
 * hostile inputs (NaN, negatives, overruns) can never escape 0..1.
 * @param {number} elapsed ms since the fade started
 * @param {number} duration the fade's total ms
 * @returns {number} 0..1
 */
export function fadeProgress(elapsed, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return 1;
  const t = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  return Math.min(1, t / duration);
}

/**
 * Eased fade alpha (a gentle ease-in-out — the wipe never looks stepped):
 * smoothstep of the linear progress. Pure.
 * @param {number} elapsed ms since the fade started
 * @param {number} duration the fade's total ms
 * @returns {number} 0..1 eased
 */
export function fadeAlpha(elapsed, duration) {
  const t = fadeProgress(elapsed, duration);
  return t * t * (3 - 2 * t);
}

/**
 * The scene-change guard (v5-M15): one transition at a time. tryLock()
 * claims the window and reports whether the caller owns it; a request that
 * arrives while the window is open is swallowed (a double-tap must never
 * stack two scene changes). Pure and clock-injected, so tests drive it.
 */
export class TransitionLock {
  constructor() {
    /** Timestamp (any monotonic clock) the lock releases at. */
    this.lockUntil = 0;
  }

  /** True while a transition is in flight. @param {number} now */
  isLocked(now) {
    return Number.isFinite(now) && now < this.lockUntil;
  }

  /**
   * Claim the transition window.
   * @param {number} now current time on a monotonic clock
   * @param {number} [duration=TRANSITION_TOTAL_MS] window length
   * @returns {boolean} true when THIS caller may run the transition
   */
  tryLock(now, duration = TRANSITION_TOTAL_MS) {
    if (this.isLocked(now)) return false;
    const ms = Number.isFinite(duration) && duration > 0
      ? duration : TRANSITION_TOTAL_MS;
    this.lockUntil = (Number.isFinite(now) ? now : 0) + ms;
    return true;
  }

  /** Release early (used when a transition is cut short). */
  unlock() {
    this.lockUntil = 0;
  }
}