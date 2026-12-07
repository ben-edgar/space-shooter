// Scene input wiring: the ?pauseat debug auto-pause, the P key, the
// fullscreen F key/button and the touch controls (extracted from
// src/scenes/Game.js create() unchanged — M2 split).
import { pauseAtMs } from '../../urlOptions.js';
import { wireFullscreen } from '../../ui/fullscreen.js';
import { isTouchDevice } from '../../ui/touch.js';
import { wireTouchControls } from '../../ui/touchControls.js';

/**
 * Wire everything input-shaped, in the original order: auto-pause seam →
 * P key (non-attract only) → fullscreen → touch controls (touch devices,
 * never for the demo autopilot).
 * @param {import('../Game.js').default} scene
 */
export function wireSceneInput(scene) {
  // Debug seam for pause screenshots: ?pauseat=<ms> auto-pauses the Game
  // once at that scene time, then never again. The attract backdrop leaves
  // pause to the Title.
  scene.autoPauseAt = scene.attract ? null : pauseAtMs();
  if (!scene.attract) {
    scene.onPauseKey = () => scene.togglePause();
    scene.input.keyboard.on('keydown-P', scene.onPauseKey);
    // The per-scene KeyboardPlugin drops listeners on shutdown anyway;
    // this explicit off is cheap insurance against a stale toggle.
    scene.events.once('shutdown', () => {
      scene.input.keyboard.off('keydown-P', scene.onPauseKey);
    });
  }

  // Fullscreen: F key + on-screen corner button. The attract backdrop
  // skips it — the Title on top owns the F key exactly like M.
  wireFullscreen(scene, { skip: scene.attract });

  // Touch controls (v2 M2): drag-to-move + hold-to-fire in the lower base,
  // hue-flip button bottom-right, pause button top-right. Wired ONLY on
  // touch devices and never for the attract/demo autopilot — keyboard play
  // is bit-for-bit unchanged everywhere else.
  scene.flipButton = null;
  scene.pauseButton = null;
  if (isTouchDevice() && !scene.demo) {
    const touch = wireTouchControls(scene, {
      onFlip: () => {
        // A held drag can't flip (the button hit-test excludes it from
        // steering); a dead ship or the frozen upgrade screen ignores it.
        if (scene.gamePaused || scene.upgradeScreen || scene.player.dead) return;
        scene.player.flipHue();
        scene.updateHueHud();
        scene.tryNovaFlip(scene.time.now);
      },
      onPause: () => scene.togglePause(),
    });
    scene.flipButton = touch.flipButton;
    scene.pauseButton = touch.pauseButton;
  }
}