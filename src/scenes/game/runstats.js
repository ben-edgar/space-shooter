// Run-stats plumbing (v3-M10): the per-run observables the missions read
// and the Stats screen / recordRunResult fold consume. The Game scene owns
// scene.runStats (created in initRunState); the hooks are one-liners in the
// existing hit/kill/clear paths (wave.js, hits.js, combat.js, cards.js,
// Bullets.spawnOne) and everything funnels through the two helpers here so
// the shape stays in one place.

/**
 * Create a run's observables block (fresh per run).
 * @returns {object}
 */
export function freshRunStats() {
  return {
    bestWave: 0,
    bestSector: 1,
    shotsFired: 0,
    cleanWaves: 0,
    /** Lives lost since this wave started (drives cleanWaves). */
    livesLostThisWave: 0,
    /** Was the CURRENT boss fight hit? (drives bossesClean). */
    bossHitThisFight: false,
    bossesClean: 0,
    bossesKilled: {},
    killsByType: {},
    /** v5-M14: kills that carried the elite flag (folded into the save's
     *  lifetime codex kills['elite'] at every run end). */
    eliteKills: 0,
    /** v5-M13: kills tallied by the enemy's hue at the kill (the recap's
     * "kills by hue" line — hues flip mid-fight, so this is a kill-time read). */
    killsByHue: { magenta: 0, cyan: 0 },
    /** v5-M13: lives lost since the run STARTED (the recap's damage line;
     * livesLostThisWave only covers the current wave). */
    livesLost: 0,
    /** v5-M13: card id -> count for the upgrades-taken recap icons. */
    picks: {},
    /** v5-M13: wall-clock ms the run started (set by setup.js); the
     * snapshot turns it into runSeconds. 0 = unknown (defensive). */
    startedAtMs: 0,
    picksByRarity: {},
  };
}

/**
 * A wave's formation (or boss) is fully cleared: count it toward the
 * clear-a-wave-clean mission when no life was lost that wave, and tally the
 * boss kill (per boss id) — untouched fights also count toward the
 * beat-a-boss-untouched mission. Called once per clear from Game.update's
 * wave-clear branch (guarded there by respawnSince === null).
 * @param {import('../Game.js').default} scene
 */
export function noteWaveCleared(scene) {
  const rs = scene.runStats;
  if (!rs) return;
  if (rs.livesLostThisWave === 0) rs.cleanWaves += 1;
  if (scene.waveIsBoss) {
    // bossIdForWave is pure and can't be null on a boss wave; the guard is
    // only for a mid-wave ?wave= type weirdness.
    const id = scene.waveBossId ?? null;
    if (id) rs.bossesKilled[id] = (rs.bossesKilled[id] ?? 0) + 1;
    if (!rs.bossHitThisFight) rs.bossesClean += 1;
  }
}

/**
 * Snapshot the run's observables for the run-end fold (recordRunResult's
 * runStats input). Pure read — the same snapshot the GameOver payload and
 * the quit-to-Hangar bank carry, so both paths bank identically.
 * @param {import('../Game.js').default} scene
 * @returns {object}
 */
export function runStatsSnapshot(scene) {
  const rs = scene.runStats ?? {};
  return {
    shipId: scene.shipId ?? null,
    bestWave: rs.bestWave ?? 0,
    bestSector: rs.bestSector ?? 1,
    bestChain: scene.chain ? scene.chain.best : 0,
    shardsEarned: scene.shardsEarned ?? 0,
    shotsFired: rs.shotsFired ?? 0,
    abilityUses: scene.abilityUses ?? 0,
    cleanWaves: rs.cleanWaves ?? 0,
    bossesClean: rs.bossesClean ?? 0,
    bossesKilled: rs.bossesKilled ?? {},
    killsByType: rs.killsByType ?? {},
    // v5-M14: the elite kill counter rides the same snapshot.
    eliteKills: rs.eliteKills ?? 0,
    killsByHue: rs.killsByHue ?? { magenta: 0, cyan: 0 },
    livesLost: rs.livesLost ?? 0,
    picks: rs.picks ?? {},
    // v5-M13: the run's wall-clock duration. Paused/wave-card time counts
    // (it is "time played" from the player's seat); the field degrades to 0
    // when startedAtMs is unknown (an old snapshot shape).
    runSeconds: rs.startedAtMs > 0
      ? Math.max(0, Math.round((Date.now() - rs.startedAtMs) / 1000)) : 0,
    picksByRarity: rs.picksByRarity ?? {},
  };
}
