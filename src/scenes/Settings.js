// Settings screen (v2 M10, v3-M9 music row). An OVERLAY scene: the Title
// launches it over the attract backdrop, the Game's pause menu launches it
// over the frozen run (the dim below stays interactive so no tap leaks
// through). BACK (Esc/H or the button) stops this scene and reveals whatever
// launched it; booted standalone (?scene=Settings) BACK falls through to the
// Title so there are no dead ends.
//
// Three rows, all keyboard- and touch-operable, every target ≥44px:
// - SFX VOLUME 0..100%: ←/→ steps by 10%, or TAP the slider track to set
//   it; a test chime plays on every change so the level is audible. Persists
//   to save.settings.volume and applies IMMEDIATELY — Sfx.setVolume re-scales
//   the jsfxr-generated buffers (see src/audio/Sfx.js).
// - MUSIC VOLUME 0..100% (v3-M9): same controls; persists to
//   save.settings.musicVolume and applies IMMEDIATELY to the Web Audio music
//   bus (see src/audio/Music.js).
// - SCREEN SHAKE ON/OFF: ←/→/Space or tap toggles; persists to
//   save.settings.screenShake. The Game reads the flag when a run is created,
//   so a change applies to the NEXT run (noted on screen).
//
// e2e seams: this.save, this.cursor, this.volumePercentText,
// this.musicPercentText, this.shakeText, this.rows (with .hit zones),
// volumeHit, musicHit, shakeHit, backHit.
/* global Phaser */
import { initSfx, playSfx } from '../audio/Sfx.js';
import { setVolume } from '../audio/Sfx.js';
import { initMusic, setTrack, setMusicVolume } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
import { neonText } from '../ui/neonText.js';
import { loadSave, saveGame } from '../logic/save.js';
import {
  volumeFor, volumePercent, adjustVolume, volumeFromFraction,
  setVolumeInSave, setScreenShake, VOLUME_STEP,
  musicVolumeFor, setMusicVolumeInSave,
} from '../logic/settings.js';
import Starfield from '../entities/Starfield.js';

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
    this.touch = isTouchDevice();
    this.storage = browserStorage();
    this.save = loadSave(this.storage);
    // Apply the saved levels to the audio right away (before any sound this
    // screen plays), so even a reload keeps the promise.
    setVolume(volumeFor(this.save));
    setMusicVolume(musicVolumeFor(this.save));

    this.starfield = new Starfield(this);

    // Interactive dim: covers the whole canvas AND swallows every tap, so
    // nothing under the overlay (Title buttons, the Game's pause menu) can
    // receive a pointer this screen should own.
    this.dim = this.add.rectangle(0, 0, 10, 10, 0x05010f, 0.85)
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

    // Row 3: SCREEN SHAKE — label + ON/OFF value; tap toggles.
    this.shakeLabel = this.add.text(0, 0, 'SCREEN SHAKE', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.shakeText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '17px', fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    this.shakeHit = this.add.zone(0, 0, TRACK_WIDTH, 52)
      .setDepth(DEPTH + 4).setInteractive({ useHandCursor: true });
    this.shakeHit.on('pointerdown', () => {
      this.cursor = 2;
      this.toggleShake();
    });
    this.shakeNote = this.add.text(0, 0, 'CHANGES APPLY TO THE NEXT RUN', {
      fontFamily: 'monospace', fontSize: '11px', color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(DEPTH + 2);

    // Cursor highlight behind the active row (tall enough to wrap the row's
    // label AND its control: ~311..423 SFX, ~443..555 music, ~577..689 shake).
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

    this.prompt = this.add.text(0, 0, this.touch
      ? 'TAP A SLIDER  ·  TAP SHAKE TO TOGGLE'
      : '↑↓ ROW   ←→ ADJUST / TOGGLE   SPACE ACT', {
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

  /** Toggle the screen-shake flag: persist, re-render (next run applies). */
  toggleShake() {
    this.save = setScreenShake(this.save, !this.save.settings.screenShake);
    saveGame(this.storage, this.save);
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
      this.scene.stop();
    } else {
      this.scene.start('Title');
    }
  }

  // --- render ------------------------------------------------------------------

  /** Repaint all three rows + the cursor ring from the save. */
  refresh() {
    const volume = this.save.settings.volume;
    this.volumePercentText.setText(`${volumePercent(volume)}%`);
    this.volFill.width = Math.round(TRACK_WIDTH * volume);
    const musicVolume = this.save.settings.musicVolume;
    this.musicPercentText.setText(`${volumePercent(musicVolume)}%`);
    this.musicFill.width = Math.round(TRACK_WIDTH * musicVolume);
    const on = Boolean(this.save.settings.screenShake);
    this.shakeText.setText(on ? 'ON' : 'OFF');
    this.shakeText.setColor(on ? '#22e6ff' : '#9aa0b4');
    // The active row's label lights up.
    this.volLabel.setColor(this.cursor === 0 ? '#22e6ff' : '#ffffff');
    this.musicLabel.setColor(this.cursor === 1 ? '#22e6ff' : '#ffffff');
    this.shakeLabel.setColor(this.cursor === 2 ? '#22e6ff' : '#ffffff');
    this.placeCursorRing();
  }

  /** Ride the cursor ring onto the active row. */
  placeCursorRing() {
    // Slider rows: centre between the label and the percent readout so the
    // ring wraps BOTH without slicing through the text (M11 QA). The shake
    // row is label + value only, so it hugs the label.
    const sliderRow = this.cursor <= 1;
    const label = this.cursor === 0 ? this.volLabel
      : this.cursor === 1 ? this.musicLabel : this.shakeLabel;
    const y = sliderRow ? label.y + 41 : label.y + 20;
    this.cursorRing.setPosition(label.x, y);
  }

  /** Place everything against the base rect; re-run on every resize. */
  layoutViewport() {
    const base = baseOf(this);
    this.dim.setPosition(0, 0).setSize(this.scale.width, this.scale.height);
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 250);
    // Row 1: SFX VOLUME.
    this.volLabel.setPosition(base.cx, base.y + 326);
    this.volTrack.setPosition(base.cx, base.y + 370);
    this.volFill.setPosition(base.cx - TRACK_WIDTH / 2, base.y + 370);
    this.volumePercentText.setPosition(base.cx, base.y + 408);
    this.volumeHit.setPosition(base.cx, base.y + 370);
    // Row 2: MUSIC VOLUME (v3-M9).
    this.musicLabel.setPosition(base.cx, base.y + 458);
    this.musicTrack.setPosition(base.cx, base.y + 502);
    this.musicFill.setPosition(base.cx - TRACK_WIDTH / 2, base.y + 502);
    this.musicPercentText.setPosition(base.cx, base.y + 540);
    this.musicHit.setPosition(base.cx, base.y + 502);
    // Row 3: SCREEN SHAKE.
    this.shakeLabel.setPosition(base.cx, base.y + 592);
    this.shakeText.setPosition(base.cx, base.y + 630);
    this.shakeHit.setPosition(base.cx, base.y + 618);
    this.shakeNote.setPosition(base.cx, base.y + 664);
    this.backLabel.setPosition(base.cx, base.y + 730);
    this.backHit.setPosition(base.cx, base.y + 730);
    this.prompt.setPosition(base.cx, base.y + 776);
    this.placeCursorRing();
  }

  update() {
    this.starfield.update(this.time.now);
    const k = this.keys;
    const JD = Phaser.Input.Keyboard.JustDown;
    if (JD(k.esc) || JD(k.h)) { this.goBack(); return; }
    if (JD(k.up)) {
      this.cursor = (this.cursor + 2) % 3;
      playSfx('waveStart');
      this.refresh();
      return;
    }
    if (JD(k.down)) {
      this.cursor = (this.cursor + 1) % 3;
      playSfx('waveStart');
      this.refresh();
      return;
    }
    // NOTE: Phaser's JustDown CLEARS its flag on read — capture each key
    // ONCE, never re-query it further down.
    const left = JD(k.left);
    const right = JD(k.right);
    if (left || right) {
      const delta = right ? VOLUME_STEP : -VOLUME_STEP;
      if (this.cursor === 0) {
        this.applyVolume(adjustVolume(this.save.settings.volume, delta));
      } else if (this.cursor === 1) {
        this.applyMusicVolume(
          adjustVolume(this.save.settings.musicVolume, delta));
      } else {
        this.toggleShake();
      }
      return;
    }
    if (JD(k.space) || JD(k.enter)) {
      // Space on a slider = test chime; on shake = toggle (Enter on a slider
      // is the chime too — consistent "act on the row").
      if (this.cursor <= 1) this.playTestSound();
      else this.toggleShake();
    }
  }
}