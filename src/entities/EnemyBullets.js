// Enemy bullets: small white glowing dots fired by divers (M3). They hurt the
// player regardless of hue and are destroyed once they leave the base area.
import { baseOf } from '../ui/viewport.js';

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

  /** Remove bullets that have flown off any edge of the BASE area. */
  update() {
    // Clamp despawn to the base rect (with a small grace past each edge): the
    // starfield-only margin around the base is not play space.
    const base = baseOf(this.scene);
    // Iterate a copy: destroy() can mutate the group mid-iteration.
    for (const b of [...this.group.getChildren()]) {
      if (!b.active) continue;
      if (b.y > base.bottom + 16 || b.y < base.y - 16
        || b.x < base.x - 16 || b.x > base.right + 16) {
        b.destroy();
      }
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
