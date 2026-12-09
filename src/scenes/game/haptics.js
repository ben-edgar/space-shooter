// Haptics glue (v4-M9): the only place the game touches navigator.vibrate.
// The pattern table and the gate are pure (src/logic/haptics.js); this
// module reads the RUN-START snapshot of the setting (scene.hapticsEnabled,
// installed by setup.js installRunState — a Settings change applies to the
// NEXT run, same as shake/colorblind/reducedFlash), refuses to fire in
// demo/attract mode or on a hidden page, feature-detects the API, and
// treats every browser without navigator.vibrate as a quiet no-op.

import { patternFor, shouldVibrate } from '../../logic/haptics.js';

/**
 * Does this browser expose the Vibration API at all? 'vibrate' in
 * navigator (not just typeof) so a stubbed/assigned value counts; false in
 * Node and in browsers without the API.
 * @returns {boolean}
 */
export function vibrateSupported() {
  return typeof navigator !== 'undefined' && 'vibrate' in navigator;
}

/** Is the page hidden (backgrounded tab)? False when there is no DOM. */
export function pageHidden() {
  return typeof document !== 'undefined' && document.hidden === true;
}

/**
 * Fire the haptic pattern for an event, IF the gate allows it.
 * @param {import('../Game.js').default|null|undefined} scene the Game scene
 *        (reads scene.hapticsEnabled / scene.demo / scene.attract)
 * @param {string} event one of the HAPTIC_EVENTS keys
 * @returns {boolean} whether navigator.vibrate was actually called
 */
export function haptic(scene, event) {
  if (!scene || !shouldVibrate({
    enabled: scene.hapticsEnabled === true,
    demo: Boolean(scene.demo || scene.attract),
    hidden: pageHidden(),
  })) {
    return false;
  }
  const pattern = patternFor(event);
  if (!pattern || typeof navigator === 'undefined'
    || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    navigator.vibrate(pattern);
  } catch {
    return false; // some UAs throw on hostile patterns/policies: stay quiet
  }
  return true;
}