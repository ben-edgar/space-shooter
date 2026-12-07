// The Wing Drone upgrade (M5, v3 M3 multi-drone): sprite creation and the
// follow-and-fire loop. scene.drone stays the LEAD drone (e2e/compat);
// scene.drones holds every live drone — Wing Drone levels add drones and
// Swarm Core merges its own two — each riding a fixed offset behind the
// ship and firing on the shared DRONE_FIRE_MS clock.
import {
  DRONE_OFFSET, DRONE_FIRE_MS,
} from '../../logic/runEffects.js';
import { altHueForShot } from '../../logic/hues.js';

// Each extra drone trails the lead by this offset (a tail, not a wall).
const EXTRA_STEP = { x: -20, y: 8 };

/** Where drone `index` rides relative to the ship. */
export function droneOffsetFor(index) {
  return {
    x: DRONE_OFFSET.x + EXTRA_STEP.x * index,
    y: DRONE_OFFSET.y + EXTRA_STEP.y * index,
  };
}

/** Create the LEAD drone sprite (idempotent: kept for scene.drone compat). */
export function ensureDrone(scene) {
  if (scene.drones && scene.drones.length > 0) return;
  const d = scene.add.image(
    scene.player.sprite.x + DRONE_OFFSET.x,
    scene.player.sprite.y + DRONE_OFFSET.y,
    scene.player.textureKey, // the drone is a miniature of the player's ship
  ).setScale(0.45).setDepth(4);
  scene.drones = [d];
  scene.drone = d;
  scene.droneNextShotAt = scene.time.now + DRONE_FIRE_MS;
}

/**
 * Sync the live drone count to the derived effects (Wing Drone levels and
 * the Swarm Core evolution): spawn extra drones behind the lead or destroy
 * the tail. Called on every pick — stacks only grow during a run, so this
 * almost always adds.
 * @param {import('../Game.js').default} scene
 */
export function refreshDrones(scene) {
  const want = Math.max(0, scene.runEffects.droneCount ?? 0);
  if (want === 0) {
    for (const d of scene.drones ?? []) {
      if (d.active) d.destroy();
    }
    scene.drones = [];
    scene.drone = null;
    return;
  }
  if (!scene.drones || scene.drones.length === 0) {
    ensureDrone(scene);
  }
  while (scene.drones.length < want) {
    const i = scene.drones.length;
    const off = droneOffsetFor(i);
    const lead = scene.drones[0];
    const d = scene.add.image(
      (lead ? lead.x : scene.player.sprite.x) + off.x,
      (lead ? lead.y : scene.player.sprite.y) + off.y,
      scene.player.textureKey,
    ).setScale(0.45).setDepth(4);
    scene.drones.push(d);
  }
  scene.drone = scene.drones[0] ?? null;
}

/**
 * Wing Drone (M5): follow the ship at fixed offsets and fire one
 * matching-hue bullet PER DRONE on the DRONE_FIRE_MS clock using the same
 * bullet rules (speed/pierce/homing from the run effects; drone damage is
 * the run damage plus the Swarm Core bonus; no spread fan).
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function updateDrone(scene, time) {
  const drones = scene.drones;
  if (!drones || drones.length === 0) return;
  const s = scene.player.sprite;
  const due = !scene.player.dead && time >= scene.droneNextShotAt;
  if (due) scene.droneNextShotAt = time + DRONE_FIRE_MS;
  const droneDmg = scene.runEffects.damage
    + (scene.runEffects.droneDamage ?? 0);
  drones.forEach((d, i) => {
    if (!d.active) return;
    // Ease toward the offset slot instead of snapping (cosmetic follow).
    // Offset math inlined (v3 M3 review fix): no per-frame droneOffsetFor
    // allocation per drone in this hot loop.
    const tx = s.x + DRONE_OFFSET.x + EXTRA_STEP.x * i;
    const ty = s.y + DRONE_OFFSET.y + EXTRA_STEP.y * i;
    d.setPosition(d.x + (tx - d.x) * 0.18, d.y + (ty - d.y) * 0.18);
    // The drones mirror the ship: tintable hulls follow the player's hue;
    // non-tintable hulls (Prism) keep their painted colors and the drones
    // alternate hues on their OWN shot counter (never the main gun's).
    if (scene.player.tintable) d.setTint(scene.player.hue);
    if (due) {
      const droneHue = scene.player.tintable
        ? scene.player.hue
        : altHueForShot(scene.droneShotIndex++);
      scene.bullets.fire(d.x, d.y - 12, droneHue, {
        fan: false, dmg: droneDmg,
      });
    }
  });
}