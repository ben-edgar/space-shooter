// Player bullet trails (v2 M8 cosmetics): the equipped 'trail' cosmetic
// changes how bullets render in flight. Looks only — bullets keep their
// speed, damage and hue rules; this just leaves a fading ghost behind each
// active bullet from a small pooled set of images (cheap: one ghost per
// bullet per interval, capped pool, released on fade-out).
//
// Styles (src/logic/shop.js catalog):
// - trail.dot    the default look: no trail at all
// - trail.ribbon a stretched, fast-fading bolt ghost (reads as a ribbon)
// - trail.sparks small ADD-blend sparks flicking off the bullet
// - trail.plasma a fat soft glow pulsing behind the bullet
/* global Phaser */

import { explodeCapped } from '../logic/particleCap.js';

const MAX_GHOSTS = 80; // pool cap: 80 fading images is already plenty

// Per-style tuning. `kind: 'spark'` uses the shared particle emitter
// instead of the ghost-image pool.
const STYLES = {
  'trail.dot': null,
  'trail.ribbon': {
    texture: 'bullet', interval: 24, alpha: 0.4,
    scaleX: 1, scaleY: 1.9, fade: 170, blend: 0,
  },
  'trail.sparks': { kind: 'spark', interval: 55 },
  'trail.plasma': {
    texture: 'spark', interval: 34, alpha: 0.8,
    scaleX: 1.6, scaleY: 1.6, fade: 300, blend: 1, // 1 = ADD
  },
};

export default class BulletTrails {
  /**
   * @param {Phaser.Scene} scene a Game scene (needs `bullets` by update time)
   * @param {string} [styleId] equipped cosmetic id; unknown falls back to
   *        'trail.dot' (no trail)
   */
  constructor(scene, styleId) {
    this.scene = scene;
    this.style = Object.hasOwn(STYLES, styleId) ? styleId : 'trail.dot';
    /** @type {object|null} style tuning; null = the default dot look. */
    this.cfg = STYLES[this.style];
    /** Pooled ghost images (inert when free). */
    this.pool = [];
    /** bullet -> scene time of its last trail spawn. */
    this.lastAt = new Map();
    this.emitter = null;
    if (this.style === 'trail.sparks') {
      this.emitter = scene.add.particles(0, 0, 'spark', {
        speed: { min: 40, max: 140 },
        lifespan: 260,
        scale: { start: 0.8, end: 0 },
        alpha: { start: 0.9, end: 0 },
        blendMode: 'ADD',
        emitting: false,
      }).setDepth(2);
    }
  }

  /** A free ghost image from the pool (creating one when below the cap). */
  ghost() {
    for (const g of this.pool) {
      if (!g.active) return g;
    }
    if (this.pool.length >= MAX_GHOSTS) return null;
    const g = this.scene.add.image(0, 0, 'spark')
      .setDepth(2).setVisible(false).setActive(false);
    this.pool.push(g);
    return g;
  }

  /** Drop bookkeeping for bullets that no longer exist (bounded map). */
  prune() {
    if (this.lastAt.size <= 128) return;
    const active = new Set(
      this.scene.bullets.group.getChildren()
        .filter((b) => b.active)
        .map((b) => b),
    );
    for (const key of this.lastAt.keys()) {
      if (!active.has(key)) this.lastAt.delete(key);
    }
  }

  /**
   * Spawn this frame's trail ghosts for every active bullet (rate-limited
   * per bullet by the style's interval). Call once per Game update.
   * @param {number} time scene time in ms
   */
  update(time) {
    if (!this.cfg || !this.scene.bullets) return;
    this.prune();
    for (const b of this.scene.bullets.group.getChildren()) {
      if (!b.active) continue;
      const last = this.lastAt.get(b) ?? -Infinity;
      if (time - last < this.cfg.interval) continue;
      this.lastAt.set(b, time);
      if (this.style === 'trail.sparks') {
        this.emitter.setParticleTint(b.hue);
        explodeCapped(this.scene, this.emitter, 2, b.x, b.y + 8);
        continue;
      }
      const g = this.ghost();
      if (!g) continue;
      g.setTexture(this.cfg.texture)
        .setActive(true)
        .setVisible(true)
        .setPosition(b.x, b.y)
        .setTint(b.hue)
        .setBlendMode(this.cfg.blend)
        .setScale(this.cfg.scaleX, this.cfg.scaleY)
        .setAlpha(this.cfg.alpha);
      this.scene.tweens.add({
        targets: g,
        alpha: 0,
        duration: this.cfg.fade,
        onComplete: () => {
          g.setVisible(false).setActive(false).setScale(1, 1);
        },
      });
    }
  }
}