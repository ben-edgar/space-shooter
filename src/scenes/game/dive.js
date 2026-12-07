// Dive scheduling: ask the pure scheduler whether a formation enemy dives
// this frame (extracted from src/scenes/Game.js unchanged — M2 split).
import { pickDiveCandidates } from '../../logic/dive.js';

/**
 * Ask the pure scheduler whether some formation enemy dives this frame.
 * Gap knobs flow from the current wave config. Draws come from the
 * scheduler's own rng channel and happen only when a dive starts, so the
 * consumed sequence is a pure function of the seed (not the frame rate).
 * @param {import('../Game.js').default} scene
 */
export function maybeStartDive(scene, time) {
  const alive = scene.enemies.group.getChildren().filter((e) => e.active);
  const result = pickDiveCandidates(
    alive.map((e, i) => ({
      index: i,
      // Only 'formation'-behavior enemies join the scheduler: snipers
      // never dive (they shoot from the top row) and kamikazes launch
      // their own one-shot straight dive instead of joining the queue.
      state: e.state === 'formation' && e.diveEligible
        ? 'formation' : 'held',
    })),
    time,
    scene.diveNextAt,
    {
      minGapMs: scene.waveCfg.dive.minGapMs,
      maxGapMs: scene.waveCfg.dive.maxGapMs,
      rng: scene.diveRng,
    },
  );
  if (result.diveIndex !== null) {
    const enemy = alive[result.diveIndex];
    const started = scene.enemies.beginDive(enemy, scene.player.sprite.x);
    if (started) {
      scene.diveNextAt = result.nextDiveAt;
      // gapMs/durationMs are the raw scheduler/visual rng draws scaled to
      // ms: identical across boots with the same seed (unlike timestamps).
      scene.diveLog.push({
        gapMs: result.nextDiveAt - time,
        durationMs: enemy.dive ? enemy.dive.duration : null,
      });
    }
  }
}