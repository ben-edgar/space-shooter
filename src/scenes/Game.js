// The core game scene: player ship near the bottom, bullets fired upward,
// enemy formations that fly in, sway and pop when shot. ?demo=1 hands control
// to the autopilot (src/logic/autopilot.js).
/* global Phaser */
import Player from '../entities/Player.js';
import Bullets from '../entities/Bullets.js';
import Enemies from '../entities/Enemies.js';
import { isDemoMode } from '../urlOptions.js';
import { SCORE_PER_KILL, shouldRespawn } from '../logic/waves.js';

export default class Game extends Phaser.Scene {
  constructor() { super('Game'); }

  create() {
    this.demo = isDemoMode();
    this.score = 0;

    this.scoreText = this.add.text(8, 8, 'SCORE 0', {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#ffffff',
    }).setOrigin(0, 0).setDepth(10);

    this.bullets = new Bullets(this);
    this.enemies = new Enemies(this);
    this.player = new Player(this, this.scale.width / 2, this.scale.height - 50);

    this.physics.add.overlap(this.bullets.group, this.enemies.group, this.onBulletHitEnemy, undefined, this);

    this.respawnSince = null; // scene time the formation was cleared, or null
    this.enemies.spawnFormation();
  }

  /** Bullet-vs-enemy overlap: pop the enemy, add score, remove the bullet. */
  onBulletHitEnemy(bullet, enemy) {
    if (!bullet.active || !enemy.active || enemy.hp <= 0) return;
    bullet.destroy();
    this.enemies.kill(enemy);
    this.score += SCORE_PER_KILL;
    this.scoreText.setText(`SCORE ${this.score}`);
  }

  update(time) {
    if (this.demo) {
      this.player.autopilotUpdate(time, this.bullets, this.enemies.aliveXs());
    } else {
      this.player.update(time, this.bullets);
    }
    this.bullets.update();
    this.enemies.update(time);

    // Endless loop for M2: once the formation is cleared, start the timer;
    // the delay lives in the pure module src/logic/waves.js.
    if (this.respawnSince === null && this.enemies.isEmpty()) {
      this.respawnSince = time;
    }
    if (shouldRespawn(time, this.respawnSince)) {
      this.respawnSince = null;
      this.enemies.spawnFormation();
    }
  }
}