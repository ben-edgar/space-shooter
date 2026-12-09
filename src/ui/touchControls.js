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
import { abilityFor } from '../logic/abilities.js';
import {
  flipButtonRect, pauseButtonRect, abilityButtonRect, isInDragZone,
  FLIP_BUTTON_RADIUS, ABILITY_BUTTON_RADIUS, PAUSE_BUTTON_SIZE,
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

/**
 * Ability icon (v3 M4): circle outline with a four-point star (✦) in the
 * middle — deliberately distinct from the ◆ flip diamond next door.
 */
function buildAbilityTexture(scene) {
  const key = 'touchAbility';
  if (scene.textures.exists(key)) return;
  const size = ABILITY_BUTTON_RADIUS * 2;
  const c = ABILITY_BUTTON_RADIUS;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.lineStyle(2, 0xffffff, 1);
  g.strokeCircle(c, c, c - 2);
  // Four-point star: two thin diamonds crossed (vertical + horizontal).
  const d = 15; // point reach
  const w = 5; // waist half-width
  g.fillStyle(0xffffff, 1);
  g.fillTriangle(c, c - d, c - w, c, c + w, c);
  g.fillTriangle(c, c + d, c - w, c, c + w, c);
  g.fillTriangle(c - d, c, c, c - w, c, c + w);
  g.fillTriangle(c + d, c, c, c - w, c, c + w);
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
 * v3 M4 adds the ability button bottom-LEFT (the mirror of the ◆ flip
 * button), with a per-frame cooldown ring drawn by the scene's ability
 * module (scene.abilityButtonRing).
 * @param {Phaser.Scene} scene the Game scene (uses scene.player)
 * @param {{onFlip: () => void, onPause: () => void, onAbility: () => void}} handlers
 * @returns {{flipButton: Phaser.GameObjects.Image,
 *            pauseButton: Phaser.GameObjects.Image,
 *            abilityButton: Phaser.GameObjects.Image}}
 */
export function wireTouchControls(scene, handlers) {
  buildFlipTexture(scene);
  buildPauseTexture(scene);
  buildAbilityTexture(scene);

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
  // Ability button (v3 M4): bottom-LEFT mirror of the flip button. The
  // cooldown ring is a graphics layer UNDER the button, redrawn every frame
  // by updateAbilityHud (src/scenes/game/ability.js).
  const abilityButtonRing = scene.add.graphics().setDepth(BTN_DEPTH - 1);
  scene.abilityButtonRing = abilityButtonRing;
  const abilityButton = scene.add.image(0, 0, 'touchAbility')
    .setAlpha(BTN_ALPHA)
    .setDepth(BTN_DEPTH)
    .setInteractive({
      // Exact 72px-diameter thumb target, same as the flip button.
      hitArea: new Phaser.Geom.Circle(ABILITY_BUTTON_RADIUS, ABILITY_BUTTON_RADIUS, ABILITY_BUTTON_RADIUS),
      hitAreaCallback: Phaser.Geom.Circle.Contains,
      useHandCursor: true,
    });
  // v4-M4: the ability's name (9px caps, already uppercase in the table)
  // under the ✦ glyph — INSIDE the circle (the star only reaches 15px of the
  // 36px radius) so it never clips at the canvas's bottom edge.
  const abilityButtonLabel = scene.add.text(0, 0,
    abilityFor(scene.shipId)?.name ?? '', {
    fontFamily: 'monospace',
    fontSize: '9px',
    color: '#ffffff',
  }).setOrigin(0.5, 0.5).setAlpha(0.75).setDepth(BTN_DEPTH);
  scene.abilityButtonLabel = abilityButtonLabel;

  const place = () => {
    // v3 M1a: the buttons pin to the CANVAS corners (the playfield spans the
    // full canvas width): flip bottom-right of the canvas, pause top-right
    // under the LIVES/WAVE readouts.
    const field = playfieldOf(scene);
    const { width, height } = scene.scale;
    const f = flipButtonRect({ right: width, bottom: height });
    flipButton.setPosition(f.cx, f.cy);
    // v3 M4: the ability button mirrors the flip button on the LEFT edge.
    const a = abilityButtonRect({ x: 0, bottom: height });
    abilityButton.setPosition(a.cx, a.cy);
    // v4-M4: the name sits under the glyph, inside the button circle.
    abilityButtonLabel.setPosition(a.cx, a.cy + 23);
    abilityButtonRing.clear(); // the arc is redrawn per frame; keep placement sane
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
  abilityButton.on('pointerdown', () => handlers.onAbility());
  scene.events.once('shutdown', () => {
    scene.input.off('pointerdown', onDown);
    scene.input.off('pointermove', onMove);
    scene.input.off('pointerup', onUp);
    scene.input.off('pointerupoutside', onUp);
    flipButton.off('pointerdown');
    pauseButton.off('pointerdown');
    abilityButton.off('pointerdown');
    abilityButtonRing.destroy();
    scene.abilityButtonRing = null;
    abilityButtonLabel.destroy();
    scene.abilityButtonLabel = null;
  });

  return { flipButton, pauseButton, abilityButton };
}