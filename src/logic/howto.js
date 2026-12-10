// How-to-play content (v2 M10) — pure data, so the screen in
// src/scenes/HowTo.js is a thin renderer and the keyboard-vs-touch
// selection can be unit-tested in Node. One screen, three blocks:
// the rules (hue matching first — it IS the game), the controls for the
// current device, and the meta keys every device shares.

/** The rules block: shown on every device, in this order. */
export const HOWTO_RULES = [
  'YOUR CANNON FIRES MAGENTA OR CYAN SHOTS.',
  'ONLY A MATCHING-HUE SHOT DAMAGES A DRONE —',
  'WRONG-HUE SHOTS PASS STRAIGHT THROUGH.',
  'FLIP YOUR HUE OFTEN. ENEMY FIRE HURTS EITHER WAY.',
  'EVERY SHIP HAS ONE ABILITY (Z / ✦) ON A COOLDOWN —',
  "THE RING BY THE SHIP SHOWS WHEN IT'S READY.",
  'CLEAR A FORMATION TO FACE THE NEXT WAVE',
  'AND PICK ONE OF THREE UPGRADE CARDS.',
  'COLLECT ◆ SHARDS AND SPEND THEM IN THE HANGAR.',
  // v5-M9: the new hulls' abilities in two breaths (the section budget
  // above the TUTORIAL button is tight by design — v5-M9 review added
  // the second line for ECHO/HALO, which Task A had left out).
  'NEW: LANCET OVERCHARGES · MOTH FLARES · ANVIL QUAKES.',
  'ECHO REWINDS TIME · HALO HUE NOVA + ORBIT SHIELDS.',
];

/** Keyboard controls (non-touch devices). */
export const KEYBOARD_CONTROLS = [
  '← → / A D    MOVE',
  'SPACE        FIRE (HOLD)',
  'X / SHIFT    FLIP HUE',
  'Z            SHIP ABILITY',
  '1 2 3        PICK UPGRADE CARD',
  'R            REROLL CARDS (◆)',
  'L            LOCK CARD (◆)',
  'P            PAUSE',
  'M            MUTE',
  'F            FULLSCREEN',
];

/** Touch controls (?touch=1 or a real touch device). */
export const TOUCH_CONTROLS = [
  'DRAG LOWER SCREEN    MOVE',
  'HOLD                 AUTO-FIRE',
  'TAP ◆                FLIP HUE',
  'TAP ✦                SHIP ABILITY',
  'TAP ❚❚               PAUSE',
  'CARD SCREEN          TAP A CARD TO PICK',
  'CARD SCREEN          REROLL / LOCK BUTTONS',
  'TAP ANYWHERE          START / RETRY',
];

/**
 * The controls block for a device: the keyboard table or the touch hints.
 * @param {boolean} touch isTouchDevice()'s answer
 * @returns {string[]} a fresh copy of the list
 */
export function howToControls(touch) {
  return (touch ? TOUCH_CONTROLS : KEYBOARD_CONTROLS).slice();
}

/**
 * The whole screen's content for a device.
 * @param {boolean} touch isTouchDevice()'s answer
 * @returns {{rules: string[], controls: string[]}} fresh copies
 */
export function howToLines(touch) {
  return { rules: HOWTO_RULES.slice(), controls: howToControls(touch) };
}