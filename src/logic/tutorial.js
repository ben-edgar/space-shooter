// First-run tutorial (v3-M11, v4-M3) — pure state machine, no Phaser. The
// first Game ever (save.tutorialDone false) shows FOUR gated hints during
// wave 1, each waiting for the input it teaches:
//   1. MOVE    — waits until the ship has moved meaningfully (|dx| > 30 px)
//   2. FIRE    — waits for a shot (the run's shotsFired counter rises)
//   3. HUE     — "MATCH THE HUE!" — waits for a hue flip
//   4. ABILITY — waits for the ship's ability to be USED (v4-M3; the Z key
//     on keyboard, the ✦ button on touch). Its text is resolved per
//     ship/device by abilityHintText() when the hint is shown.
// While a hint is ACTIVE the world runs at TUTORIAL_TIME_SCALE (the scene
// applies it to the physics world and gates the dive scheduler — see
// src/scenes/game/tutorial.js). Any key/tap that is NOT the current hint's
// own input (plus the visible SKIP button) skips ALL hints; the third hint
// completing or any skip sets save.tutorialDone.
//
// This module is the decisions only: which gate is met, when to advance,
// which keys count as the hint's input. The scene owns the bar, the times
// scale and the persistence.

import { abilityFor } from './abilities.js';

/** World time scale while a hint is active (DESIGN v3-M11: 0.4×). */
export const TUTORIAL_TIME_SCALE = 0.4;

/** Meaningful movement, px (the MOVE hint's gate). */
export const MOVE_GATE_PX = 30;

/**
 * The ability hint's second line (DESIGN v4-M3): explains the readiness
 * ring on the HUD readout / touch button.
 */
export const ABILITY_HINT_SUBTEXT =
  'THE RING FILLS AS IT RECHARGES \u2014 GOLD MEANS READY';

/** Per-ability hint bodies (the "NAME: HOOK" half, DESIGN v4-M3). */
export const ABILITY_HINT_LINES = {
  dash: 'DASH: A QUICK DODGE',
  hueBurst: 'HUE BURST: A 12-SHOT FAN',
  aegisWall: 'AEGIS WALL: 4S OF SAFETY',
  huePulse: 'HUE PULSE: HITS EVERYTHING',
  // v5-M9: the five new hulls (the first three wired in M9 Task A).
  overcharge: 'OVERCHARGE: DOUBLE DAMAGE',
  flare: 'FLARE: DIVES CHASE IT',
  quake: 'QUAKE: SHOCKWAVE',
  rewind: 'REWIND: BACK 2 SECONDS',
  hueNova: 'HUE NOVA: SHOTS BECOME SHARDS',
};

/**
 * The ability hint's text for one ship and device (pure; DESIGN v4-M3).
 * Keyboard shows both tokens as in the design table ("Z / TAP \u2726"),
 * touch shows only the tap wording.
 * @param {string} shipId the equipped ship
 * @param {boolean} touch isTouchDevice()'s answer
 * @returns {?string} e.g. 'Z / TAP \u2726 \u2014 DASH: A QUICK DODGE', or null
 *   for a ship without an ability
 */
export function abilityHintText(shipId, touch) {
  const def = abilityFor(shipId);
  const line = def ? ABILITY_HINT_LINES[def.id] : null;
  if (!line) return null;
  return touch
    ? `TAP \u2726 \u2014 ${line}`
    : `Z / TAP \u2726 \u2014 ${line}`;
}

/**
 * The hints, in order. `keys` lists the key codes whose presses NEVER
 * skip the tutorial while this hint is up (they are the hint's own inputs —
 * pressing them advances the gate, or does nothing yet); every OTHER key
 * skips all hints. The ability hint's `text` is null in the table: it is
 * resolved per ship/device by abilityHintText() when the hint is shown.
 * @type {Array<{id: string, text: ?string, subtext?: string, keys: string[]}>}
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
  {
    // v4-M3: the fourth hint teaches the ship's ability. It completes the
    // FIRST use of the ability AT OR AFTER the hint arms. The hint itself
    // does not arm until the ability is READY (abilityHintArmed below and
    // the scene's tick): a ✦ tap during an earlier hint is not a key, so it
    // does not skip — it spends the ability, and DESIGN v4-M3 requires the
    // readiness cues to point at a LIVE button ("make sure it is ready when
    // the hint starts"). `subtext` is the second line explaining the
    // readiness ring while this hint is up.
    id: 'ability',
    text: null, // resolved by abilityHintText(shipId, touch)
    subtext: ABILITY_HINT_SUBTEXT,
    keys: ['Z'],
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
    /** abilityUses when the ABILITY hint was armed (v4-M3's origin). */
    abilityUsesAtHint: 0,
  };
}

function arm(state, obs) {
  state.originX = obs.x;
  state.shotsAtHint = obs.shotsFired;
  state.hueAtHint = obs.hue;
  state.abilityUsesAtHint = obs.abilityUses ?? 0;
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
  if (hint.id === 'ability') {
    // v4-M3: completes the FIRST use of the ability during the tutorial.
    return (obs.abilityUses ?? 0) > state.abilityUsesAtHint;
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
 * Whether the CURRENT hint may be shown (painted + its pulses started) on
 * this tick (pure; v4-M3 reviewer fix). Only the ABILITY hint is
 * conditional: it defers until the ability is READY, so a ✦ tap spent
 * during an earlier hint never leaves the pulsing ring / "GOLD MEANS
 * READY" subtext pointing at a dead button. Every other hint shows at
 * once; an inactive tutorial arms nothing.
 * @param {object} state createTutorialState()'s object
 * @param {boolean} ready the ability's readiness (abilityReady()'s answer;
 *   ignored for non-ability hints)
 * @returns {boolean}
 */
export function abilityHintArmed(state, ready) {
  if (!state || !state.active) return false;
  const hint = TUTORIAL_HINTS[state.hintIndex];
  if (!hint) return false;
  if (hint.id !== 'ability') return true;
  return ready === true;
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

/**
 * v5-M1b: the keys the PAUSE system consumes. The pause toggle's
 * keydown-P handler runs BEFORE the tutorial's catch-all keydown handler,
 * so by the time the tutorial sees a P press the pause state has already
 * flipped — and a resume P would look like "any other key" and skip every
 * hint. A press of one of these keys that pauses or resumes must NEVER
 * count as a skip (Escape too: it belongs to the pause-menu world, not to
 * the tutorial). Pure — tested.
 * @param {string} code a DOM KeyboardEvent.code
 * @returns {boolean}
 */
export function isPauseToggleKey(code) {
  return code === 'KeyP' || code === 'Escape';
}

/**
 * v5-M1d: the ability hint's caption while its ability is still charging
 * (a ✦ tap during hints 1–3 spends it). Shows the real caption straight
 * away with a charging line instead of leaving the PREVIOUS hint's text
 * ("MATCH THE HUE!") up for up to 12 s. Pure — tested.
 * @param {string} shipId a ship id
 * @param {boolean} touch touch device?
 * @returns {string} e.g. "Z / TAP ✦ — DASH: CHARGING…"
 */
export function abilityHintChargingText(shipId, touch) {
  const def = abilityFor(shipId);
  const name = def ? def.name : 'ABILITY';
  return `${touch ? 'TAP \u2726' : 'Z / TAP \u2726'} \u2014 ${name}: CHARGING\u2026`;
}