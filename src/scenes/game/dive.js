// Dive scheduling: ask the pure scheduler whether a formation enemy dives
// this frame, with which pattern (v3-M8: arc / sweep / pincer), and launch
// it (extracted from src/scenes/Game.js — M2 split).
import { pickDiveCandidates, DIVE_PATTERNS,
  DIVE_PATTERN_FIRST_WAVE } from '../../logic/dive.js';
import { flareTargetX } from '../../logic/abilities.js';
import { effectiveDiverCap } from '../../logic/playfield.js';
import { playfieldDisplayWidth } from '../../ui/viewport.js';

/**
 * v5-M12: open the SHORT pre-dive tell on a chosen diver instead of
 * launching it cold: the enemy hangs in 'pre-diving' for PRE_DIVE_TELL_MS
 * showing a steady glint (drawn in the updateFormation linkFx pass), then
 * behavior.js launches the real dive and files the diveLog entry (the log
 * rides the LAUNCH now — the entries stay in the same seeded order, only
 * 350 ms later). `log` carries the scheduler's gapMs/pattern for the entry.
 * @param {import('../Game.js').default} scene
 * @param {object} enemy the chosen diver (state 'formation')
 * @param {number} targetX the dive's converged x
 * @param {string} pattern 'arc' | 'sweep' | 'pincer'
 * @param {?{gapMs: number, pattern: string}} log diveLog entry payload
 */
function queueDiveTell(scene, enemy, targetX, pattern, log) {
  enemy.state = 'pre-diving';
  enemy.preDive = { targetX, pattern, t: 0, log };
}

/**
 * Ask the pure scheduler whether some formation enemy dives this frame.
 * Gap knobs flow from the current wave config. Draws come from the
 * scheduler's own rng channel and happen only when a dive starts, so the
 * consumed sequence is a pure function of the seed (not the frame rate).
 * From wave DIVE_PATTERN_FIRST_WAVE on the scheduler also draws the dive
 * PATTERN (sweep / pincer join the original arc — src/logic/dive.js); the
 * pattern lands in the diveLog next to the gap/duration draws.
 * @param {import('../Game.js').default} scene
 */
export function maybeStartDive(scene, time) {
  // v3-M11 first-run tutorial: the dive scheduler is GATED while a hint is
  // active (no new dives during slow-mo — the world's threats pause for
  // the lesson). The scheduler's own clocks are untouched: diveNextAt
  // stays where it was, so the first dive after the tutorial starts on the
  // normal schedule.
  if (scene.tutorial && scene.tutorial.active) return;
  const alive = scene.enemies.group.getChildren().filter((e) => e.active);
  // v5-M3 simultaneous-diver cap (waveConfig.maxDivers: 1 / 2 / 3 / 4 at
  // waves <8 / 8 / 16 / 25), scaled by the v5-M5 widthScale so a phone
  // never faces a desktop's diver count in a third of the width:
  // effectiveCap = max(1, round(maxDivers * widthScale(width))). Checked
  // BEFORE the scheduler runs, so nothing is drawn while the cap holds (the
  // ?seed= stream stays a function of the dive sequence, not the frame
  // count). Splitlings (children) dive on their own one-shot paths and
  // don't count; kamikaze dives DO (they are real dives). A pincer pair may
  // momentarily push one past the cap — the pair is a single scheduling
  // decision.
  const maxDivers = effectiveDiverCap(
    scene.waveCfg.maxDivers ?? 1, playfieldDisplayWidth(scene));
  let diving = 0;
  for (const e of alive) {
    // v5-M12: a 'pre-diving' enemy is committed to its dive (the 350 ms
    // tell) — it counts against the cap like a launched diver.
    if ((e.state === 'diving' || e.state === 'pre-diving') && !e.child) diving++;
  }
  if (diving >= maxDivers) return;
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
      // v3-M8: waves before DIVE_PATTERN_FIRST_WAVE pass no pool, so the
      // scheduler draws no pattern and the ?seed= stream is untouched.
      patterns: scene.waveCfg.wave >= DIVE_PATTERN_FIRST_WAVE
        ? DIVE_PATTERNS : null,
    },
  );
  if (result.diveIndex !== null) {
    const enemy = alive[result.diveIndex];
    // v5-M9 Moth Flare: while the decoy is up, every dive converges on the
    // FLARE's x instead of the ship's (the pure flareTargetX predicate in
    // src/logic/abilities.js). Without a flare the ship's x wins, exactly
    // as before.
    const targetX = flareTargetX(scene, time) ?? scene.player.sprite.x;
    // v5-M12: the scheduler's pick no longer launches cold — it opens the
    // short pre-dive tell ('pre-diving'); behavior.js launches the dive
    // PRE_DIVE_TELL_MS later and files the log entry there. The rng draws
    // inside beginDive happen at the launch instead — same seeded order,
    // same seed => same sequence (the wave-seed/daily comparisons hold).
    const pattern = result.pattern ?? 'arc';
    const pendingLog = {
      gapMs: result.nextDiveAt - time,
      durationMs: null,
      pattern,
    };
    queueDiveTell(scene, enemy, targetX, pattern, pendingLog);
    // Pincer (v3-M8): the partner diver opens its tell alongside, converging
    // on the SAME target x from its own side (no log entry — the scheduler
    // decision is one event). A partner that died this frame is simply
    // skipped (the simpler reading: a solo pincer).
    if (result.pairIndex !== null && result.pairIndex !== undefined) {
      const partner = alive[result.pairIndex];
      if (partner && partner !== enemy
        && partner.state === 'formation' && partner.active) {
        queueDiveTell(scene, partner, targetX, pattern, null);
      }
    }
    scene.diveNextAt = result.nextDiveAt;
  }
}
