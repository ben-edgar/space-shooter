/* global Phaser */
// The core game scene: player ship near the bottom, bullets fired upward,
// enemy formations that fly in, sway, dive and pop when shot; player lives,
// hit/respawn with invulnerability blink, and the run-ending game over.
// ?demo=1 hands control to the autopilot (src/logic/autopilot.js) and loops
// the attract mode silently instead of showing GameOver.
import Player from '../entities/Player.js';
import Bullets from '../entities/Bullets.js';
import EnemyBullets from '../entities/EnemyBullets.js';
import Enemies from '../entities/Enemies.js';
import { isDemoMode } from '../urlOptions.js';
import { SCORE_PER_KILL, shouldRespawn } from '../logic/waves.js';
import { createLivesState, loseLife, isGameOver } from '../logic/lives.js';
import { pickDiveCandidates } from '../logic/dive.js';

// Hit/respawn tuning (ms).
const RESPAWN_DELAY_MS = 1200; // wreck pause before the ship is back
const INVULN_MS = 2000; // blinking invulnerability after respawn
const GAME_OVER_DELAY_MS = 1000; // freeze before the GameOver screen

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

    this.lives = createLivesState();
    this.livesText = this.add.text(this.scale.width - 8, 8, `LIVES ${this.lives.lives}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#ffffff',
    }).setOrigin(1, 0).setDepth(10);

    this.bullets = new Bullets(this);
    this.enemyBullets = new EnemyBullets(this);
    this.enemies = new Enemies(this, this.enemyBullets);
    this.player = new Player(this, this.scale.width / 2, this.scale.height - 50);

    // NOTE on callback arg order: for overlap(group, sprite) Phaser runs
    // collideSpriteVsGroup, whose callback receives (sprite, groupChild) —
    // swapped vs the registration order. The handlers below expect that.

    // Player deaths come from enemy bullets and from divers on contact;
    // formation/returning enemies never touch the player's row.
    this.physics.add.overlap(
      this.enemyBullets.group, this.player.sprite,
      this.onEnemyBulletHitPlayer, undefined, this);
    this.physics.add.overlap(
      this.enemies.group, this.player.sprite,
      this.onDivingEnemyHitPlayer, undefined, this);
    // Player shots vs enemies (group vs group keeps (bullet, enemy) order).
    this.physics.add.overlap(
      this.bullets.group, this.enemies.group,
      this.onBulletHitEnemy, undefined, this);

    // Cyan pop for the player (shares the spark texture, own tint).
    this.playerFx = this.add.particles(0, 0, 'spark', {
      speed: { min: 90, max: 240 },
      lifespan: 320,
      scale: { start: 1.3, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: 0x22e6ff,
      blendMode: 'ADD',
      emitting: false,
    }).setDepth(5);

    this.respawnSince = null; // scene time the formation was cleared, or null
    this.invulnUntil = 0; // hits ignored until this scene time
    this.respawnAt = null; // scene time to bring the wrecked ship back
    this.stoppingAt = null; // scene time for the game-over freeze, or null
    this.diveLastAt = null; // dive scheduler base time (see pickDiveCandidates)
    this.diveFirst = false; // next dive uses the short first delay
    this.spawnFormation(this.time.now);
  }

  /** Spawn a formation and (re)arm the dive scheduler for it. */
  spawnFormation(time) {
    this.enemies.spawnFormation();
    this.diveLastAt = time;
    this.diveFirst = true;
  }

  /** Bullet-vs-enemy overlap: pop the enemy, add score, remove the bullet. */
  onBulletHitEnemy(bullet, enemy) {
    // During the game-over freeze nothing may change: the score handed to
    // GameOver must equal the score shown on the HUD.
    if (this.stoppingAt !== null) return;
    if (!bullet.active || !enemy.active || enemy.hp <= 0) return;
    bullet.destroy();
    this.enemies.kill(enemy);
    this.score += SCORE_PER_KILL;
    this.scoreText.setText(`SCORE ${this.score}`);
  }

  /** Enemy bullet vs ship: the bullet is eaten, then the ship is hit.
   * (overlap(group, sprite) delivers the sprite as the first argument.) */
  onEnemyBulletHitPlayer(_sprite, bullet) {
    if (!bullet || !bullet.active) return;
    if (this.player.dead || this.stoppingAt !== null) return;
    if (this.time.now < this.invulnUntil) return; // invulnerable: pass through
    bullet.destroy();
    this.hitPlayer();
  }

  /** Diving enemy vs ship: both are lost in the crash.
   * (overlap(group, sprite) delivers the sprite as the first argument.) */
  onDivingEnemyHitPlayer(_sprite, enemy) {
    if (!enemy || !enemy.active) return;
    if (this.player.dead || this.stoppingAt !== null) return;
    if (this.time.now < this.invulnUntil) return;
    if (enemy.state !== 'diving') return;
    this.enemies.kill(enemy);
    this.hitPlayer();
  }

  /** Lose a life: explode the ship, then respawn or end the run. */
  hitPlayer() {
    this.lives = loseLife(this.lives);
    this.livesText.setText(`LIVES ${this.lives.lives}`);
    this.playerFx.explode(16, this.player.sprite.x, this.player.sprite.y);
    // Kill any leftover invuln-blink tween so it can't write alpha back onto
    // the wrecked ship later.
    this.tweens.killTweensOf(this.player.sprite);
    this.player.die();
    if (isGameOver(this.lives)) {
      // Freeze the action briefly, then GameOver (or an attract-mode loop).
      // Pausing physics guarantees no overlap callbacks can fire during the
      // freeze, so this.score stays equal to the displayed score.
      this.physics.pause();
      this.stoppingAt = this.time.now + GAME_OVER_DELAY_MS;
    } else {
      this.respawnAt = this.time.now + RESPAWN_DELAY_MS;
    }
  }

  /** Bring the ship back and blink it invulnerable for a couple of seconds. */
  respawnPlayer(time) {
    this.player.respawn();
    this.invulnUntil = time + INVULN_MS;
    const sprite = this.player.sprite;
    this.tweens.add({
      targets: sprite,
      alpha: 0.2,
      duration: INVULN_MS / 8,
      yoyo: true,
      repeat: 7, // 8 half-cycles ≈ the full invulnerability window
      onComplete: () => sprite.setAlpha(1),
    });
  }

  /** Ask the pure scheduler whether some formation enemy dives this frame. */
  maybeStartDive(time) {
    const alive = this.enemies.group.getChildren().filter((e) => e.active);
    const result = pickDiveCandidates(
      alive.map((e, i) => ({ index: i, state: e.state })),
      time,
      this.diveLastAt,
      { first: this.diveFirst },
    );
    if (result.diveIndex !== null) {
      const started = this.enemies.beginDive(alive[result.diveIndex], this.player.sprite.x);
      if (started) {
        this.diveLastAt = result.lastDiveAt;
        this.diveFirst = false;
      }
    }
  }

  update(time) {
    // Game-over freeze: hold the world still, then leave the scene.
    if (this.stoppingAt !== null) {
      if (time >= this.stoppingAt) {
        if (this.demo) {
          this.scene.restart(); // attract mode loops silently
        } else {
          this.scene.start('GameOver', { score: this.score });
        }
      }
      return;
    }

    // Scheduled respawn of the wrecked ship.
    if (this.respawnAt !== null && time >= this.respawnAt && this.player.dead) {
      this.respawnAt = null;
      this.respawnPlayer(time);
    }

    if (!this.player.dead) {
      if (this.demo) {
        // Threats: enemy bullets plus any diver (the autopilot dodges both).
        const threats = [
          ...this.enemyBullets.positions(),
          ...this.enemies.diverPositions(),
        ];
        this.player.autopilotUpdate(
          time, this.bullets, this.enemies.aliveXs(), threats);
      } else {
        this.player.update(time, this.bullets);
      }
    }

    this.bullets.update();
    this.enemyBullets.update();
    this.enemies.update(time, this.player.dead ? null : this.player.sprite);
    this.maybeStartDive(time);

    // Endless loop: once the formation is cleared, start the timer; the delay
    // lives in the pure module src/logic/waves.js.
    if (this.respawnSince === null && this.enemies.isEmpty()) {
      this.respawnSince = time;
    }
    if (shouldRespawn(time, this.respawnSince)) {
      this.respawnSince = null;
      this.spawnFormation(time);
    }
  }
}