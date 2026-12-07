// Player bullets: small neon bolts that fly upward and are destroyed once
// they leave the top of the screen. The texture is drawn white and tinted
// with the player's hue at fire time (M4 twist: bullets carry the hue they
// were fired with), so in-flight bullets keep their hue after a flip.
// Kept in a physics group so scenes can run overlap checks against other
// bodies.

import { playSfxInScene } from '../audio/Sfx.js';
import { playfieldOf } from '../ui/viewport.js';
import { projectX, clampIntoField } from '../logic/playfield.js';
import {
  NO_EFFECTS, steerToward, HOMING_RANGE_PX, HOMING_TURN_RATE,
} from '../logic/runEffects.js';

const BULLET_W = 4;
const BULLET_H = 12;
const SPEED = 520; // fallback only: effects carry the real speed
// Homing steering only runs while the run has the Homing Rounds upgrade.
// A generous dt clamp keeps a frame hitch (or a freeze/resume jump) from
// snapping a bullet 90° in one step.
const HOMING_MAX_DT_MS = 64;

export function buildBulletTexture(scene) {
  if (scene.textures.exists('bullet')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // White base: the bullet is tinted with the player's hue when fired.
  g.fillStyle(0xffffff, 0.25);
  g.fillRoundedRect(0, 0, BULLET_W + 4, BULLET_H + 4, 4);
  g.fillStyle(0xffffff, 1);
  g.fillRoundedRect(2, 2, BULLET_W, BULLET_H, 2);
  g.fillStyle(0xffffff, 1);
  g.fillRect(3, 4, 2, BULLET_H - 4);
  g.generateTexture('bullet', BULLET_W + 4, BULLET_H + 4);
  g.destroy();
}

export default class Bullets {
  /** @param {Phaser.Scene} scene */
  constructor(scene) {
    buildBulletTexture(scene);
    this.scene = scene;
    /** @type {Phaser.Physics.Arcade.Group} */
    this.group = scene.physics.add.group({ runChildUpdate: false });
    /**
     * Derived run effects (src/logic/runEffects.js): speed, volley fan,
     * damage, pierce and homing. The Game sets this from the run stacks;
     * NO_EFFECTS (unupgraded v1 behavior) is the fallback until then.
     */
    this.effects = NO_EFFECTS;
    // Last update timestamp, for the homing steer's dt.
    this.lastUpdateAt = 0;
  }

  /**
   * Fire a volley upward from (x, y), tinted with `hue` (the player's
   * current hue — required, so no caller can silently fall back to a default
   * hue). The volley fans into `effects.volley` bullets (Spread Shot);
   * pass { fan: false } for a single aimed bullet (the Wing Drone). Each
   * bullet carries its hue for overlap damage checks plus the run's damage,
   * pierce budget and homing flag.
   * @param {number} x
   * @param {number} y
   * @param {number} hue the shooter's current hue (required)
   * @param {{fan?: boolean}} [opts] fan=false fires ONE bullet (drone)
   * @returns {Phaser.GameObjects.Sprite|null} the first bullet (or null)
   */
  fire(x, y, hue, opts = {}) {
    const eff = this.effects ?? NO_EFFECTS;
    const angles = opts.fan === false || eff.volley <= 1
      ? [0]
      : eff.volleyAngles;
    let first = null;
    for (const a of angles) {
      const bullet = this.spawnOne(x, y, hue, eff, a);
      if (bullet && !first) first = bullet;
    }
    if (first) playSfxInScene(this.scene, 'shoot'); // quiet blip per volley
    return first;
  }

  /** One bullet of a volley: speed/angle from the fan, effects stamped on. */
  spawnOne(x, y, hue, eff, angleRad) {
    const bullet = this.group.get(x, y, 'bullet');
    if (!bullet) return null;
    bullet.setActive(true).setVisible(true);
    bullet.body.reset(x, y);
    const speed = eff.bulletSpeed ?? SPEED;
    bullet.setVelocity(Math.sin(angleRad) * speed, -Math.cos(angleRad) * speed);
    bullet.setTint(hue);
    bullet.hue = hue;
    bullet.lastSparkAt = -Infinity; // wrong-hue spark retrigger gate
    bullet.dmg = eff.damage ?? 1; // Overcharge
    bullet.pierceLeft = eff.pierceExtra ?? 0; // Piercing budget
    bullet.homing = eff.homing === true; // Homing Rounds
    // Enemies this bullet already chipped: a piercing bullet must not hit the
    // same drone again on the next overlap frame while still inside it.
    if (!bullet.hitSet) bullet.hitSet = new Set();
    bullet.hitSet.clear();
    return bullet;
  }

  /**
   * Home matching-hue bullets toward their nearest target. Runs only with
   * the Homing Rounds upgrade; each bullet curves at most HOMING_TURN_RATE
   * rad/s toward the NEAREST active enemy of ITS hue within HOMING_RANGE_PX
   * (src/logic/runEffects.js steerToward keeps the speed constant).
   * @param {number} dt milliseconds since the last update
   */
  steerHoming(dt) {
    const eff = this.effects ?? NO_EFFECTS;
    const enemies = this.scene.enemies;
    if (!eff.homing || !enemies) return;
    const alive = enemies.group.getChildren()
      .filter((e) => e.active && e.hp > 0);
    if (alive.length === 0) return;
    const maxTurn = (HOMING_TURN_RATE * dt) / 1000;
    for (const b of this.group.getChildren()) {
      if (!b.active || !b.homing) continue;
      let best = null;
      let bestD = HOMING_RANGE_PX;
      for (const e of alive) {
        if (e.hue !== b.hue) continue; // hue-locked: never crosses hues
        const d = Math.hypot(e.x - b.x, e.y - b.y);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (best) {
        const v = steerToward(
          b.body.velocity.x, b.body.velocity.y, b.x, b.y,
          best.x, best.y, maxTurn);
        b.setVelocity(v.vx, v.vy);
      }
    }
  }

  /**
   * Curve homing bullets, then remove bullets that left the PLAYFIELD (top,
   * or the sides now that Spread fans exist).
   * @param {number} [time] scene time in ms (dt source for homing)
   */
  update(time = 0) {
    if (this.lastUpdateAt > 0 && time > this.lastUpdateAt) {
      this.steerHoming(Math.min(HOMING_MAX_DT_MS,
        time - this.lastUpdateAt));
    }
    this.lastUpdateAt = time;
    // Clamp despawn to the playfield rect (v3 M1a: full canvas width, plus
    // one bullet height of grace past the top edge): on tall canvases the
    // space above/below the field is starfield-only margin, and bullets must
    // not fly into it — nor pop visibly inside the field, hence the
    // one-height grace. Fanned bullets also leave via the sides; a 30px
    // margin keeps the pop off-screen.
    const field = playfieldOf(this.scene);
    // Iterate a copy: destroy() can fire overlap/child-removal events, and
    // mutating the group mid-iteration would otherwise skip siblings.
    for (const b of [...this.group.getChildren()]) {
      if (!b.active) continue;
      if (b.y < field.y - BULLET_H
        || b.x < field.x - 30 || b.x > field.right + 30) b.destroy();
    }
  }

  /**
   * Resize safety (v3 M1a): re-project every in-flight bullet's x onto the
   * new playfield rect (relative position preserved) and clamp it inside the
   * field, so a mid-run resize or fullscreen toggle never strands a bullet
   * off screen. Bodies follow the sprite on the next physics step.
   * @param {{x: number, width: number}|null} oldField previous playfield
   *        rect (null = nothing to re-project)
   * @param {{x: number, width: number}} field current playfield rect
   */
  relayout(oldField, field) {
    for (const b of this.group.getChildren()) {
      if (!b.active) continue;
      const x = oldField ? projectX(b.x, oldField, field) : b.x;
      b.x = clampIntoField(x, field, 2);
    }
  }
}
