// Player bullets: small neon cyan bolts that fly upward and are destroyed
// once they leave the top of the screen. Kept in a physics group so scenes
// can run overlap checks against other bodies.
const BULLET_W = 4;
const BULLET_H = 12;
const CYAN = 0x22e6ff;
const SPEED = 520;

export function buildBulletTexture(scene) {
  if (scene.textures.exists('bullet')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(CYAN, 0.25);
  g.fillRoundedRect(0, 0, BULLET_W + 4, BULLET_H + 4, 4);
  g.fillStyle(CYAN, 1);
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
  }

  /** Fire one bullet upward from (x, y). */
  fire(x, y) {
    const bullet = this.group.get(x, y, 'bullet');
    if (!bullet) return null;
    bullet.setActive(true).setVisible(true);
    bullet.body.reset(x, y);
    bullet.setVelocityY(-SPEED);
    return bullet;
  }

  /** Remove bullets that have flown off the top of the screen. */
  update() {
    // Iterate a copy: destroy() can fire overlap/child-removal events, and
    // mutating the group mid-iteration would otherwise skip siblings.
    for (const b of [...this.group.getChildren()]) {
      if (!b.active) continue;
      if (b.y < -BULLET_H) b.destroy();
    }
  }
}