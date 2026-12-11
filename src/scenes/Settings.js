// Settings screen (v2 M10, v3-M9 music row, v3-M11 accessibility rows). An
// OVERLAY scene: the Title launches it over the attract backdrop, the Game's
// pause menu launches it over the frozen run (the dim below stays
// interactive so no tap leaks through). BACK (Esc/H or the button) stops
// this scene and reveals whatever launched it; booted standalone
// (?scene=Settings) BACK falls through to the Title so there are no dead
// ends.
//
// Five rows (six where the browser has navigator.vibrate — v4-M9), all
// keyboard- and touch-operable, every target ≥44px:
// - SFX VOLUME 0..100%: ←/→ steps by 10%, or TAP the slider track to set
//   it; a test chime plays on every change so the level is audible. Persists
//   to save.settings.volume and applies IMMEDIATELY — Sfx.setVolume re-scales
//   the jsfxr-generated buffers (see src/audio/Sfx.js).
// - MUSIC VOLUME 0..100% (v3-M9): same controls; persists to
//   save.settings.musicVolume and applies IMMEDIATELY to the Web Audio music
//   bus (see src/audio/Music.js).
// - SHAKE STRENGTH 0..100% (v3-M11, replaces the old SCREEN SHAKE on/off
//   toggle — the v2→v3 migration folds true→80 / false→0): ←/→ steps by
//   10%, tap the track to set. Persists to save.settings.shakeStrength; the
//   Game scales EVERY camera shake by it when a run is created (change
//   applies to the NEXT run — noted on screen).
// - COLORBLIND MARKS ON/OFF (v3-M11): sigils (▲ magenta / ● cyan) on enemy
//   bodies, enemy bullets, the player hull and the HUD swatch — hue is
//   never colour-only. save.settings.colorblind, next run.
// - REDUCED FLASHING ON/OFF (v3-M11): no camera flashes and shakes clamped
//   to ≤30%. save.settings.reducedFlash, next run.
// - VIBRATION ON/OFF (v4-M9, v5-M2h): navigator.vibrate pulses on ability
//   use/ready, life lost and boss kill. save.settings.vibration — applies
//   IMMEDIATELY (the running run's flag is updated on every toggle), noted
//   on screen. The row is only RENDERED on TOUCH devices that have
//   navigator.vibrate (desktop Chrome has the function but nothing can
//   vibrate — a dead control there): five rows everywhere else.
//
// e2e seams: this.save, this.cursor, this.volumePercentText,
// this.musicPercentText, this.shakeText, this.colorblindText,
// this.reducedFlashText, this.vibrationText, this.rows (with .hit zones),
// volumeHit, musicHit, shakeHit, colorblindHit, reducedFlashHit,
// vibrationHit, backHit.
/* global Phaser */
import { initSfx, playSfx } from '../audio/Sfx.js';
import { setVolume } from '../audio/Sfx.js';
import { initMusic, setTrack, setMusicVolume, muffleMusic } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
import { neonText } from '../ui/neonText.js';
import { loadSave, saveGame } from '../logic/save.js';
import {
  volumeFor, volumePercent, adjustVolume, volumeFromFraction,
  setVolumeInSave, VOLUME_STEP,
  musicVolumeFor, setMusicVolumeInSave,
  shakeStrengthFor, shakeFromFraction, adjustShakeStrength, SHAKE_STEP,
  setShakeStrengthInSave, setColorblindInSave, setReducedFlashInSave,
  setVibrationInSave,
} from '../logic/settings.js';
import { shouldShowVibrationRow } from '../logic/haptics.js';
import Starfield from '../entities/Starfield.js';
// v5-M15: guarded transitions + button hover/press feel.
import { changeScene, closeOverlay } from '../ui/sceneFlow.js';
import { wireButtonFeel } from '../ui/menuButton.js';

const DEPTH = 40; // overlay scenes paint above every other scene
const TRACK_WIDTH = 320;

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

export default class Settings extends Phaser.Scene {
  constructor() { super('Settings'); }

  create() {
    initSfx();
    // v3-M9: the music engine follows the same gesture-gated pattern; the
    // menu track plays under every non-Game screen (contract: Settings→menu).
    initMusic();
    setTrack(trackForScene('Settings'));
    // v5-M6 Task 3: the music sits under a low-pass while Settings is up
    // (paused runs muffle too — the muffle is a source set, so overlapping
    // holders each release their own on shutdown).
    muffleMusic('settings', true);
    this.events.once('shutdown', () => muffleMusic('settings', false));
    this.touch = isTouchDevice();
    // v4-M9 / v5-M2h: the VIBRATION row exists only on TOUCH devices with
    // the Vibration API (shouldShowVibrationRow, pure): desktop Chrome
    // exposes navigator.vibrate but nothing can ever vibrate, so the row
    // would be a dead control there. Everywhere else this screen keeps its
    // five rows and the save's settings.vibration stays an inert
    // (feature-gated) flag.
    this.vibrateSupported = shouldShowVibrationRow({
      vibrate: typeof navigator !== 'undefined' && 'vibrate' in navigator,
      touch: this.touch,
    });
    this.rowCount = this.vibrateSupported ? 6 : 5;
    this.storage = browserStorage();
    this.save = loadSave(this.storage);
    // Apply the saved levels to the audio right away (before any sound this
    // screen plays), so even a reload keeps the promise.
    setVolume(volumeFor(this.save));
    setMusicVolume(musicVolumeFor(this.save));

    this.starfield = new Starfield(this);

    // Interactive dim: covers the whole canvas AND swallows every tap, so
    // nothing under the overlay (Title buttons, the Game's pause menu) can
    // receive a pointer this screen should own. The dim is OPAQUE (QA fix):
    // its job is input capture, not showing the screen below — at 0.85 the
    // Title's bright logo and menu rows bled through and collided with these
    // labels, and even 0.96 left the glow readable against the dark bg.
    this.dim = this.add.rectangle(0, 0, 10, 10, 0x05010f, 1)
      .setOrigin(0).setDepth(DEPTH).setInteractive();

    this.title = neonText(this, 0, 0, 'SETTINGS', {
      fontSize: '32px', color: '#eafeff', glow: '#ff2bd6', edge: '#22e6ff',
      outer: 8, depth: DEPTH + 2,
    });

    // Row 1: SFX VOLUME — label, slider track + fill, percent readout.
    this.volLabel = this.add.text(0, 0, 'SFX VOLUME', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.volTrack = this.add.rectangle(0, 0, TRACK_WIDTH, 12, 0x2a2a3e)
      .setDepth(DEPTH + 2);
    this.volFill = this.add.rectangle(0, 0, 0, 12, 0x22e6ff)
      .setOrigin(0, 0.5).setDepth(DEPTH + 3);
    this.volumePercentText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    // Tap target: exactly the track (a center tap therefore sets 50%).
    this.volumeHit = this.add.zone(0, 0, TRACK_WIDTH, 52)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.volumeHit.on('pointerdown', (pointer) => {
      this.cursor = 0;
      this.setVolumeFromPointer(pointer);
    });

    // Row 2: MUSIC VOLUME (v3-M9) — same slider pattern, persisted to
    // save.settings.musicVolume and applied to the music bus live.
    this.musicLabel = this.add.text(0, 0, 'MUSIC VOLUME', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.musicTrack = this.add.rectangle(0, 0, TRACK_WIDTH, 12, 0x2a2a3e)
      .setDepth(DEPTH + 2);
    this.musicFill = this.add.rectangle(0, 0, 0, 12, 0xff2bd6)
      .setOrigin(0, 0.5).setDepth(DEPTH + 3);
    this.musicPercentText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#ff2bd6',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    // Tap target: exactly the track (a center tap therefore sets 50%).
    this.musicHit = this.add.zone(0, 0, TRACK_WIDTH, 52)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.musicHit.on('pointerdown', (pointer) => {
      this.cursor = 1;
      this.setMusicFromPointer(pointer);
    });

    // Row 3: SHAKE STRENGTH (v3-M11) — slider 0..100%, replaces the old
    // SCREEN SHAKE on/off toggle (the save migration folds true→80/false→0).
    this.shakeLabel = this.add.text(0, 0, 'SHAKE STRENGTH', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.shakeTrack = this.add.rectangle(0, 0, TRACK_WIDTH, 12, 0x2a2a3e)
      .setDepth(DEPTH + 2);
    this.shakeFill = this.add.rectangle(0, 0, 0, 12, 0x9d7bff)
      .setOrigin(0, 0.5).setDepth(DEPTH + 3);
    this.shakeText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#9d7bff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.shakeHit = this.add.zone(0, 0, TRACK_WIDTH, 52)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.shakeHit.on('pointerdown', (pointer) => {
      this.cursor = 2;
      this.setShakeFromPointer(pointer);
    });

    // Rows 4+5 (v3-M11): the two accessibility toggles — label + ON/OFF
    // value; ←/→/Space/tap flips. Both default OFF.
    this.colorblindLabel = this.add.text(0, 0, 'COLORBLIND MARKS', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.colorblindText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.colorblindHit = this.add.zone(0, 0, TRACK_WIDTH, 52)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.colorblindHit.on('pointerdown', () => {
      this.cursor = 3;
      this.toggleColorblind();
    });

    this.flashLabel = this.add.text(0, 0, 'REDUCED FLASHING', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.reducedFlashText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.reducedFlashHit = this.add.zone(0, 0, TRACK_WIDTH, 52)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.reducedFlashHit.on('pointerdown', () => {
      this.cursor = 4;
      this.toggleReducedFlash();
    });

    // Row 6 (v4-M9): VIBRATION — only when the browser supports it (see
    // create's vibrateSupported). Same label + ON/OFF pattern as rows 4+5.
    if (this.vibrateSupported) {
      this.vibrationLabel = this.add.text(0, 0, 'VIBRATION', {
        fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
        color: '#ffffff',
      }).setOrigin(0.5).setDepth(DEPTH + 2);
      this.vibrationText = this.add.text(0, 0, '', {
        fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
        color: '#22e6ff',
      }).setOrigin(0.5).setDepth(DEPTH + 2);
      // v5-M2h: the row applies MID-RUN (the running Game's flag is updated
      // on every toggle), so the screen says so — the other rows still ride
      // the NEXT run.
      this.vibrationSub = this.add.text(0, 0, 'APPLIES RIGHT AWAY', {
        fontFamily: 'monospace', fontSize: '10px', color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(DEPTH + 2);
      this.vibrationHit = this.add.zone(0, 0, TRACK_WIDTH, 52)
        .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
      this.vibrationHit.on('pointerdown', () => {
        this.cursor = 5;
        this.toggleVibration();
      });
    }

    this.note = this.add.text(0, 0, 'SHAKE + MARKS + FLASHING APPLY TO THE NEXT RUN', {
      fontFamily: 'monospace', fontSize: '11px', color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(DEPTH + 2);

    // Cursor highlight behind the active row (tall enough to wrap the row's
    // label AND its control: ~112px for the slider rows, ~76px for toggles).
    this.cursorRing = this.add.rectangle(0, 0, TRACK_WIDTH + 56, 112)
      .setFillStyle(0x22e6ff, 0.08)
      .setStrokeStyle(2, 0x22e6ff, 0.9)
      .setDepth(DEPTH + 1);

    // BACK.
    this.backLabel = this.add.text(0, 0,
      this.touch ? 'TAP BACK' : 'BACK  —  ESC', {
        fontFamily: 'monospace', fontSize: '14px', color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(DEPTH + 2).setInteractive({ useHandCursor: true });
    this.backHit = this.add.zone(0, 0, 220, 48)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.backLabel.on('pointerdown', () => this.goBack());
    this.backHit.on('pointerdown', () => this.goBack());
    // v5-M15: hover/press on BACK (the handler's waveStart is its click).
    wireButtonFeel(this, [this.backLabel, this.backHit], { click: false });

    this.prompt = this.add.text(0, 0, this.touch
      ? 'TAP A SLIDER  ·  TAP A ROW TO TOGGLE'
      : '\u2191\u2193 ROW   \u2190\u2192 ADJUST / TOGGLE   SPACE ACT', {
      fontFamily: 'monospace', fontSize: '12px', color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(DEPTH + 2);

    this.keys = this.input.keyboard.addKeys({
      up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT',
      space: 'SPACE', enter: 'ENTER', esc: 'ESC', h: 'H',
    });
    this.cursor = 0;

    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());
    this.refresh();
  }

  // --- actions ---------------------------------------------------------------

  /** Tap on the sfx slider: the tap's x across the track sets the volume. */
  setVolumeFromPointer(pointer) {
    const fraction = (pointer.x - (this.volTrack.x - TRACK_WIDTH / 2))
      / TRACK_WIDTH;
    this.applyVolume(volumeFromFraction(fraction));
  }

  /** Tap on the music slider (v3-M9): same mapping, music bus. */
  setMusicFromPointer(pointer) {
    const fraction = (pointer.x - (this.musicTrack.x - TRACK_WIDTH / 2))
      / TRACK_WIDTH;
    this.applyMusicVolume(volumeFromFraction(fraction));
  }

  /** Tap on the shake slider (v3-M11): the fraction becomes whole percents. */
  setShakeFromPointer(pointer) {
    const fraction = (pointer.x - (this.shakeTrack.x - TRACK_WIDTH / 2))
      / TRACK_WIDTH;
    this.applyShakeStrength(shakeFromFraction(fraction));
  }

  /**
   * Persist + apply a new volume and re-render. Audible feedback: a test
   * chime plays at the new level (Sfx re-renders the bank inside setVolume).
   */
  applyVolume(volume) {
    this.save = setVolumeInSave(this.save, volume);
    saveGame(this.storage, this.save);
    setVolume(this.save.settings.volume);
    playSfx('shardPickup');
    this.refresh();
  }

  /**
   * Persist + apply a new MUSIC volume (v3-M9) and re-render. The bus level
   * changes live, so a tap on the slider is its own audible feedback.
   */
  applyMusicVolume(volume) {
    this.save = setMusicVolumeInSave(this.save, volume);
    saveGame(this.storage, this.save);
    setMusicVolume(this.save.settings.musicVolume);
    playSfx('shardPickup');
    this.refresh();
  }

  /**
   * Persist + apply a new SHAKE STRENGTH (v3-M11) and re-render (the next
   * run scales every camera shake by it).
   */
  applyShakeStrength(strength) {
    this.save = setShakeStrengthInSave(this.save, strength);
    saveGame(this.storage, this.save);
    playSfx('waveStart');
    this.refresh();
  }

  /** Flip the COLORBLIND MARKS flag (v3-M11): persist, re-render. */
  toggleColorblind() {
    this.save = setColorblindInSave(this.save, !this.save.settings.colorblind);
    saveGame(this.storage, this.save);
    playSfx('waveStart');
    this.refresh();
  }

  /** Flip the REDUCED FLASHING flag (v3-M11): persist, re-render. */
  toggleReducedFlash() {
    this.save = setReducedFlashInSave(this.save,
      !this.save.settings.reducedFlash);
    saveGame(this.storage, this.save);
    playSfx('waveStart');
    this.refresh();
  }

  /** Flip the VIBRATION flag (v4-M9): persist, re-render, and — v5-M2h —
   *  apply it to the RUNNING run right away (no more waiting for the next
   *  run; the pause menu's Settings is exactly where players toggle it). */
  toggleVibration() {
    this.save = setVibrationInSave(this.save,
      !this.save.settings.vibration);
    saveGame(this.storage, this.save);
    const on = this.save.settings.vibration === true;
    const game = this.scene.get('Game');
    if (game && game.sys && game.sys.isActive()
      && Object.prototype.hasOwnProperty.call(game, 'hapticsEnabled')) {
      game.hapticsEnabled = on; // e2e seam the run's gate reads per buzz
    }
    playSfx('waveStart');
    this.refresh();
  }

  /** Space on the volume row: a bare test chime (no save change). */
  playTestSound() {
    playSfx('shardPickup');
  }

  /**
   * Leave: stop this overlay and reveal the scene that launched it. Booted
   * standalone (?scene=Settings) there is nobody underneath — fall through
   * to the Title so BACK is never a dead end.
   */
  goBack() {
    playSfx('waveStart');
    if (this.scene.isActive('Title') || this.scene.isActive('Game')) {
      // v5-M15: a quick dim reveals the scene underneath instead of a cut.
      closeOverlay(this);
    } else {
      changeScene(this, 'Title');
    }
  }

  // --- render ------------------------------------------------------------------

  /** Repaint all five rows + the cursor ring from the save. */
  refresh() {
    const volume = this.save.settings.volume;
    this.volumePercentText.setText(`${volumePercent(volume)}%`);
    this.volFill.width = Math.round(TRACK_WIDTH * volume);
    const musicVolume = this.save.settings.musicVolume;
    this.musicPercentText.setText(`${volumePercent(musicVolume)}%`);
    this.musicFill.width = Math.round(TRACK_WIDTH * musicVolume);
    // v3-M11: the shake slider reads whole percents (0..100).
    const strength = shakeStrengthFor(this.save);
    this.shakeText.setText(`${strength}%`);
    this.shakeFill.width = Math.round(TRACK_WIDTH * strength / 100);
    // The two toggles read ON/OFF like the old screen-shake row did.
    const cb = Boolean(this.save.settings.colorblind);
    this.colorblindText.setText(cb ? 'ON' : 'OFF');
    this.colorblindText.setColor(cb ? '#22e6ff' : '#9aa0b4');
    const rf = Boolean(this.save.settings.reducedFlash);
    this.reducedFlashText.setText(rf ? 'ON' : 'OFF');
    this.reducedFlashText.setColor(rf ? '#22e6ff' : '#9aa0b4');
    // v4-M9: the vibration toggle (row exists only where supported).
    if (this.vibrationLabel) {
      const vib = Boolean(this.save.settings.vibration);
      this.vibrationText.setText(vib ? 'ON' : 'OFF');
      this.vibrationText.setColor(vib ? '#22e6ff' : '#9aa0b4');
      this.vibrationLabel.setColor(this.cursor === 5 ? '#22e6ff' : '#ffffff');
    }
    // The active row's label lights up.
    this.volLabel.setColor(this.cursor === 0 ? '#22e6ff' : '#ffffff');
    this.musicLabel.setColor(this.cursor === 1 ? '#22e6ff' : '#ffffff');
    this.shakeLabel.setColor(this.cursor === 2 ? '#22e6ff' : '#ffffff');
    this.colorblindLabel.setColor(this.cursor === 3 ? '#22e6ff' : '#ffffff');
    this.flashLabel.setColor(this.cursor === 4 ? '#22e6ff' : '#ffffff');
    this.placeCursorRing();
  }

  /** Ride the cursor ring onto the active row. */
  placeCursorRing() {
    // Slider rows (SFX / MUSIC / SHAKE): centre between the label and the
    // percent readout so the ring wraps BOTH without slicing through the
    // text (M11 QA). The toggle rows are label + value only, so they hug.
    const sliderRow = this.cursor <= 2;
    const labels = [this.volLabel, this.musicLabel, this.shakeLabel,
      this.colorblindLabel, this.flashLabel];
    if (this.vibrationLabel) labels.push(this.vibrationLabel);
    const label = labels[this.cursor] ?? this.volLabel;
    // The ring must end ABOVE the next row's label (rows are 100 px apart;
    // a 112 px ring centred at +41 reached +97 and clipped the next label's
    // top — Final QA screenshot). 100 px tall centred at +36 spans -14..+86.
    const y = sliderRow ? label.y + 36 : label.y + 20;
    this.cursorRing.setPosition(label.x, y);
    this.cursorRing.setSize(TRACK_WIDTH + 56, sliderRow ? 100 : 76);
  }

  /** Place everything against the base rect; re-run on every resize. */
  layoutViewport() {
    const base = baseOf(this);
    this.dim.setPosition(0, 0).setSize(this.scale.width, this.scale.height);
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 224);
    // Row 1: SFX VOLUME.
    this.volLabel.setPosition(base.cx, base.y + 272);
    this.volTrack.setPosition(base.cx, base.y + 306);
    this.volFill.setPosition(base.cx - TRACK_WIDTH / 2, base.y + 306);
    this.volumePercentText.setPosition(base.cx, base.y + 336);
    this.volumeHit.setPosition(base.cx, base.y + 306);
    // Row 2: MUSIC VOLUME (v3-M9).
    this.musicLabel.setPosition(base.cx, base.y + 372);
    this.musicTrack.setPosition(base.cx, base.y + 406);
    this.musicFill.setPosition(base.cx - TRACK_WIDTH / 2, base.y + 406);
    this.musicPercentText.setPosition(base.cx, base.y + 436);
    this.musicHit.setPosition(base.cx, base.y + 406);
    // Row 3: SHAKE STRENGTH (v3-M11).
    this.shakeLabel.setPosition(base.cx, base.y + 472);
    this.shakeTrack.setPosition(base.cx, base.y + 506);
    this.shakeFill.setPosition(base.cx - TRACK_WIDTH / 2, base.y + 506);
    this.shakeText.setPosition(base.cx, base.y + 536);
    this.shakeHit.setPosition(base.cx, base.y + 506);
    // Row 4: COLORBLIND MARKS (v3-M11).
    this.colorblindLabel.setPosition(base.cx, base.y + 578);
    this.colorblindText.setPosition(base.cx, base.y + 606);
    this.colorblindHit.setPosition(base.cx, base.y + 592);
    // Row 5: REDUCED FLASHING (v3-M11).
    this.flashLabel.setPosition(base.cx, base.y + 646);
    this.reducedFlashText.setPosition(base.cx, base.y + 674);
    this.reducedFlashHit.setPosition(base.cx, base.y + 660);
    // Row 6 (v4-M9): VIBRATION — where supported, the note/BACK/prompt
    // shift down one row pitch (68 px); base is 960 px tall, and the last
    // element (prompt) lands at +858 with room to spare.
    const shift = this.vibrateSupported ? 68 : 0;
    if (this.vibrateSupported) {
      this.vibrationLabel.setPosition(base.cx, base.y + 714);
      this.vibrationText.setPosition(base.cx, base.y + 742);
      this.vibrationSub.setPosition(base.cx, base.y + 762);
      this.vibrationHit.setPosition(base.cx, base.y + 728);
    }
    this.note.setPosition(base.cx, base.y + 712 + shift);
    this.backLabel.setPosition(base.cx, base.y + 750 + shift);
    this.backHit.setPosition(base.cx, base.y + 750 + shift);
    this.prompt.setPosition(base.cx, base.y + 790 + shift);
    this.placeCursorRing();
  }

  update() {
    this.starfield.update(this.time.now);
    const k = this.keys;
    const JD = Phaser.Input.Keyboard.JustDown;
    if (JD(k.esc) || JD(k.h)) { this.goBack(); return; }
    if (JD(k.up)) {
      this.cursor = (this.cursor + this.rowCount - 1) % this.rowCount;
      playSfx('waveStart');
      this.refresh();
      return;
    }
    if (JD(k.down)) {
      this.cursor = (this.cursor + 1) % this.rowCount;
      playSfx('waveStart');
      this.refresh();
      return;
    }
    // NOTE: Phaser's JustDown CLEARS its flag on read — capture each key
    // ONCE, never re-query it further down.
    const left = JD(k.left);
    const right = JD(k.right);
    if (left || right) {
      const delta = right ? 1 : -1;
      if (this.cursor === 0) {
        this.applyVolume(adjustVolume(this.save.settings.volume,
          delta * VOLUME_STEP));
      } else if (this.cursor === 1) {
        this.applyMusicVolume(adjustVolume(this.save.settings.musicVolume,
          delta * VOLUME_STEP));
      } else if (this.cursor === 2) {
        this.applyShakeStrength(adjustShakeStrength(
          shakeStrengthFor(this.save), delta * SHAKE_STEP));
      } else {
        // Toggle rows: ← and → both flip (the old shake row's behavior).
        if (this.cursor === 3) this.toggleColorblind();
        else if (this.cursor === 4) this.toggleReducedFlash();
        else if (this.cursor === 5) this.toggleVibration();
      }
      return;
    }
    if (JD(k.space) || JD(k.enter)) {
      // Space on the volume rows = test chime; on the toggles = flip.
      // (The shake slider has no "act" — ←/→ and taps own it.)
      if (this.cursor <= 1) this.playTestSound();
      else if (this.cursor === 3) this.toggleColorblind();
      else if (this.cursor === 4) this.toggleReducedFlash();
      else if (this.cursor === 5) this.toggleVibration();
    }
  }
}
