// Pure layout math for the "any screen size" milestone: the game has a
// portrait BASE area (540x960) that is always fully visible and holds all
// gameplay and important UI. With Scale.EXPAND the canvas can be larger than
// the base (wider on desktop, taller on portrait phones); the extra space is
// starfield only. The base is centred in the canvas, so every scene lays out
// against the base rect, never the raw canvas. No Phaser here so it can be
// tested in Node.

/** Portrait base size: guaranteed-visible play + UI area. */
export const BASE_W = 540;
export const BASE_H = 960;

/**
 * The base rect: the 540x960 play area centred inside the (possibly larger)
 * canvas. Under EXPAND the canvas is never smaller than the base on either
 * axis, but the offsets clamp at 0 so a degenerate/short-lived size can
 * never push the base outside the canvas.
 * @param {number} canvasWidth current canvas width in px
 * @param {number} canvasHeight current canvas height in px
 * @param {number} [baseW=BASE_W]
 * @param {number} [baseH=BASE_H]
 * @returns {{x: number, y: number, width: number, height: number,
 *            cx: number, right: number, bottom: number}}
 */
export function baseRect(canvasWidth, canvasHeight, baseW = BASE_W, baseH = BASE_H) {
  const x = Math.max(0, Math.floor((canvasWidth - baseW) / 2));
  const y = Math.max(0, Math.floor((canvasHeight - baseH) / 2));
  return {
    x,
    y,
    width: baseW,
    height: baseH,
    cx: x + baseW / 2,
    right: x + baseW,
    bottom: y + baseH,
  };
}

/**
 * Clamp a value into [min, max]. Tolerates min > max by SWAPPING the bounds
 * (so clamp(v, 10, 4) behaves like clamp(v, 4, 10)) instead of throwing or
 * returning nonsense.
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(v, min, max) {
  return Math.min(Math.max(v, Math.min(min, max)), Math.max(min, max));
}
