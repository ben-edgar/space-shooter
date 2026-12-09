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
 * v4-M8: should a "player left" event (visibilitychange → hidden, window
 * blur) auto-pause the run? Pure gate — the scene wiring in
 * src/scenes/game/pause.js builds the context and calls pauseGame() when
 * this returns true (every deadline then rides the existing
 * shiftTimestamps bookkeeping). The player ALWAYS resumes from the pause
 * menu; nothing here may ever auto-resume.
 *
 * Suppressed in:
 *  - any scene other than the live Game run (sceneKey !== 'Game'),
 *  - a run that is not live: already paused, game-over stopping, or the
 *    scene not active (running === false),
 *  - the demo/attract autopilot (attract, demo — ?demo=1 and the Title's
 *    backdrop run),
 *  - the upgrade-draft card screen (cardsOpen — already a modal stop; the
 *    world is frozen for the pick and P is ignored there too, see
 *    togglePause).
 * The tutorial's slow-mo is NOT a suppression: pausing during the tutorial
 * is safe (physics freezes wholesale, the tutorial's world.timeScale is
 * untouched and restored by finishTutorial after the resume).
 *
 * @param {object} ctx
 * @param {string} ctx.sceneKey the scene key ('Game' for a live run)
 * @param {boolean} ctx.running live run: scene active, not paused, not
 *        stopping for game-over
 * @param {boolean} ctx.attract the Title's backdrop run
 * @param {boolean} ctx.demo ?demo=1 autopilot (implies attract in the scene)
 * @param {boolean} ctx.cardsOpen the upgrade-draft card screen is up
 * @param {boolean} ctx.pageHidden document.hidden is true
 * @param {boolean} ctx.focused the window still has focus
 * @returns {boolean} true → open the pause menu
 */
export function shouldAutoPause(ctx) {
  const {
    sceneKey = '', running = false, attract = false, demo = false,
    cardsOpen = false, pageHidden = false, focused = true,
  } = ctx ?? {};
  if (sceneKey !== 'Game') return false;
  if (!running || attract || demo || cardsOpen) return false;
  return pageHidden || !focused;
}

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
    // A target object can legitimately be null while its deadline field
    // would have been meaningful (v4-M8 fix: timeBookkeeping hands over
    // scene.enemyCallout, which is null whenever no callout is live — the
    // M7 review fix made every pause-after-expiry crash on resume).
    if (obj === null || obj === undefined) continue;
    for (const key of keys) {
      if (typeof obj[key] === 'number') obj[key] += deltaMs;
    }
  }
  return targets;
}
