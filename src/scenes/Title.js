// Title screen (M6): neon HUEBREAKER logo, blinking PRESS SPACE and the
// controls hint, layered over the attract-mode game — the real Game scene
// launched underneath with { attract: true } (autopilot ship, waves and
// starfield, no HUD, no keyboard) and dimmed with a translucent overlay.
// SPACE boots a fresh Game scene (?demo=1 still applies when present, since
// the Game scene reads it from the URL itself).
/* global Phaser */
import { initSfx } from '../audio/Sfx.js';
import { wireMuteToggle } from '../audio/muteKey.js';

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
    const { width, height } = this.scale;
    initSfx();

    // Attract-mode backdrop: the actual Game scene machinery (starfield,
    // formation, autopilot ship) running behind this screen.
    this.scene.launch('Game', { attract: true });
    // Scenes render in SceneManager list order, later entries painting on
    // top; Game sits after Title in the list, so move it BELOW Title instead
    // of lifting Title above it.
    this.scene.moveDown('Game');

    // Dim the backdrop so the foreground text stays readable, but keep the
    // attract-mode action clearly visible behind it. The dim sits ABOVE every
    // backdrop depth the Game scene uses (particles 5, ring pulses 6, WAVE
    // card 20 — which attract mode also suppresses now) and BELOW the Title
    // foreground (26), so no effect can ever punch through at full
    // brightness.
    this.add.rectangle(width / 2, height / 2, width, height, 0x05010f, 0.45)
      .setDepth(25);

    // Neon logo: a wide magenta glow layer under a bright core with a cyan
    // halo. Text shadow blur — works in both renderers, no postFX needed.
    const titleY = 150;
    this.add.text(width / 2, titleY, 'HUEBREAKER', {
      fontFamily: 'monospace',
      fontSize: '50px',
      fontStyle: 'bold',
      color: '#ff2bd6',
      shadow: { offset: 0, blur: 30, color: '#ff2bd6', fill: true },
    }).setOrigin(0.5).setAlpha(0.85).setDepth(26);
    this.add.text(width / 2, titleY, 'HUEBREAKER', {
      fontFamily: 'monospace',
      fontSize: '50px',
      fontStyle: 'bold',
      color: '#eafeff',
      shadow: { offset: 0, blur: 12, color: '#22e6ff', fill: true },
    }).setOrigin(0.5).setDepth(26);

    this.add.text(width / 2, titleY + 54, 'HUE-MATCHING ARCADE SHOOTER', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ff2bd6',
    }).setOrigin(0.5).setAlpha(0.9).setDepth(26);

    const prompt = this.add.text(width / 2, 380, 'PRESS SPACE', {
      fontFamily: 'monospace',
      fontSize: '22px',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(26);
    this.tweens.add({
      targets: prompt,
      alpha: 0.2,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });

    // Controls hint (the DESIGN.md controls table, two readable lines).
    this.add.text(width / 2, 448, 'ARROWS / A D  MOVE      SPACE  FIRE', HINT_STYLE)
      .setOrigin(0.5).setDepth(26);
    this.add.text(width / 2, 472, 'X  FLIP HUE      P  PAUSE      M  MUTE', HINT_STYLE)
      .setOrigin(0.5).setDepth(26);

    // M works here too (the attract backdrop deliberately doesn't wire it,
    // so a press can't toggle twice). Lift the tag above the dim rect.
    const muteTag = wireMuteToggle(this);
    if (muteTag) muteTag.setDepth(26);

    this.spaceKey = this.input.keyboard.addKey('SPACE');
    this.armedAt = this.time.now + ARM_DELAY_MS;
  }

  update(time) {
    if (time >= this.armedAt && this.spaceKey.justDown) {
      // Fresh, non-attract run. The explicit {} matters: Phaser keeps a
      // scene's previous start data across (re)starts unless new truthy data
      // is passed, so this clears the attract flag the backdrop was launched
      // with. Starting the still-running Game scene restarts it in place
      // (shutdown + create), so nothing from the backdrop leaks through.
      this.scene.start('Game', {});
    }
  }
}