// Scene input wiring: the ?pauseat debug auto-pause, the P key, the Z
// ability key (v3 M4, moved from E to Z in v4-M3), the fullscreen F key/button
// and the touch controls (extracted from src/scenes/Game.js create() unchanged
// — M2 split).
import { pauseAtMs } from '../../urlOptions.js';
import { wireFullscreen } from '../../ui/fullscreen.js';
import { isTouchDevice } from '../../ui/touch.js';
import { onViewportResize, playfieldOf } from '../../ui/viewport.js';
import { wireTouchControls } from '../../ui/touchControls.js';
import { tryUseAbility } from './ability.js';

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
    // Z (v3 M4, v4-M3 — was E): the ship's ability. Keydown fires even
    // while the world is frozen, so the eligibility gate inside
    // tryUseAbility (pause, card screen, wave card, dead ship, cooldown,
    // demo/attract) is what keeps the ability from firing at the wrong
    // moment. While the tutorial's ability hint is up, Z is that hint's
    // own input key (src/logic/tutorial.js) and never triggers the skip.
    scene.onAbilityKey = () => tryUseAbility(scene, scene.time.now);
    scene.input.keyboard.on('keydown-Z', scene.onAbilityKey);
    // The per-scene KeyboardPlugin drops listeners on shutdown anyway;
    // this explicit off is cheap insurance against a stale toggle.
    scene.events.once('shutdown', () => {
      scene.input.keyboard.off('keydown-P', scene.onPauseKey);
      scene.input.keyboard.off('keydown-Z', scene.onAbilityKey);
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
  scene.abilityButton = null;
  if (isTouchDevice() && !scene.demo) {
    const touch = wireTouchControls(scene, {
      onFlip: () => {
        // A held drag can't flip (the button hit-test excludes it from
        // steering); a dead ship or the frozen upgrade screen ignores it.
        if (scene.gamePaused || scene.upgradeScreen || scene.player.dead) return;
        scene.player.flipHue();
        // v5-M4: the ONE flip seam — HUD, parry timestamp, flipCharge
        // arming and the nova (Hue Storm detonates marks) all ride it.
        scene.noteHueFlip(scene.time.now);
      },
      onPause: () => scene.togglePause(),
      // Ability button (v3 M4): same eligibility gate as the Z key —
      // pause, cards, wave card, dead ship, cooldown all deny it.
      onAbility: () => tryUseAbility(scene, scene.time.now),
    });
    scene.flipButton = touch.flipButton;
    scene.pauseButton = touch.pauseButton;
    scene.abilityButton = touch.abilityButton;
    // v4-M4: the top-left ability readout is a tap target too — tapping it
    // takes the SAME path as the ✦ button (tryUseAbility's eligibility gate
    // applies). A Zone covers ring + label + sub-line; being interactive it
    // also keeps a steering drag from starting under it (hitTest check in
    // touchControls.onDown). Keyboard play never sees it.
    if (scene.abilityText && !scene.abilityText.destroyed) {
      const hit = scene.add.zone(0, 0, 168, 64)
        .setOrigin(0, 0).setDepth(11)
        .setInteractive({ useHandCursor: true });
      const placeHit = () => {
        const f = playfieldOf(scene);
        hit.setPosition(f.x + 20, f.y + 100);
      };
      placeHit();
      onViewportResize(scene, placeHit);
      scene.abilityReadoutHit = hit;
      hit.on('pointerdown', () => tryUseAbility(scene, scene.time.now));
      scene.events.once('shutdown', () => hit.off('pointerdown'));
    }
  }
}