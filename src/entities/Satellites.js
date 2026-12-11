// v5-M9 HALO's two orbiting satellites: small glowing dots that circle the
// ship (src/logic/shipGuns.js owns the orbit/recharge math, unit-tested).
// Each satellite BLOCKS ONE enemy bullet on contact — the bullet dies in a
// spark and that satellite goes dark for SATELLITE_RECHARGE_MS (6 s), then
// pops back. The recharge is PER SATELLITE: one shot down never grounds the
// other, and a fresh pair always blocks. Purely a bullet shield — dives,
// mines and the ship's own hit path never touch them.
import {
  SATELLITE_COUNT, SATELLITE_CONTACT_PX, SATELLITE_RECHARGE_MS,
  satelliteAngle, satellitePos, satelliteUp, satelliteDownUntil,
} from '../logic/shipGuns.js';
import { explodeCapped } from '../logic/particleCap.js';
import { playSfxInScene } from '../audio/Sfx.js';

const SAT_SIZE = 10; // texture px

/** Build the satellite dot texture once per scene (idempotent). */
export function buildSatelliteTexture(scene) {
  if (scene.textures.exists('satellite')) return;
  const c = SAT_SIZE / 2;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 0.3);
  g.fillCircle(c, c, c);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(c, c, c - 2.5);
  g.generateTexture('satellite', SAT_SIZE, SAT_SIZE);
  g.destroy();
}

export default class Satellites {
  /**
   * @param {Phaser.Scene} scene the Game scene (owns the tweens)
   * @param {number} [hue] starting tint (the ship's current hue)
   */
  constructor(scene, hue = 0xff2bd6) {
    buildSatelliteTexture(scene);
    this.scene = scene;
    /** One entry per satellite: {sprite, downUntil, index}. */
    this.items = [];
    for (let i = 0; i < SATELLITE_COUNT; i++) {
      const sprite = scene.add.image(0, 0, 'satellite')
        .setTint(hue).setDepth(4).setScale(1).setAlpha(0.95);
      this.items.push({ sprite, downUntil: -Infinity, index: i });
    }
    /** e2e seam: blocks the run has made (each = one bullet eaten). */
    this.blocks = 0;
  }

  /** Recolor to the ship's current hue (flip follows the ring). */
  setHue(hue) {
    for (const sat of this.items) {
      if (satelliteUp(sat, this.scene.time.now)) sat.sprite.setTint(hue);
    }
  }

  /**
   * One frame: orbit the up satellites around the ship, dim the down ones,
   * pop the recharged ones back, and eat any enemy bullet that touches an
   * UP satellite. Called from Game.update only while the player lives.
   * @param {number} time scene time in ms (pause-shifted clock)
   * @param {number} shipX
   * @param {number} shipY
   * @param {import('./EnemyBullets.js').default} enemyBullets
   */
  update(time, shipX, shipY, enemyBullets) {
    for (const sat of this.items) {
      const up = satelliteUp(sat, time);
      const pos = satellitePos(sat.index, shipX, shipY, time);
      if (up) {
        if (sat.sprite.alpha < 0.95) {
          // Just recharged: pop back with a small ring and full alpha.
          sat.sprite.setAlpha(0.95);
          const ring = this.scene.add.image(pos.x, pos.y, 'ring')
            .setTint(sat.sprite.tintTopLeft).setDepth(6)
            .setScale(0.2).setAlpha(0.9);
          this.scene.tweens.add({
            targets: ring, scale: 1.1, alpha: 0, duration: 240,
            ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
          });
        }
        sat.sprite.setVisible(true).setPosition(pos.x, pos.y);
      } else {
        // Down: the dot fades to a faint husk at its last orbit point
        // (kept visible-but-dim so the orbit stays readable).
        sat.sprite.setAlpha(0.15);
      }
    }
    this.blockBullets(time, enemyBullets);
  }

  /**
   * The block pass: every ACTIVE enemy bullet within SATELLITE_CONTACT_PX
   * of an UP satellite dies in a spark and grounds THAT satellite for
   * SATELLITE_RECHARGE_MS (the other keeps working). Iterate a copy —
   * destroy() mutates the group.
   * @param {number} time scene time in ms
   * @param {import('./EnemyBullets.js').default} enemyBullets
   */
  blockBullets(time, enemyBullets) {
    for (const b of [...enemyBullets.group.getChildren()]) {
      if (!b.active) continue;
      for (const sat of this.items) {
        if (!satelliteUp(sat, time)) continue;
        const d = Math.hypot(b.x - sat.sprite.x, b.y - sat.sprite.y);
        if (d > SATELLITE_CONTACT_PX) continue;
        sat.downUntil = satelliteDownUntil(time);
        sat.sprite.setAlpha(0.15);
        this.blocks += 1;
        explodeCapped(this.scene, this.scene.missFx, 8, b.x, b.y);
        b.destroy();
        playSfxInScene(this.scene, 'mirrorReflect'); // dull deflect blip
        // e2e seam: the scene mirrors the count for specs.
        this.scene.satelliteBlocks = this.blocks;
        break; // one bullet, one satellite
      }
    }
  }

  /**
   * Hide while the ship is wrecked and clear any stale tint state on
   * respawn (Player.die/respawn own the hull; this keeps the dots honest).
   * @param {boolean} visible
   */
  setVisible(visible) {
    for (const sat of this.items) {
      sat.sprite.setVisible(visible
        && satelliteUp(sat, this.scene.time.now));
    }
  }

  /** Orbit angle of satellite `index` right now (e2e/screenshot seam). */
  angleAt(index, time) {
    return satelliteAngle(index, time);
  }
}