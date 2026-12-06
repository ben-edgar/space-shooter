// Title screen (M6): neon HUEBREAKER logo, blinking PRESS SPACE and the
// controls hint, layered over the attract-mode game — the real Game scene
// launched underneath with { attract: true } (autopilot ship, waves and
// starfield, no HUD, no keyboard) and dimmed with a translucent overlay.
// SPACE / tap routes to the ShipSelect screen (v2 M7), which equips a ship
// and boots the fresh Game scene (?demo=1 still applies when present, since
// the Game scene reads it from the URL itself).
/* global Phaser */
import { initSfx } from '../audio/Sfx.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { neonText } from '../ui/neonText.js';
import { wireFullscreen } from '../ui/fullscreen.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';

// Space-hold arming: a SPACE held into the Title (e.g. right after a retry)
// must not skip the screen instantly.
const ARM_DELAY_MS = 400;

const HINT_STYLE = {
  fontFamily: 'monospace',
  fontSize: '13px',
  color: '#9aa0b4',
};

export default class Title extends Phaser.Scene {
  constructor() { super('Title'); }

  create() {
    initSfx();
    // Touch devices get touch hints instead of the keyboard table (M2); the
    // ?touch=1 flag forces this mode anywhere for testing/screenshots.
    this.touch = isTouchDevice();

    // Attract-mode backdrop: the actual Game scene machinery (starfield,
    // formation, autopilot ship) running behind this screen.
    this.scene.launch('Game', { attract: true });
    // Scenes render in SceneManager list order, later entries painting on
    // top; Game sits after Title in the list, so move it BELOW Title instead
    // of lifting Title above it.
    this.scene.moveDown('Game');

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

    // M8: the Hangar (shop) hangs right under the PRESS SPACE prompt — the
    // H key or a tap opens it; the tap-anywhere handler below excludes it
    // via its hit-test.
    this.hangarButton = this.add.text(0, 0, 'HANGAR', {
      fontFamily: 'monospace',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(26).setInteractive({ useHandCursor: true });
    this.hangarHit = this.add.zone(0, 0, 220, 48).setOrigin(0.5).setDepth(27)
      .setInteractive({ useHandCursor: true });
    const openHangar = () => this.scene.start('Hangar');
    this.hangarButton.on('pointerdown', openHangar);
    this.hangarHit.on('pointerdown', openHangar);

    // Controls hint: the touch-device hints, or the DESIGN.md controls
    // table (three readable lines) on keyboard devices.
    this.hint1 = this.add.text(0, 0,
      this.touch ? 'DRAG LOWER SCREEN TO MOVE      HOLD TO FIRE' : 'ARROWS / A D  MOVE      SPACE  FIRE',
      HINT_STYLE).setOrigin(0.5).setDepth(26);
    this.hint2 = this.add.text(0, 0,
      this.touch ? 'TAP ◆ TO FLIP HUE      TAP ❚❚ TO PAUSE' : 'X  FLIP HUE      P  PAUSE      M  MUTE      F  FULLSCREEN',
      HINT_STYLE).setOrigin(0.5).setDepth(26);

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
    this.armedAt = this.time.now + ARM_DELAY_MS;

    // Touch (M2): tapping anywhere outside the buttons starts the game, the
    // same job SPACE does for keyboard players. The arm delay keeps a stray
    // tap from a previous screen from skipping the Title instantly.
    if (this.touch) {
      this.onTapStart = (pointer) => {
        if (this.time.now < this.armedAt) return;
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
    this.scene.start('ShipSelect');
  }

  /** Place every element against the base rect / full canvas. */
  layoutViewport() {
    const base = baseOf(this);
    this.dim.setPosition(0, 0).setSize(this.scale.width, this.scale.height);
    const titleY = base.y + 220;
    for (const layer of this.logo) layer.setPosition(base.cx, titleY);
    this.subtitle.setPosition(base.cx, titleY + 54);
    this.prompt.setPosition(base.cx, base.y + 570);
    this.hangarButton.setPosition(base.cx, base.y + 622);
    this.hangarHit.setPosition(base.cx, base.y + 622);
    this.hint1.setPosition(base.cx, base.y + 668);
    this.hint2.setPosition(base.cx, base.y + 694);
  }

  update(time) {
    // Phaser 3.90 removed the Key.justDown property; the JustDown() function
    // is the supported one-shot press check (consumed on read).
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.hangarKey)) {
      // M8: H opens the Hangar (shop) instead of a run.
      this.scene.start('Hangar');
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Fresh, non-attract run — routed through ShipSelect (M7). The
      // attract backdrop keeps running underneath until ShipSelect stops it
      // when the run actually starts.
      this.startRun();
    }
  }
}
