// Pure playfield math for v3 M1a ("full-width playfield"). The 540x960 base
// column (src/logic/layout.js) still owns the MENUS and upgrade cards, but
// gameplay no longer lives there: the PLAYFIELD is the full canvas width,
// 960 px tall and vertically centred exactly like the base was. Ship,
// bullets, formations, dives, kamikazes, shards, the drone and the HUD all
// lay out against this rect. No Phaser here so it can be tested in Node.

import { clamp } from './layout.js';

/** Playfield height in px (the base height, kept forever). */
export const PLAYFIELD_H = 960;
/** Margin from the canvas edges that gameplay respects (16 px, as before). */
export const PLAYFIELD_MARGIN = 16;
/** Base column spacing the formation spacing scales from (DESIGN v3-M1). */
export const BASE_SPACING_X = 68;
/** Canvas width the spacing/speed scaling is calibrated against. */
export const REFERENCE_W = 540;

/**
 * The playfield rect for a canvas size: FULL canvas width, PLAYFIELD_H tall,
 * vertically centred (same rule as baseRect's y, so the ship row, formation
 * rows and everything else keep their exact vertical placement). The width is
 * never centred or shrunk: at every size the playfield spans the canvas.
 * @param {number} canvasWidth current canvas width in px
 * @param {number} canvasHeight current canvas height in px
 * @param {number} [height=PLAYFIELD_H] playfield height in px
 * @returns {{x: number, y: number, width: number, height: number,
 *            cx: number, right: number, bottom: number}}
 */
export function playfieldRect(canvasWidth, canvasHeight, height = PLAYFIELD_H) {
  // Same clamped centring as baseRect: a degenerate/short-lived size can
  // never push the field outside the canvas.
  const y = Math.max(0, Math.floor((canvasHeight - height) / 2));
  return {
    x: 0,
    y,
    width: canvasWidth,
    height,
    cx: canvasWidth / 2,
    right: canvasWidth,
    bottom: y + height,
  };
}

/**
 * Ship speed multiplier for a playfield width (DESIGN v3-M1):
 * `min(2, sqrt(width / 540))`. A wide screen gives the ship more room, so it
 * also gets more speed; the cap keeps late-game control sane at 2x.
 * @param {number} width playfield (canvas) width in px
 * @returns {number} multiplier, 1 at 540 px and at most 2
 */
export function speedScale(width) {
  if (!(width > 0)) return 1;
  return Math.min(2, Math.sqrt(width / REFERENCE_W));
}

/**
 * Formation column spacing for a playfield width (DESIGN v3-M1):
 * `68 * min(2, sqrt(width / 540))` — the grid spreads wider on wide screens
 * instead of squeezing into the old 540 column. Callers still cap it so the
 * formation fits (see Enemies.spawnFormation).
 * @param {number} width playfield (canvas) width in px
 * @returns {number} spacing in px (68 at 540 px, at most 136)
 */
export function columnSpacing(width) {
  return BASE_SPACING_X * speedScale(width);
}

/**
 * Re-project an x coordinate from one playfield rect onto another (resize
 * safety): the RELATIVE position across the field is preserved, so nothing
 * is stranded off screen when the canvas shrinks or grows.
 * @param {number} x coordinate in the old rect's space
 * @param {{x: number, width: number}} oldRect previous playfield rect
 * @param {{x: number, width: number}} newRect current playfield rect
 * @returns {number} the projected x in the new rect's space
 */
export function projectX(x, oldRect, newRect) {
  if (!oldRect || !newRect || !(oldRect.width > 0)) return x;
  const rel = (x - oldRect.x) / oldRect.width;
  return newRect.x + rel * newRect.width;
}

/**
 * Clamp an x into a playfield rect with a margin on both sides.
 * @param {number} x
 * @param {{x: number, right: number}} rect playfield rect
 * @param {number} [margin=PLAYFIELD_MARGIN]
 * @returns {number}
 */
export function clampIntoField(x, rect, margin = PLAYFIELD_MARGIN) {
  return clamp(x, rect.x + margin, rect.right - margin);
}