// The player's ship: a neon cyan dart drawn in code. Moves along the bottom
// with ArrowLeft/ArrowRight or A/D and fires upward with Space (cooldown).
// In demo mode (?demo=1) the decisions come from src/logic/autopilot.js.
import { autopilotDecide } from '../logic/autopilot.js';

const SHIP_W = 32;
const SHIP_H = 32;
const CYAN = 0x22e6ff;

export function buildShipTexture(scene) {
  if (scene.textures.exists('ship')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });

  // Soft glow: a larger translucent triangle behind the hull.
  g.fillStyle(CYAN, 0.18);
  g.fillTriangle(SHIP_W / 2, 0, SHIP_W / 2 - 14, SHIP_H, SHIP_W / 2 + 14, SHIP_H);

  // Hull: dart shape.
  g.fillStyle(CYAN, 1);
  g.fillTriangle(SHIP_W / 2, 2, SHIP_W / 2 - 10, SHIP_H - 4, SHIP_W / 2 + 10, SHIP_H - 4);

  // Engine notch.
  g.fillStyle(0x05010f, 1);
  g.fillRect(SHIP_W / 2 - 3, SHIP_H - 9, 6, 5);

  // Bright core line.
  g.lineStyle(2, 0xd9fbff, 1);
  g.lineBetween(SHIP_W / 2, 6, SHIP_W / 2, SHIP_H - 10);

  g.generateTexture('ship', SHIP_W, SHIP_H);
  g.destroy();
}

export default class Player {
  /**
   * @param {Phaser.Scene} scene
   * @param {number} x start x
   * @param {number} y start y
   */
  constructor(scene, x, y) {
    buildShipTexture(scene);
    this.scene = scene;
    this.sprite = scene.physics.add.sprite(x, y, 'ship');
    this.sprite.setCollideWorldBounds(true);
    this.speed = 280;
    this.fireDelayMs = 220;
    this.nextFireAt = 0;
    this.startX = x;
    this.startY = y;
    /** True while wrecked (between death and respawn); hits are ignored. */
    this.dead = false;

    this.keys = scene.input.keyboard.addKeys({
      left: 'LEFT',
      right: 'RIGHT',
      a: 'A',
      d: 'D',
      space: 'SPACE',
    });
  }

  /** @param {number} time Phaser time in ms. @param {import('./Bullets.js').default} bullets */
  update(time, bullets) {
    const goingLeft = this.keys.left.isDown || this.keys.a.isDown;
    const goingRight = this.keys.right.isDown || this.keys.d.isDown;
    this.sprite.setVelocityX((goingRight ? this.speed : 0) - (goingLeft ? this.speed : 0));

    if (this.keys.space.isDown && time >= this.nextFireAt) {
      this.nextFireAt = time + this.fireDelayMs;
      bullets.fire(this.sprite.x, this.sprite.y - SHIP_H / 2);
    }
  }

  /**
   * One autopilot frame (?demo=1 attract mode). Decisions come from the pure
   * functions in src/logic/autopilot.js, so the same logic can later drive
   * the Title-screen background.
   * @param {number} time Phaser time in ms
   * @param {import('./Bullets.js').default} bullets
   * @param {number[]} targetXs x positions of alive enemies
   * @param {Array<{x: number, y: number}>} [threats] enemy bullet positions
   */
  autopilotUpdate(time, bullets, targetXs, threats = []) {
    const decision = autopilotDecide(this.sprite.x, targetXs, {
      threats,
      shipY: this.sprite.y,
      worldWidth: this.scene.scale.width,
    });
    this.sprite.setVelocityX(decision.moveDir * this.speed);

    if (decision.fire && time >= this.nextFireAt) {
      this.nextFireAt = time + this.fireDelayMs;
      bullets.fire(this.sprite.x, this.sprite.y - SHIP_H / 2);
    }
  }

  /** Blow the ship up: hide it and disable its body so nothing can hit it. */
  die() {
    this.dead = true;
    this.sprite.setVelocity(0);
    this.sprite.body.enable = false;
    this.sprite.setVisible(false);
  }

  /** Put the ship back at its start position after a respawn delay. */
  respawn() {
    this.dead = false;
    this.sprite.setPosition(this.startX, this.startY);
    this.sprite.setVelocity(0);
    this.sprite.setAlpha(1);
    this.sprite.setVisible(true);
    this.sprite.body.reset(this.startX, this.startY);
    this.sprite.body.enable = true;
  }
}