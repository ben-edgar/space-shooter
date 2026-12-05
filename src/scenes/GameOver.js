// Game over screen (M6): GAME OVER + final score, the persisted high score
// (src/logic/highscore.js, storage injected so the logic stays pure) with a
// NEW HIGH SCORE flourish, SPACE-to-retry and the shared M-mute toggle — all
// over the same drifting starfield the Game uses.
/* global Phaser */
import Starfield from '../entities/Starfield.js';
import { initSfx } from '../audio/Sfx.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { commitRun } from '../logic/highscore.js';

// Space-hold arming: a SPACE held during the final explosion must not skip
// straight past this screen.
const ARM_DELAY_MS = 400;

/** window.localStorage when usable, else null (headless, private mode). */
function persistentStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Touching localStorage can throw in some privacy modes.
  }
  return null;
}

export default class GameOver extends Phaser.Scene {
  constructor() { super('GameOver'); }

  create(data) {
    const { width } = this.scale;
    const score = data && typeof data.score === 'number' ? data.score : 0;
    initSfx();
    this.starfield = new Starfield(this); // keep the neon-night consistency
    wireMuteToggle(this);

    // Persist (and maybe beat) the high score before rendering anything.
    const result = commitRun(score, persistentStorage());

    this.add.text(width / 2, 200, 'GAME OVER', {
      fontFamily: 'monospace',
      fontSize: '38px',
      color: '#ff2bd6',
      shadow: { offset: 0, blur: 18, color: '#ff2bd6', fill: true },
    }).setOrigin(0.5);

    this.add.text(width / 2, 290, `FINAL SCORE ${result.score}`, {
      fontFamily: 'monospace',
      fontSize: '20px',
      color: '#ffffff',
    }).setOrigin(0.5);

    this.add.text(width / 2, 326, `HIGH SCORE ${result.highScore}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#9aa0b4',
    }).setOrigin(0.5);

    if (result.isNewHighScore && result.score > 0) {
      // New record: a gold pulse flourish.
      const flourish = this.add.text(width / 2, 376, 'NEW HIGH SCORE!', {
        fontFamily: 'monospace',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffd23f',
        shadow: { offset: 0, blur: 14, color: '#ffd23f', fill: true },
      }).setOrigin(0.5);
      this.tweens.add({
        targets: flourish,
        scale: 1.12,
        duration: 350,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    const prompt = this.add.text(width / 2, 460, 'PRESS SPACE TO RETRY', {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#22e6ff',
    }).setOrigin(0.5);
    this.tweens.add({
      targets: prompt,
      alpha: 0.25,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });

    this.spaceKey = this.input.keyboard.addKey('SPACE');
    // JustDown on the Key object avoids a second Phaser reference; the armed
    // timestamp keeps a held Space from skipping this screen.
    this.armedAt = this.time.now + ARM_DELAY_MS;
  }

  update(time) {
    this.starfield.update(time);
    if (time >= this.armedAt && this.spaceKey.justDown) {
      this.scene.start('Game');
    }
  }
}