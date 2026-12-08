// The player's ship: a neon hull drawn in code per SHIP (v2 M7: Whisper
// triangle, Wasp dart, Bulwark hexagon, Prism two-tone diamond — textures in
// src/entities/shipTextures.js), tinted with the player's current hue
// (magenta or cyan — the M4 twist) for every ship except Prism, which keeps
// its painted halves. Moves along the bottom with ArrowLeft/ArrowRight or
// A/D and fires upward with Space (cooldown).
// The ship's stats come from its src/logic/ships.js entry: speed, lives
// (the scene reads them), fire cooldown, damage and hitboxScale (the physics
// body is scaled to it). Prism's 'altHue' special makes its gun alternate
// magenta/cyan shot by shot regardless of the player's hue (the flip is
// decorative for its gun; nextShotHue owns the cycle).
// X or Shift flips the hue (instant recolor + a small ring pulse).
// Touch (v2 M2): the scene's drag wiring sets touchTargetX (direct
// positioning toward the finger, clamped to the playfield) and touchFiring
// (auto-fire on the same cooldown as Space); both stay null/false on
// non-touch devices, so keyboard play is unchanged.
// In demo mode (?demo=1) the decisions come from src/logic/autopilot.js.
// v3 M1a: the ship moves across the FULL canvas-width playfield, and its
// speed scales with the playfield width (speedScale in src/logic/
// playfield.js) for keyboard and autopilot alike.
/* global Phaser */
import { autopilotDecide } from '../logic/autopilot.js';
import { HUE_MAGENTA, altHueForShot, flipHue } from '../logic/hues.js';
import { shipById } from '../logic/ships.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { playfieldOf } from '../ui/viewport.js';
import { PLAYFIELD_MARGIN, speedScale } from '../logic/playfield.js';
import { clamp } from '../logic/layout.js';
import { buildShipTextures, buildAccentTexture, SHIP_DRAW } from './shipTextures.js';
import { buildShipSigilTextures } from './enemies/textures.js';
import { sigilForHue, shipSigilTextureKey } from '../logic/sigils.js';

// Minimum gap between hue flips for the autopilot (ms): enough to settle on
// a hue so the demo never flickers between colors frame to frame.
const AUTO_FLIP_COOLDOWN_MS = 600;
// The demo ship moves a little faster and keeps a wider dodge band than a
// human player: attract mode should look confident and survive long runs.
const AUTO_SPEED_MULT = 1.3;
const AUTO_DODGE_BAND = 60;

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
   * @param {object} [opts.ship] a src/logic/ships.js entry; the ship's stats
   *        drive speed/fireDelayMs/damage and its hitboxScale shrinks or
   *        grows the physics body. Defaults to the starter (Whisper).
   * @param {number} [opts.accent] equipped COLOR cosmetic hex (v2 M8): when
 *        given, a small tinted engine stripe rides the ship's tail. null
 *        (the default look) adds nothing.
 * @param {boolean} [opts.attract=false] attract-mode backdrop (Title):
   *        the autopilot drives the ship and no keyboard keys are
   *        registered, so the Title's own SPACE handling can't conflict
   */
  constructor(scene, x, y, opts = {}) {
    buildShipTextures(scene);
    buildRingTexture(scene);
    this.scene = scene;
    /** The ship this player flies (src/logic/ships.js entry). */
    this.ship = shipById(opts.ship && opts.ship.id);
    this.shipId = this.ship.id;
    const draw = SHIP_DRAW[this.ship.id] ?? SHIP_DRAW.whisper;
    this.textureKey = draw.key;
    /** Prism (and any non-tintable hull) keeps its painted colors. */
    this.tintable = draw.tintable;
    this.sprite = scene.physics.add.sprite(x, y, this.textureKey);
    this.sprite.setCollideWorldBounds(true);
    // Ship stats (v2 M7): the run effects layer multiplies on top of these
    // in the Game scene (speed/fire), but the base is the ship.
    this.speed = this.ship.speed;
    this.fireDelayMs = this.ship.fireCooldownMs;
    this.damage = this.ship.damage;
    // hitboxScale: the physics body shrinks/grows around the drawn hull
    // (Wasp 0.6 is genuinely harder to hit; Bulwark 1.2 is a bigger target).
    // The sprite keeps scale 1 so the texture size stays the visual truth.
    this.hitboxScale = this.ship.hitboxScale;
    const bodyW = Math.round(draw.width * this.hitboxScale);
    const bodyH = Math.round(draw.height * this.hitboxScale);
    /** Draw size — Quick Draw (v3 M3) rescales the body around it. */
    this.drawW = draw.width;
    this.drawH = draw.height;
    this.sprite.body.setSize(bodyW, bodyH);
    this.sprite.body.setOffset(
      (draw.width - bodyW) / 2, (draw.height - bodyH) / 2);
    /** Muzzle: shots leave from the nose, one half texture-height up. */
    this.muzzleOffset = draw.height / 2;
    this.nextFireAt = 0;
    this.startX = x;
    this.startY = y;
    /** True while wrecked (between death and respawn); hits are ignored. */
    this.dead = false;
    /** The ship's current hue (the M4 twist state). */
    this.hue = opts.hue ?? HUE_MAGENTA;
    if (this.tintable) this.sprite.setTint(this.hue);
    /** Prism's gun: bullets alternate hues by shot count, not player hue. */
    this.altHue = this.ship.special === 'altHue';
    /** Shots fired this run (the altHue cycle index). */
    this.shotIndex = 0;
    /** Scene time of the autopilot's last hue flip (cooldown gate). */
    this.lastFlipAt = null;
    /** Hue the autopilot is committed to (anti-strobe), or null. */
    this.commitHue = null;
    /**
     * Facing (v3 M4): the last horizontal direction the ship moved (+1 right,
     * -1 left; default +1). The Whisper's Dash bursts toward it.
     */
    this.facing = 1;
    /** Touch steering (v2 M2): finger x to follow, or null when not dragging. */
    this.touchTargetX = null;
    /** True while a touch is held in the drag zone (auto-fire). */
    this.touchFiring = false;

    // COLOR cosmetic accent (M8): a small stripe at the ship's tail,
    // tinted with the cosmetic's hex. Purely decorative — the hull keeps
    // its hue for the readability rule.
    this.accent = null;
    this.accentY = 0;
    if (opts.accent != null) {
      buildAccentTexture(scene);
      this.accentY = draw.height / 2 - 2;
      this.accent = scene.add.image(x, y + this.accentY, 'accentStripe')
        .setTint(opts.accent).setDepth(2);
    }

    // v3-M11 colorblind marks: the hull carries its CURRENT hue's sigil
    // (▲ magenta / ● cyan — white glyph, dark edge) so the player's own hue
    // is never colour-only. Off (the default) adds nothing at all.
    this.sigil = null;
    if (scene.colorblind === true) {
      buildShipSigilTextures(scene);
      this.sigil = scene.add.image(x, y - 2, shipSigilTextureKey(this.hue))
        .setDepth(3);
    }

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

  /**
   * Quick Draw (v3 M3): scale the physics hitbox around the ship's own
   * hitboxScale (mul < 1 shrinks it — the derived runEffects.hitboxScale).
   * Cosmetic size never changes; only the body that enemy shots check.
   * @param {number} mul >= ~0.3; clamped so the body can never vanish
   */
  applyHitboxScale(mul) {
    const m = Number.isFinite(mul) && mul > 0.3 ? mul : 1;
    const bodyW = Math.max(8, Math.round(this.drawW * this.hitboxScale * m));
    const bodyH = Math.max(8, Math.round(this.drawH * this.hitboxScale * m));
    this.sprite.body.setSize(bodyW, bodyH);
    this.sprite.body.setOffset(
      (this.drawW - bodyW) / 2, (this.drawH - bodyH) / 2);
  }

  /** Recolor the ship (and remember the hue for bullets/damage checks).
   * Prism keeps its two-tone hull: the hue still flips for the HUD/nova
   * rules, but the sprite is never tinted. The colorblind hull sigil
   * (v3-M11) swaps to the new hue's glyph. */
  setHue(hue) {
    this.hue = hue;
    if (this.tintable) this.sprite.setTint(hue);
    if (this.sigil) this.sigil.setTexture(shipSigilTextureKey(hue));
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

  /**
   * The hue of the NEXT shot. Normal ships fire their current hue; an
   * altHue ship (Prism) fires altHueForShot(shotIndex++) — the cycle is a
   * pure function of the shot count, so flipping the player hue never
   * changes what the gun does next.
   * @returns {number} HUE_MAGENTA or HUE_CYAN
   */
  nextShotHue() {
    if (this.altHue) return altHueForShot(this.shotIndex++);
    return this.hue;
  }

  /** Place the cosmetic accent stripe under the ship (no-op without one)
   * and ride the colorblind hull sigil on it (no-op without marks). */
  placeAccent() {
    if (this.accent) {
      this.accent.setPosition(this.sprite.x, this.sprite.y + this.accentY);
    }
    if (this.sigil) {
      this.sigil.setPosition(this.sprite.x, this.sprite.y - 2);
    }
  }

  /**
   * v3 M1a: the ship's move speed for THIS frame — the base (ship + run
   * upgrades) speed times the playfield width scale, so a wide screen gives
   * the ship proportionally more room to cross. 1x at the 540 reference
   * width, capped at 2x (src/logic/playfield.js speedScale).
   * @returns {number} px/s
   */
  moveSpeed() {
    return this.speed * speedScale(playfieldOf(this.scene).width);
  }

  /** @param {number} time Phaser time in ms. @param {import('./Bullets.js').default} bullets */
  update(time, bullets) {
    if (!this.keys) return; // attract-mode ship is autopilot-driven only
    const goingLeft = this.keys.left.isDown || this.keys.a.isDown;
    const goingRight = this.keys.right.isDown || this.keys.d.isDown;
    // Facing tracks the last direction actually moved (v3 M4: the Dash aims).
    if (goingRight && !goingLeft) this.facing = 1;
    else if (goingLeft && !goingRight) this.facing = -1;
    const speed = this.moveSpeed();
    this.sprite.setVelocityX((goingRight ? speed : 0) - (goingLeft ? speed : 0));
    this.placeAccent();

    // Hue flip on a fresh press of X or Shift (JustDown = one flip per press).
    if (Phaser.Input.Keyboard.JustDown(this.keys.x)
      || Phaser.Input.Keyboard.JustDown(this.keys.shift)) {
      this.flipHue();
    }

    // Touch steering (v2 M2): while a finger drags, the ship follows it
    // horizontally (direct positioning, clamped into the FULL-WIDTH
    // playfield). touchTargetX stays null on non-touch devices, so this
    // never runs for keyboard play.
    if (this.touchTargetX !== null && !this.dead) {
      const field = playfieldOf(this.scene);
      this.sprite.setPosition(
        clamp(this.touchTargetX, field.x + PLAYFIELD_MARGIN,
          field.right - PLAYFIELD_MARGIN), this.sprite.y);
    }

    // Fire: Space (keyboard) or a held touch in the drag zone — the same
    // cooldown and hue rules either way.
    if ((this.keys.space.isDown || this.touchFiring) && time >= this.nextFireAt) {
      this.nextFireAt = time + this.fireDelayMs;
      bullets.fire(this.sprite.x, this.sprite.y - this.muzzleOffset, this.nextShotHue());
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
    const field = playfieldOf(this.scene);
    const decision = autopilotDecide(this.sprite.x, targets, {
      threats,
      shipY: this.sprite.y,
      // The dodge band clamps against the PLAYFIELD (v3 M1a: full canvas
      // width), so the clamp uses field.x .. field.right.
      worldWidth: field.width,
      worldLeft: field.x,
      bandHalfWidth: AUTO_DODGE_BAND,
      currentHue: this.hue,
      now: time,
      lastFlipAt: this.lastFlipAt,
      flipCooldownMs: AUTO_FLIP_COOLDOWN_MS,
      committedHue: this.commitHue,
    });
    this.commitHue = decision.commitHue;
    if (decision.moveDir !== 0) this.facing = decision.moveDir;
    this.sprite.setVelocityX(decision.moveDir * this.moveSpeed() * AUTO_SPEED_MULT);
    this.placeAccent();

    if (decision.flip) {
      this.flipHue();
      this.lastFlipAt = time;
    }

    if (decision.fire && time >= this.nextFireAt) {
      this.nextFireAt = time + this.fireDelayMs;
      bullets.fire(this.sprite.x, this.sprite.y - this.muzzleOffset, this.nextShotHue());
    }
  }

  /** Blow the ship up: hide it and disable its body so nothing can hit it. */
  die() {
    this.dead = true;
    this.sprite.setVelocity(0);
    this.sprite.body.enable = false;
    this.sprite.setVisible(false);
    if (this.accent) this.accent.setVisible(false);
    if (this.sigil) this.sigil.setVisible(false);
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
    this.placeAccent();
    if (this.accent) this.accent.setVisible(true);
    if (this.sigil) this.sigil.setVisible(true);
  }
}
