// The player's ship: a neon dart drawn in code, tinted with the player's
// current hue (magenta or cyan — the M4 twist). Moves along the bottom with
// ArrowLeft/ArrowRight or A/D and fires upward with Space (cooldown).
// X or Shift flips the hue (instant recolor + a small ring pulse).
// Touch (v2 M2): the scene's drag wiring sets touchTargetX (direct
// positioning toward the finger, clamped to the base) and touchFiring
// (auto-fire on the same cooldown as Space); both stay null/false on
// non-touch devices, so keyboard play is unchanged.
// In demo mode (?demo=1) the decisions come from src/logic/autopilot.js.
/* global Phaser */
import { autopilotDecide } from '../logic/autopilot.js';
import { HUE_MAGENTA, flipHue } from '../logic/hues.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { baseOf } from '../ui/viewport.js';
import { clamp } from '../logic/layout.js';

const SHIP_W = 32;
const SHIP_H = 32;

// Minimum gap between hue flips for the autopilot (ms): enough to settle on
// a hue so the demo never flickers between colors frame to frame.
const AUTO_FLIP_COOLDOWN_MS = 600;
// The demo ship moves a little faster and keeps a wider dodge band than a
// human player: attract mode should look confident and survive long runs.
const AUTO_SPEED_MULT = 1.3;
const AUTO_DODGE_BAND = 60;

export function buildShipTexture(scene) {
  if (scene.textures.exists('ship')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });

  // White base: the sprite is tinted with the ship's current hue, so the
  // hull recolors instantly on a flip.

  // Soft glow: a larger translucent triangle behind the hull.
  g.fillStyle(0xffffff, 0.18);
  g.fillTriangle(SHIP_W / 2, 0, SHIP_W / 2 - 14, SHIP_H, SHIP_W / 2 + 14, SHIP_H);

  // Hull: dart shape.
  g.fillStyle(0xffffff, 1);
  g.fillTriangle(SHIP_W / 2, 2, SHIP_W / 2 - 10, SHIP_H - 4, SHIP_W / 2 + 10, SHIP_H - 4);

  // Engine notch.
  g.fillStyle(0x05010f, 1);
  g.fillRect(SHIP_W / 2 - 3, SHIP_H - 9, 6, 5);

  // Bright core line.
  g.lineStyle(2, 0xffffff, 1);
  g.lineBetween(SHIP_W / 2, 6, SHIP_W / 2, SHIP_H - 10);

  g.generateTexture('ship', SHIP_W, SHIP_H);
  g.destroy();
}

/** Ring texture for the hue-flip pulse (white; tinted per flip). */
export function buildRingTexture(scene) {
  if (scene.textures.exists('ring')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.lineStyle(2, 0xffffff, 1);
  g.strokeCircle(14, 14, 12);
  g.generateTexture('ring', 28, 28);
  g.destroy();
}

export default class Player {
  /**
   * @param {Phaser.Scene} scene
   * @param {number} x start x
   * @param {number} y start y
   * @param {object} [opts]
   * @param {number} [opts.hue=HUE_MAGENTA] starting hue
   * @param {boolean} [opts.attract=false] attract-mode backdrop (Title):
   *        the autopilot drives the ship and no keyboard keys are
   *        registered, so the Title's own SPACE handling can't conflict
   */
  constructor(scene, x, y, opts = {}) {
    buildShipTexture(scene);
    buildRingTexture(scene);
    this.scene = scene;
    this.sprite = scene.physics.add.sprite(x, y, 'ship');
    this.sprite.setCollideWorldBounds(true);
    this.speed = 280;
    this.fireDelayMs = 220;
    this.nextFireAt = 0;
    this.startX = x;
    this.startY = y;
    /** True while wrecked (between death and respawn); hits are ignored. */
    this.dead = false;
    /** The ship's current hue (the M4 twist state). */
    this.hue = opts.hue ?? HUE_MAGENTA;
    this.sprite.setTint(this.hue);
    /** Scene time of the autopilot's last hue flip (cooldown gate). */
    this.lastFlipAt = null;
    /** Hue the autopilot is committed to (anti-strobe), or null. */
    this.commitHue = null;
    /** Touch steering (v2 M2): finger x to follow, or null when not dragging. */
    this.touchTargetX = null;
    /** True while a touch is held in the drag zone (auto-fire). */
    this.touchFiring = false;

    if (opts.attract) {
      // No keyboard registration at all: the autopilot never reads keys, and
      // keeping the ship's keys off the Title's keyboard plugin guarantees
      // "PRESS SPACE" can't be swallowed or double-consumed.
      this.keys = null;
    } else {
      this.keys = scene.input.keyboard.addKeys({
        left: 'LEFT',
        right: 'RIGHT',
        a: 'A',
        d: 'D',
        space: 'SPACE',
        x: 'X',
        shift: 'SHIFT',
      });
    }
  }

  /** Recolor the ship (and remember the hue for bullets/damage checks). */
  setHue(hue) {
    this.hue = hue;
    this.sprite.setTint(hue);
  }

  /** Flip magenta ⇄ cyan, recolor, pulse a tinted ring and blip. */
  flipHue() {
    this.setHue(flipHue(this.hue));
    if (!this.dead) this.pulseRing();
    playSfxInScene(this.scene, 'hueFlip'); // short blip; silent attract backdrop
    return this.hue;
  }

  /** Small expanding ring pulse in the new hue (flip feedback). */
  pulseRing() {
    const ring = this.scene.add.image(this.sprite.x, this.sprite.y, 'ring')
      .setTint(this.hue)
      .setDepth(6)
      .setScale(0.4)
      .setAlpha(0.9);
    this.scene.tweens.add({
      targets: ring,
      scale: 2.2,
      alpha: 0,
      duration: 260,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  /** @param {number} time Phaser time in ms. @param {import('./Bullets.js').default} bullets */
  update(time, bullets) {
    if (!this.keys) return; // attract-mode ship is autopilot-driven only
    const goingLeft = this.keys.left.isDown || this.keys.a.isDown;
    const goingRight = this.keys.right.isDown || this.keys.d.isDown;
    this.sprite.setVelocityX((goingRight ? this.speed : 0) - (goingLeft ? this.speed : 0));

    // Hue flip on a fresh press of X or Shift (JustDown = one flip per press).
    if (Phaser.Input.Keyboard.JustDown(this.keys.x)
      || Phaser.Input.Keyboard.JustDown(this.keys.shift)) {
      this.flipHue();
    }

    // Touch steering (v2 M2): while a finger drags, the ship follows it
    // horizontally (direct positioning, clamped into the base). touchTargetX
    // stays null on non-touch devices, so this never runs for keyboard play.
    if (this.touchTargetX !== null && !this.dead) {
      const base = baseOf(this.scene);
      this.sprite.setPosition(
        clamp(this.touchTargetX, base.x + 16, base.right - 16), this.sprite.y);
    }

    // Fire: Space (keyboard) or a held touch in the drag zone — the same
    // cooldown and hue rules either way.
    if ((this.keys.space.isDown || this.touchFiring) && time >= this.nextFireAt) {
      this.nextFireAt = time + this.fireDelayMs;
      bullets.fire(this.sprite.x, this.sprite.y - SHIP_H / 2, this.hue);
    }
  }

  /**
   * One autopilot frame (?demo=1 attract mode). Decisions come from the pure
   * functions in src/logic/autopilot.js — including the hue flip — so the
   * same logic can later drive the Title-screen background.
   * @param {number} time Phaser time in ms
   * @param {import('./Bullets.js').default} bullets
   * @param {Array<number|{x: number, hue: number}>} targets alive enemies
   * @param {Array<{x: number, y: number}>} [threats] enemy bullet positions
   */
  autopilotUpdate(time, bullets, targets, threats = []) {
    const base = baseOf(this.scene);
    const decision = autopilotDecide(this.sprite.x, targets, {
      threats,
      shipY: this.sprite.y,
      // The dodge band clamps against the BASE area (540 wide, centred in
      // the EXPAND canvas), so the clamp uses base.x .. base.x + base.width.
      worldWidth: base.width,
      worldLeft: base.x,
      bandHalfWidth: AUTO_DODGE_BAND,
      currentHue: this.hue,
      now: time,
      lastFlipAt: this.lastFlipAt,
      flipCooldownMs: AUTO_FLIP_COOLDOWN_MS,
      committedHue: this.commitHue,
    });
    this.commitHue = decision.commitHue;
    this.sprite.setVelocityX(decision.moveDir * this.speed * AUTO_SPEED_MULT);

    if (decision.flip) {
      this.flipHue();
      this.lastFlipAt = time;
    }

    if (decision.fire && time >= this.nextFireAt) {
      this.nextFireAt = time + this.fireDelayMs;
      bullets.fire(this.sprite.x, this.sprite.y - SHIP_H / 2, this.hue);
    }
  }

  /** Blow the ship up: hide it and disable its body so nothing can hit it. */
  die() {
    this.dead = true;
    this.sprite.setVelocity(0);
    this.sprite.body.enable = false;
    this.sprite.setVisible(false);
  }

  /** Put the ship back at its start position after a respawn delay. */
  respawn() {
    this.dead = false;
    this.sprite.setPosition(this.startX, this.startY);
    this.sprite.setVelocity(0);
    this.sprite.setAlpha(1);
    this.sprite.setVisible(true);
    this.sprite.body.reset(this.startX, this.startY);
    this.sprite.body.enable = true;
  }
}
