import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SCORE_PER_KILL,
  WAVE_CARD_MS,
  shouldRespawn,
  waveConfig,
  cyanRatioFor,
  cardPhase,
  squadPlan,
  expectedTotalFor,
  maxDiversFor,
  swayMulFor,
  SQUAD_TRIGGERS,
} from '../src/logic/waves.js';

test('score constant has the expected value', () => {
  assert.equal(SCORE_PER_KILL, 10);
});

test('shouldRespawn is false while nothing has been cleared (null)', () => {
  assert.equal(shouldRespawn(5000, null, 800), false);
});

test('shouldRespawn waits out the delay', () => {
  assert.equal(shouldRespawn(1000, 600, 800), false); // only 400ms elapsed
  assert.equal(shouldRespawn(1399, 600, 800), false); // just shy of 800ms
  assert.equal(shouldRespawn(1400, 600, 800), true); // exactly 800ms elapsed
  assert.equal(shouldRespawn(9000, 600, 800), true); // long past
});

test('shouldRespawn honours a custom delay', () => {
  assert.equal(shouldRespawn(1200, 1000, 200), true);
  assert.equal(shouldRespawn(1199, 1000, 200), false);
});

test('shouldRespawn is monotonic: once true, stays true', () => {
  const since = 1234;
  let seenTrue = false;
  for (let now = since; now < since + 2000; now += 50) {
    const result = shouldRespawn(now, since, 800);
    if (seenTrue) assert.equal(result, true, `went false at now=${now}`);
    seenTrue = seenTrue || result;
  }
});

// --- M4: wave configs -------------------------------------------------

test('waveConfig(1) is the gentle intro wave: 8 enemies, all magenta', () => {
  const cfg = waveConfig(1);
  assert.equal(cfg.rows, 2);
  assert.equal(cfg.cols, 4);
  assert.equal(cfg.count, 8);
  assert.equal(cfg.cyanRatio, 0);
});

test('waveConfig never exceeds the 4x8 on-screen cap (narrow, default)', () => {
  for (let n = 1; n <= 30; n++) {
    const cfg = waveConfig(n);
    assert.ok(cfg.rows <= 4, `wave ${n}: rows=${cfg.rows}`);
    assert.ok(cfg.cols <= 8, `wave ${n}: cols=${cfg.cols}`);
    assert.equal(cfg.count, cfg.rows * cfg.cols);
  }
});

test('v5-M3: the narrow grid plateaus at 4x8 from wave 7 on', () => {
  // Waves 1-6 keep the exact classic ramp; 7+ never widens on narrow.
  const grids = {
    1: [2, 4], 2: [3, 4], 3: [3, 5], 4: [3, 6], 5: [4, 6], 6: [4, 7],
  };
  for (const [w, [rows, cols]] of Object.entries(grids)) {
    const cfg = waveConfig(Number(w), { wide: true });
    assert.equal(cfg.rows, rows, `wave ${w} rows`);
    assert.equal(cfg.cols, cols, `wave ${w} cols`);
  }
  for (let n = 7; n <= 30; n++) {
    const cfg = waveConfig(n);
    assert.equal(cfg.rows, 4, `narrow wave ${n}: rows`);
    assert.equal(cfg.cols, 8, `narrow wave ${n}: cols`);
  }
});

test('v5-M3: the WIDE grid grows past 4x8 (4x9, 5x9, 5x10) from wave 12', () => {
  for (let n = 1; n <= 30; n++) {
    const cfg = waveConfig(n, { wide: true });
    assert.ok(cfg.rows <= 5 && cfg.cols <= 10, `wave ${n}: ${cfg.rows}x${cfg.cols}`);
    assert.equal(cfg.count, cfg.rows * cfg.cols);
    if (n <= 6) {
      // Waves 1-6 are the classic ramp (checked above, identical wide).
    } else if (n <= 11) {
      assert.equal(cfg.count, 32, `wave ${n} wide should still be 4x8`);
    } else if (n <= 15) {
      assert.equal(cfg.count, 36, `wave ${n} wide should be 4x9`);
    } else if (n <= 19) {
      assert.equal(cfg.count, 45, `wave ${n} wide should be 5x9`);
    } else {
      assert.equal(cfg.count, 50, `wave ${n} wide should be 5x10`);
    }
  }
  // Explicit DESIGN table checkpoints.
  assert.deepEqual([waveConfig(12, { wide: true }).rows, waveConfig(12, { wide: true }).cols], [4, 9]);
  assert.deepEqual([waveConfig(16, { wide: true }).rows, waveConfig(16, { wide: true }).cols], [5, 9]);
  assert.deepEqual([waveConfig(20, { wide: true }).rows, waveConfig(20, { wide: true }).cols], [5, 10]);
  assert.deepEqual([waveConfig(30, { wide: true }).rows, waveConfig(30, { wide: true }).cols], [5, 10]);
});

test('v5-M3: squadPlan caps and sizes step at the DESIGN breakpoints', () => {
  assert.deepEqual(SQUAD_TRIGGERS, [0.4, 0.22, 0.08]); // descending shares
  const cases = {
    1: [0, 0], 5: [0, 0], 6: [1, 4], 9: [1, 4], 10: [2, 4], 11: [2, 4],
    12: [2, 5], 15: [2, 5], 16: [2, 5], 19: [2, 5], 20: [3, 5], 27: [3, 5],
    28: [4, 6], 30: [4, 6], 40: [4, 6],
  };
  for (const [w, [count, size]] of Object.entries(cases)) {
    const p = squadPlan(Number(w));
    assert.equal(p.squadCount, count, `wave ${w}: squadCount`);
    assert.equal(p.squadSize, size, `wave ${w}: squadSize`);
    assert.deepEqual(p.triggers, SQUAD_TRIGGERS, `wave ${w}: triggers`);
  }
});

test('v5-M3: expected totals land the DESIGN table exactly', () => {
  // Base grid + full squad spend. DESIGN reconciliation: the caps/sizes as
  // originally stated yielded w10 = 36, so the 2-squad step moved to wave
  // 10 and the size step to wave 12 — the totals are the contract.
  assert.equal(expectedTotalFor(5), 24);
  assert.equal(expectedTotalFor(10), 40);
  assert.equal(expectedTotalFor(10, { wide: true }), 40); // wide grid is 4x8 at 10
  assert.equal(expectedTotalFor(15), 42); // narrow lands at 42 by design
  assert.equal(expectedTotalFor(15, { wide: true }), 46);
  assert.equal(expectedTotalFor(20), 47);
  assert.equal(expectedTotalFor(20, { wide: true }), 65);
  assert.equal(expectedTotalFor(30), 56);
  assert.equal(expectedTotalFor(30, { wide: true }), 74);
  // Totals are non-decreasing and equal the grid + spend identity.
  let prev = 0;
  for (let w = 1; w <= 30; w++) {
    const t = expectedTotalFor(w);
    assert.ok(t >= prev, `wave ${w} total shrank`);
    const cfg = waveConfig(w);
    const p = squadPlan(w);
    assert.equal(t, cfg.count + p.squadCount * p.squadSize);
    prev = t;
  }
});

test('v5-M3: maxDiversFor steps 1 / 2 / 3 / 4 at waves 8 / 16 / 25', () => {
  for (let w = 1; w <= 7; w++) assert.equal(maxDiversFor(w), 1, `wave ${w}`);
  for (let w = 8; w <= 15; w++) assert.equal(maxDiversFor(w), 2, `wave ${w}`);
  for (let w = 16; w <= 24; w++) assert.equal(maxDiversFor(w), 3, `wave ${w}`);
  for (let w = 25; w <= 40; w++) assert.equal(maxDiversFor(w), 4, `wave ${w}`);
  // And the wave config exposes it.
  assert.equal(waveConfig(1).maxDivers, 1);
  assert.equal(waveConfig(8).maxDivers, 2);
  assert.equal(waveConfig(16).maxDivers, 3);
  assert.equal(waveConfig(25).maxDivers, 4);
});

test('v5-M3: swayMulFor is 1 through wave 7, +1.5%/wave, capped 1.45', () => {
  for (let w = 1; w <= 7; w++) assert.equal(swayMulFor(w), 1, `wave ${w}`);
  assert.equal(waveConfig(8).swayMul, swayMulFor(8));
  for (const [w, want] of [[8, 1.015], [15, 1.12], [30, 1.345], [37, 1.45], [60, 1.45]]) {
    assert.ok(Math.abs(swayMulFor(w) - want) < 1e-9, `wave ${w}: ${swayMulFor(w)} != ${want}`);
  }
});

test('v5-M3: the dive duration floor lerps 1600 -> 1100 across waves 7-25', () => {
  assert.equal(waveConfig(7).dive.durationMinMs, 1600); // unchanged anchor
  assert.ok(waveConfig(8).dive.durationMinMs < 1600);
  assert.ok(waveConfig(8).dive.durationMinMs > 1500);
  // Monotone tightening down to the floor, which then holds.
  let prev = Infinity;
  for (let w = 7; w <= 40; w++) {
    const d = waveConfig(w).dive.durationMinMs;
    assert.ok(d <= prev, `duration rose at wave ${w}`);
    prev = d;
  }
  assert.equal(waveConfig(25).dive.durationMinMs, 1100);
  assert.equal(waveConfig(26).dive.durationMinMs, 1100);
  assert.equal(waveConfig(40).dive.durationMinMs, 1100);
});

test('wave formation size grows (or holds) with the wave number', () => {
  let prevCount = 0;
  for (let n = 1; n <= 20; n++) {
    const cfg = waveConfig(n);
    assert.ok(cfg.count >= prevCount, `wave ${n} shrank: ${cfg.count} < ${prevCount}`);
    prevCount = cfg.count;
  }
  assert.ok(waveConfig(7).count >= waveConfig(6).count);
});

test('wave difficulty plateaus TO wave 7, then keeps growing (v3-M8, steeper v5-M3)', () => {
  // Waves 1-7 keep their exact pre-M8 numbers (the balance pins).
  const plateau = waveConfig(7);
  assert.deepEqual(plateau.dive, {
    firstDelayMs: 1200, minGapMs: 900, maxGapMs: 1600,
    durationMinMs: 1600, durationJitterMs: 350,
  });
  assert.deepEqual(plateau.fire, { firstShotMs: 300, intervalMs: 380, maxShots: 5 });
  assert.equal(plateau.bulletSpeedMul, 1);
  assert.equal(waveConfig(8).bulletSpeedMul, 1.01); // growth starts at 8
  // Wave 8 starts the continued growth (v3-M8): dive gaps ×0.97, fire
  // interval ×0.98 per wave past the plateau...
  const w8 = waveConfig(8);
  assert.equal(w8.dive.minGapMs, Math.round(900 * 0.97));
  assert.equal(w8.dive.maxGapMs, Math.round(1600 * 0.97));
  assert.equal(w8.fire.intervalMs, Math.round(380 * 0.98));
  // ...the dive-gap floor (600 ms) lands around wave 21...
  assert.equal(waveConfig(21).dive.minGapMs, 600);
  assert.equal(waveConfig(30).dive.minGapMs, 600);
  // ...the fire-interval floor (v5-M3: 200 ms) lands at wave 39...
  assert.equal(waveConfig(38).fire.intervalMs, 203);
  assert.equal(waveConfig(39).fire.intervalMs, 200);
  assert.equal(waveConfig(99).fire.intervalMs, 200);
  // ...and the bullet-speed growth caps at +70% (v5-M3, wave 77).
  assert.equal(waveConfig(76).bulletSpeedMul, 1.69);
  assert.equal(waveConfig(77).bulletSpeedMul, 1.7);
  assert.equal(waveConfig(99).bulletSpeedMul, 1.7);
  // The knobs the growth still does NOT touch past the plateau stay put.
  assert.deepEqual(waveConfig(30).dive.firstDelayMs,
    waveConfig(7).dive.firstDelayMs);
  assert.equal(waveConfig(30).dive.durationJitterMs, 350);
  assert.equal(waveConfig(30).cyanRatio, plateau.cyanRatio);
});

test('wave dive knobs get harder with the wave number (then hold)', () => {
  let first = waveConfig(1);
  for (let n = 2; n <= 7; n++) {
    const cfg = waveConfig(n);
    assert.ok(cfg.dive.minGapMs <= first.dive.minGapMs, `minGap wave ${n}`);
    assert.ok(cfg.dive.maxGapMs <= first.dive.maxGapMs, `maxGap wave ${n}`);
    assert.ok(cfg.dive.firstDelayMs <= first.dive.firstDelayMs, `first wave ${n}`);
    assert.ok(cfg.dive.durationMinMs <= first.dive.durationMinMs, `dur wave ${n}`);
    assert.ok(cfg.fire.intervalMs <= first.fire.intervalMs, `interval wave ${n}`);
    assert.ok(cfg.fire.maxShots >= first.fire.maxShots, `shots wave ${n}`);
    first = cfg;
  }
  // And the knobs stay inside sane bounds for gameplay.
  assert.ok(first.dive.minGapMs >= 500);
  assert.ok(first.fire.intervalMs >= 250);
});

test('cyanRatioFor: wave 1 pure magenta, later waves mix up to the cap', () => {
  assert.equal(cyanRatioFor(1), 0);
  assert.ok(cyanRatioFor(2) > 0);
  assert.ok(cyanRatioFor(3) > cyanRatioFor(2));
  for (let n = 1; n <= 30; n++) {
    const r = cyanRatioFor(n);
    assert.ok(r >= 0 && r <= 1, `wave ${n}: ratio ${r} out of [0,1]`);
  }
  assert.equal(cyanRatioFor(20), 0.55); // plateaued
});

test('waveConfig clamps silly inputs to wave 1', () => {
  assert.deepEqual(waveConfig(0), waveConfig(1));
  assert.deepEqual(waveConfig(-5), waveConfig(1));
  assert.deepEqual(waveConfig(2.7), waveConfig(2)); // floor
});

test('cardPhase walks idle -> showing -> done', () => {
  assert.equal(cardPhase(5000, null), 'idle');
  assert.equal(cardPhase(5000, undefined), 'idle');
  assert.equal(cardPhase(100, 0), 'showing');
  assert.equal(cardPhase(1399, 0), 'showing');
  assert.equal(cardPhase(1400, 0), 'done');
  assert.equal(cardPhase(9000, 0), 'done');
  // Custom duration.
  assert.equal(cardPhase(1299, 800, 500), 'showing');
  assert.equal(cardPhase(1300, 800, 500), 'done');
  // The scene-visible default duration.
  assert.equal(WAVE_CARD_MS, 1400);
  assert.equal(cardPhase(WAVE_CARD_MS, 0), 'done');
});
