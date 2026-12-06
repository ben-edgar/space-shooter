// Pause time-shift helper — pure so it can be tested in Node.
//
// The Game scene keeps all of its timing bookkeeping (dive scheduler base
// time, respawn/game-over delays, invulnerability deadline, wave-card start,
// bullet spark gates, autopilot fire/flip cooldowns) as raw millisecond
// timestamps on the scene/loop clock. That clock keeps running while paused,
// so on resume every timestamp recorded before the pause must be shifted
// forward by the paused duration — otherwise deadlines fire stale, or all at
// once, the moment the game unfreezes.
//
// Phaser's own bookkeeping (timer events, tweens, physics) is frozen instead
// of shifted (time.paused / tweens.pauseAll / physics.pause), so only the
// scene's own timestamps need this helper.

/**
 * Shift every numeric timestamp field of every target by deltaMs.
 * Non-numeric fields (null, undefined, missing) are left untouched, so
 * callers can hand over whole state bags without filtering.
 * @param {Array<{obj: object, keys: string[]}>} targets objects + field names
 * @param {number} deltaMs paused duration in ms
 * @returns {Array<{obj: object, keys: string[]}>} the same targets (chainable)
 */
export function shiftTimestamps(targets, deltaMs) {
  if (!Number.isFinite(deltaMs) || deltaMs === 0) return targets;
  for (const { obj, keys } of targets) {
    for (const key of keys) {
      if (typeof obj[key] === 'number') obj[key] += deltaMs;
    }
  }
  return targets;
}
