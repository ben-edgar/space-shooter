// Touch-device detection (v2 M2). The pure capability check lives in
// src/logic/touch.js (testable in Node); this wrapper adds the two browser
// sides: ?touch=1 forces touch mode on any device (testing seam — e2e specs
// and screenshots), and real devices are detected via the pure check.
import { forceTouch } from '../urlOptions.js';
import { hasTouchSupport } from '../logic/touch.js';

/**
 * Should this session show and honour touch controls? True when ?touch=1
 * (or ?touch=true) is in the URL, else when the browser reports touch
 * support ('ontouchstart' in window || navigator.maxTouchPoints > 0).
 * Keyboard controls are ALWAYS wired too, regardless of this answer.
 * @returns {boolean}
 */
export function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  if (forceTouch()) return true;
  return hasTouchSupport(window);
}