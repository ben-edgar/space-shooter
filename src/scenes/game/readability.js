/* global Phaser */
// v5-M12 readability dim (DESIGN: "Readable in the busiest waves"): while
// enemy bullets fly near the ship, the COSMETIC layers dim slightly so the
// white danger dots stay the loudest thing on screen.
//
// What dims:
// - the sector backdrop motif (scene.motifDim, read by backdropMotif's
//   per-frame alpha writes — zero extra objects),
// - every registered particle emitter (scene.particleEmitters — one
//   setAlpha each; the emitter's own alpha multiplies its whole render,
//   alive particles included).
// What NEVER dims: enemy bullets, player bullets, enemies, HUD — the dim
// only ever scales the cosmetics DOWN, and lifts back to 1 the moment the
// nearest bullet leaves the radius.
//
// Cost (perf spec): one loop over the bullet group (no allocation —
// nearestDistanceTo) + one loop over <= ~15 emitters + a couple of field
// writes per frame. The pure math (radius, smoothstep curve, dim factor)
// lives in src/logic/readability.js, unit-tested in Node.
import {
  PROX_BULLET_RADIUS_PX, PROX_MOTIF_DIM, PROX_PARTICLE_DIM,
  dangerFromDistance, dimFactor,
} from '../../logic/readability.js';

/**
 * Recompute the danger level from the nearest enemy bullet and apply the
 * dim. Call once per frame from Game.update (after enemyBullets.update, so
 * the distances are this frame's).
 * @param {import('../Game.js').default} scene
 */
export function updateReadability(scene) {
  let danger = 0;
  if (!scene.player.dead && scene.enemyBullets) {
    const px = scene.player.sprite.x;
    const py = scene.player.sprite.y;
    const dist = scene.enemyBullets.nearestDistanceTo(px, py);
    danger = dangerFromDistance(dist, PROX_BULLET_RADIUS_PX);
  }
  scene.proxDanger = danger;
  // The motif: backdropMotif's per-frame alpha writes multiply by this.
  scene.motifDim = dimFactor(danger, PROX_MOTIF_DIM);
  // The particle emitters: scale each emitter's alpha from its OWN base
  // (captured once — a future emitter that ships with alpha < 1 keeps its
  // headroom instead of being pinned to 1).
  const pDim = dimFactor(danger, PROX_PARTICLE_DIM);
  const emitters = scene.particleEmitters ?? [];
  for (let i = 0; i < emitters.length; i++) {
    const em = emitters[i];
    if (!em || typeof em.setAlpha !== 'function') continue;
    if (em.readabilityBaseAlpha === undefined) {
      em.readabilityBaseAlpha = em.alpha;
    }
    em.setAlpha(em.readabilityBaseAlpha * pDim);
  }
}