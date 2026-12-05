// Player bullets: small neon cyan bolts that fly upward and are destroyed
// once they leave the top of the screen.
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
    /** @type {Phaser.Physics.Arcade.Sprite[]} */
    this.active = [];
  }

  /** Fire one bullet upward from (x, y). */
  fire(x, y) {
    const bullet = this.scene.physics.add.sprite(x, y, 'bullet');
    bullet.setVelocityY(-SPEED);
    this.active.push(bullet);
    return bullet;
  }

  /** Remove bullets that have flown off the top of the screen. */
  update() {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const b = this.active[i];
      if (!b.active) {
        // Already destroyed (e.g. in an overlap callback): just drop it.
        this.active.splice(i, 1);
      } else if (b.y < -BULLET_H) {
        b.destroy();
        this.active.splice(i, 1);
      }
    }
  }
}