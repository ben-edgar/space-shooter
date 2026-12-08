// First-run tutorial (v3-M11) — pure state machine, no Phaser. The first
// Game ever (save.tutorialDone false) shows THREE gated hints during wave 1,
// each waiting for the input it teaches:
//   1. MOVE  — waits until the ship has moved meaningfully (|dx| > 30 px)
//   2. FIRE  — waits for a shot (the run's shotsFired counter rises)
//   3. HUE   — "MATCH THE HUE!" — waits for a hue flip
// While a hint is ACTIVE the world runs at TUTORIAL_TIME_SCALE (the scene
// applies it to the physics world and gates the dive scheduler — see
// src/scenes/game/tutorial.js). Any key/tap that is NOT the current hint's
// own input (plus the visible SKIP button) skips ALL hints; the third hint
// completing or any skip sets save.tutorialDone.
//
// This module is the decisions only: which gate is met, when to advance,
// which keys count as the hint's input. The scene owns the bar, the times
// scale and the persistence.

/** World speed while a hint is active (DESIGN v3-M11: 0.4×; the scene applies 1 / this to the inverted arcade timeScale). */
export const TUTORIAL_TIME_SCALE = 0.4;

/** Meaningful movement, px (the MOVE hint's gate). */
export const MOVE_GATE_PX = 30;

/**
 * The three hints, in order. `keys` lists the key codes whose presses NEVER
 * skip the tutorial while this hint is up (they are the hint's own inputs —
 * pressing them advances the gate, or does nothing yet); every OTHER key
 * skips all hints.
 * @type {Array<{id: string, text: string, keys: string[]}>}
 */
export const TUTORIAL_HINTS = [
  {
    id: 'move',
    text: '\u25C0 \u25B6 / DRAG \u2014 MOVE',
    keys: ['ArrowLeft', 'ArrowRight', 'A', 'D'],
  },
  {
    id: 'fire',
    text: 'SPACE / HOLD \u2014 FIRE',
    keys: ['Space'],
  },
  {
    id: 'hue',
    text: 'MATCH THE HUE! X / TAP THE HUE CHIP',
    keys: ['X', 'Shift'],
  },
];

/** A fresh, inactive tutorial state. */
export function createTutorialState() {
  return {
    active: false,
    /** The tutorial finished through its gates (all three hints done). */
    done: false,
    /** The tutorial was skipped (any non-input key/tap or the SKIP button). */
    skipped: false,
    /** Scene-side latch: the bar/timescale/save teardown ran (idempotence). */
    finished: false,
    /** Index into TUTORIAL_HINTS of the hint currently showing. */
    hintIndex: 0,
    /** Ship x when the current hint was armed (the MOVE gate's origin). */
    originX: 0,
    /** shotsFired when the FIRE hint was armed. */
    shotsAtHint: 0,
    /** Player hue when the HUE hint was armed. */
    hueAtHint: null,
  };
}

function arm(state, obs) {
  state.originX = obs.x;
  state.shotsAtHint = obs.shotsFired;
  state.hueAtHint = obs.hue;
}

/**
 * Start the tutorial at hint 0, armed against the current observations.
 * @param {object} state createTutorialState()'s object
 * @param {{x: number, shotsFired: number, hue: number}} obs
 */
export function beginTutorial(state, obs) {
  state.active = true;
  state.done = false;
  state.skipped = false;
  state.hintIndex = 0;
  arm(state, obs);
}

/**
 * Is the CURRENT hint's gate satisfied by these observations?
 * @param {object} state
 * @param {{x: number, shotsFired: number, hue: number}} obs
 * @returns {boolean}
 */
export function tutorialGateMet(state, obs) {
  if (!state.active) return false;
  const hint = TUTORIAL_HINTS[state.hintIndex];
  if (!hint) return false;
  if (hint.id === 'move') {
    return Math.abs(obs.x - state.originX) > MOVE_GATE_PX;
  }
  if (hint.id === 'fire') {
    return obs.shotsFired > state.shotsAtHint;
  }
  return obs.hue !== state.hueAtHint;
}

/**
 * Advance the tutorial if the current gate is met: re-arm against the
 * observations, move to the next hint, or finish when the last one is done.
 * @param {object} state
 * @param {{x: number, shotsFired: number, hue: number}} obs
 * @returns {?number} the new hintIndex, or null when nothing advanced
 *   (a finish returns null with state.active false and state.done true)
 */
export function tutorialAdvance(state, obs) {
  if (!tutorialGateMet(state, obs)) return null;
  state.hintIndex += 1;
  if (state.hintIndex >= TUTORIAL_HINTS.length) {
    state.active = false;
    state.done = true;
    return null;
  }
  arm(state, obs);
  return state.hintIndex;
}

/**
 * Skip ALL hints (a non-input key, or the visible SKIP button): the flag
 * persists like a natural finish (the tutorial is a one-time thing).
 * @param {object} state
 */
export function skipTutorial(state) {
  state.active = false;
  state.skipped = true;
}

/**
 * Whether a key press should be swallowed from the skip rule: the press is
 * the CURRENT hint's own input (it may satisfy its gate) and must never
 * skip the tutorial on the frame it arrives.
 * @param {object} state
 * @param {string} key Phaser key name ('Space', 'ArrowLeft', 'X', ...)
 * @returns {boolean}
 */
export function isTutorialInputKey(state, key) {
  if (!state.active) return false;
  const hint = TUTORIAL_HINTS[state.hintIndex];
  return Boolean(hint && hint.keys.includes(key));
}