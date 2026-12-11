// Title screen (M6): neon HUEBREAKER logo, blinking PRESS SPACE and the
// controls hint, layered over the attract-mode game — the real Game scene
// launched underneath with { attract: true } (autopilot ship, waves and
// starfield, no HUD, no keyboard) and dimmed with a translucent overlay.
// SPACE / tap routes to the ShipSelect screen (v2 M7), which equips a ship
// and boots the fresh Game scene (?demo=1 still applies when present, since
// the Game scene reads it from the URL itself).
/* global Phaser */
import { initSfx } from '../audio/Sfx.js';
import { initMusic, setTrack } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { neonText } from '../ui/neonText.js';
import { wireFullscreen } from '../ui/fullscreen.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
// v5-M15: guarded screen transitions, button hover/press feel and the
// menu-grid logo pulse.
import { changeScene, openOverlay } from '../ui/sceneFlow.js';
import { wireButtonFeels } from '../ui/menuButton.js';
import { menuPulse, pulseToScale } from '../logic/menuPulse.js';
import { loadSave } from '../logic/save.js';

// Space-hold arming: a SPACE held into the Title (e.g. right after a retry)
// must not skip the screen instantly.
const ARM_DELAY_MS = 400;

const HINT_STYLE = {
  fontFamily: 'monospace',
  fontSize: '13px',
  color: '#9aa0b4',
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

export default class Title extends Phaser.Scene {
  constructor() { super('Title'); }

  create() {
    initSfx();
    // v3-M9: the menu track plays under the Title (and its attract backdrop).
    initMusic();
    setTrack(trackForScene('Title'));
    // Touch devices get touch hints instead of the keyboard table (M2); the
    // ?touch=1 flag forces this mode anywhere for testing/screenshots.
    this.touch = isTouchDevice();
    // v5-M15: the logo pulse reads the save's Reduced Flashing flag (an
    // off-screen save still pulses — the default is gentle).
    this.save = loadSave(browserStorage());

    // Attract-mode backdrop: the actual Game scene machinery (starfield,
    // formation, autopilot ship) running behind this screen.
    this.scene.launch('Game', { attract: true });
    // Scenes render in SceneManager list order, later entries painting on
    // top; Game sits after Title in the list, so move it to the VERY BACK
    // instead of lifting Title above it. (sendToBack, not moveDown: Phaser's
    // moveDown only swaps ADJACENT entries — fine while Game sat directly
    // under Title, but ShipSelect/Hangar pushed it two deep and the one swap
    // left Game painting OVER the Title screen. sendToBack unshifts it to
    // index 0 no matter how many scenes sit between.)
    this.scene.sendToBack('Game');

    // Dim the backdrop so the foreground text stays readable, but keep the
    // attract-mode action clearly visible behind it. The dim covers the
    // WHOLE canvas (EXPAND mode can grow it past the base) and sits ABOVE
    // every backdrop depth the Game scene uses (particles 5, ring pulses 6,
    // fullscreen button 12, WAVE card 20) and BELOW the Title foreground
    // (26), so no effect can ever punch through at full brightness.
    const { width, height } = this.scale;
    this.dim = this.add.rectangle(0, 0, width, height, 0x05010f, 0.45)
      .setOrigin(0).setDepth(25);

    // Neon logo: layered-stroke magenta halo under a bright core with a
    // thin cyan edge (M7: replaces shadow-blur layers, which Chromium's
    // software rasterizer boxed — see src/ui/neonText.js).
    this.logo = neonText(this, 0, 0, 'HUEBREAKER', {
      fontSize: '50px',
      color: '#eafeff',
      glow: '#ff2bd6',
      edge: '#22e6ff',
      outer: 10,
      depth: 26,
    });

    this.subtitle = this.add.text(0, 0, 'HUE-MATCHING ARCADE SHOOTER', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ff2bd6',
    }).setOrigin(0.5).setAlpha(0.9).setDepth(26);

    this.prompt = this.add.text(0, 0, this.touch ? 'TAP TO START' : 'PRESS SPACE', {
      fontFamily: 'monospace',
      fontSize: '22px',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(26);
    this.tweens.add({
      targets: this.prompt,
      alpha: 0.2,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });

    // M8: the Hangar (shop) hangs under the PRESS SPACE prompt; M10 adds
    // SETTINGS and HOW TO PLAY below it. v3-M10 slots DAILY RUN and STATS
    // into the same stack. The tap-anywhere handler excludes every button
    // via its hit-test, and the overlay guard below keeps a tap meant for
    // Settings/HowTo from starting a run underneath.
    this.hangarButton = this.add.text(0, 0, 'HANGAR', {
      fontFamily: 'monospace',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(26).setInteractive({ useHandCursor: true });
    this.hangarHit = this.add.zone(0, 0, 220, 48).setOrigin(0.5).setDepth(27)
      .setInteractive({ useHandCursor: true });
    const openHangar = () => this.openHangar();
    this.hangarButton.on('pointerdown', openHangar);
    this.hangarHit.on('pointerdown', openHangar);

    // v3-M10: DAILY RUN launches today's daily (D key or tap) — the fixed
    // hull of the day, its own per-date best, straight into the run (no
    // ShipSelect). The Date rides along so the Game banks the record under
    // today's key even across a midnight restart.
    this.dailyButton = this.add.text(0, 0, 'DAILY RUN', {
      fontFamily: 'monospace',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#ff2bd6',
    }).setOrigin(0.5).setDepth(26).setInteractive({ useHandCursor: true });
    // 44px tall: the ≥44px touch-target promise (same as SETTINGS/HOW TO
    // PLAY below) — a few px of edge overlap with the 40px-spaced neighbours
    // is harmless ( centres are 40px apart, taps aim at the centre).
    this.dailyHit = this.add.zone(0, 0, 220, 44).setOrigin(0.5).setDepth(27)
      .setInteractive({ useHandCursor: true });
    const startDaily = () => this.startDaily();
    this.dailyButton.on('pointerdown', startDaily);
    this.dailyHit.on('pointerdown', startDaily);

    // v3-M10: STATS opens the career screen (T key or tap).
    this.statsButton = this.add.text(0, 0, 'STATS', {
      fontFamily: 'monospace',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(26).setInteractive({ useHandCursor: true });
    this.statsHit = this.add.zone(0, 0, 220, 44).setOrigin(0.5).setDepth(27)
      .setInteractive({ useHandCursor: true });
    const openStats = () => this.openStats();
    this.statsButton.on('pointerdown', openStats);
    this.statsHit.on('pointerdown', openStats);

    // M10: SETTINGS opens the settings overlay (S key or tap).
    this.settingsButton = this.add.text(0, 0, 'SETTINGS', {
      fontFamily: 'monospace',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(26).setInteractive({ useHandCursor: true });
    this.settingsHit = this.add.zone(0, 0, 220, 44).setOrigin(0.5).setDepth(27)
      .setInteractive({ useHandCursor: true });
    const openSettings = () => this.openSettings();
    this.settingsButton.on('pointerdown', openSettings);
    this.settingsHit.on('pointerdown', openSettings);

    // M10: HOW TO PLAY opens the rules/controls overlay (? key or tap).
    this.howToButton = this.add.text(0, 0, 'HOW TO PLAY', {
      fontFamily: 'monospace',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(26).setInteractive({ useHandCursor: true });
    this.howToHit = this.add.zone(0, 0, 220, 44).setOrigin(0.5).setDepth(27)
      .setInteractive({ useHandCursor: true });
    const openHowTo = () => this.openHowTo();
    this.howToButton.on('pointerdown', openHowTo);
    this.howToHit.on('pointerdown', openHowTo);

    // v5-M14: CODEX opens the enemy/boss/modifier catalog (C key or tap).
    this.codexButton = this.add.text(0, 0, 'CODEX', {
      fontFamily: 'monospace',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(26).setInteractive({ useHandCursor: true });
    this.codexHit = this.add.zone(0, 0, 220, 44).setOrigin(0.5).setDepth(27)
      .setInteractive({ useHandCursor: true });
    const openCodex = () => this.openCodex();
    this.codexButton.on('pointerdown', openCodex);
    this.codexHit.on('pointerdown', openCodex);

    // Controls hint: the touch-device hints, or the DESIGN.md controls
    // table (three readable lines) on keyboard devices.
    this.hint1 = this.add.text(0, 0,
      this.touch ? 'DRAG LOWER SCREEN TO MOVE      HOLD TO FIRE' : 'ARROWS / A D  MOVE      SPACE  FIRE',
      HINT_STYLE).setOrigin(0.5).setDepth(26);
    this.hint2 = this.add.text(0, 0,
      this.touch ? 'TAP ◆ TO FLIP HUE      TAP ❚❚ TO PAUSE' : 'X  FLIP HUE      P  PAUSE      M  MUTE      F  FULLSCREEN',
      HINT_STYLE).setOrigin(0.5).setDepth(26);

    // v5-M15: hover + press states (and the soft uiClick) on every Title
    // button. Each pair moves together: the label and its tap zone.
    wireButtonFeels(this, [
      { objs: [this.hangarButton, this.hangarHit] },
      { objs: [this.dailyButton, this.dailyHit] },
      { objs: [this.statsButton, this.statsHit] },
      { objs: [this.settingsButton, this.settingsHit] },
      { objs: [this.howToButton, this.howToHit] },
      { objs: [this.codexButton, this.codexHit] },
    ]);

    // F toggles fullscreen here too (the attract backdrop skips its own
    // wiring, so a single press can never toggle twice).
    wireFullscreen(this);

    // M works here too (the attract backdrop deliberately doesn't wire it,
    // so a press can't toggle twice). Lift the tag above the dim rect.
    const muteTag = wireMuteToggle(this);
    if (muteTag) muteTag.setDepth(26);

    // Lay everything out against the base rect; re-lay-out on resize.
    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());

    this.spaceKey = this.input.keyboard.addKey('SPACE');
    this.hangarKey = this.input.keyboard.addKey('H');
    this.settingsKey = this.input.keyboard.addKey('S');
    // v3-M10: D launches the daily, T opens the stats screen (neither key
    // is used anywhere else on this screen — the controls table documents
    // both; ShipSelect's D is its own scene's key).
    this.dailyKey = this.input.keyboard.addKey('D');
    this.statsKey = this.input.keyboard.addKey('T');
    // v5-M14: C opens the codex (unused anywhere else on this screen).
    this.codexKey = this.input.keyboard.addKey('C');
    // M10: '?' (Shift+/) opens HOW TO PLAY. Phaser's KeyCodes table has no
    // '?' entry, so this listens on the raw keydown for event.key — it
    // collides with nothing (documented in README and src/logic/howto.js).
    this.onAnyKey = (event) => {
      if (this.time.now < this.armedAt) return;
      if (this.overlayOpen()) return;
      if (event.key === '?') this.openHowTo();
    };
    this.input.keyboard.on('keydown', this.onAnyKey);
    // M10 review fix: a key pressed to CLOSE an overlay (H is the documented
    // BACK key in Settings/HowTo) stays _justDown on Title's own Key objects,
    // which would bounce the player into the Hangar on the next frame. Clear
    // them whenever an overlay shuts down (and unregister the listeners with
    // Title itself).
    const clearTitleKeys = () => {
      this.hangarKey.reset();
      this.settingsKey.reset();
      this.spaceKey.reset();
      this.dailyKey.reset();
      this.statsKey.reset();
      this.codexKey.reset();
    };
    const overlayScenes = [this.scene.get('Settings'), this.scene.get('HowTo')];
    for (const overlay of overlayScenes) {
      if (overlay) overlay.events.on('shutdown', clearTitleKeys);
    }
    this.events.once('shutdown', () => {
      this.input.keyboard.off('keydown', this.onAnyKey);
      for (const overlay of overlayScenes) {
        if (overlay) overlay.events.off('shutdown', clearTitleKeys);
      }
    });
    this.armedAt = this.time.now + ARM_DELAY_MS;
    // v5-M15: the logo pulse anchors its bar grid here (the same internal
    // musical clock the Conductor falls back to — see src/logic/menuPulse.js).
    this.pulseAnchor = this.time.now;
    /** e2e seam: the current bar-pulse value driving the logo (0..1). */
    this.logoPulse = 0;

    // Touch (M2): tapping anywhere outside the buttons starts the game, the
    // same job SPACE does for keyboard players. The arm delay keeps a stray
    // tap from a previous screen from skipping the Title instantly.
    if (this.touch) {
      this.onTapStart = (pointer) => {
        if (this.time.now < this.armedAt) return;
        if (this.overlayOpen()) return; // Settings/HowTo owns the screen
        if (this.input.hitTestPointer(pointer).length > 0) return; // a button
        this.startRun();
      };
      this.input.on('pointerdown', this.onTapStart);
      this.events.once('shutdown', () => {
        this.input.off('pointerdown', this.onTapStart);
      });
    }
  }

  /** M7 routing: the Title hands off to ship select, never straight to Game. */
  startRun() {
    changeScene(this, 'ShipSelect');
  }

  /** v5-M15: HANGAR (H key or the button) — guarded transition. */
  openHangar() {
    changeScene(this, 'Hangar');
  }

  /** v5-M15: STATS (T key or the button) — guarded transition. */
  openStats() {
    changeScene(this, 'Stats');
  }

  /**
   * v3-M10: launch today's DAILY run — scene.start('Game', { daily: true })
   * replaces this screen AND the attract backdrop's Game instance in one go
   * (the same job SPACE-to-ShipSelect does in two steps; the daily skips
   * ShipSelect entirely — the ship is the day's fixed hull).
   */
  startDaily() {
    changeScene(this, 'Game', { daily: true });
  }

  /** M10: is an overlay scene (Settings/HowTo) currently on top of us? */
  overlayOpen() {
    return this.scene.isActive('Settings') || this.scene.isActive('HowTo');
  }

  /** M10: launch the Settings overlay (S key or the SETTINGS button). */
  openSettings() {
    if (this.overlayOpen()) return;
    openOverlay(this, 'Settings');
  }

  /** M10: launch the How-to-play overlay (? key or the button). */
  openHowTo() {
    if (this.overlayOpen()) return;
    openOverlay(this, 'HowTo');
  }

  /** v5-M14: open the CODEX screen (C key or the button). */
  openCodex() {
    changeScene(this, 'Codex');
  }

  /** Place every element against the base rect / full canvas. */
  layoutViewport() {
    const base = baseOf(this);
    this.dim.setPosition(0, 0).setSize(this.scale.width, this.scale.height);
    const titleY = base.y + 220;
    for (const layer of this.logo) layer.setPosition(base.cx, titleY);
    this.subtitle.setPosition(base.cx, titleY + 54);
    this.prompt.setPosition(base.cx, base.y + 548);
    this.hangarButton.setPosition(base.cx, base.y + 594);
    this.hangarHit.setPosition(base.cx, base.y + 594);
    this.dailyButton.setPosition(base.cx, base.y + 634);
    this.dailyHit.setPosition(base.cx, base.y + 634);
    this.statsButton.setPosition(base.cx, base.y + 674);
    this.statsHit.setPosition(base.cx, base.y + 674);
    this.settingsButton.setPosition(base.cx, base.y + 714);
    this.settingsHit.setPosition(base.cx, base.y + 714);
    this.howToButton.setPosition(base.cx, base.y + 754);
    this.howToHit.setPosition(base.cx, base.y + 754);
    // v5-M14: the CODEX button joins the stack (and the hints ride below).
    this.codexButton.setPosition(base.cx, base.y + 794);
    this.codexHit.setPosition(base.cx, base.y + 794);
    this.hint1.setPosition(base.cx, base.y + 836);
    this.hint2.setPosition(base.cx, base.y + 860);
  }

  update(time) {
    // Phaser 3.90 removed the Key.justDown property; the JustDown() function
    // is the supported one-shot press check (consumed on read).
    // M10: while an overlay (Settings/HowTo) is up it owns the keyboard.
    // CONSUME the Title's own keys here: a key pressed to close the overlay
    // (H is a documented BACK key) still has _justDown set on the next frame,
    // which would otherwise bounce the player into the Hangar.
    if (this.overlayOpen()) {
      if (Phaser.Input.Keyboard.JustDown(this.hangarKey)) return;
      if (Phaser.Input.Keyboard.JustDown(this.settingsKey)) return;
      if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) return;
      if (Phaser.Input.Keyboard.JustDown(this.dailyKey)) return;
      if (Phaser.Input.Keyboard.JustDown(this.statsKey)) return;
      if (Phaser.Input.Keyboard.JustDown(this.codexKey)) return;
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.hangarKey)) {
      // M8: H opens the Hangar (shop) instead of a run.
      this.openHangar();
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.dailyKey)) {
      // v3-M10: D launches today's daily run.
      this.startDaily();
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.statsKey)) {
      // v3-M10: T opens the stats screen.
      this.openStats();
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.codexKey)) {
      // v5-M14: C opens the codex.
      this.openCodex();
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.settingsKey)) {
      // M10: S opens the settings overlay.
      this.openSettings();
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Fresh, non-attract run — routed through ShipSelect (M7). The
      // attract backdrop keeps running underneath until ShipSelect stops it
      // when the run actually starts.
      this.startRun();
    }
    // v5-M15: the NAME pulses gently with the menu music's bar grid — the
    // same one smooth sweep per bar the Conductor's glow runs (never a
    // strobe). Reduced Flashing holds it steady (the pulse reads 0); the
    // grid is pure math, so it keeps pulsing with the music MUTED. Seam:
    // this.logoPulse (the e2e specs watch it move).
    // v5-M14/M15 review: the flag is re-read from the save twice a second
    // (Settings can toggle Reduced Flashing while the Title sits underneath
    // it — a create-time snapshot went stale).
    if (time - (this.pulseFlagAt ?? -1e9) > 500) {
      this.pulseFlagAt = time;
      this.pulseReduced =
        loadSave(browserStorage()).settings.reducedFlash === true;
    }
    const pulse = this.pulseReduced
      ? 0 : menuPulse(time - this.pulseAnchor);
    this.logoPulse = pulse;
    const scale = pulseToScale(pulse);
    for (const layer of this.logo) layer.setScale(scale);
  }
}
