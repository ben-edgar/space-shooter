// Pure wave/score rules, shared by the Game scene. No Phaser here so it can
// be tested in Node. Deliberately tiny for M2; M4 (waves + the hue twist)
// will extend this module.

/** Points awarded per enemy destroyed. */
export const SCORE_PER_KILL = 10;

/** How long after a formation is cleared before the next one flies in (ms). */
export const RESPAWN_DELAY_MS = 800;

/**
 * Respawn gate for the endless-formation loop: true once the delay has
 * elapsed since the formation was cleared. `respawnSince` is null while a
 * formation is still alive (nothing to wait for).
 * @param {number} now scene time in ms (same clock as `respawnSince`)
 * @param {number|null} respawnSince scene time the formation was cleared, or null
 * @param {number} [delayMs] respawn delay; defaults to RESPAWN_DELAY_MS
 * @returns {boolean}
 */
export function shouldRespawn(now, respawnSince, delayMs = RESPAWN_DELAY_MS) {
  if (respawnSince === null) return false;
  return now - respawnSince >= delayMs;
}