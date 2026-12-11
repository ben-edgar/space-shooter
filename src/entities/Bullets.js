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
import { gunPlanFor, mothFiresForward, isShellShip, SHELL_SPEED_MUL,
  SHELL_TEXTURE, isEchoShip, echoFiresGhost, ECHO_GHOST_DELAY_MS } from '../logic/shipGuns.js';
import { overchargeActive, overchargeDamage } from '../logic/abilities.js';
import { GLANCE_LIFETIME_MS } from '../logic/shotFeel.js';
import { muzzleFlash } from '../scenes/game/fx.js';

// Twin Cannon: the parallel shots of a twin volley sit this far either side
// of the muzzle.
const TWIN_OFFSET_PX = 7;

const BULLET_W = 4;
const BULLET_H = 12;
const SPEED = 520; // fallback only: effects carry the real speed
// v5-M9 Anvil SHELL: a bigger, slower bolt (src/logic/shipGuns.js).
const SHELL_W = 8;
const SHELL_H = 18;
const SHELL_PAD = 4;
const SHELL_BODY_PAD = 2; // the physics body is the core, not the glow
// Homing steering only runs while the run has the Homing Rounds upgrade.
// A generous dt clamp keeps a frame hitch (or a freeze/resume jump) from
// snapping a bullet 90° in one step.
const HOMING_MAX_DT_MS = 64;
// v5-M9 Echo GHOST VOLLEY: the repeat of every 4th volley rides this far
// behind the real one (ms) and reads as an echo — same hue, translucent.
const GHOST_ALPHA = 0.55;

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
  // v5-M9: the Anvil's shell — the same white bolt, bigger. Tinted with
  // the shot's hue at fire time exactly like 'bullet' (the hue rule holds).
  if (!scene.textures.exists(SHELL_TEXTURE)) {
    g.clear();
    g.fillStyle(0xffffff, 0.25);
    g.fillRoundedRect(0, 0, SHELL_W + SHELL_PAD * 2, SHELL_H + SHELL_PAD * 2, 5);
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(SHELL_PAD, SHELL_PAD, SHELL_W, SHELL_H, 3);
    g.fillStyle(0xffffff, 1);
    g.fillRect(SHELL_PAD + 2, SHELL_PAD + 3, SHELL_W - 4, SHELL_H - 6);
    g.generateTexture(SHELL_TEXTURE,
      SHELL_W + SHELL_PAD * 2, SHELL_H + SHELL_PAD * 2);
  }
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
    let dmgArg = fcBonus > 0
      ? (opts.dmg ?? eff.damage ?? 1) + fcBonus
      : opts.dmg;
    // v5-M9 Lancet Overcharge: shots FIRED inside the window deal double
    // damage (the multiplier rides on the bullet at spawn — in-flight
    // bullets keep the damage they were fired with).
    if (!droneShot
      && overchargeActive(this.scene, this.scene.time?.now ?? 0)) {
      dmgArg = overchargeDamage(dmgArg ?? eff.damage ?? 1, true);
    }
    const twin = !droneShot && eff.twinEvery > 0
      && this.volleyCount % eff.twinEvery === 0;
    // v5-M9 Moth: the twin-diagonal plan REPLACES the straight fan — the
    // side guns fire every volley, the weak forward shot every other one
    // (pure cadence in src/logic/shipGuns.js, unit-tested).
    const gun = droneShot ? null : gunPlanFor(this.scene.player?.ship);
    const angles = gun
      ? (mothFiresForward(this.volleyCount) ? [0] : [])
      : (droneShot || eff.volley <= 1 ? [0] : eff.volleyAngles);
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
    // v5-M9 Echo: the specs of EVERY bolt this volley spawns (fan, side
    // guns, twin) — when this is a 4th volley, the ghost repeats exactly
    // these 150 ms later (scheduled on the pause-shifted scene clock, fired
    // from Bullets.update; scene.ghostVolleys rides timeBookkeeping).
    const ghostSpecs = [];
    let spawned = 0;
    let first = null;
    for (const a of angles) {
      const bullet = this.spawnOne(x, y, hue, eff, a, dmgArg);
      if (bullet) {
        ghostSpecs.push({ x, y, angle: a, dmg: dmgArg });
        bullet.volleyId = volleyId;
        bullet.chainSafe = chainSafe;
        if (volleyId != null) volleyBulletAdded(this.scene.chain, volleyId);
        spawned += 1;
        if (!first) first = bullet;
      }
    }
    if (gun) {
      // The Moth's diagonal side guns: every volley, both sides.
      for (const a of gun.sideAngles) {
        const bolt = this.spawnOne(x, y, hue, eff, a, dmgArg);
        if (bolt) {
          ghostSpecs.push({ x, y, angle: a, dmg: dmgArg });
          bolt.volleyId = volleyId;
          bolt.chainSafe = chainSafe;
          if (volleyId != null) {
            volleyBulletAdded(this.scene.chain, volleyId);
          }
          spawned += 1;
          if (!first) first = bolt;
        }
      }
    }
    if (twin) {
      // Twin Cannon: one extra parallel bolt rides the volley.
      const bolt = this.spawnOne(x + TWIN_OFFSET_PX, y, hue, eff, 0, dmgArg);
      if (bolt) {
        ghostSpecs.push({ x: x + TWIN_OFFSET_PX, y, angle: 0, dmg: dmgArg });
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
    // v5-M9 Echo: every 4th player volley books a GHOST repeat 150 ms out
    // (pure cadence in src/logic/shipGuns.js). Drone shots never echo.
    if (!droneShot && ghostSpecs.length > 0
      && isEchoShip(this.scene.player?.ship)
      && echoFiresGhost(this.volleyCount)) {
      const now = this.scene.time?.now ?? 0;
      if (!Array.isArray(this.scene.ghostVolleys)) {
        this.scene.ghostVolleys = [];
      }
      this.scene.ghostVolleys.push({
        at: now + ECHO_GHOST_DELAY_MS,
        specs: ghostSpecs,
        hue,
        volleyCount: this.volleyCount,
      });
    }
    if (spawned > 0 && fcBonus > 0) {
      // The armed Flip Charge volley has fired: ONE volley only.
      this.scene.spendFlipCharge?.();
    }
    if (spawned > 0) {
      playSfxInScene(this.scene, 'shoot'); // quiet blip per volley
      if (!droneShot) {
        // v5-M10 shot feel: a tiny muzzle flash at the muzzle + the ship's
        // recoil kick (both cosmetic; the flash respects Reduced Flashing
        // and the spark burst rides the global particle cap).
        muzzleFlash(this.scene, x, y, hue);
        this.scene.player?.recoilKick?.(this.scene.time?.now ?? 0);
      }
    }
    return first;
  }

  /** One bullet of a volley: speed/angle from the fan, effects stamped on. */
  spawnOne(x, y, hue, eff, angleRad, dmgOverride) {
    const bullet = this.group.get(x, y, 'bullet');
    if (!bullet) return null;
    // v5-M9 Anvil shells: a bigger, SLOWER bolt from its own texture. The
    // texture/body are set per spawn because pooled bullets get reused
    // across ships (and runs).
    const shell = isShellShip(this.scene.ship);
    bullet.setTexture(shell ? SHELL_TEXTURE : 'bullet');
    if (bullet.body) {
      if (shell) {
        bullet.body.setSize(SHELL_W, SHELL_H);
        bullet.body.setOffset(SHELL_BODY_PAD, SHELL_BODY_PAD);
      } else {
        // The plain bolt keeps its original body: the full 8x16 texture.
        bullet.body.setSize(BULLET_W + 4, BULLET_H + 4);
        bullet.body.setOffset(0, 0);
      }
    }
    // v3-M10 run stats: every real bullet spawned is a shot (the fire-150
    // mission; Hue Burst and Twin bolts count — they are shots). The
    // attract backdrop's autopilot shots do not (that run never banks).
    if (this.scene.runStats && !this.scene.attract) {
      this.scene.runStats.shotsFired += 1;
    }
    bullet.setActive(true).setVisible(true);
    bullet.body.reset(x, y);
    // v5-M9: pooled bolts must never inherit a ghost's translucency (or a
    // dodge flicker) — every fresh spawn is opaque and real again.
    bullet.setAlpha(1);
    bullet.ghost = false;
    bullet.glanced = false; // a pooled glance bolt is a real bullet again
    const speed = (eff.bulletSpeed ?? SPEED) * (shell ? SHELL_SPEED_MUL : 1);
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
   * v5-M10: spawn the GLANCE bolt — the cosmetic skip of a wrong-hue shot
   * off an enemy (combat.js's pass-through path). It rides the bullets
   * group (physics, tint, despawn plumbing) but is NOT a real shot: no
   * volley tracking, no shotsFired stat, no damage (the overlap handler
   * returns early on `glanced`), and it fades out after GLANCE_LIFETIME_MS.
   * @param {number} x impact x
   * @param {number} y impact y
   * @param {number} hue the ENEMY's hue (the bolt reads as the skip)
   * @param {number} vx glance velocity x (px/s, from glanceVelocity)
   * @param {number} vy glance velocity y (px/s)
   * @param {number} now scene time in ms (the fade-out deadline)
   * @returns {Phaser.GameObjects.Sprite|null}
   */
  spawnGlance(x, y, hue, vx, vy, now) {
    const bullet = this.group.get(x, y, 'bullet');
    if (!bullet) return null;
    bullet.setTexture('bullet');
    if (bullet.body) {
      bullet.body.setSize(BULLET_W + 4, BULLET_H + 4);
      bullet.body.setOffset(0, 0);
    }
    bullet.setActive(true).setVisible(true);
    bullet.body.reset(x, y);
    bullet.setAlpha(0.85);
    bullet.ghost = false;
    bullet.setVelocity(vx, vy);
    bullet.setTint(hue);
    bullet.hue = hue;
    bullet.glanced = true;
    bullet.glanceUntil = (Number.isFinite(now) ? now : 0) + GLANCE_LIFETIME_MS;
    // Feedback-only bookkeeping: never a volley, never a shot, never damage.
    bullet.volleyId = null;
    bullet.chainSafe = false;
    bullet.dmg = 0;
    bullet.pierceLeft = 0;
    bullet.pierceUsed = 0;
    bullet.bouncesLeft = 0;
    bullet.homing = false;
    bullet.passedRows = false;
    bullet.lastSparkAt = -Infinity;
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
   * v5-M9 Echo GHOST VOLLEY: spawn any booked ghost repeats that are due.
   * The ghost is the real volley's exact specs (position, angle, damage)
   * one ECHO_GHOST_DELAY_MS later: same hue, translucent (reads as an echo),
   * and it chains like a real volley — its own openVolley, so its hits and
   * misses ride the same chain/fizzle rules. Timestamps are the
   * pause-shifted scene clock (scene.ghostVolleys rides timeBookkeeping),
   * so a pause simply defers the echo.
   * @param {number} time scene time in ms
   */
  tickGhostVolleys(time) {
    const queue = this.scene.ghostVolleys;
    if (!Array.isArray(queue) || queue.length === 0) return;
    let anyDue = false;
    for (const g of queue) {
      if (time >= g.at) { anyDue = true; break; }
    }
    if (!anyDue) return;
    const eff = this.effects ?? NO_EFFECTS;
    const remaining = [];
    for (const g of queue) {
      if (time < g.at) {
        remaining.push(g);
        continue;
      }
      this.spawnGhost(g, eff, time);
    }
    this.scene.ghostVolleys = remaining;
  }

  /** Spawn one ghost volley's bolts (all translucent, hue-tracked). */
  spawnGhost(g, eff, time) {
    const volleyId = this.scene.chain
      ? openVolley(this.scene.chain, g.hue)
      : null;
    let spawned = 0;
    for (const spec of g.specs) {
      const bullet = this.spawnOne(spec.x, spec.y, g.hue, eff,
        spec.angle, spec.dmg);
      if (!bullet) continue;
      bullet.ghost = true;
      bullet.setAlpha(GHOST_ALPHA);
      bullet.volleyId = volleyId;
      bullet.chainSafe = false;
      if (volleyId != null) volleyBulletAdded(this.scene.chain, volleyId);
      spawned += 1;
    }
    if (spawned === 0 && volleyId != null) {
      this.scene.chain.volleys.delete(volleyId);
    }
    if (spawned > 0) playSfxInScene(this.scene, 'shoot');
    // e2e seam: when the ghost actually landed (delay measured against the
    // real volley's fire() call by the specs).
    if (Array.isArray(this.scene.ghostLog)) {
      this.scene.ghostLog.push({ at: time, volleyCount: g.volleyCount });
    }
  }

  /**
   * Curve homing bullets, then remove bullets that left the PLAYFIELD (top,
   * or the sides now that Spread fans exist).
   * @param {number} [time] scene time in ms (dt source for homing)
   */
  update(time = 0) {
    // v5-M9 Echo: due ghost volleys spawn off this same pause-shifted clock.
    this.tickGhostVolleys(time);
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
      // v5-M10 glance bolts: feedback-only skips that fade out after their
      // short lifetime (or leave the field) — they never resolve a volley.
      if (b.glanced) {
        const gone = b.y < field.y - BULLET_H
          || b.x < field.x - 30 || b.x > field.right + 30
          || b.y > field.bottom + 24
          || time >= b.glanceUntil;
        if (gone) b.destroy();
        continue;
      }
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
