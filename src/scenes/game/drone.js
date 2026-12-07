// The Wing Drone upgrade (M5): sprite creation and the follow-and-fire
// loop (extracted from src/scenes/Game.js unchanged — M2 split).
import {
  DRONE_OFFSET, DRONE_FIRE_MS,
} from '../../logic/runEffects.js';
import { altHueForShot } from '../../logic/hues.js';

/** Create the Wing Drone sprite (idempotent: one drone max). */
export function ensureDrone(scene) {
  if (scene.drone) return;
  scene.drone = scene.add.image(
    scene.player.sprite.x + DRONE_OFFSET.x,
    scene.player.sprite.y + DRONE_OFFSET.y,
    scene.player.textureKey, // the drone is a miniature of the player's ship
  ).setScale(0.45).setDepth(4);
  scene.droneNextShotAt = scene.time.now + DRONE_FIRE_MS;
}

/**
 * Wing Drone (M5): follow the ship at a fixed offset and fire one
 * matching-hue bullet on the DRONE_FIRE_MS clock using the same bullet
 * rules (speed/damage/pierce/homing from the run effects; no spread fan).
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function updateDrone(scene, time) {
  if (!scene.drone) return;
  const s = scene.player.sprite;
  // Ease toward the offset slot instead of snapping (cosmetic follow).
  const tx = s.x + DRONE_OFFSET.x;
  const ty = s.y + DRONE_OFFSET.y;
  scene.drone.setPosition(
    scene.drone.x + (tx - scene.drone.x) * 0.18,
    scene.drone.y + (ty - scene.drone.y) * 0.18);
  // The drone mirrors the ship: tintable hulls follow the player's hue;
  // non-tintable hulls (Prism) keep their painted colors and the drone
  // alternates hues on its OWN shot counter (never touching the main gun's
  // altHue cycle).
  if (scene.player.tintable) scene.drone.setTint(scene.player.hue);
  if (!scene.player.dead && time >= scene.droneNextShotAt) {
    scene.droneNextShotAt = time + DRONE_FIRE_MS;
    const droneHue = scene.player.tintable
      ? scene.player.hue
      : altHueForShot(scene.droneShotIndex++);
    scene.bullets.fire(scene.drone.x, scene.drone.y - 12, droneHue, {
      fan: false,
    });
  }
}