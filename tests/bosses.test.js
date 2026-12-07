// v3-M6 tests: the boss framework and Twin Gate — pure data and pure
// helpers only (src/logic/bosses.js). No Phaser, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BOSS_DEFS, BOSS_ROTATION, BOSS_WARNING_MS, BOSS_TELEGRAPH_MS,
  BOSS_LOOP_HP_STEP, BOSS_FLYIN_MS, BOSS_DEATH_MS, BOSS_SLOWMO_MS,
  BOSS_SHIELD_CYCLE_MS, BOSS_SHIELD_EXPOSURE_MS, BOSS_SWAP_INTERVAL_MS,
  BOSS_SWAP_WARNING_MS,
  isBossWave, bossIndexForWave, bossLoopForWave, bossIdForWave,
  bossForWave, bossLoopScale, partHpFor,
  radialAngles, radialOffsetDeg, volleyOffsetDeg, offsetAimVelocities,
  alternateHue, segmentHuesFor, shieldCycleHue, hueSwapState,
  sweepGapCenter, sweepWallXs, columnXsForEvent,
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

test('the rotation is twinGate, warden, hiveQueen — wave/5 - 1 mod 3', () => {
  assert.equal(BOSS_ROTATION.length, 3);
  assert.deepEqual(BOSS_ROTATION, ['twinGate', 'warden', 'hiveQueen']);
  assert.equal(bossIdForWave(5), 'twinGate');
  assert.equal(bossIdForWave(10), 'warden');
  assert.equal(bossIdForWave(15), 'hiveQueen');
  // Wave 20 starts the loop: Twin Gate again (25 Warden, 30 Queen).
  assert.equal(bossIdForWave(20), 'twinGate');
  assert.equal(bossIdForWave(25), 'warden');
  assert.equal(bossIdForWave(30), 'hiveQueen');
  for (const w of [5, 10, 15, 20, 25, 30]) {
    const i = bossIndexForWave(w);
    assert.equal(bossIdForWave(w), BOSS_ROTATION[i % 3]);
    assert.equal(bossForWave(w), BOSS_DEFS[BOSS_ROTATION[i % 3]]);
  }
  assert.equal(bossIdForWave(6), null);
  assert.equal(bossForWave(6), null);
  assert.equal(bossForWave(1), null);
});

test('bossLoopForWave counts full rotation loops (DESIGN: +30% hp per loop)', () => {
  assert.equal(bossLoopForWave(5), 0);
  assert.equal(bossLoopForWave(15), 0);
  assert.equal(bossLoopForWave(20), 1);
  assert.equal(bossLoopForWave(35), 2);
  assert.equal(bossLoopForWave(6), 0); // non-boss: no loop
});

test('bossLoopScale: +30% per completed rotation loop, x1 inside loop 1', () => {
  assert.equal(bossLoopScale(6), 1); // non-boss waves never scale
  assert.equal(bossLoopScale(5), 1); // the first boss is unscaled
  // The real rotation: waves 5/10/15 are the three DIFFERENT bosses at x1.
  assert.equal(bossLoopScale(10), 1);
  assert.equal(bossLoopScale(15), 1);
  // Loop 2 (waves 20/25/30) lands at x1.3, loop 3 (35/40/45) at x1.6.
  assert.ok(Math.abs(bossLoopScale(20) - 1.3) < 1e-9);
  assert.ok(Math.abs(bossLoopScale(30) - 1.3) < 1e-9);
  assert.ok(Math.abs(bossLoopScale(35) - 1.6) < 1e-9);
  assert.ok(Math.abs(bossLoopScale(50) - 1.9) < 1e-9);
});

test('partHpFor rounds the scaled hp (12 pylons x1.3 = 16, core x1.3 = 26)', () => {
  assert.equal(partHpFor(12, 1), 12);
  assert.equal(partHpFor(12, bossLoopScale(20)), 16);
  assert.equal(partHpFor(20, bossLoopScale(20)), 26);
  assert.equal(partHpFor(30, bossLoopScale(20)), 39); // Warden core x1.3
  assert.equal(partHpFor(5, 1.3), 7); // Queen segment 5 x1.3 rounds to 7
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

test('telegraph and warning timings follow DESIGN (400 ms flash, 1.5 s card)', () => {
  assert.equal(BOSS_TELEGRAPH_MS, 400);
  assert.equal(BOSS_WARNING_MS, 1500);
  assert.equal(BOSS_FLYIN_MS, 1200);
  assert.equal(BOSS_LOOP_HP_STEP, 0.30);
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

test('the payout table is 25/35/45 shards and 500/750/1000 score', () => {
  assert.deepEqual(
    [BOSS_DEFS.twinGate, BOSS_DEFS.warden, BOSS_DEFS.hiveQueen]
      .map((d) => d.payout),
    [
      { shards: 25, score: 500 },
      { shards: 35, score: 750 },
      { shards: 45, score: 1000 },
    ]);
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