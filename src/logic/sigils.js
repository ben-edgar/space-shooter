// Colorblind SIGILS (v3-M11) — pure data and key math, no Phaser. The rule:
// when the COLORBLIND MARKS setting is on, hue must never be the only
// signal. The system is one glyph per hue, applied EVERYWHERE:
//   magenta = ▲ triangle (sigil 'tri')
//   cyan    = ● circle   (sigil 'dot')
// Enemy bodies carry the glyph baked into a generated texture variant,
// enemy bullets get a small tinted glyph, the player hull rides a glyph
// image, and the HUD hue swatch shows the same glyph as text. Marks-OFF
// mode is exactly the old game — no glyph anywhere.

import { HUE_CYAN } from './hues.js';

/** The glyph id for the magenta hue. */
export const SIGIL_TRI = 'tri';
/** The glyph id for the cyan hue. */
export const SIGIL_DOT = 'dot';

/** The HUD text glyph per sigil id (one system: ▲/● everywhere). */
export const SIGIL_GLYPH = { [SIGIL_TRI]: '\u25B2', [SIGIL_DOT]: '\u25CF' };

/**
 * The sigil id for a hue: cyan is the circle, everything else (including
 * hostile values — the twist needs two well-defined states) is the triangle.
 * @param {number} hue
 * @returns {'tri'|'dot'}
 */
export function sigilForHue(hue) {
  return hue === HUE_CYAN ? SIGIL_DOT : SIGIL_TRI;
}

/**
 * The HUD/text glyph for a hue ('▲' or '●').
 * @param {number} hue
 * @returns {string}
 */
export function sigilGlyphForHue(hue) {
  return SIGIL_GLYPH[sigilForHue(hue)];
}

/**
 * Texture key of the colorblind-marked enemy texture for one type+hue pair
 * (built by src/entities/enemies/textures.js when marks are on).
 * @param {string} type enemy type id
 * @param {number} hue
 * @returns {string}
 */
export function markedEnemyTextureKey(type, hue) {
  const side = hue === HUE_CYAN ? 'c' : 'm';
  return `mk_${type}_${side}`;
}

/**
 * Texture key of a colorblind-marked enemy bullet for a hue: the white dot
 * with the hue's small glyph tinted on it (built by EnemyBullets).
 * @param {number} hue
 * @returns {string}
 */
export function markedEnemyBulletTextureKey(hue) {
  return `enemyBulletSigil_${sigilForHue(hue)}`;
}

/**
 * Texture key of the hull sigil image for a hue (white glyph with a dark
 * edge — readable on any tinted hull; built by Player via textures.js).
 * @param {number} hue
 * @returns {string}
 */
export function shipSigilTextureKey(hue) {
  return `shipSigil_${sigilForHue(hue)}`;
}
