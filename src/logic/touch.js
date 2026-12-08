// Pure touch-control rules for v2 M2. Nothing here touches Phaser or the
// DOM (hasTouchSupport takes the window-like object as an argument), so the
// drag zone and the button placements can be unit-tested in Node.

/**
 * Fraction of the base height below which a touch counts as the "drag zone"
 * (drag anywhere down there to steer the ship). 0.55 keeps the whole upper
 * playfield — formation, HUD, pause button — free of accidental drags.
 */
export const DRAG_ZONE_FRACTION = 0.55;

/**
 * Does this window-like object look like a touch device? Either an
 * `ontouchstart` handler is present or the browser reports touch points.
 * @param {{ontouchstart?: unknown, navigator?: {maxTouchPoints?: number}}|null} win
 * @returns {boolean}
 */
export function hasTouchSupport(win) {
  if (!win) return false;
  if (win.ontouchstart !== undefined) return true;
  return Boolean(win.navigator && win.navigator.maxTouchPoints > 0);
}

/**
 * Is a game-space y inside the drag zone for this rect? The boundary
 * (exactly 55% down) counts as inside. v3 M1a: callers pass the full-width
 * PLAYFIELD rect (src/logic/playfield.js), not the 540 base column.
 * @param {number} y game-space y (pointer.y)
 * @param {{y: number, height: number}} rect a playfield rect
 * @returns {boolean}
 */
export function isInDragZone(y, base) {
  return y >= base.y + base.height * DRAG_ZONE_FRACTION;
}

/** Hue-flip button radius: 36px -> a 72px-diameter thumb target. */
export const FLIP_BUTTON_RADIUS = 36;
/**
 * Ability button radius (v3 M4): the same 72px thumb target as the flip
 * button — it mirrors the ◆ flip button across the bottom edge.
 */
export const ABILITY_BUTTON_RADIUS = FLIP_BUTTON_RADIUS;
/** Pause button side: 48px (>= the 44px minimum tap target). */
export const PAUSE_BUTTON_SIZE = 48;
/** Margin from the rect edges for the touch buttons. */
const TOUCH_BUTTON_INSET = 16;

/**
 * The hue-flip button circle: bottom-RIGHT corner INSIDE the rect, where a
 * thumb reaches. Centre is inset 16px from both corner edges. v3 M1a: the
 * Game passes a CANVAS-corner rect, so the button sits at the canvas's
 * bottom-right however wide the playfield is.
 * @param {{right: number, bottom: number}} rect
 * @returns {{cx: number, cy: number, radius: number}}
 */
export function flipButtonRect(base) {
  return {
    cx: base.right - TOUCH_BUTTON_INSET - FLIP_BUTTON_RADIUS,
    cy: base.bottom - TOUCH_BUTTON_INSET - FLIP_BUTTON_RADIUS,
    radius: FLIP_BUTTON_RADIUS,
  };
}

/**
 * The ability button circle (v3 M4): bottom-LEFT corner INSIDE the rect —
 * the mirror of flipButtonRect — where the OTHER thumb reaches. Same inset
 * and radius; the centre is inset 16px from the left/bottom corner edges.
 * @param {{x: number, bottom: number}} rect a canvas-corner rect
 * @returns {{cx: number, cy: number, radius: number}}
 */
export function abilityButtonRect(base) {
  return {
    cx: base.x + TOUCH_BUTTON_INSET + ABILITY_BUTTON_RADIUS,
    cy: base.bottom - TOUCH_BUTTON_INSET - ABILITY_BUTTON_RADIUS,
    radius: ABILITY_BUTTON_RADIUS,
  };
}

/**
 * The pause button square: top-RIGHT area inside the rect, below the LIVES
 * and WAVE readouts (which end around y + 51) and far above the drag
 * zone, so it can never be reached by a steering drag. The shard counter is
 * placed BELOW this button (y + 121..135) so the two never overlap. v3 M1a:
 * the Game pins it to the canvas's right edge (top-right of the playfield).
 * @param {{right: number, y: number}} rect
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function pauseButtonRect(base) {
  return {
    x: base.right - TOUCH_BUTTON_INSET - PAUSE_BUTTON_SIZE,
    y: base.y + 64,
    width: PAUSE_BUTTON_SIZE,
    height: PAUSE_BUTTON_SIZE,
  };
}