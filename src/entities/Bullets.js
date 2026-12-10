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
import { openVolley, volleyBulletAdded } from '../logic/chain.js';

// Twin Cannon: the parallel shots of a twin volley sit this far either side
// of the muzzle.
const TWIN_OFFSET_PX = 7;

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
    // Player volley counter (Twin Cannon cadence). Drone shots pass
    // { fan: false } and never touch it.
    this.volleyCount = 0;
  }

  /**
   * Fire a volley upward from (x, y), tinted with `hue` (the player's
   * current hue — required, so no caller can silently fall back to a default
   * hue). The volley fans into `effects.volley` bullets (Spread Shot);
   * pass { fan: false } for a single aimed bullet (the Wing Drone). Each
   * bullet carries its hue for overlap damage checks plus the run's damage,
   * pierce budget and homing flag.
   * Twin Cannon (v3 M3): every `effects.twinEvery`-th PLAYER volley fires a
   * twin shot — two parallel bolts either side of the muzzle on top of the
   * normal fan. Drone shots ({ fan: false }) bypass the counter.
   * v5-M4 Flip Charge: when the scene armed a bonus (flip within 1 s of a
   * kill), the NEXT player volley deals +N per bullet and spends it — one
   * volley only (scene.spendFlipCharge). Drone shots never arm or spend.
   * @param {number} x
   * @param {number} y
   * @param {number} hue the shooter's current hue (required)
   * @param {{fan?: boolean, dmg?: number}} [opts] fan=false fires ONE
   *        bullet (drone); dmg overrides the run damage for this shot
   * @returns {Phaser.GameObjects.Sprite|null} the first bullet (or null)
   */
  fire(x, y, hue, opts = {}) {
    const eff = this.effects ?? NO_EFFECTS;
    const droneShot = opts.fan === false;
    if (!droneShot) this.volleyCount += 1;
    // v5-M4 Flip Charge: the armed +N rides this volley (player volleys
    // only), then the bonus is spent.
    const fcBonus = droneShot ? 0 : (this.scene.flipChargeArmed ?? 0);
    const dmgArg = fcBonus > 0
      ? (opts.dmg ?? eff.damage ?? 1) + fcBonus
      : opts.dmg;
    const twin = !droneShot && eff.twinEvery > 0
      && this.volleyCount % eff.twinEvery === 0;
    const angles = droneShot || eff.volley <= 1
      ? [0]
      : eff.volleyAngles;
    // v3-M7 hue chain: everything ONE fire() spawns is a "volley" the
    // fizzle rule tracks. Exempt bullets (DESIGN): wing-drone shots, homing
    // curve-overshoots and Prism's alternating gun — its off-hue bullets
    // pass through "purified" and never break the chain.
    const chainSafe = droneShot || eff.homing === true
      || this.scene.player?.altHue === true;
    // Exempt volleys (drone / homing / Prism alternation) don't open chain
    // tracking at all: their misses must never fizzle (the player didn't
    // fire them) and their hits don't need tracking. Exempt KILLS still
    // build the chain via the kill path.
    const volleyId = this.scene.chain && !chainSafe
      ? openVolley(this.scene.chain, hue)
      : null;
    let spawned = 0;
    let first = null;
    for (const a of angles) {
      const bullet = this.spawnOne(x, y, hue, eff, a, dmgArg);
      if (bullet) {
        bullet.volleyId = volleyId;
        bullet.chainSafe = chainSafe;
        if (volleyId != null) volleyBulletAdded(this.scene.chain, volleyId);
        spawned += 1;
        if (!first) first = bullet;
      }
    }
    if (twin) {
      // Twin Cannon: one extra parallel bolt rides the volley.
      const bolt = this.spawnOne(x + TWIN_OFFSET_PX, y, hue, eff, 0, dmgArg);
      if (bolt) {
        bolt.volleyId = volleyId;
        bolt.chainSafe = chainSafe;
        if (volleyId != null) volleyBulletAdded(this.scene.chain, volleyId);
        spawned += 1;
        if (!first) first = bolt;
      }
    }
    if (spawned === 0 && volleyId != null) {
      // Nothing spawned: close the volley so it can't dangle in the map.
      this.scene.chain.volleys.delete(volleyId);
    }
    if (spawned > 0 && fcBonus > 0) {
      // The armed Flip Charge volley has fired: ONE volley only.
      this.scene.spendFlipCharge?.();
    }
    if (first) playSfxInScene(this.scene, 'shoot'); // quiet blip per volley
    return first;
  }

  /** One bullet of a volley: speed/angle from the fan, effects stamped on. */
  spawnOne(x, y, hue, eff, angleRad, dmgOverride) {
    const bullet = this.group.get(x, y, 'bullet');
    if (!bullet) return null;
    // v3-M10 run stats: every real bullet spawned is a shot (the fire-150
    // mission; Hue Burst and Twin bolts count — they are shots). The
    // attract backdrop's autopilot shots do not (that run never banks).
    if (this.scene.runStats && !this.scene.attract) {
      this.scene.runStats.shotsFired += 1;
    }
    bullet.setActive(true).setVisible(true);
    bullet.body.reset(x, y);
    const speed = eff.bulletSpeed ?? SPEED;
    bullet.setVelocity(Math.sin(angleRad) * speed, -Math.cos(angleRad) * speed);
    bullet.setTint(hue);
    bullet.hue = hue;
    bullet.lastSparkAt = -Infinity; // wrong-hue spark retrigger gate
    bullet.dmg = dmgOverride ?? eff.damage ?? 1; // Overcharge / drone bonus
    bullet.pierceLeft = eff.pierceExtra ?? 0; // Piercing budget
    bullet.pierceUsed = 0; // Prism Lance: +damage per pierce already spent
    bullet.bouncesLeft = eff.ricochetBounces ?? 0; // Ricochet wall bounces
    bullet.homing = eff.homing === true; // Homing Rounds
    // v3-M7 hue chain: fresh volley/miss bookkeeping per (re)spawn — a
    // pooled bullet never carries a stale volley into its next life.
    bullet.volleyId = null;
    bullet.chainSafe = false;
    bullet.passedRows = false;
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
    // Homing Rounds levels scale the turn rate (v3 M3); the constant is the
    // fallback for pre-M3 effect shapes.
    const turnRate = Number.isFinite(eff.homingTurnRate)
      ? eff.homingTurnRate : HOMING_TURN_RATE;
    const maxTurn = (turnRate * dt) / 1000;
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
      // Ricochet (v3 M3): a bullet with bounces left reflects off a SIDE
      // wall instead of despawning — clamp it inside, flip vx, spend one.
      if (b.bouncesLeft > 0
        && (b.x <= field.x || b.x >= field.right)
        && b.y >= field.y) {
        b.bouncesLeft -= 1;
        const vx = b.body.velocity.x;
        b.setVelocity(-vx, b.body.velocity.y);
        b.x = b.x <= field.x ? field.x + 2 : field.right - 2;
        continue;
      }
      if (b.y < field.y - BULLET_H
        || b.x < field.x - 30 || b.x > field.right + 30) {
        // v3-M7 hue chain: a bullet leaving via the TOP crossed the whole
        // formation (the enemy rows) — that is the fizzle rule's
        // "passed the enemy rows" condition. Side exits never count.
        if (b.y < field.y - BULLET_H) b.passedRows = true;
        // Resolve the volley's fizzle question (grey puff, -2, no sound)
        // BEFORE the bullet goes away — only a miss reaches here; hits
        // mark their volley in the overlap handlers.
        if (typeof this.scene.notePlayerBulletMiss === 'function') {
          this.scene.notePlayerBulletMiss(b);
        }
        b.destroy();
      }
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
