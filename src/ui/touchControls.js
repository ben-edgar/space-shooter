// Touch controls (v2 M2): drag-to-move + hold-to-fire in the lower part of
// the playfield, a big hue-flip button in the canvas's bottom-right corner
// and a pause button top-right — all placed by the pure rects in src/logic/
// touch.js and re-placed on every viewport resize. v3 M1a: the playfield is
// the full canvas width, and the buttons pin to the CANVAS corners (the
// playfield's), not the old 540 column. Only wired on touch devices (the
// caller checks isTouchDevice()), so keyboard play is untouched elsewhere.
//
// Multi-touch: the FIRST touch that lands in the drag zone owns movement;
// extra touches are ignored for movement (a second finger can still tap the
// flip button — interactive objects are hit-tested before the drag logic).
/* global Phaser */
import { playfieldOf, onViewportResize } from './viewport.js';
import { clamp } from '../logic/layout.js';
import { PLAYFIELD_MARGIN } from '../logic/playfield.js';
import {
  flipButtonRect, pauseButtonRect, isInDragZone, FLIP_BUTTON_RADIUS,
  PAUSE_BUTTON_SIZE,
} from '../logic/touch.js';

const BTN_ALPHA = 0.5; // translucent: the playfield stays readable underneath
const BTN_DEPTH = 12; // same layer as the fullscreen button

/** Hue-flip icon: circle outline with a filled diamond (◆) in the middle. */
function buildFlipTexture(scene) {
  const key = 'touchFlip';
  if (scene.textures.exists(key)) return;
  const size = FLIP_BUTTON_RADIUS * 2;
  const c = FLIP_BUTTON_RADIUS;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.lineStyle(2, 0xffffff, 1);
  g.strokeCircle(c, c, c - 2);
  const d = 14; // diamond half-diagonal
  g.fillStyle(0xffffff, 1);
  g.fillTriangle(c, c - d, c - d, c, c, c + d);
  g.fillTriangle(c, c - d, c + d, c, c, c + d);
  g.generateTexture(key, size, size);
  g.destroy();
}

/** Pause icon: rounded square outline with two bars. */
function buildPauseTexture(scene) {
  const key = 'touchPause';
  if (scene.textures.exists(key)) return;
  const s = PAUSE_BUTTON_SIZE;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.lineStyle(2, 0xffffff, 1);
  g.strokeRoundedRect(1, 1, s - 2, s - 2, 8);
  g.fillStyle(0xffffff, 1);
  g.fillRect(s / 2 - 10, s / 2 - 11, 6, 22);
  g.fillRect(s / 2 + 4, s / 2 - 11, 6, 22);
  g.generateTexture(key, s, s);
  g.destroy();
}

/**
 * Wire the touch UI and the drag zone for one scene. Call from create()
 * AFTER the player exists; everything unregisters itself on scene shutdown.
 * @param {Phaser.Scene} scene the Game scene (uses scene.player)
 * @param {{onFlip: () => void, onPause: () => void}} handlers
 * @returns {{flipButton: Phaser.GameObjects.Image,
 *            pauseButton: Phaser.GameObjects.Image}}
 */
export function wireTouchControls(scene, handlers) {
  buildFlipTexture(scene);
  buildPauseTexture(scene);

  const flipButton = scene.add.image(0, 0, 'touchFlip')
    .setAlpha(BTN_ALPHA)
    .setDepth(BTN_DEPTH)
    .setInteractive({
      // Exact 72px-diameter thumb target.
      hitArea: new Phaser.Geom.Circle(FLIP_BUTTON_RADIUS, FLIP_BUTTON_RADIUS, FLIP_BUTTON_RADIUS),
      hitAreaCallback: Phaser.Geom.Circle.Contains,
      useHandCursor: true,
    });
  const pauseButton = scene.add.image(0, 0, 'touchPause')
    .setAlpha(BTN_ALPHA)
    .setDepth(BTN_DEPTH)
    .setInteractive({ useHandCursor: true }); // 48px square texture bounds

  const place = () => {
    // v3 M1a: the buttons pin to the CANVAS corners (the playfield spans the
    // full canvas width): flip bottom-right of the canvas, pause top-right
    // under the LIVES/WAVE readouts.
    const field = playfieldOf(scene);
    const { width, height } = scene.scale;
    const f = flipButtonRect({ right: width, bottom: height });
    flipButton.setPosition(f.cx, f.cy);
    const p = pauseButtonRect({ right: width, y: field.y });
    pauseButton.setPosition(p.x + p.width / 2, p.y + p.height / 2);
  };
  place();
  onViewportResize(scene, place);

  // Two extra touch pointers: drag + flip + one spare for third fingers.
  // addPointer grows the GLOBAL input manager pool and Phaser has no
  // removePointer, so do it once per page load, not once per Game create.
  const inputManager = scene.game.input;
  if (!inputManager.__touchPointersAdded) {
    inputManager.addPointer(2);
    inputManager.__touchPointersAdded = true;
  }

  let dragPointerId = null; // the touch that owns movement, or null

  const onDown = (pointer) => {
    const player = scene.player;
    // No steering while paused or while the upgrade card screen is up (M5):
    // a tap outside a card must not queue a drag target for after the pick.
    if (!player || scene.gamePaused || scene.upgradeScreen) return;
    // A tap on an interactive object (flip/pause/fullscreen button) is a
    // button press, never a steering drag.
    if (scene.input.hitTestPointer(pointer).length > 0) return;
    // Extra touches while one already steers are ignored (multi-touch:
    // movement follows the first finger only).
    if (dragPointerId !== null) return;
    const field = playfieldOf(scene);
    if (!isInDragZone(pointer.y, field)) return; // upper screen: no move, no fire
    dragPointerId = pointer.id;
    player.touchFiring = true; // hold-to-fire while the finger is down
    player.touchTargetX = pointer.x;
  };
  const onMove = (pointer) => {
    const player = scene.player;
    if (dragPointerId === null || pointer.id !== dragPointerId || !player) return;
    if (scene.gamePaused || scene.physicsPausedByCard || scene.physicsPausedByGameOver) {
      return; // frozen world (user pause, wave card, game-over freeze): ship holds still
    }
    player.touchTargetX = pointer.x;
    // Apply immediately (not just next frame): the last pointermove can
    // land in the same tick as the pointerup that clears the target, and
    // the ship must still end up under the finger's final x.
    if (!player.dead) {
      const field = playfieldOf(scene);
      player.sprite.setPosition(
        clamp(pointer.x, field.x + PLAYFIELD_MARGIN,
          field.right - PLAYFIELD_MARGIN), player.sprite.y);
    }
  };
  const onUp = (pointer) => {
    if (dragPointerId === null || pointer.id !== dragPointerId) return;
    dragPointerId = null;
    const player = scene.player;
    if (player) {
      player.touchFiring = false;
      player.touchTargetX = null;
    }
  };

  scene.input.on('pointerdown', onDown);
  scene.input.on('pointermove', onMove);
  scene.input.on('pointerup', onUp);
  scene.input.on('pointerupoutside', onUp);
  flipButton.on('pointerdown', () => handlers.onFlip());
  pauseButton.on('pointerdown', () => handlers.onPause());
  scene.events.once('shutdown', () => {
    scene.input.off('pointerdown', onDown);
    scene.input.off('pointermove', onMove);
    scene.input.off('pointerup', onUp);
    scene.input.off('pointerupoutside', onUp);
    flipButton.off('pointerdown');
    pauseButton.off('pointerdown');
  });

  return { flipButton, pauseButton };
}