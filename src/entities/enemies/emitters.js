// Kill-burst particle emitters for the Enemies manager (extracted from
// src/entities/Enemies.js unchanged — M2 split).
import { HUE_MAGENTA } from '../../logic/hues.js';
import { buildRingTexture } from '../Player.js';

/**
 * Build every emitter the kill FX use (idempotent for the shared textures)
 * and return them for the manager to own.
 * @param {Phaser.Scene} scene
 * @returns {{fx: Phaser.GameObjects.Particles.ParticleEmitter,
 *   embers: Phaser.GameObjects.Particles.ParticleEmitter,
 *   shards: Phaser.GameObjects.Particles.ParticleEmitter,
 *   coneFx: Phaser.GameObjects.Particles.ParticleEmitter}}
 */
export function buildKillEmitters(scene) {
  // Shared one-shot particle emitter for kill bursts (M5 juice: bigger and
  // hue-tinted; the tint is set per kill from the enemy's hue).
  const fx = scene.add.particles(0, 0, 'spark', {
    speed: { min: 90, max: 280 },
    lifespan: 420,
    scale: { start: 1.5, end: 0 },
    alpha: { start: 1, end: 0 },
    tint: HUE_MAGENTA,
    blendMode: 'ADD',
    emitting: false,
  });
  fx.setDepth(5);
  // Lingering embers: a few slow, long-lived sparks so a kill leaves a
  // faint trail instead of vanishing in one frame.
  const embers = scene.add.particles(0, 0, 'spark', {
    speed: { min: 8, max: 40 },
    lifespan: 750,
    scale: { start: 0.8, end: 0 },
    alpha: { start: 0.7, end: 0 },
    tint: HUE_MAGENTA,
    blendMode: 'ADD',
    emitting: false,
  });
  embers.setDepth(5);
  // Shatter boom (M8 cosmetic): line shards flung radially, spun as they
  // fly. Only emitted when boomStyle is 'boom.shatter'.
  const shards = scene.add.particles(0, 0, 'shardline', {
    speed: { min: 130, max: 340 },
    lifespan: 420,
    rotate: { min: 0, max: 360 },
    scale: { start: 1, end: 0.3 },
    alpha: { start: 1, end: 0 },
    blendMode: 'ADD',
    emitting: false,
  });
  shards.setDepth(5);
  // Directional spark cone for the kamikaze's dive-vector explosion (M9):
  // the emitter angle is re-aimed per kill along the dive velocity, then
  // one bounded burst (14 sparks) fires down the cone.
  const coneFx = scene.add.particles(0, 0, 'spark', {
    speed: { min: 150, max: 420 },
    lifespan: 320,
    scale: { start: 1.3, end: 0 },
    alpha: { start: 1, end: 0 },
    tint: HUE_MAGENTA,
    blendMode: 'ADD',
    emitting: false,
  });
  coneFx.setDepth(5);
  // Reuse the hue-flip ring texture for the kill "pop" (idempotent build).
  buildRingTexture(scene);
  return { fx, embers, shards, coneFx };
}