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
import { recoilOffsetY } from '../logic/shotFeel.js';
import ThrusterTrail from './ThrusterTrail.js';
import { bankAngleDeg, settleToward, SWIRL_MS } from '../logic/shipFeel.js';

// Minimum gap between hue flips for the autopilot (ms): enough to settle on
// a hue so the demo never flickers between colors frame to frame.
const AUTO_FLIP_COOLDOWN_MS = 600;
// The demo ship moves a little faster and keeps a wider dodge band than a
// human player: attract mode should look confident and survive long runs.
const AUTO_SPEED_MULT = 1.3;
const AUTO_DODGE_BAND = 60;

/**
 * v5-M11: the hue-flip SWIRL — two white arcs and a leading dot on a 48px
 * disc, rotated + faded by a ~150 ms tween at flip time (tinted with the
 * NEW hue). One short sweep, not a strobe, so it stays Reduced-Flashing
 * safe as-is. Idempotent like the other texture builders here.
 * @param {Phaser.Scene} scene
 */
export function buildSwirlTexture(scene) {
  if (scene.textures.exists('hueSwirl')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const c = 24;
  // Long leading arc + a shorter trailing one: reads as a spinning sweep.
  g.lineStyle(3, 0xffffff, 0.95);
  g.beginPath();
  g.arc(c, c, 19, Phaser.Math.DegToRad(-75), Phaser.Math.DegToRad(55));
  g.strokePath();
  g.lineStyle(2, 0xffffff, 0.6);
  g.beginPath();
  g.arc(c, c, 13, Phaser.Math.DegToRad(115), Phaser.Math.DegToRad(215));
  g.strokePath();
  // The arc's leading dot (the spark that sells the rotation).
  const la = Phaser.Math.DegToRad(55);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(c + Math.cos(la) * 19, c + Math.sin(la) * 19, 2.6);
  g.generateTexture('hueSwirl', 48, 48);
  g.destroy();
}

/**
 * v5-M11: the respawn SHIELD SHIMMER — a soft double ring (wide faint
 * halo + brighter rim + two small bright arcs) drawn once here and driven
 * by scenes/game/hits.js during the invulnerability window instead of the
 * old hard alpha blink. Idempotent.
 * @param {Phaser.Scene} scene
 */
export function buildShimmerTexture(scene) {
  if (scene.textures.exists('shieldShimmer')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const c = 36;
  g.lineStyle(6, 0xffffff, 0.16);
  g.strokeCircle(c, c, 30);
  g.lineStyle(2, 0xffffff, 0.5);
  g.strokeCircle(c, c, 27);
  g.lineStyle(3, 0xffffff, 0.9);
  g.beginPath();
  g.arc(c, c, 27, Phaser.Math.DegToRad(-40), Phaser.Math.DegToRad(20));
  g.strokePath();
  g.beginPath();
  g.arc(c, c, 27, Phaser.Math.DegToRad(140), Phaser.Math.DegToRad(200));
  g.strokePath();
  g.generateTexture('shieldShimmer', 72, 72);
  g.destroy();
}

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
    /** v5-M10 recoil: rest baseline y (null at rest) + last kick timestamp.
     * Purely cosmetic — the hitbox rides the sprite but the nudge is a few
     * transient px that settle within RECOIL_SETTLE_MS (logic/shotFeel). */
    this.recoilBaseY = null;
    this.recoilAt = -Infinity;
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

    // v5-M11 "a ship that feels alive": banking (tilt toward the move
    // direction, settle back) + the hue thruster trail, both driven from
    // the ship's REAL per-frame movement in tickFeel() — so keyboard, touch
    // drags and the demo autopilot all feed it without extra wiring.
    buildSwirlTexture(scene);
    /** The thruster plume (hue-tinted, stretches with speed). */
    this.trail = new ThrusterTrail(scene, { depth: -1 });
    /** Current bank tilt (degrees; + = leaning right). */
    this.bankDeg = 0;
    /** Per-frame movement sampler state for tickFeel (ms / px). */
    this._feelTime = null;
    this._feelX = x;
    /** Hue flips that played a swirl since the run started (e2e seam). */
    this.swirlCount = 0;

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

  /** Flip magenta ⇄ cyan, recolor, swirl the hull, recolor the trail,
   * pulse a tinted ring and blip. */
  flipHue() {
    const oldHue = this.hue;
    this.setHue(flipHue(this.hue));
    if (!this.dead) {
      this.pulseRing();
      this.playFlipSwirl(oldHue, this.hue);
    }
    playSfxInScene(this.scene, 'hueFlip'); // short blip; silent attract backdrop
    return this.hue;
  }

  /**
   * v5-M11: the flip SWIRL — a tinted arc sweep spins once around the hull
   * over ~150 ms (SWIRL_MS) while the thruster trail recolors old hue →
   * new through the same window, so the flip reads from the corner of the
   * eye. One short rotating sweep, never a strobe: Reduced-Flashing safe.
   * @param {number} oldHue the hue before the flip
   * @param {number} newHue the hue after
   */
  playFlipSwirl(oldHue, newHue) {
    const now = this.scene.time.now;
    this.swirlCount += 1;
    this.trail.startSwirl(oldHue, newHue, now);
    const swirl = this.scene.add.image(this.sprite.x, this.sprite.y, 'hueSwirl')
      .setTint(newHue)
      .setDepth(6)
      .setScale(0.7)
      .setAlpha(0.95);
    this.scene.tweens.add({
      targets: swirl,
      rotation: Math.PI * 1.25, // one quick sweep past a full turn
      scale: 1.25,
      alpha: 0,
      duration: SWIRL_MS,
      ease: 'Quad.easeOut',
      onComplete: () => swirl.destroy(),
    });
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
    this.tickRecoil(time);
    this.tickFeel(time);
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
    this.tickRecoil(time);
    this.tickFeel(time);
  }

  /**
   * v5-M11: bank + thruster trail for one frame. Samples the ship's REAL
   * movement (position delta / dt — so touch drags, which position the
   * sprite directly, feed it just like keyboard velocity), eases the bank
   * tilt toward bankAngleDeg(vx) with the settle curve (src/logic/
   * shipFeel.js), rotates the hull and redraws the trail. Idle ships
   * settle to EXACTLY 0°. Purely cosmetic: the physics body never rotates.
   * @param {number} time scene time in ms
   */
  tickFeel(time) {
    if (!this.sprite.active) return;
    const dt = this._feelTime === null
      ? 16 : Math.max(1, Math.min(100, time - this._feelTime));
    const dx = this.sprite.x - this._feelX;
    this._feelTime = time;
    this._feelX = this.sprite.x;
    const max = Math.max(1, this.moveSpeed());
    const vx = this.dead ? 0 : (dx / dt) * 1000;
    const target = this.dead ? 0 : bankAngleDeg(vx, max);
    this.bankDeg = settleToward(this.bankDeg, target, dt);
    this.sprite.setRotation(this.bankDeg * Math.PI / 180);
    this.trail.setVisible(!this.dead);
    if (this.dead) {
      this.trail.update(null); // clears the plume
      return;
    }
    this.trail.update({
      x: this.sprite.x,
      y: this.sprite.y + this.drawH / 2 - 2, // the engine line
      vx,
      maxSpeed: max,
      hue: this.hue,
      hullWidth: this.drawW * 0.55,
      time,
    });
  }

  /**
   * v5-M10: a volley just left the muzzle — kick the ship DOWN a couple of
   * px (pure settle curve in src/logic/shotFeel.js; applied immediately,
   * tickRecoil eases it back to rest on the following frames). No-op while
   * wrecked. Cosmetic only: the physics body follows the sprite for the
   * ~120 ms of the nudge and nothing reads the recoil state.
   * @param {number} time scene time in ms
   */
  recoilKick(time) {
    if (this.dead || !this.sprite.active) return;
    if (this.recoilBaseY === null) this.recoilBaseY = this.sprite.y;
    this.recoilAt = Number.isFinite(time) ? time : 0;
    this.sprite.y = this.recoilBaseY + recoilOffsetY(0);
  }

  /**
   * v5-M10: ease the recoil nudge back to rest (called every frame from
   * update/autopilotUpdate). At rest (no kick pending) this is a no-op.
   * @param {number} time scene time in ms
   */
  tickRecoil(time) {
    if (this.recoilBaseY === null || !this.sprite.active) return;
    const off = recoilOffsetY(time - this.recoilAt);
    this.sprite.y = this.recoilBaseY + off;
    if (off === 0) this.recoilBaseY = null; // settled exactly at rest
  }

  /** Blow the ship up: hide it and disable its body so nothing can hit it. */
  die() {
    this.dead = true;
    this.recoilBaseY = null;
    // v5-M11: no bank, no plume while wrecked.
    this.bankDeg = 0;
    this.sprite.setRotation(0);
    this.trail.setVisible(false);
    this.sprite.setVelocity(0);
    this.sprite.body.enable = false;
    this.sprite.setVisible(false);
    if (this.accent) this.accent.setVisible(false);
    if (this.sigil) this.sigil.setVisible(false);
  }

  /** Put the ship back at its start position after a respawn delay. */
  respawn() {
    this.dead = false;
    this.recoilBaseY = null;
    // v5-M11: the teleport must not read as one huge movement frame —
    // reset the bank and the movement sampler before the next tickFeel.
    this.bankDeg = 0;
    this.sprite.setRotation(0);
    this._feelTime = null;
    this.sprite.setPosition(this.startX, this.startY);
    this._feelX = this.startX;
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
