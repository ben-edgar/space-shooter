// Shared "M" mute wiring (M6). It used to live inside the Game scene only;
// Title, Game and GameOver all need the toggle now, so the handler and the
// little MUTED tag live here and each scene wires it once in create().
// Exactly one M-owning scene is active at a time — the Title's attract-mode
// backdrop deliberately does NOT wire it — so a single press can never
// toggle twice.
import { toggleMuted, isMuted } from './Sfx.js';

/**
 * Wire the M key for a scene and (optionally) show a MUTED tag bottom-right.
 * The scene's per-scene KeyboardPlugin drops listeners on shutdown, but the
 * explicit off below is cheap insurance that a shut-down scene can never
 * toggle mute.
 * @param {Phaser.Scene} scene
 * @param {{showTag?: boolean}} [opts] showTag=false hides the tag (used when
 *        another scene on screen owns the visible mute state)
 * @returns {Phaser.GameObjects.Text|null} the MUTED tag (or null)
 */
export function wireMuteToggle(scene, opts = {}) {
  const { showTag = true } = opts;
  let tag = null;
  if (showTag) {
    // 16px margins: keeps the tag clear of the edge in scripts/shot.sh
    // captures, where the centred canvas lands 10px right (see Game.js HUD).
    tag = scene.add.text(scene.scale.width - 16, scene.scale.height - 16, 'MUTED', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#8a8fa3',
    }).setOrigin(1, 1).setDepth(10).setVisible(isMuted());
  }
  const handler = () => {
    const muted = toggleMuted();
    if (tag && tag.active) tag.setVisible(muted);
  };
  // Headless/odd environments can hand back a scene without a keyboard
  // plugin: stay a silent no-op instead of throwing on .on().
  const keyboard = scene.input && scene.input.keyboard;
  if (!keyboard) return tag;
  keyboard.on('keydown-M', handler);
  scene.events.once('shutdown', () => {
    keyboard.off('keydown-M', handler);
  });
  return tag;
}