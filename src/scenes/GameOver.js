// Game over screen (M6): GAME OVER + final score, the persisted high score
// from the v2 save (src/logic/save.js, storage injected so the logic stays
// pure; the v1 'huebreaker.highscore' key is folded in once on load) with a
// NEW HIGH SCORE flourish, SPACE-to-retry and the shared M-mute toggle — all
// over the same drifting starfield the Game uses.
/* global Phaser */
import Starfield from '../entities/Starfield.js';
import { initSfx } from '../audio/Sfx.js';
import { initMusic, setTrack } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { wireFullscreen } from '../ui/fullscreen.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
import { loadSave, saveGame, recordRunResult } from '../logic/save.js';
import { neonText } from '../ui/neonText.js';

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
    const score = data && typeof data.score === 'number' ? data.score : 0;
    // Shards earned this run (M6): the Game hands over its real counter;
    // absent/hostile values degrade to 0.
    const shardsEarned = data && typeof data.shards === 'number'
      && Number.isFinite(data.shards) && data.shards > 0
      ? Math.floor(data.shards) : 0;
    // Best hue chain this run (v3-M7): same defensive read.
    const bestChain = data && typeof data.bestChain === 'number'
      && Number.isFinite(data.bestChain) && data.bestChain > 0
      ? Math.floor(data.bestChain) : 0;
    initSfx();
    // v3-M9: game over settles back onto the menu track.
    initMusic();
    setTrack(trackForScene('GameOver'));
    // Touch devices get the touch retry hint and tap-to-retry (M2).
    this.touch = isTouchDevice();
    this.starfield = new Starfield(this); // keep the neon-night consistency
    wireMuteToggle(this);
    wireFullscreen(this);

    // Fold this run into the save and persist it (maybe beating the high
    // score) before rendering anything. loadSave handles missing storage and
    // the v1 high-score key; saveGame only stamps the current version.
    const storage = persistentStorage();
    const loaded = loadSave(storage);
    const updated = recordRunResult(loaded, { score, shardsEarned, bestChain });
    saveGame(storage, updated);
    // Exposed for e2e/debug: the save as persisted after this run.
    this.saveData = updated;
    const displayScore = Number.isFinite(score) && score > 0 ? Math.floor(score) : 0;
    const result = {
      score: displayScore,
      highScore: updated.highScore,
      isNewHighScore: updated.highScore > loaded.highScore && displayScore > 0,
    };

    // M7: layered-stroke glow instead of a shadow blur (no box artifact).
    // All positions are re-applied against the base rect on every resize.
    this.title = neonText(this, 0, 0, 'GAME OVER', {
      fontSize: '38px',
      color: '#ffd9f4',
      glow: '#ff2bd6',
      outer: 8,
    });

    this.scoreText = this.add.text(0, 0, `FINAL SCORE ${result.score}`, {
      fontFamily: 'monospace',
      fontSize: '20px',
      color: '#ffffff',
    }).setOrigin(0.5);

    this.highText = this.add.text(0, 0, `HIGH SCORE ${result.highScore}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#9aa0b4',
    }).setOrigin(0.5);

    // v3-M7: the best hue chain ever (the save's stat AFTER this run's
    // fold-in — a record run shows its own chain).
    this.chainText = this.add.text(0, 0, `BEST CHAIN ×${updated.bestChain}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#9aa0b4',
    }).setOrigin(0.5);

    // M6 currency lines: what THIS run earned and the running total after
    // the fold-in above (gold, matching the pickup color).
    this.shardText = this.add.text(0, 0, `SHARDS EARNED +${shardsEarned}`, {
      fontFamily: 'monospace',
      fontSize: '18px',
      color: '#ffd23f',
    }).setOrigin(0.5);
    this.shardTotalText = this.add.text(0, 0, `TOTAL: ${updated.shards}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#9aa0b4',
    }).setOrigin(0.5);

    if (result.isNewHighScore) {
      // New record: a gold pulse flourish.
      // Same-hue stroke glow on a single object: the pulse tween scales
      // this text, so it can't use the multi-layer helper.
      this.flourish = this.add.text(0, 0, 'NEW HIGH SCORE!', {
        fontFamily: 'monospace',
        fontSize: '20px',
        fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(0.5);
      this.tweens.add({
        targets: this.flourish,
        scale: 1.12,
        duration: 350,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    this.prompt = this.add.text(0, 0,
      this.touch ? 'TAP TO RETRY' : 'PRESS SPACE TO RETRY', {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: '#22e6ff',
      }).setOrigin(0.5);
    this.tweens.add({
      targets: this.prompt,
      alpha: 0.25,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });

    // M8: spend the loot before flying again — H or a tap opens the Hangar
    // (the tap-anywhere retry below excludes it via its hit-test).
    this.hangarButton = this.add.text(0, 0,
      this.touch ? 'TAP HANGAR TO SHOP' : 'H  HANGAR — SPEND SHARDS', {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(0.5).setDepth(2).setInteractive({ useHandCursor: true });
    this.hangarHit = this.add.zone(0, 0, 240, 48).setDepth(2)
      .setInteractive({ useHandCursor: true });
    const openHangar = () => this.scene.start('Hangar');
    this.hangarButton.on('pointerdown', openHangar);
    this.hangarHit.on('pointerdown', openHangar);

    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());

    this.spaceKey = this.input.keyboard.addKey('SPACE');
    this.hangarKey = this.input.keyboard.addKey('H');
    // JustDown on the Key object avoids a second Phaser reference; the armed
    // timestamp keeps a held Space from skipping this screen.
    this.armedAt = this.time.now + ARM_DELAY_MS;

    // Touch (M2): tapping anywhere outside the buttons retries, the same
    // job SPACE does for keyboard players. The arm delay also absorbs a
    // finger that was still down when the run ended.
    if (this.touch) {
      this.onTapRetry = (pointer) => {
        if (this.time.now < this.armedAt) return;
        if (this.input.hitTestPointer(pointer).length > 0) return; // a button
        this.scene.start('Game', {});
      };
      this.input.on('pointerdown', this.onTapRetry);
      this.events.once('shutdown', () => {
        this.input.off('pointerdown', this.onTapRetry);
      });
    }
  }

  /** Place every element against the base rect (centred in the canvas). */
  layoutViewport() {
    const base = baseOf(this);
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 300);
    this.scoreText.setPosition(base.cx, base.y + 435);
    this.highText.setPosition(base.cx, base.y + 489);
    this.chainText.setPosition(base.cx, base.y + 513);
    this.shardText.setPosition(base.cx, base.y + 537);
    this.shardTotalText.setPosition(base.cx, base.y + 566);
    if (this.flourish) this.flourish.setPosition(base.cx, base.y + 612);
    this.prompt.setPosition(base.cx, base.y + 690);
    this.hangarButton.setPosition(base.cx, base.y + 740);
    this.hangarHit.setPosition(base.cx, base.y + 740);
  }

  update(time) {
    this.starfield.update(time);
    // Phaser 3.90 removed the Key.justDown property; the JustDown() function
    // is the supported one-shot press check (consumed on read).
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.hangarKey)) {
      // M8: H routes to the Hangar to spend the run's shards; Space/tap
      // still retries straight into a run.
      this.scene.start('Hangar');
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Retry goes STRAIGHT back into a run with the SAME ship (M7 decision:
      // a faster loop — ship select is the Title's job, and the run's ship
      // is the save's equipped ship, which ShipSelect persisted on start).
      // Explicit {} so a previous start payload never lingers.
      this.scene.start('Game', {});
    }
  }
}
