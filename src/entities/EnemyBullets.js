// Enemy bullets: small white glowing dots fired by divers (M3). They hurt the
// player regardless of hue and are destroyed once they leave the playfield.
// v5-M12: every dot carries a DARK OUTLINE ring (built into the texture, so
// it survives tints — a tint multiplies, and a dark ring stays dark) so the
// white core reads against every sector motif and every particle color; the
// player's own shots stay clearly different (elongated hue bolts).
// v3 M1a: "playfield" is the full canvas width — enemy shots reach the far
// left and right, with no safe zones.
import { playfieldOf } from '../ui/viewport.js';
import { projectX, clampIntoField } from '../logic/playfield.js';
import { markedEnemyBulletTextureKey } from '../logic/sigils.js';
import {
  MAX_AIM_ANGLE_DEG, fireLineY, canFireY, clampAimVelocity,
} from '../logic/fairShots.js';

const BULLET_R = 4;
const SPEED = 250;

export function buildEnemyBulletTexture(scene) {
  if (scene.textures.exists('enemyBullet')) return;
  const size = BULLET_R * 2 + 10;
  const c = size / 2;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // v5-M12 dark outline: an opaque near-black disc one step wider than the
  // glow halo — the halo (alpha 0.25) covers up to R+1.5, so a ~1.5 px dark
  // ring stays visible around the white core on ANY background.
  g.fillStyle(0x0a0512, 1);
  g.fillCircle(c, c, BULLET_R + 3);
  g.fillStyle(0xffffff, 0.25);
  g.fillCircle(c, c, BULLET_R + 1.5);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(c, c, BULLET_R - 1);
  g.generateTexture('enemyBullet', size, size);
  g.destroy();
}

export default class EnemyBullets {
  /** @param {Phaser.Scene} scene */
  constructor(scene) {
    buildEnemyBulletTexture(scene);
    this.scene = scene;
    /** @type {Phaser.Physics.Arcade.Group} */
    this.group = scene.physics.add.group({ runChildUpdate: false });
    /**
     * Fever Dream (v3 M3): multiplies every shot's SPEED (direction kept).
     * The Game sets this from the run effects (1 = untouched); reading it
     * in the fire() chokepoint covers dive, scheduled and sniper shots.
     */
    this.speedMul = 1;
  }

  /**
   * Fire one bullet with an explicit velocity. THE FAIR-SHOT CHOKEPOINT
   * (v3 M1b): every enemy shot in the game goes through here (fireAt is a
   * thin wrapper), so the whole rule lives in this one place and the
   * constants come only from src/logic/fairShots.js:
   * - fire-line: an origin below the fire line (bottom 10% of the
   *   playfield) is clamped UP to the line — the player only moves
   *   left/right, so a shot from their own row is undodgeable;
   * - aimed shots (`opts.aimed`, e.g. sniper and dive shots): the velocity
   *   is CLAMPED (never skipped) into the fair-aim cone of
   *   MAX_AIM_ANGLE_DEG from straight down, preserving speed.
   * Radial/sweep patterns would pass `aimed` unset: their direction is
   * untouched, but the origin rule still applies.
   * @param {number} x
   * @param {number} y origin y (clamped up to the fire line when low)
   * @param {number} vx
   * @param {number} vy
   * @param {{aimed?: boolean}} [opts] aimed = direction clamped to the cone
   */
  fire(x, y, vx, vy, opts = {}) {
    const aimed = opts.aimed === true;
    const field = playfieldOf(this.scene);
    // Fire-line rule: y is measured relative to the playfield top.
    const originY = canFireY(y - field.y, field.height)
      ? y
      : field.y + fireLineY(field.height);
    // Aim-cone rule for aimed shots: rotate the direction, keep the speed.
    let outVx = vx;
    let outVy = vy;
    if (aimed) {
      const clamped = clampAimVelocity(vx, vy, MAX_AIM_ANGLE_DEG);
      outVx = clamped.vx;
      outVy = clamped.vy;
    }
    // Fever Dream: slower enemy bullets, direction untouched (the cursed
    // half of the trade is enemyFireRateUp on the schedules instead).
    if (Number.isFinite(this.speedMul) && this.speedMul !== 1) {
      outVx *= this.speedMul;
      outVy *= this.speedMul;
    }
    // Test seam (v3 M1b): e2e specs set window.game.__shotLog = [] to record
    // every fired shot's ACTUAL origin/velocity. Costs nothing in play (the
    // array doesn't exist unless a test asked for it) and is capped.
    const shotLog = this.scene.game ? this.scene.game.__shotLog : null;
    if (shotLog) {
      shotLog.push({
        x, y: originY, vx: outVx, vy: outVy,
        t: this.scene.time.now, aimed,
      });
      if (shotLog.length > 2000) shotLog.splice(0, shotLog.length - 2000);
    }
    const bullet = this.group.get(x, originY, 'enemyBullet');
    if (!bullet) return null;
    // v3-M11 colorblind marks: when the run has marks ON and the shooter's
    // hue is known, the bullet swaps to the sigil variant (the dot with the
    // hue's glyph tinted on it). Pooled sprites keep whatever texture their
    // last life left, so the key is applied EXPLICITLY every spawn — marks
    // off restores the plain dot on the same pooled body.
    const sigilHue = opts.sigilHue;
    const wantKey = this.scene.colorblind === true
      && Number.isFinite(sigilHue)
      ? markedEnemyBulletTextureKey(sigilHue)
      : 'enemyBullet';
    if (bullet.texture.key !== wantKey) bullet.setTexture(wantKey);
    // v5-M8 t2: pooled sprites must never inherit a stale tint (the loom's
    // threads TINT their bullets with the thread hue); plain shots reset it.
    if (!opts.tint) bullet.clearTint();
    else bullet.setTint(opts.tint);
    bullet.setActive(true).setVisible(true);
    bullet.body.reset(x, originY);
    bullet.setVelocity(outVx, outVy);
    // Warp Drive (v3 M3): clear the dodge roll — pooled/reused sprites must
    // never carry a stale roll (stale true = free pass, stale false-block =
    // instant hit) into their next life. alpha also back to 1 in case a
    // dodge flicker tween was cut short by despawn.
    bullet.dodgeRolled = false;
    bullet.dodged = false;
    bullet.setAlpha(1);
    // v5-M12: the texture grew 4px wider for the dark outline ring — keep
    // the pre-M12 14px physics box so the outline never changes a hit.
    if (bullet.body) bullet.body.setSize(14, 14);
    // v5-M7 weaver curtains: pooled sprites must never inherit a stale
    // sine drift — fire() clears it; the weaver sets bullet.sine itself
    // right after (see maneuvers.fireWeaverCurtain).
    bullet.sine = null;
    // v5-M8 t3: the mirror's reflected-shot tag is per-life, never stale
    // (the mirror sets bullet.mirrorReflect right after).
    bullet.mirrorReflect = false;
    return bullet;
  }

  /**
   * Fire a bullet from (x, y) aimed at (tx, ty) at the default speed.
   * @param {{aimed?: boolean}} [opts] passed to fire() — dive/scheduled
   *        shots mark themselves aimed so the cone clamp applies
   */
  fireAt(x, y, tx, ty, speed = SPEED, opts = {}) {
    const dx = tx - x;
    const dy = ty - y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return null;
    return this.fire(x, y, (dx / len) * speed, (dy / len) * speed, opts);
  }

  /** Remove bullets that have flown off any edge of the PLAYFIELD. */
  update() {
    // Clamp despawn to the playfield rect (v3 M1a: full canvas width, with a
    // small grace past each edge): the starfield-only margin around the
    // field is not play space.
    const field = playfieldOf(this.scene);
    const now = this.scene.time.now;
    // Iterate a copy: destroy() can mutate the group mid-iteration.
    for (const b of [...this.group.getChildren()]) {
      if (!b.active) continue;
      // v5-M7 weaver curtains: a bullet with a sine drift sways on its own
      // clock. vx stays 0 (the physics body never moves it in x) and EVERY
      // bullet of one curtain shares t0/period/amp, so the whole row shifts
      // by the SAME offset and the gap width is invariant (guarantee lives
      // in src/logic/v5enemies.js, unit-tested).
      if (b.sine) {
        const t = now - b.sine.t0;
        b.x = b.sine.baseX
          + (b.sine.amp ?? 0) * Math.sin((2 * Math.PI * t) / b.sine.periodMs);
      }
      if (b.y > field.bottom + 16 || b.y < field.y - 16
        || b.x < field.x - 16 || b.x > field.right + 16) {
        b.destroy();
      }
    }
  }

  /**
   * Resize safety (v3 M1a): re-project every in-flight bullet's x onto the
   * new playfield rect and clamp it inside the field (a mid-run resize must
   * never strand an enemy shot off screen).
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

  /**
   * v5-M12 proximity seam: the distance from (x, y) to the NEAREST active
   * bullet (Infinity when none is alive). Loops the live group with no
   * allocation — the readability dim reads this every frame (perf spec).
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  nearestDistanceTo(x, y) {
    let best = Infinity;
    for (const b of this.group.getChildren()) {
      if (!b.active) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < best) best = d;
    }
    return best;
  }

  /** Positions of all active bullets (autopilot threat input). */
  positions() {
    return this.group
      .getChildren()
      .filter((b) => b.active)
      .map((b) => ({ x: b.x, y: b.y }));
  }
}
