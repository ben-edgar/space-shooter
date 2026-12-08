// Global particle budget (v3-M12, DESIGN: "particle caps ≤150 alive").
//
// Every particle burst in the Game scene goes through explodeCapped(), which
// sums the ALIVE particle counts of every emitter registered on the scene
// (scene.particleEmitters) and emits at most the room left under
// PARTICLE_CAP. When the budget is spent the burst is simply skipped —
// every burst is cosmetic, so dropping one is always safe.
//
// This is Phaser-free on purpose (pure module, unit-tested in Node): it only
// ever calls getAliveParticleCount() and explode() on plain objects.

/** DESIGN contract: at most this many particles alive at once, globally. */
export const PARTICLE_CAP = 150;

/**
 * Total alive particles across a registry of emitters (objects with
 * getAliveParticleCount()). Unknown/missing entries count as 0.
 * @param {Array<{getAliveParticleCount: () => number}>} emitters
 * @returns {number}
 */
export function aliveParticles(emitters) {
  let alive = 0;
  for (const emitter of emitters) {
    if (emitter && typeof emitter.getAliveParticleCount === 'function') {
      alive += emitter.getAliveParticleCount();
    }
  }
  return alive;
}

/**
 * Burst `count` particles from `emitter` under the global cap: emits
 * min(count, PARTICLE_CAP - alive) particles (0 = nothing alive yet for
 * the budget). `x`/`y` are the burst position.
 * @param {object} scene a Game scene carrying `particleEmitters` (the
 *        registry built in scenes/game/setup.js)
 * @param {{explode: (n: number, x?: number, y?: number) => void}} emitter
 * @param {number} count particles the caller WANTS
 * @param {number} x
 * @param {number} y
 * @returns {number} how many particles were actually emitted
 */
export function explodeCapped(scene, emitter, count, x, y) {
  const registry = scene.particleEmitters ?? [];
  const room = PARTICLE_CAP - aliveParticles(registry);
  if (room <= 0 || count <= 0) return 0;
  const n = Math.min(count, room);
  emitter.explode(n, x, y);
  return n;
}