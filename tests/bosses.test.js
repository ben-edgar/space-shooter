// v3-M6 tests: the boss framework and Twin Gate — pure data and pure
// helpers only (src/logic/bosses.js). No Phaser, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BOSS_DEFS, BOSS_ROTATION, BOSS_WARNING_MS, BOSS_TELEGRAPH_MS,
  BOSS_LOOP_HP_STEP, BOSS_BASE_HP_MUL, BOSS_PASSED_HP_STEP, bossHpMul,
  BOSS_FLYIN_MS, BOSS_DEATH_MS, BOSS_SLOWMO_MS, BOSS_PHASE_BEAT_MS,
  BOSS_SHIELD_CYCLE_MS, BOSS_SHIELD_EXPOSURE_MS, BOSS_SWAP_INTERVAL_MS,
  BOSS_SWAP_WARNING_MS, BOSS_HINTS, BOSS_KEY_TO_ID,
  isBossWave, bossIndexForWave, bossLoopForWave, bossIdForWave,
  bossForWave, bossLoopScale, partHpFor, romanNumeral, bossLoopSuffix,
  bossHintForWave, bossNameForWave, waveForBossId,
  phaseThresholds, phaseThresholdsRescaled, phaseIndexForFrac,
  phasePipFractions,
  radialAngles, radialOffsetDeg, volleyOffsetDeg, offsetAimVelocities,
  alternateHue, segmentHuesFor, shieldCycleHue, hueSwapState,
  sweepGapCenter, sweepWallXs, sweepGapSpan, columnXsForEvent,
} from '../src/logic/bosses.js';
import { HUE_MAGENTA, HUE_CYAN } from '../src/logic/hues.js';

test('boss waves are the multiples of 5 from wave 5 on', () => {
  for (const w of [1, 2, 4, 6, 7, 9, 11, 14, 16]) {
    assert.equal(isBossWave(w), false, `wave ${w} is not a boss wave`);
  }
  for (const w of [5, 10, 15, 20, 995]) {
    assert.equal(isBossWave(w), true, `wave ${w} is a boss wave`);
  }
  assert.equal(isBossWave(0), false);
  assert.equal(isBossWave(-5), false);
  assert.equal(isBossWave(NaN), false);
});

test('bossIndexForWave is wave/5 - 1, -1 for non-boss waves', () => {
  assert.equal(bossIndexForWave(5), 0);
  assert.equal(bossIndexForWave(10), 1);
  assert.equal(bossIndexForWave(15), 2);
  assert.equal(bossIndexForWave(20), 3);
  assert.equal(bossIndexForWave(6), -1);
});

test('the rotation is the eight bosses of v5-M8 — wave/5 - 1 mod 8', () => {
  assert.equal(BOSS_ROTATION.length, 8);
  assert.deepEqual(BOSS_ROTATION, ['twinGate', 'warden', 'hiveQueen',
    'eclipse', 'loom', 'mirror', 'coil', 'conductor']);
  assert.equal(bossIdForWave(5), 'twinGate');
  assert.equal(bossIdForWave(10), 'warden');
  assert.equal(bossIdForWave(15), 'hiveQueen');
  assert.equal(bossIdForWave(20), 'eclipse');
  assert.equal(bossIdForWave(25), 'loom');
  assert.equal(bossIdForWave(30), 'mirror');
  assert.equal(bossIdForWave(35), 'coil');
  assert.equal(bossIdForWave(40), 'conductor');
  // Wave 45 starts the loop: Twin Gate again.
  assert.equal(bossIdForWave(45), 'twinGate');
  for (const w of [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 80, 85]) {
    const i = bossIndexForWave(w);
    assert.equal(bossIdForWave(w), BOSS_ROTATION[i % 8]);
    assert.equal(bossForWave(w), BOSS_DEFS[BOSS_ROTATION[i % 8]]);
  }
  assert.equal(bossIdForWave(6), null);
  assert.equal(bossForWave(6), null);
  assert.equal(bossForWave(1), null);
});

test('bossLoopForWave counts full rotation loops (v5-M8: the loop starts at 45)', () => {
  assert.equal(bossLoopForWave(5), 0);
  assert.equal(bossLoopForWave(15), 0);
  assert.equal(bossLoopForWave(40), 0); // the last wave of rotation 1
  assert.equal(bossLoopForWave(45), 1);
  assert.equal(bossLoopForWave(80), 1); // the last wave of rotation 2
  assert.equal(bossLoopForWave(85), 2);
  assert.equal(bossLoopForWave(6), 0); // non-boss: no loop
});

test('bossLoopScale: +60% per completed rotation loop (v5-M3), x1 inside rotation 1', () => {
  assert.equal(bossLoopScale(6), 1); // non-boss waves never scale
  assert.equal(bossLoopScale(5), 1); // the first boss is unscaled
  // The full first rotation (waves 5..40) is eight DIFFERENT bosses at x1.
  assert.equal(bossLoopScale(10), 1);
  assert.equal(bossLoopScale(15), 1);
  assert.equal(bossLoopScale(40), 1);
  // Loop 2 (waves 45..80) lands at x1.6, loop 3 (85..120) at x2.2,
  // loop 4 (125..) at x2.8 (v5-M3 raised the step from +30% to +60%).
  assert.ok(Math.abs(bossLoopScale(45) - 1.6) < 1e-9);
  assert.ok(Math.abs(bossLoopScale(80) - 1.6) < 1e-9);
  assert.ok(Math.abs(bossLoopScale(85) - 2.2) < 1e-9);
  assert.ok(Math.abs(bossLoopScale(125) - 2.8) < 1e-9);
});

test('v5-M3: bossHpMul = 1.6 base, x1.35 per passed boss, +60% per loop', () => {
  assert.equal(BOSS_BASE_HP_MUL, 1.6);
  assert.equal(BOSS_PASSED_HP_STEP, 0.35);
  assert.equal(BOSS_LOOP_HP_STEP, 0.60);
  // Every boss starts at x1.6, and the 4th boss of a run (3 already
  // passed) is 1.6 x 1.35^3 = x3.94 — about 2.5x the first, the DESIGN's
  // "much tougher every time" contract.
  assert.ok(Math.abs(bossHpMul(0, 1) - 1.6) < 1e-9);
  assert.ok(Math.abs(bossHpMul(1, 1) - 1.6 * 1.35) < 1e-9);
  assert.ok(Math.abs(bossHpMul(3, 1) - 1.6 * Math.pow(1.35, 3)) < 1e-9);
  // Loop term: x1 on the first rotation, +60% per loop after it.
  assert.ok(Math.abs(bossHpMul(0, 2) - 1.6 * 1.6) < 1e-9);
  assert.ok(Math.abs(bossHpMul(0, 3) - 1.6 * 2.2) < 1e-9);
  // Defensive: loop < 1 clamps to the x1 term; negative passes clamp to 0.
  assert.ok(Math.abs(bossHpMul(0, 0) - 1.6) < 1e-9);
  assert.ok(Math.abs(bossHpMul(-2, 1) - 1.6) < 1e-9);
  // Wiring identity: the scene composes bossHpMul(0, loop+1) from the same
  // 0-based loop rule the suffix and bossLoopScale use.
  for (const w of [5, 10, 15, 40, 45, 50, 85, 125]) {
    assert.ok(Math.abs(bossHpMul(0, bossLoopForWave(w) + 1)
      - BOSS_BASE_HP_MUL * bossLoopScale(w)) < 1e-9, `wave ${w}`);
  }
});

test('partHpFor rounds the scaled hp (12 pylons x1.6 = 19, core x1.6 = 32)', () => {
  assert.equal(partHpFor(12, 1), 12);
  assert.equal(partHpFor(12, bossLoopScale(45)), 19);
  assert.equal(partHpFor(20, bossLoopScale(45)), 32);
  assert.equal(partHpFor(30, bossLoopScale(45)), 48); // Warden core x1.6
  assert.equal(partHpFor(5, 1.6), 8); // Queen segment 5 x1.6 rounds to 8
  assert.equal(partHpFor(12, 0), 1); // never below 1
});

test('Twin Gate matches DESIGN v3-M6: 12/12 pylons, 20 core, 25 shards + 500', () => {
  const def = BOSS_DEFS.twinGate;
  assert.equal(def.id, 'twinGate');
  assert.equal(def.name, 'TWIN GATE');
  assert.equal(def.pylons.hp, 12);
  assert.equal(def.core.hp, 20);
  assert.equal(def.attacks.pylonVolley.shots, 3);
  assert.equal(def.attacks.coreRadial.count, 12);
  assert.equal(def.attacks.coreRadial.intervalMs, 4000); // a ring every 4 s
  assert.equal(def.payout.shards, 25);
  assert.equal(def.payout.score, 500);
});

test('telegraph and warning timings follow DESIGN (400 ms flash, v4-M6 2.6 s card)', () => {
  assert.equal(BOSS_TELEGRAPH_MS, 400);
  // v4-M6: the WARNING card grew 1.5 s → 2.6 s to carry the name + hint.
  assert.equal(BOSS_WARNING_MS, 2600);
  assert.equal(BOSS_FLYIN_MS, 1200);
  assert.equal(BOSS_LOOP_HP_STEP, 0.60); // v5-M3: was 0.30
  assert.equal(BOSS_DEATH_MS, 800);
  assert.equal(BOSS_SLOWMO_MS, 500);
  // Every Twin Gate attack telegraphs at least as long as the flash.
  const def = BOSS_DEFS.twinGate;
  assert.ok(def.attacks.pylonVolley.intervalMs > BOSS_TELEGRAPH_MS);
  assert.ok(def.attacks.coreRadial.intervalMs > BOSS_TELEGRAPH_MS);
});

test('THE WARDEN matches DESIGN v3-M6: 16 shield / 30 core, 2 s cycle + gap, 35 + 750', () => {
  const def = BOSS_DEFS.warden;
  assert.equal(def.id, 'warden');
  assert.equal(def.name, 'THE WARDEN');
  assert.equal(def.shield.hp, 16);
  assert.equal(def.core.hp, 30);
  // The shield cycles every 2 s and the break leaves a 2 s core gap.
  assert.equal(def.shield.cycleMs, 2000);
  assert.equal(BOSS_SHIELD_CYCLE_MS, 2000);
  assert.equal(def.shield.exposureMs, 2000);
  assert.equal(BOSS_SHIELD_EXPOSURE_MS, 2000);
  // Attacks: sweep walls and falling columns, both telegraphed longer
  // than the flash and offset from each other (a dodge window between).
  assert.ok(def.attacks.sweep.intervalMs > BOSS_TELEGRAPH_MS);
  assert.ok(def.attacks.columns.intervalMs > BOSS_TELEGRAPH_MS);
  assert.notEqual(def.attacks.sweep.intervalMs, def.attacks.columns.intervalMs);
  assert.equal(def.attacks.columns.fractions.length, 5);
  assert.equal(def.payout.shards, 35);
  assert.equal(def.payout.score, 750);
});

test('HIVE QUEEN matches DESIGN v3-M6: 4x5 segments, 25 core, 6 s broods, 45 + 1000', () => {
  const def = BOSS_DEFS.hiveQueen;
  assert.equal(def.id, 'hiveQueen');
  assert.equal(def.name, 'HIVE QUEEN');
  assert.equal(def.segments.count, 4);
  assert.equal(def.segments.hp, 5);
  assert.equal(def.core.hp, 25);
  // The brood arrives every 6 s; the core swaps hue every 3 s with a
  // 700 ms colour-warning flash.
  assert.equal(def.attacks.splitlings.intervalMs, 6000);
  assert.equal(def.attacks.hueSwap.intervalMs, 3000);
  assert.equal(BOSS_SWAP_INTERVAL_MS, 3000);
  assert.equal(def.attacks.hueSwap.warningMs, 700);
  assert.equal(BOSS_SWAP_WARNING_MS, 700);
  assert.equal(def.payout.shards, 45);
  assert.equal(def.payout.score, 1000);
});

test('the payout table follows the DESIGN curves (old three + v5-M8 five)', () => {
  assert.deepEqual(
    BOSS_ROTATION.map((id) => BOSS_DEFS[id].payout),
    [
      { shards: 25, score: 500 },
      { shards: 35, score: 750 },
      { shards: 45, score: 1000 },
      { shards: 45, score: 1000 }, // eclipse
      { shards: 50, score: 1100 }, // loom
      { shards: 55, score: 1200 }, // mirror
      { shards: 60, score: 1300 }, // coil
      { shards: 65, score: 1400 }, // conductor
    ]);
});

test('v5-M8: the five new boss defs (ECLIPSE, LOOM, MIRROR, COIL, CONDUCTOR all real)', () => {
  // ECLIPSE (task 2): orbs 14/14 + core 22, its OWN behavior (no pattern
  // field — the entity runs it by id), count-gated phase thresholds.
  const eclipse = BOSS_DEFS.eclipse;
  assert.equal(eclipse.name, 'ECLIPSE');
  assert.equal(eclipse.pattern, undefined);
  assert.equal(eclipse.orbs.hp, 14);
  assert.equal(eclipse.core.hp, 22);
  assert.equal(eclipse.phases.rule, 'eclipse');
  // THE LOOM (task 2): frame 10 + core 26, its own behavior.
  assert.equal(BOSS_DEFS.loom.name, 'THE LOOM');
  assert.equal(BOSS_DEFS.loom.pattern, undefined);
  assert.equal(BOSS_DEFS.loom.frame.hp, 10);
  assert.equal(BOSS_DEFS.loom.core.hp, 26);
  assert.equal(BOSS_DEFS.loom.cut.exposeAt, 3);
  assert.equal(BOSS_DEFS.loom.cut.regrowMs, 6000);
  // MIRROR SENTINEL (task 3): shield 12 + core 24, its own behavior —
  // the wrong-hue REFLECT rule, the 700 ms hue telegraph and the
  // crack-gated phase rule (rule: 'mirror').
  assert.equal(BOSS_DEFS.mirror.name, 'MIRROR SENTINEL');
  assert.equal(BOSS_DEFS.mirror.pattern, undefined);
  assert.equal(BOSS_DEFS.mirror.shield.hp, 12);
  assert.equal(BOSS_DEFS.mirror.core.hp, 24);
  assert.equal(BOSS_DEFS.mirror.phases.rule, 'mirror');
  assert.ok(BOSS_DEFS.mirror.attacks.fan.shots > 0);
  assert.ok(BOSS_DEFS.mirror.attacks.radial.count > 0);
  // COIL SERPENT (task 3): 4 hp × 7 segments + head 16, its own winding
  // behavior — the count-gated phase rule (rule: 'coil').
  assert.equal(BOSS_DEFS.coil.name, 'COIL SERPENT');
  assert.equal(BOSS_DEFS.coil.pattern, undefined);
  assert.equal(BOSS_DEFS.coil.segments.count, 7);
  assert.equal(BOSS_DEFS.coil.segments.hp, 4);
  assert.equal(BOSS_DEFS.coil.core.hp, 16);
  assert.equal(BOSS_DEFS.coil.phases.rule, 'coil');
  assert.ok(BOSS_DEFS.coil.path.trailGapMs > 0);
  assert.ok(BOSS_DEFS.coil.path.maxYRatio < 0.6,
    'the coil path must never camp the ship row');
  // THE CONDUCTOR (task 4): shield 14 cycling + core 24, its own
  // bar-grid behavior — the crack/fall-gated phase rule (rule:
  // 'conductor') and a grid-driven attack set (no intervals: the bar
  // grid IS the clock).
  assert.equal(BOSS_DEFS.conductor.name, 'THE CONDUCTOR');
  assert.equal(BOSS_DEFS.conductor.pattern, undefined);
  assert.equal(BOSS_DEFS.conductor.shield.hp, 14);
  assert.equal(BOSS_DEFS.conductor.core.hp, 24);
  assert.equal(BOSS_DEFS.conductor.phases.rule, 'conductor');
  assert.equal(BOSS_DEFS.conductor.shield.hueCycleBars, 2);
  assert.ok(BOSS_DEFS.conductor.grid.bpm > 0);
  assert.ok(BOSS_DEFS.conductor.attacks.tellMs >= 400,
    'the volley telegraph floor must be ≥ 400 ms (DESIGN)');
  assert.ok(BOSS_DEFS.conductor.attacks.fan.shots > 0);
  assert.ok(BOSS_DEFS.conductor.attacks.radial.count > 0);
  assert.notEqual(BOSS_DEFS.conductor.layout, BOSS_DEFS.warden.layout);
  for (const id of BOSS_ROTATION) {
    const def = BOSS_DEFS[id];
    assert.equal(def.id, id);
    assert.ok(Array.isArray(def.phases.thresholds));
    assert.equal(def.phases.thresholds.length, 2);
    const [t1, t2] = def.phases.thresholds;
    assert.ok(t1 > t2 && t2 > 0 && t1 < 1, `${id}: descending thresholds`);
  }
  // The old three and the five task-2/3/4 bosses keep their ids (no
  // `pattern` field — the entity runs them by id).
  for (const id of ['twinGate', 'warden', 'hiveQueen',
    'eclipse', 'loom', 'mirror', 'coil', 'conductor']) {
    assert.equal(BOSS_DEFS[id].pattern, undefined);
  }
});

test('v5-M8 phases: thresholds, the pure phase index and the bar pips', () => {
  // Twin Gate: pylons 12+12 = 24 outer vs a 20 core — phase 1 opens at
  // the full core (20/44), phase 2 at half of it (10/44).
  const [t1, t2] = phaseThresholds(24, 20);
  assert.ok(Math.abs(t1 - 20 / 44) < 1e-9);
  assert.ok(Math.abs(t2 - 10 / 44) < 1e-9);
  assert.equal(phaseIndexForFrac(1, [t1, t2]), 0); // full hp: phase 0
  assert.equal(phaseIndexForFrac(0.5, [t1, t2]), 0); // above t1
  assert.equal(phaseIndexForFrac(t1, [t1, t2]), 1); // AT the boundary counts
  assert.equal(phaseIndexForFrac(0.3, [t1, t2]), 1);
  assert.equal(phaseIndexForFrac(t2, [t1, t2]), 2);
  assert.equal(phaseIndexForFrac(0, [t1, t2]), 2);
  // Defensive: junk thresholds degrade to phase 0; a Warden shield
  // restore (fraction back up) never lowers the caller's monotonic index
  // — the pure function just reports the fraction's phase.
  assert.equal(phaseIndexForFrac(0.5, []), 0);
  assert.equal(phaseIndexForFrac(0.5, [0.9, 0.2]), 1);
  // The RESCALED thresholds use the fight's real (rounded) part max hp,
  // so the beat fires EXACTLY when the armour falls: Twin Gate at x1.6
  // runs 19+19 pylons + 32 core — the unscaled 20/44 would miss the
  // 32/70 armour-down fraction by a hair; 32/70 nails it.
  const scaled = phaseThresholdsRescaled(BOSS_DEFS.twinGate, 32, 70);
  assert.equal(scaled.length, 2);
  assert.ok(Math.abs(scaled[0] - 32 / 70) < 1e-9);
  assert.equal(phaseIndexForFrac(32 / 70, scaled), 1); // armour down: phase 1
  assert.equal(phaseIndexForFrac(31 / 70, scaled), 1);
  assert.equal(phaseIndexForFrac(16 / 70, scaled), 2); // half core: phase 2
  assert.equal(phaseIndexForFrac(70 / 70, scaled), 0);
  // Defensive: no phases declared / no core → no thresholds.
  assert.deepEqual(phaseThresholdsRescaled({ id: 'x' }, 10, 20), []);
  assert.deepEqual(phaseThresholdsRescaled(BOSS_DEFS.twinGate, 0, 70), []);
  assert.deepEqual(phaseThresholdsRescaled(BOSS_DEFS.twinGate, 90, 70), []);
  // Pips: ascending bar fractions on the armour→core boundary and the
  // core's halfway mark (the bar draws segments phase-grouped).
  const pips = phasePipFractions(BOSS_DEFS.twinGate);
  assert.equal(pips.length, 2);
  assert.ok(Math.abs(pips[0] - 24 / 44) < 1e-9);
  assert.ok(Math.abs(pips[1] - (24 / 44 + 10 / 44)) < 1e-9);
  assert.ok(pips[0] < pips[1] && pips[1] < 1);
  // Every rotation boss yields two in-range, ascending pips.
  for (const id of BOSS_ROTATION) {
    const p = phasePipFractions(BOSS_DEFS[id]);
    assert.equal(p.length, 2, id);
    assert.ok(p[0] > 0 && p[0] < p[1] && p[1] < 1, `${id}: ${p}`);
  }
  // And the beat length is the DESIGN's ~600 ms.
  assert.equal(BOSS_PHASE_BEAT_MS, 600);
});

test('v5-M8: the ?boss= keys map to boss ids and their rotation waves', () => {
  assert.deepEqual(Object.keys(BOSS_KEY_TO_ID).sort(), [
    'coil', 'conductor', 'eclipse', 'loom', 'mirror', 'queen',
    'twin', 'warden',
  ]);
  assert.equal(BOSS_KEY_TO_ID.twin, 'twinGate');
  assert.equal(BOSS_KEY_TO_ID.queen, 'hiveQueen');
  for (const [key, id] of Object.entries(BOSS_KEY_TO_ID)) {
    assert.ok(BOSS_ROTATION.includes(id), `${key}: a rotation boss`);
    assert.equal(waveForBossId(id), (BOSS_ROTATION.indexOf(id) + 1) * 5);
  }
  assert.equal(waveForBossId('eclipse'), 20);
  assert.equal(waveForBossId('conductor'), 40);
  assert.equal(waveForBossId('twinGate'), 5);
  assert.equal(waveForBossId('nope'), null);
  assert.equal(waveForBossId(null), null);
});

test('alternateHue / shieldCycleHue: even magenta, odd cyan, any integer', () => {
  assert.equal(alternateHue(0), HUE_MAGENTA);
  assert.equal(alternateHue(1), HUE_CYAN);
  assert.equal(alternateHue(2), HUE_MAGENTA);
  assert.equal(alternateHue(-1), HUE_CYAN); // negative steps count back
  assert.equal(shieldCycleHue(0), HUE_MAGENTA);
  assert.equal(shieldCycleHue(1), HUE_CYAN);
  assert.equal(shieldCycleHue(7), HUE_CYAN);
  assert.equal(shieldCycleHue(8), HUE_MAGENTA);
});

test('segmentHuesFor(4) alternates M, C, M, C around the core', () => {
  assert.deepEqual(segmentHuesFor(4),
    [HUE_MAGENTA, HUE_CYAN, HUE_MAGENTA, HUE_CYAN]);
  assert.deepEqual(segmentHuesFor(2), [HUE_MAGENTA, HUE_CYAN]);
  assert.deepEqual(segmentHuesFor(0), []);
  // No two NEIGHBOURS share a hue (wrapping around the core included).
  const hues = segmentHuesFor(4);
  for (let i = 0; i < 4; i++) {
    assert.notEqual(hues[i], hues[(i + 1) % 4]);
  }
});

test('hueSwapState: swap every 3 s, warning flash in the last 700 ms', () => {
  const s0 = hueSwapState(0, 3000, 700);
  assert.equal(s0.swaps, 0);
  assert.equal(s0.hueIndex, 0);
  assert.equal(s0.nextHueIndex, 1);
  assert.equal(s0.warning, false);
  assert.equal(s0.msToSwap, 3000);
  // 2.2 s in: still settled; the window opens at 2.3 s (3000 - 700) and
  // runs until the swap lands at 3 s...
  assert.equal(hueSwapState(2200, 3000, 700).warning, false);
  assert.equal(hueSwapState(2300, 3000, 700).warning, true);
  const warn = hueSwapState(2400, 3000, 700);
  assert.equal(warn.warning, true);
  assert.equal(warn.msToSwap, 600);
  // ...and the swap lands exactly at 3 s: swaps 1, hue index 1.
  const s1 = hueSwapState(3000, 3000, 700);
  assert.equal(s1.swaps, 1);
  assert.equal(s1.hueIndex, 1);
  assert.equal(s1.nextHueIndex, 0);
  const s4 = hueSwapState(8400, 3000, 700);
  assert.equal(s4.swaps, 2);
  assert.equal(s4.hueIndex, 0); // back to magenta after two swaps
  assert.equal(s4.warning, true); // the NEXT warning window (8.3-9 s)
  // Negative/zero elapsed clamps to the start of the schedule.
  assert.equal(hueSwapState(-500, 3000, 700).swaps, 0);
});

test('sweepGapCenter ping-pongs across the field, staying inside bounds', () => {
  const x0 = 30;
  const x1 = 510;
  const legs = 3; // volleysPerSweep 6 → 3 walls each way
  for (let i = 0; i <= 12; i++) {
    const c = sweepGapCenter(i, x0, x1, 6);
    assert.ok(c >= x0 - 1e-9 && c <= x1 + 1e-9, `volley ${i} in bounds`);
  }
  // Deterministic and MOVING: consecutive walls differ, and the walk
  // turns around at the ends instead of wrapping.
  assert.equal(sweepGapCenter(0, x0, x1, 6), x0);
  assert.equal(sweepGapCenter(3, x0, x1, 6), x1);
  assert.equal(sweepGapCenter(6, x0, x1, 6), x0); // the walk repeats
  assert.notEqual(sweepGapCenter(1, x0, x1, 6), sweepGapCenter(0, x0, x1, 6));
});

test('sweepWallXs leaves exactly one open gap of at least the spacing', () => {
  const xs = sweepWallXs(30, 510, 52, 270, 34);
  assert.ok(xs.length >= 6); // a real wall, not a trickle
  // Ascending, within bounds, and nothing inside the gap.
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1]);
  assert.ok(xs.every((x) => Math.abs(x - 270) >= 34));
  // The hole in the wall is at least one spacing wide (dodgeable by the
  // player, whose hull is far narrower).
  let maxGap = 0;
  for (let i = 1; i < xs.length; i++) {
    maxGap = Math.max(maxGap, xs[i] - xs[i - 1]);
  }
  assert.ok(maxGap >= 52, `gap ${maxGap} >= spacing`);
  // And it is the ONLY hole: exactly one step is wider than the spacing.
  let wideSteps = 0;
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] - xs[i - 1] > 52 + 0.001) wideSteps += 1;
  }
  assert.equal(wideSteps, 1);
});

test('sweepGapSpan is the real open interval around the gap centre (v4-M11)', () => {
  // The Warden's real numbers: 52 px spacing, 34 px exclusion half-width.
  const x0 = 26;
  const x1 = 514;
  const spacing = 52;
  const half = 34;
  for (let v = 0; v < 6; v++) {
    const c = sweepGapCenter(v, x0, x1, 6);
    const span = sweepGapSpan(x0, x1, spacing, c, half);
    // Bounds and shape: a real interval around the centre (end volleys
    // sit ON a wall bound, so the centre may coincide with an edge).
    assert.ok(span.left >= x0 - 1e-9 && span.right <= x1 + 1e-9);
    assert.ok(span.left <= c && c <= span.right,
      `volley ${v} centres the span`);
    assert.equal(span.width, span.right - span.left);
    // The lane always reaches the exclusion zone's edge WITHIN the wall
    // (or the wall bound, whichever comes first — an end volley hangs
    // half its zone off the field), and never claims more than zone +
    // one spacing (the grid cannot open more than one extra step).
    assert.ok(c - span.left >= Math.min(half, c - x0) - 1e-9,
      `volley ${v} left reaches the zone`);
    assert.ok(span.right - c >= Math.min(half, x1 - c) - 1e-9,
      `volley ${v} right reaches the zone`);
    assert.ok(span.width <= 2 * half + spacing + 1e-9,
      `volley ${v} lane ${span.width} <= zone + spacing`);
    // The span ends are ACTUAL bullets (or the wall bounds), and no
    // bullet sits inside the span: the lane always matches the wall.
    const xs = sweepWallXs(x0, x1, spacing, c, half);
    assert.ok(xs.every((x) => x <= span.left + 1e-9 || x >= span.right - 1e-9),
      `volley ${v} no bullet inside the lane`);
  }
  // The DESIGN's ~96 px: on the def's numbers the average opening over a
  // full crossing lands in the high 80s-to-100s band (two of six volleys
  // hug a wall bound and open only half a zone there).
  let sum = 0;
  for (let v = 0; v < 6; v++) {
    const c = sweepGapCenter(v, x0, x1, 6);
    sum += sweepGapSpan(x0, x1, spacing, c, half).width;
  }
  const avg = sum / 6;
  assert.ok(avg >= 80 && avg <= 110, `avg opening ${avg} ~ 96`);
  // Degenerate input: no bullets at all → the whole wall is the gap.
  const wide = sweepGapSpan(0, 100, 500, 50, 34);
  assert.deepEqual(wide, { left: 0, right: 100, width: 100 });
});

test('columnXsForEvent rains on two FIXED columns, rotating the pair', () => {
  const fractions = [0.18, 0.34, 0.5, 0.66, 0.82];
  const a = columnXsForEvent(0, 0, 540, fractions);
  const b = columnXsForEvent(1, 0, 540, fractions);
  assert.equal(a.length, 2);
  assert.deepEqual(a, [540 * 0.18, 540 * 0.34]);
  // The next event shifts the pair; every column gets hit within 3 events.
  assert.notDeepEqual(a, b);
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    for (const x of columnXsForEvent(i, 0, 540, fractions)) seen.add(x);
  }
  assert.equal(seen.size, 5);
  // Resizing the field re-projects the same fractions.
  const wide = columnXsForEvent(0, 100, 800, fractions);
  assert.deepEqual(wide, [100 + 800 * 0.18, 100 + 800 * 0.34]);
});

test('radialAngles spreads a ring evenly (12 shots = 30 deg steps, 0 = down)', () => {
  const angles = radialAngles(12);
  assert.equal(angles.length, 12);
  assert.equal(angles[0], 0);
  for (let i = 1; i < 12; i++) assert.equal(angles[i], i * 30);
  // The ring covers the full circle exactly once.
  assert.ok(angles[11] + 30 <= 360);
  // An offset rotates the whole ring.
  const shifted = radialAngles(12, 15);
  assert.deepEqual(shifted, angles.map((a) => a + 15));
  assert.deepEqual(radialAngles(1), [0]);
  assert.deepEqual(radialAngles(4, 90), [90, 180, 270, 360]);
});

test('radialOffsetDeg turns each ring half a step so 12-rings interleave', () => {
  assert.equal(radialOffsetDeg(0, 12), 0);
  assert.equal(radialOffsetDeg(1, 12), 15);
  assert.equal(radialOffsetDeg(2, 12), 0);
  assert.equal(radialOffsetDeg(3, 12), 15);
});

test('volleyOffsetDeg fans a 3-shot volley -spread / 0 / +spread around the aim', () => {
  assert.equal(volleyOffsetDeg(0, 3, 9), -9);
  assert.equal(volleyOffsetDeg(1, 3, 9), 0);
  assert.equal(volleyOffsetDeg(2, 3, 9), 9);
  assert.equal(volleyOffsetDeg(0, 1, 9), 0); // a single shot goes straight
  // Out-of-range indices clamp instead of throwing.
  assert.equal(volleyOffsetDeg(9, 3, 9), 9);
  assert.equal(volleyOffsetDeg(-1, 3, 9), -9);
});

test('offsetAimVelocities preserves speed and rotates the aim', () => {
  // Dead-down aim: straight down at speed 200.
  const down = offsetAimVelocities(0, 0, 0, 100, [0], 200);
  assert.equal(down.length, 1);
  assert.ok(Math.abs(down[0].vx) < 1e-9);
  assert.ok(Math.abs(down[0].vy - 200) < 1e-9);
  // A +90 deg offset turns straight-down into straight RIGHT (+x) — the
  // angle convention matches radialAngles (grows toward screen right).
  const right = offsetAimVelocities(0, 0, 0, 100, [90], 200);
  assert.ok(Math.abs(right[0].vx - 200) < 1e-9);
  assert.ok(Math.abs(right[0].vy) < 1e-9);
  // Aiming at a target to the right tilts the base angle; the fan offsets
  // stay symmetric around it and every velocity keeps the speed.
  const fan = offsetAimVelocities(0, 0, 100, 100, [-9, 0, 9], 235);
  assert.equal(fan.length, 3);
  for (const v of fan) {
    assert.ok(Math.abs(Math.hypot(v.vx, v.vy) - 235) < 1e-9);
  }
  // All shots share the base angle 45 deg (+100,+100): shot 1 points at
  // 45 - 9 = 36 deg from straight down.
  const a1 = (Math.atan2(fan[0].vx, fan[0].vy) * 180) / Math.PI;
  assert.ok(Math.abs(a1 - 36) < 1e-9);
});

test('the hue rule the boss is built on: pylon hues are the two game hues', () => {
  // Twin Gate: left magenta, right cyan (enforced by the Boss entity from
  // the def's shape — this pins the palette the entity wires).
  assert.equal(HUE_MAGENTA, 0xff2bd6);
  assert.equal(HUE_CYAN, 0x22e6ff);
  assert.notEqual(HUE_MAGENTA, HUE_CYAN);
});
test('v4-M6: the WARNING card hint table covers the rotation (DESIGN lines)', () => {
  assert.equal(BOSS_HINTS.twinGate,
    'BREAK BOTH PYLONS — EACH HAS ITS OWN HUE');
  assert.equal(BOSS_HINTS.warden,
    'WAIT FOR THE SHIELD TO DROP — THEN MATCH AND FIRE');
  assert.equal(BOSS_HINTS.hiveQueen,
    'MATCH THE GLOW — EACH SEGMENT FLIPS ITS OWN HUE');
  // v5-M8: the five new bosses have hints too.
  assert.ok(BOSS_HINTS.eclipse);
  assert.ok(BOSS_HINTS.loom);
  assert.ok(BOSS_HINTS.mirror);
  assert.ok(BOSS_HINTS.coil);
  assert.ok(BOSS_HINTS.conductor);
  // Every rotation boss has a hint; lookups follow the wave rotation.
  for (const id of BOSS_ROTATION) assert.ok(BOSS_HINTS[id]);
  assert.equal(bossHintForWave(5), BOSS_HINTS.twinGate);
  assert.equal(bossHintForWave(10), BOSS_HINTS.warden);
  assert.equal(bossHintForWave(15), BOSS_HINTS.hiveQueen);
  assert.equal(bossHintForWave(20), BOSS_HINTS.eclipse);
  assert.equal(bossHintForWave(50), BOSS_HINTS.warden); // wave 50 is the Warden of loop 2
  assert.equal(bossHintForWave(6), null); // non-boss wave: no hint
});

test('v4-M6: romanNumeral is the standard greedy numeral (1..3999)', () => {
  assert.equal(romanNumeral(1), 'I');
  assert.equal(romanNumeral(2), 'II');
  assert.equal(romanNumeral(3), 'III');
  assert.equal(romanNumeral(4), 'IV');
  assert.equal(romanNumeral(9), 'IX');
  assert.equal(romanNumeral(14), 'XIV');
  assert.equal(romanNumeral(40), 'XL');
  assert.equal(romanNumeral(90), 'XC');
  assert.equal(romanNumeral(400), 'CD');
  assert.equal(romanNumeral(1994), 'MCMXCIV');
  assert.equal(romanNumeral(0), null);
  assert.equal(romanNumeral(-3), null);
  assert.equal(romanNumeral(4000), null);
});

test('v4-M6/v5-M8: the loop suffix rides the SAME loop rule as the hp scaling', () => {
  // bossLoopForWave: 0 for waves 5..40 (the eight-boss rotation), 1 for
  // 45..80, 2 for 85.. — identical to what bossLoopScale multiplies the
  // hp by, so name and hp always agree. The suffix shows from wave 45 on
  // and is the loop number + 1 in Roman numerals (loop 1 → "II").
  const suffixes = {
    5: null, 15: null, 40: null, // rotation 1: no suffix
    45: 'II', 50: 'II', 80: 'II', // loop 2
    85: 'III', 90: 'III', // loop 3
    125: 'IV', 130: 'IV', // loop 4
  };
  // The loop index the rule actually yields, pinned per wave so the test
  // cannot drift with the implementation.
  const loops = {
    5: 0, 15: 0, 40: 0,
    45: 1, 50: 1, 80: 1,
    85: 2, 90: 2,
    125: 3, 130: 3,
  };
  for (const [w, want] of Object.entries(suffixes)) {
    const wave = Number(w);
    assert.equal(bossLoopSuffix(wave), want, `wave ${wave}`);
    assert.equal(bossLoopForWave(wave), loops[w], `loop index, wave ${wave}`);
    // Same rule as the hp: suffix null exactly when the scale is x1.
    assert.equal(bossLoopSuffix(wave) === null, bossLoopScale(wave) === 1,
      `wave ${wave} name/hp loop agreement`);
  }
  assert.equal(bossLoopSuffix(6), null); // non-boss wave
});

test('v5-M8: the card name = def name + suffix from wave 45 on', () => {
  assert.equal(bossNameForWave(5), 'TWIN GATE');
  assert.equal(bossNameForWave(10), 'THE WARDEN');
  assert.equal(bossNameForWave(15), 'HIVE QUEEN');
  assert.equal(bossNameForWave(20), 'ECLIPSE');
  assert.equal(bossNameForWave(25), 'THE LOOM');
  assert.equal(bossNameForWave(30), 'MIRROR SENTINEL');
  assert.equal(bossNameForWave(35), 'COIL SERPENT');
  assert.equal(bossNameForWave(40), 'THE CONDUCTOR');
  assert.equal(bossNameForWave(45), 'TWIN GATE II');
  assert.equal(bossNameForWave(50), 'THE WARDEN II');
  assert.equal(bossNameForWave(90), 'THE WARDEN III');
  assert.equal(bossNameForWave(125), 'TWIN GATE IV');
  assert.equal(bossNameForWave(7), null); // non-boss wave
});
