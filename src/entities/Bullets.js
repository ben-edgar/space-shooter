// Player bullets: small neon bolts that fly upward and are destroyed once
// they leave the top of the screen. The texture is drawn white and tinted
// with the player's hue at fire time (M4 twist: bullets carry the hue they
// were fired with), so in-flight bullets keep their hue after a flip.
// Kept in a physics group so scenes can run overlap checks against other
// bodies.

import { playSfxInScene } from '../audio/Sfx.js';
import { baseOf } from '../ui/viewport.js';

const BULLET_W = 4;
const BULLET_H = 12;
const SPEED = 520;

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
  }

  /**
   * Fire one bullet upward from (x, y), tinted with `hue` (the player's
   * current hue — required, so no caller can silently fall back to a default
   * hue). The bullet remembers its hue for overlap damage checks.
   * @param {number} x
   * @param {number} y
   * @param {number} hue the shooter's current hue (required)
   */
  fire(x, y, hue) {
    const bullet = this.group.get(x, y, 'bullet');
    if (!bullet) return null;
    bullet.setActive(true).setVisible(true);
    bullet.body.reset(x, y);
    bullet.setVelocityY(-SPEED);
    bullet.setTint(hue);
    bullet.hue = hue;
    bullet.lastSparkAt = -Infinity; // wrong-hue spark retrigger gate
    playSfxInScene(this.scene, 'shoot'); // quiet laser blip; silent attract backdrop
    return bullet;
  }

  /** Remove bullets that have flown past the top of the BASE area. */
  update() {
    // Clamp despawn to the base rect (plus one bullet height of grace past
    // the top edge): on tall canvases the space above the base is
    // starfield-only margin, and bullets must not fly into it — nor pop
    // visibly inside the base, hence the one-height grace.
    const base = baseOf(this.scene);
    // Iterate a copy: destroy() can fire overlap/child-removal events, and
    // mutating the group mid-iteration would otherwise skip siblings.
    for (const b of [...this.group.getChildren()]) {
      if (!b.active) continue;
      if (b.y < base.y - BULLET_H) b.destroy();
    }
  }
}
