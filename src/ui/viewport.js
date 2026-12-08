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
