// How-to-play screen (v2 M10). A one-screen overlay showing the game's rules
// (hue matching first — it IS the game) and the controls for the CURRENT
// device: the keyboard table (src/logic/howto.js KEYBOARD_CONTROLS) on
// non-touch devices, the touch hints (TOUCH_CONTROLS) when isTouchDevice()
// (or ?touch=1) says touch. Content is pure data; this scene only renders.
//
// Reached from the Title with the '?' key (Shift+/ — it collides with nothing:
// Title uses Space/H/S, Game uses arrows/Space/X/Shift/P/M/F, the Hangar
// digits/tabs/Enter/H/Esc, ship select arrows/AD/Space/Enter/Esc/P) or by
// tapping the HOW TO PLAY button. BACK: Esc, H, or tapping anywhere.
// Standalone (?scene=HowTo) BACK falls through to the Title.
//
// v3-M11: the TUTORIAL button resets the save's tutorialDone flag and
// launches wave 1 with the first-run hints ("replay the tutorial") — no
// other save data is touched.
//
// e2e seams: this.rulesTexts, this.controlsTexts, this.enemiesTexts (v4-M7
// ENEMIES section), backHit, tutorialButton, tutorialHit.
/* global Phaser */
import { initSfx, playSfx } from '../audio/Sfx.js';
import { initMusic, setTrack } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
import { neonText } from '../ui/neonText.js';
import { howToLines } from '../logic/howto.js';
import { enemySectionLines } from '../logic/callouts.js';
import { loadSave, saveGame } from '../logic/save.js';
import { setTutorialDoneInSave } from '../logic/settings.js';
import Starfield from '../entities/Starfield.js';

const DEPTH = 40; // overlay scenes paint above every other scene

const RULE_STYLE = {
  fontFamily: 'monospace', fontSize: '15px', color: '#c9cede',
};
const CONTROL_STYLE = {
  fontFamily: 'monospace', fontSize: '15px', color: '#eafeff',
};

/** window.localStorage when usable, else null (headless, private mode). */
function browserStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Touching localStorage can throw in some privacy modes.
  }
  return null;
}

export default class HowTo extends Phaser.Scene {
  constructor() { super('HowTo'); }

  create() {
    initSfx();
    // v3-M9: menu track under the how-to-play screen.
    initMusic();
    setTrack(trackForScene('HowTo'));
    this.touch = isTouchDevice();
    this.starfield = new Starfield(this);

    // Interactive dim: whole-canvas + swallows every tap (nothing under the
    // overlay receives pointers), and a tap on it is also BACK.
    this.dim = this.add.rectangle(0, 0, 10, 10, 0x05010f, 0.9)
      .setOrigin(0).setDepth(DEPTH).setInteractive();
    this.dim.on('pointerdown', () => this.goBack());

    this.title = neonText(this, 0, 0, 'HOW TO PLAY', {
      fontSize: '30px', color: '#eafeff', glow: '#ff2bd6', edge: '#22e6ff',
      outer: 8, depth: DEPTH + 2,
    });

    const { rules, controls } = howToLines(this.touch);

    this.rulesHeading = this.add.text(0, 0, '— THE RULES —', {
      fontFamily: 'monospace', fontSize: '13px', fontStyle: 'bold',
      color: '#ff2bd6',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.rulesTexts = rules.map((line) => this.add.text(0, 0, line, RULE_STYLE)
      .setOrigin(0.5).setDepth(DEPTH + 2));

    this.controlsHeading = this.add.text(0, 0,
      this.touch ? '— TOUCH CONTROLS —' : '— KEYBOARD CONTROLS —', {
        fontFamily: 'monospace', fontSize: '13px', fontStyle: 'bold',
        color: '#22e6ff',
      }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.controlsTexts = controls.map((line) => this.add.text(0, 0, line, CONTROL_STYLE)
      .setOrigin(0.5).setDepth(DEPTH + 2));

    // v4-M7 ENEMIES section: the one-liners for the STARTER types (always)
    // plus the types this save has MET (src/logic/callouts.js owns the rule
    // and the lines) — the met list rides the v3 save.
    const enemies = enemySectionLines(loadSave(browserStorage()).metEnemies);
    this.enemiesHeading = this.add.text(0, 0, '— ENEMIES —', {
      fontFamily: 'monospace', fontSize: '13px', fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.enemiesTexts = enemies.map((line) => this.add.text(0, 0, line, {
      fontFamily: 'monospace', fontSize: '11px', color: '#c9cede',
    }).setOrigin(0.5).setDepth(DEPTH + 2));

    // v3-M11: replay the first-run tutorial — reset the flag in the save
    // (only that flag) and fly wave 1 with the hints again. The Title (if
    // it launched this overlay) stops first so the fresh Game isn't left
    // underneath; standalone, the Title simply never existed.
    this.tutorialButton = this.add.text(0, 0,
      this.touch ? 'TAP FOR TUTORIAL' : 'T  TUTORIAL — REPLAY', {
        fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(0.5).setDepth(DEPTH + 2).setInteractive({ useHandCursor: true });
    this.tutorialHit = this.add.zone(0, 0, 280, 48)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.tutorialButton.on('pointerdown', () => this.replayTutorial());
    this.tutorialHit.on('pointerdown', () => this.replayTutorial());

    this.backLabel = this.add.text(0, 0,
      this.touch ? 'TAP ANYWHERE TO GO BACK' : 'PRESS ESC OR H TO GO BACK', {
        fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.backHit = this.add.zone(0, 0, 260, 48)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.backHit.on('pointerdown', () => this.goBack());

    this.keys = this.input.keyboard.addKeys({ esc: 'ESC', h: 'H', t: 'T' });

    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());
  }

  /**
   * v3-M11: reset tutorialDone (and ONLY that flag) and launch wave 1 with
   * the first-run hints. The run's own save data — shards, ships, stats,
   * missions, settings — rides along untouched.
   */
  replayTutorial() {
    playSfx('waveStart');
    const storage = browserStorage();
    const updated = setTutorialDoneInSave(loadSave(storage), false);
    saveGame(storage, updated);
    if (this.scene.isActive('Title')) this.scene.stop('Title');
    this.scene.start('Game');
  }

  /**
   * Leave: stop the overlay and reveal the Title underneath; standalone
   * (?scene=HowTo) boots the Title instead so BACK is never a dead end.
   */
  goBack() {
    playSfx('waveStart');
    if (this.scene.isActive('Title')) {
      this.scene.stop();
    } else {
      this.scene.start('Title');
    }
  }

  /** Stack every line against the base rect; re-run on every resize. */
  layoutViewport() {
    const base = baseOf(this);
    this.dim.setPosition(0, 0).setSize(this.scale.width, this.scale.height);
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 90);
    // v4-M7: the pitches below shrank (26 → 22) to make room for the
    // ENEMIES section; the enemy lines ride in TWO compact 11px columns.
    let y = base.y + 152;
    this.rulesHeading.setPosition(base.cx, y);
    y += 26;
    for (const text of this.rulesTexts) {
      text.setPosition(base.cx, y);
      y += 22;
    }
    y += 8;
    this.controlsHeading.setPosition(base.cx, y);
    y += 26;
    for (const text of this.controlsTexts) {
      text.setPosition(base.cx, y);
      y += 22;
    }
    // ENEMIES: fill the left column top-down, then the right (two columns
    // keep the ≤10 lines to five rows between CONTROLS and TUTORIAL).
    y += 12;
    this.enemiesHeading.setPosition(base.cx, y);
    y += 22;
    const half = Math.ceil(this.enemiesTexts.length / 2);
    this.enemiesTexts.forEach((text, i) => {
      const col = i < half ? -1 : 1;
      const row = i < half ? i : i - half;
      text.setPosition(base.cx + col * 140, y + row * 16);
    });
    this.backLabel.setPosition(base.cx, base.y + 780);
    this.backHit.setPosition(base.cx, base.y + 780);
    // The TUTORIAL button rides just above BACK (v4-M3: it moved down 14px
    // because the rules block gained the ability line).
    this.tutorialButton.setPosition(base.cx, base.y + 740);
    this.tutorialHit.setPosition(base.cx, base.y + 740);
  }

  update() {
    this.starfield.update(this.time.now);
    const k = this.keys;
    if (Phaser.Input.Keyboard.JustDown(k.t)) {
      this.replayTutorial();
      return;
    }
    if (Phaser.Input.Keyboard.JustDown(k.esc)
      || Phaser.Input.Keyboard.JustDown(k.h)) {
      this.goBack();
    }
  }
}