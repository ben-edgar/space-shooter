// Pure layout for the post-wave upgrade card screen (v2 M5): where the 3
// cards sit inside the 540x960 BASE rect and how the keyboard highlight
// moves. The UI (src/ui/upgradeCards.js) draws them; tests pin the geometry
// (big touch targets, inside the base) without a browser.

/** Card size on the 540-wide base: a 460x150 thumb target per card. */
export const CARD_WIDTH = 460;
export const CARD_HEIGHT = 150;
export const CARD_GAP = 26;
/** Cards default to 3 (draftUpgrades count). */
export const CARD_COUNT = 3;

/**
 * Card rects for the screen, centred in the base as a vertical stack (large
 * tap targets, readable one-line descriptions). Title space is reserved
 * above the stack by nudging it slightly up.
 * @param {{x: number, y: number, width: number, height: number,
 *          cx: number}} base base rect (src/logic/layout.js)
 * @param {number} [count=3]
 * @returns {Array<{x: number, y: number, width: number, height: number,
 *                  cx: number, cy: number}>}
 */
export function upgradeCardRects(base, count = CARD_COUNT) {
  const c = Math.max(1, count);
  const total = c * CARD_HEIGHT + (c - 1) * CARD_GAP;
  // Centre the stack with a slight upward nudge: the "CHOOSE AN UPGRADE"
  // title sits above and the input hint below, both inside the base.
  const top = base.y + (base.height - total) / 2 - 30;
  const x = base.x + (base.width - CARD_WIDTH) / 2;
  const rects = [];
  for (let i = 0; i < c; i++) {
    const y = top + i * (CARD_HEIGHT + CARD_GAP);
    rects.push({
      x, y, width: CARD_WIDTH, height: CARD_HEIGHT,
      cx: x + CARD_WIDTH / 2, cy: y + CARD_HEIGHT / 2,
    });
  }
  return rects;
}

/**
 * Level number as a roman numeral (v3 M3): 1 -> "I", 2 -> "II", 3 -> "III".
 * The card screen badges level-ups ("Lv II") and the pause BUILD panel
 * lists "Name II". Anything below 1 or hostile input clamps to "I".
 * @param {number} n
 * @returns {string}
 */
export function romanNumeral(n) {
  const v = Math.max(1, Math.min(10, Math.floor(Number(n)) || 1));
  return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX',
    'X'][v];
}

/**
 * Move the highlight by `delta` cards with wrap-around (list navigation:
 * past the last card wraps to the first and vice versa).
 * @param {number} current 0-based highlighted index
 * @param {number} delta -1 (up/left) or +1 (down/right)
 * @param {number} count how many cards
 * @returns {number} the new 0-based index
 */
export function moveHighlight(current, delta, count) {
  if (count <= 0) return 0;
  return (((current + delta) % count) + count) % count;
}