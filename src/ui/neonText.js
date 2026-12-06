// Neon-glow text helper (M7).
//
// The old glow layers used the text style's `shadow` with a large `blur`.
// Chromium's software rasterizer (headless screenshots, SwiftShader) draws
// large shadow blurs as a visible RECTANGULAR halo — the "box" that showed
// up around HUEBREAKER, GAME OVER and PAUSED. Layered translucent strokes
// under a bright core render the same in Canvas and WebGL, in every browser,
// and never box.
/* global Phaser */

/**
 * Add glowing neon text: two translucent stroke copies under a solid core.
 * All layers are centred on (x, y).
 * @param {Phaser.Scene} scene
 * @param {number} x centre x
 * @param {number} y centre y
 * @param {string} text
 * @param {{fontSize?: string, fontStyle?: string, color?: string,
 *          glow?: string, edge?: string, outer?: number,
 *          depth?: number}} [opts]
 *   color = core fill, glow = halo stroke colour, edge = optional 1px stroke
 *   on the core, outer = outer halo thickness in px.
 * @returns {Phaser.GameObjects.Text[]} [outer, mid, core]
 */
export function neonText(scene, x, y, text, opts = {}) {
  const {
    fontSize = '20px',
    fontStyle = 'bold',
    color = '#ffffff',
    glow = '#ff2bd6',
    edge = null,
    outer = 8,
    depth = 0,
  } = opts;
  const base = { fontFamily: 'monospace', fontSize, fontStyle };
  const mid = Math.max(2, Math.round(outer / 2.5));
  const outerText = scene.add.text(x, y, text, {
    ...base, color: glow, stroke: glow, strokeThickness: outer,
  }).setOrigin(0.5).setAlpha(0.3).setDepth(depth);
  const midText = scene.add.text(x, y, text, {
    ...base, color: glow, stroke: glow, strokeThickness: mid,
  }).setOrigin(0.5).setAlpha(0.55).setDepth(depth);
  const coreStyle = { ...base, color };
  if (edge) {
    coreStyle.stroke = edge;
    coreStyle.strokeThickness = 1;
  }
  const core = scene.add.text(x, y, text, coreStyle)
    .setOrigin(0.5).setDepth(depth);
  return [outerText, midText, core];
}
