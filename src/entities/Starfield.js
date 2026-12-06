// Parallax starfield: three layers of code-drawn stars scrolling downward at
// different rates. Approach: each layer is ONE TileSprite over a generated
// texture with random star dots — the GPU-style tiling wrap is free, and the
// whole background costs 3 sprites regardless of star count. Per-frame cost
// is a single tilePositionY increment per layer.
/* global Phaser */
import { onViewportResize } from '../ui/viewport.js';

// Canvas size the star textures tile at; the tile wraps seamlessly because
// stars are random dots, not art. The TileSprites themselves cover the whole
// (EXPAND-mode) canvas, whatever its size — see the constructor below.
const TILE_W = 540;
const TILE_H = 320;

/**
 * Layer configuration: far -> near. Farther layers are dimmer, smaller and
 * slower (parallax). Counts are dots per tile (the tile is drawn once and
 * scrolled — these are NOT live sprites, so the budget is generous but kept
 * small so the texture stays tiny).
 * speed is px/second of downward scroll.
 */
export const STAR_LAYERS = [
  { key: 'stars-far', count: 42, minR: 0.4, maxR: 0.9, alpha: 0.35, speed: 10, depth: -12 },
  { key: 'stars-mid', count: 26, minR: 0.7, maxR: 1.3, alpha: 0.6, speed: 24, depth: -11 },
  { key: 'stars-near', count: 14, minR: 1.1, maxR: 1.8, alpha: 0.9, speed: 46, depth: -10 },
];

/**
 * Pure helper: random star dot positions inside a tile. Exported (and
 * Phaser-free) so the distribution can be tested in Node.
 * @param {number} count number of dots
 * @param {number} width tile width in px
 * @param {number} height tile height in px
 * @param {number} maxR largest dot radius (dots stay strictly inside)
 * @param {() => number} [rng=Math.random] uniform [0,1) source
 * @param {number} [minR=0.4] smallest dot radius (dots stay strictly inside)
 * @returns {Array<{x: number, y: number, r: number}>}
 */
export function starPositions(count, width, height, maxR, rng = Math.random, minR = 0.4) {
  const stars = [];
  for (let i = 0; i < count; i++) {
    // Keep dots at least minR inside the edges so the texture wrap is clean.
    const r = minR + rng() * (maxR - minR);
    stars.push({
      x: r + rng() * (width - 2 * r),
      y: r + rng() * (height - 2 * r),
      r,
    });
  }
  return stars;
}

/**
 * Build one layer's star texture (generated once per scene).
 * @param {Phaser.Scene} scene
 * @param {object} layer one STAR_LAYERS entry
 * @param {() => number} [rng=Math.random] randomness seam for tests/tools
 */
export function buildStarTexture(scene, layer, rng = Math.random) {
  if (scene.textures.exists(layer.key)) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const stars = starPositions(layer.count, TILE_W, TILE_H, layer.maxR, rng,
    layer.minR ?? 0.4);
  // Scale the nominal radius into a visible dot: alpha does the dimming for
  // far layers, radius does the size cue between layers.
  for (const s of stars) {
    g.fillStyle(0xffffff, layer.alpha);
    g.fillCircle(s.x, s.y, s.r);
  }
  g.generateTexture(layer.key, TILE_W, TILE_H);
  g.destroy();
}

export default class Starfield {
  /** @param {Phaser.Scene} scene */
  constructor(scene) {
    this.scene = scene;
    /** @type {Array<{ts: Phaser.GameObjects.TileSprite, speed: number}>} */
    this.layers = [];
    for (const cfg of STAR_LAYERS) {
      buildStarTexture(scene, cfg);
      const ts = scene.add.tileSprite(0, 0, 1, 1, cfg.key)
        .setOrigin(0).setDepth(cfg.depth);
      this.layers.push({ ts, speed: cfg.speed });
    }
    this.lastTime = null;
    // Cover the ENTIRE canvas (EXPAND mode grows it past the 540x960 base on
    // wide or tall screens): fit all layers to the current canvas size now,
    // and re-fit on every scale-manager resize.
    this.fit();
    onViewportResize(scene, () => this.fit());
  }

  /** Resize and re-place every layer over the full current canvas. */
  fit() {
    const { width, height } = this.scene.scale;
    for (const { ts } of this.layers) {
      ts.setSize(width, height);
      ts.setPosition(0, 0);
    }
  }

  /**
   * Scroll every layer downward at its own rate. Call once per frame, before
   * any early-returns in the scene update (the backdrop keeps drifting while
   * the WAVE card is up or the game is freezing).
   * @param {number} timeMs scene time in ms (same clock as scene.update)
   */
  update(timeMs) {
    const dt = this.lastTime === null ? 0 : Math.min(100, timeMs - this.lastTime);
    this.lastTime = timeMs;
    for (const { ts, speed } of this.layers) {
      // Wrap at the tile height so tilePositionY never grows unbounded over
      // a long session (free insurance; rendering is identical mod TILE_H).
      ts.tilePositionY = (ts.tilePositionY + (speed * dt) / 1000) % TILE_H;
    }
  }
}
