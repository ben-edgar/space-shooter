// Enemy bullets: small white glowing dots fired by divers (M3). They hurt the
// player regardless of hue and are destroyed once they leave the playfield.
// v3 M1a: "playfield" is the full canvas width — enemy shots reach the far
// left and right, with no safe zones.
import { playfieldOf } from '../ui/viewport.js';
import { projectX, clampIntoField } from '../logic/playfield.js';

const BULLET_R = 4;
const SPEED = 250;

export function buildEnemyBulletTexture(scene) {
  if (scene.textures.exists('enemyBullet')) return;
  const size = BULLET_R * 2 + 6;
  const c = size / 2;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 0.25);
  g.fillCircle(c, c, BULLET_R + 2);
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
  }

  /** Fire one bullet with an explicit velocity. */
  fire(x, y, vx, vy) {
    const bullet = this.group.get(x, y, 'enemyBullet');
    if (!bullet) return null;
    bullet.setActive(true).setVisible(true);
    bullet.body.reset(x, y);
    bullet.setVelocity(vx, vy);
    return bullet;
  }

  /** Fire a bullet from (x, y) aimed at (tx, ty) at the default speed. */
  fireAt(x, y, tx, ty, speed = SPEED) {
    const dx = tx - x;
    const dy = ty - y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return null;
    return this.fire(x, y, (dx / len) * speed, (dy / len) * speed);
  }

  /** Remove bullets that have flown off any edge of the PLAYFIELD. */
  update() {
    // Clamp despawn to the playfield rect (v3 M1a: full canvas width, with a
    // small grace past each edge): the starfield-only margin around the
    // field is not play space.
    const field = playfieldOf(this.scene);
    // Iterate a copy: destroy() can mutate the group mid-iteration.
    for (const b of [...this.group.getChildren()]) {
      if (!b.active) continue;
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

  /** Positions of all active bullets (autopilot threat input). */
  positions() {
    return this.group
      .getChildren()
      .filter((b) => b.active)
      .map((b) => ({ x: b.x, y: b.y }));
  }
}
