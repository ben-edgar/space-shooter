// Viewport helpers: the playfield rect for a scene (v3 M1a: full canvas
// width, 960 tall, centred) and the legacy base rect (menus only), plus
// resize wiring. With Scale.EXPAND the canvas is at least the base size on
// both axes and grows with the parent; gameplay lays out against the
// playfield rect returned here and re-runs its layout on every 'resize'
// event so nothing drifts when the window changes.
import { baseRect } from '../logic/layout.js';
import { playfieldRect } from '../logic/playfield.js';

/**
 * The base rect for a scene's current canvas size.
 * @param {Phaser.Scene} scene
 * @returns {{x: number, y: number, width: number, height: number,
 *            cx: number, right: number, bottom: number}}
 */
export function baseOf(scene) {
  return baseRect(scene.scale.width, scene.scale.height);
}

/**
 * The playfield rect for a scene's current canvas size (v3 M1a): FULL canvas
 * width, 960 px tall, vertically centred. All gameplay (ship, bullets,
 * formations, dives, shards, drone, HUD) lays out against this; only menus
 * and upgrade cards still use baseOf.
 * @param {Phaser.Scene} scene
 * @returns {{x: number, y: number, width: number, height: number,
 *            cx: number, right: number, bottom: number}}
 */
export function playfieldOf(scene) {
  return playfieldRect(scene.scale.width, scene.scale.height);
}

/**
 * The playfield's ON-SCREEN (CSS px) width (v5-M5). The canvas never goes
 * below the 540-px base (Scale.EXPAND), but on a phone it is squeezed into
 * a narrower viewport, so the world is physically smaller than 540 px there.
 * v5-M5's narrow-pillar split and bullet-density scale key off THIS width,
 * not the 540-px-min game width: it is what the player actually sees. Falls
 * back to the game width when the canvas has no layout box (tests/Node).
 * @param {Phaser.Scene} scene
 * @returns {number} on-screen playfield width in CSS px
 */
export function playfieldDisplayWidth(scene) {
  const rect = scene.game?.canvas?.getBoundingClientRect?.();
  if (rect && rect.width > 0) return rect.width;
  return scene.scale.width;
}

/**
 * Run `handler` on every scale-manager resize, and unregister it on scene
 * shutdown so a restarted scene never accumulates stale listeners.
 * @param {Phaser.Scene} scene
 * @param {() => void} handler
 */
export function onViewportResize(scene, handler) {
  scene.scale.on('resize', handler);
  scene.events.once('shutdown', () => {
    scene.scale.off('resize', handler);
  });
}
