// Fire-cadence bookkeeping (v3 M3): the player's ACTUAL cooldown is the
// derived runEffects.fireCooldownMs divided by the live multipliers that
// are not part of the stacks — Berserk (per life lost) and Executor (kill
// buff stacks). One function owns the merge; every place that can change
// lives or stacks calls it (pick, hit, kill, buff expiry).
/**
 * Recompute scene.player.fireDelayMs from the run effects plus live
 * berserk/executor state. Safe to call any time (cheap).
 * @param {import('../Game.js').default} scene
 */
export function refreshFireRate(scene) {
  const eff = scene.runEffects;
  if (!eff || !scene.player) return;
  const startLives = scene.runStartLives ?? scene.lives.lives;
  const lost = Math.max(0, startLives - scene.lives.lives);
  const execActive = scene.executorStacks > 0 && scene.time.now < scene.executorUntil;
  const exec = execActive ? eff.executorRate * scene.executorStacks : 0;
  scene.player.fireDelayMs = eff.fireCooldownMs
    / (1 + eff.berserkRate * lost + exec);
}

/**
 * Register an enemy kill for the Executor buff: +1 fire-rate stack for
 * executorDurationMs, capped at executorMaxStacks. No-op without Executor.
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function noteExecutorKill(scene, time) {
  const eff = scene.runEffects;
  if (!eff || eff.executorRate <= 0) return;
  if (time >= scene.executorUntil) scene.executorStacks = 0; // expired
  scene.executorStacks = Math.min(
    eff.executorMaxStacks, scene.executorStacks + 1);
  scene.executorUntil = time + eff.executorDurationMs;
  refreshFireRate(scene);
}

/**
 * Drop expired Executor stacks (called from the Game update loop). Resets
 * the fire rate exactly once when the window lapses.
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function tickExecutor(scene, time) {
  if (scene.executorStacks > 0 && time >= scene.executorUntil) {
    scene.executorStacks = 0;
    refreshFireRate(scene);
  }
}

