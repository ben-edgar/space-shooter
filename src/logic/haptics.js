// Haptics (v4-M9): the vibration pattern table and the pure gating rule.
// Nothing here touches the DOM — src/scenes/game/haptics.js is the thin
// browser glue that feature-detects navigator.vibrate and fires a pattern
// when shouldVibrate() says yes. The patterns are ms arrays per the
// DESIGN v4-M9 contract; a 0 in a pattern is a pause (the platform's
// semantics), never a buzz.

/**
 * The four haptic events and their patterns (ms arrays, v4-M9 contract):
 * - abilityUsed:  the ship ability fired (Z / the touch button);
 * - abilityReady: a USED ability turned ready mid-run (the M4 cue);
 * - lifeLost:     the player lost a life (a hit, not an Aegis block);
 * - bossKill:     the boss's death sequence lands its final payout.
 */
export const HAPTIC_PATTERNS = Object.freeze({
  abilityUsed: Object.freeze([30]),
  abilityReady: Object.freeze([12]),
  lifeLost: Object.freeze([0, 70, 50, 70]),
  bossKill: Object.freeze([0, 100, 50, 100, 50, 140]),
});

/** The known event names (same order as the table above). */
export const HAPTIC_EVENTS = Object.freeze(Object.keys(HAPTIC_PATTERNS));

/**
 * The pattern for an event, as a fresh mutable copy (callers may hand it to
 * navigator.vibrate; nothing can mutate the frozen table). Unknown events —
 * hostile strings, objects, undefined — return null.
 * @param {string} event one of HAPTIC_EVENTS
 * @returns {number[]|null} the ms array, or null for an unknown event
 */
export function patternFor(event) {
  if (typeof event !== 'string') return null; // no key coercion
  const pattern = HAPTIC_PATTERNS[event];
  return Array.isArray(pattern) ? [...pattern] : null;
}

/**
 * THE gate (pure): a phone may only buzz when all three hold —
 * the setting is on (settings.vibration === true), the game is NOT the
 * demo/attract autopilot, and the page is visible (a hidden tab must not
 * buzz; the browser would mostly drop it anyway, but the rule is ours).
 * Everything defaults to the safe side: missing/hostile inputs mean NO.
 * @param {{enabled?: unknown, demo?: unknown, hidden?: unknown}} [state]
 * @returns {boolean}
 */
export function shouldVibrate(state) {
  const s = (typeof state === 'object' && state !== null) ? state : {};
  return s.enabled === true && s.demo !== true && s.hidden !== true;
}

/**
 * Does the Settings screen show the VIBRATION row (v5-M2h)? Only on TOUCH
 * devices that have navigator.vibrate: desktop Chrome exposes the function
 * but nothing can ever vibrate, so the row would be a dead control there.
 * Hostile inputs mean NO. Pure — tested.
 * @param {{vibrate?: unknown, touch?: unknown}} [state]
 * @returns {boolean}
 */
export function shouldShowVibrationRow(state) {
  const s = (typeof state === 'object' && state !== null) ? state : {};
  return s.vibrate === true && s.touch === true;
}