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
import {
  enemySectionPages, enemyPageAt, HOWTO_ENEMY_PAGE_LINES,
} from '../logic/callouts.js';
import { loadSave, saveGame } from '../logic/save.js';
import { setTutorialDoneInSave } from '../logic/settings.js';
import Starfield from '../entities/Starfield.js';
// v5-M15: guarded transitions/overlay opens + button hover/press feel.
import { changeScene, openOverlay, closeOverlay } from '../ui/sceneFlow.js';
import { wireButtonFeel } from '../ui/menuButton.js';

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
    // overlay receives pointers), and a tap on it is also BACK. v5-M15:
    // 0.97 instead of 0.9 — at 0.9 the Title's button labels underneath read
    // THROUGH the rules text on a phone and the two overlapped (the sweep
    // found it); Settings' dim is fully opaque for the same reason.
    this.dim = this.add.rectangle(0, 0, 10, 10, 0x05010f, 1)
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

    // v4-M7 ENEMIES section, v5-M2e rework: the one-liners for the STARTER
    // types (always) plus the types this save has MET (src/logic/callouts.js
    // owns the rule and the lines) — the met list rides the v3 save. The
    // lines WRAP to a column budget and PAGINATE (two compact columns of
    // four rows per page) so they never run past the screen edge nor into
    // the TUTORIAL button, however many enemy types M7 adds.
    this.enemyPages = enemySectionPages(loadSave(browserStorage()).metEnemies);
    this.enemyPageIndex = 0;
    this.enemiesHeading = this.add.text(0, 0, '— ENEMIES —', {
      fontFamily: 'monospace', fontSize: '13px', fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.enemiesTexts = [];
    this.enemiesPageText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '11px', fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(DEPTH + 2).setInteractive({ useHandCursor: true });
    this.enemiesPageText.on('pointerdown', () => this.cycleEnemyPage(1));
    // Wide invisible hit zone either side of the pager: tapping where the
    // ‹ › glyphs sit (or near them) flips pages on touch.
    this.enemiesPrevHit = this.add.zone(0, 0, 120, 40)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.enemiesPrevHit.on('pointerdown', () => this.cycleEnemyPage(-1));
    this.enemiesNextHit = this.add.zone(0, 0, 120, 40)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.enemiesNextHit.on('pointerdown', () => this.cycleEnemyPage(1));
    // v5-M15: hover/press on the pager + tutorial/codex buttons (the pager
    // and tutorial blips are their click sounds; CODEX opens with a click).
    wireButtonFeel(this, [this.enemiesPageText, this.enemiesPrevHit,
      this.enemiesNextHit], { click: false });
    wireButtonFeel(this, [this.tutorialButton, this.tutorialHit],
      { click: false });
    wireButtonFeel(this, [this.codexButton, this.codexHit]);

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

    // v5-M14: the CODEX button rides beside TUTORIAL — the codex launches
    // OVER this overlay, so BACK from the codex returns HERE (the overlay
    // stays active underneath).
    // The key pressed to CLOSE the codex (H is its documented BACK key)
    // stays _justDown on this overlay's Key objects until it is READ — the
    // frame after the codex shuts, consume it (Title's clearTitleKeys
    // pattern) so the player is not bounced out of the overlay too. It must
    // NOT be consumed while the codex is OPEN: this scene updates BEFORE
    // the codex in the list, and eating the key first would keep the codex
    // from ever seeing its own BACK press.
    const codexScene = this.scene.get('Codex');
    if (codexScene) {
      this.onCodexShutdown = () => { this.consumeKeysOnce = true; };
      codexScene.events.on('shutdown', this.onCodexShutdown);
      this.events.once('shutdown', () => {
        codexScene.events.off('shutdown', this.onCodexShutdown);
      });
    }
    this.consumeKeysOnce = false;
    this.codexButton = this.add.text(0, 0, 'CODEX', {
      fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(DEPTH + 2).setInteractive({ useHandCursor: true });
    this.codexHit = this.add.zone(0, 0, 130, 44)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.codexButton.on('pointerdown', () => this.openCodex());
    this.codexHit.on('pointerdown', () => this.openCodex());

    this.backLabel = this.add.text(0, 0,
      this.touch ? 'TAP ANYWHERE TO GO BACK' : 'PRESS ESC OR H TO GO BACK', {
        fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.backHit = this.add.zone(0, 0, 260, 48)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.backHit.on('pointerdown', () => this.goBack());

    this.keys = this.input.keyboard.addKeys({
      esc: 'ESC', h: 'H', t: 'T', c: 'C',
      left: 'LEFT', right: 'RIGHT', comma: 'COMMA', period: 'PERIOD',
    });

    // Paint the first ENEMIES page (it lays itself out against the base).
    this.refreshEnemyPage();

    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());
  }

  /**
   * v5-M2e: flip the ENEMIES page (wrap-around) and repaint. Comma/period
   * and the arrow keys share the job with the ‹ › pager taps.
   * @param {number} delta -1 or +1
   */
  cycleEnemyPage(delta) {
    if (this.enemyPages.length < 2) return;
    const n = this.enemyPages.length;
    this.enemyPageIndex = (((this.enemyPageIndex + delta) % n) + n) % n;
    playSfx('waveStart');
    this.refreshEnemyPage();
  }

  /** Rebuild the enemy line objects for the current page. */
  refreshEnemyPage() {
    for (const text of this.enemiesTexts) {
      if (!text.destroyed) text.destroy();
    }
    const lines = enemyPageAt(this.enemyPages, this.enemyPageIndex);
    this.enemiesTexts = lines.map((line) => this.add.text(0, 0, line, {
      fontFamily: 'monospace', fontSize: '11px', color: '#c9cede',
    }).setOrigin(0.5).setDepth(DEPTH + 2));
    const n = this.enemyPages.length;
    this.enemiesPageText.setText(n > 1
      ? `‹  ${this.enemyPageIndex + 1} / ${n}  ›` : '');
    this.layoutViewport();
  }

  /**
   * v5-M14: launch the CODEX over this overlay (C key or the button). The
   * overlay stays active underneath — the codex's BACK returns here.
   */
  openCodex() {
    playSfx('waveStart');
    openOverlay(this, 'Codex', { from: 'HowTo' });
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
    changeScene(this, 'Game');
  }

  /**
   * Leave: stop the overlay and reveal the Title underneath; standalone
   * (?scene=HowTo) boots the Title instead so BACK is never a dead end.
   */
  goBack() {
    playSfx('waveStart');
    if (this.scene.isActive('Title')) {
      // v5-M15: a quick dim reveals the Title instead of a hard cut.
      closeOverlay(this);
    } else {
      changeScene(this, 'Title');
    }
  }

  /** Stack every line against the base rect; re-run on every resize. */
  layoutViewport() {
    const base = baseOf(this);
    this.dim.setPosition(0, 0).setSize(this.scale.width, this.scale.height);
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 90);
    // v5-M2e: the pitches below shrank (22 → 20) and the ENEMIES section
    // paginates into two compact columns, so the section — however many
    // enemy types it grows — always ends ABOVE the TUTORIAL button's hit
    // zone (top at +716) at every screen size.
    let y = base.y + 152;
    this.rulesHeading.setPosition(base.cx, y);
    y += 24;
    for (const text of this.rulesTexts) {
      text.setPosition(base.cx, y);
      y += 20;
    }
    // v5-M9: the spacers below shrank a few px so the rules block's
    // new-abilities line still leaves the ENEMIES section above the
    // TUTORIAL button (the e2e "pages cleanly" specs measure exactly this).
    y += 2;
    this.controlsHeading.setPosition(base.cx, y);
    y += 24;
    for (const text of this.controlsTexts) {
      text.setPosition(base.cx, y);
      y += 20;
    }
    // ENEMIES: two columns (±130 px, lines wrapped to ≤32 chars so a
    // column stays ~211 px wide — clear of the 540 px edges), four rows a
    // page, then the ‹ n/m › pager. e2e seam: the section's lowest pixel
    // must stay under +716 (see tests/e2e/v5-howto.json).
    y += 4;
    this.enemiesHeading.setPosition(base.cx, y);
    y += 20;
    const half = Math.ceil(this.enemiesTexts.length / 2);
    this.enemiesTexts.forEach((text, i) => {
      const col = i < half ? -1 : 1;
      const row = i < half ? i : i - half;
      text.setPosition(base.cx + col * 130, y + row * 17);
    });
    const rows = Math.ceil(this.enemiesTexts.length / 2);
    y += Math.max(rows, 1) * 17 + 2;
    this.enemiesPageText.setPosition(base.cx, y + 8);
    this.enemiesPrevHit.setPosition(base.cx - 70, y + 8);
    this.enemiesNextHit.setPosition(base.cx + 70, y + 8);
    this.backLabel.setPosition(base.cx, base.y + 780);
    this.backHit.setPosition(base.cx, base.y + 780);
    // The TUTORIAL button rides just above BACK (v4-M3: it moved down 14px
    // because the rules block gained the ability line).
    this.tutorialButton.setPosition(base.cx, base.y + 740);
    this.tutorialHit.setPosition(base.cx, base.y + 740);
    // v5-M14: the CODEX button flanks the TUTORIAL hit zone (which spans
    // ±140 px) without overlapping it.
    this.codexButton.setPosition(base.cx + 200, base.y + 740);
    this.codexHit.setPosition(base.cx + 200, base.y + 740);
  }

  update() {
    this.starfield.update(this.time.now);
    // v5-M14: the codex owns the screen while it is open (and eats the
    // leftover BACK press for one frame after it closes — see create).
    if (this.scene.isActive('Codex')) return;
    if (this.consumeKeysOnce) {
      const JD = Phaser.Input.Keyboard.JustDown;
      const k = this.keys;
      JD(k.esc); JD(k.h); JD(k.t); JD(k.c);
      JD(k.left); JD(k.right); JD(k.comma); JD(k.period);
      this.consumeKeysOnce = false;
    }
    const k = this.keys;
    if (Phaser.Input.Keyboard.JustDown(k.t)) {
      this.replayTutorial();
      return;
    }
    // v5-M14: C opens the codex over this overlay.
    if (Phaser.Input.Keyboard.JustDown(k.c)) {
      this.openCodex();
      return;
    }
    // v5-M2e: the ENEMIES pager — arrows and comma/period flip pages.
    if (Phaser.Input.Keyboard.JustDown(k.left)
      || Phaser.Input.Keyboard.JustDown(k.comma)) {
      this.cycleEnemyPage(-1);
    }
    if (Phaser.Input.Keyboard.JustDown(k.right)
      || Phaser.Input.Keyboard.JustDown(k.period)) {
      this.cycleEnemyPage(1);
    }
    if (Phaser.Input.Keyboard.JustDown(k.esc)
      || Phaser.Input.Keyboard.JustDown(k.h)) {
      this.goBack();
    }
  }
}