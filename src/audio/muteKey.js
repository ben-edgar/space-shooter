// Shared "M" mute wiring (M6). It used to live inside the Game scene only;
// Title, Game and GameOver all need the toggle now, so the handler and the
// little MUTED tag live here and each scene wires it once in create().
// Exactly one M-owning scene is active at a time — the Title's attract-mode
// backdrop deliberately does NOT wire it — so a single press can never
// toggle twice. v3-M9: M mutes BOTH buses — jsfxr sfx (Sfx.js) and the
// Web Audio music engine (Music.js) — and the shared mute lands on
// window.__muted (the e2e seam).
import { toggleMuted, isMuted } from './Sfx.js';
import { setMuted as setMusicMuted } from './Music.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';

/**
 * Wire the M key for a scene and (optionally) show a MUTED tag bottom-left.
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
    // Bottom-LEFT corner of the base rect with 16px margins: clear of the
    // fullscreen button and inside the guaranteed-visible area at any canvas
    // size.
    const base = baseOf(scene);
    tag = scene.add.text(base.x + 16, base.bottom - 16, 'MUTED', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#8a8fa3',
    }).setOrigin(0, 1).setDepth(10).setVisible(isMuted());
    onViewportResize(scene, () => {
      const b = baseOf(scene);
      tag.setPosition(b.x + 16, b.bottom - 16);
    });
  }
  const handler = () => {
    const muted = toggleMuted();
    // v3-M9: M mutes BOTH — the music engine's bus alongside the sfx mute.
    setMusicMuted(muted);
    try {
      if (typeof window !== 'undefined') window.__muted = muted;
    } catch {
      // The seam is a testing convenience, never a crash source.
    }
    if (tag && tag.active) tag.setVisible(muted);
  };
  // Paint the seam's initial value from the live mute flag.
  try {
    if (typeof window !== 'undefined') window.__muted = isMuted();
  } catch {
    // Ignore.
  }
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
