// Viewport helpers: the base rect for a scene (540x960 centred in the
// EXPAND-mode canvas) plus resize wiring. With Scale.EXPAND the canvas is at
// least the base size on both axes and grows with the parent; scenes lay
// out against the base rect returned here and re-run their layout on every
// 'resize' event so nothing drifts when the window changes.
import { baseRect } from '../logic/layout.js';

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
