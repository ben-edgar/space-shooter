import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SCORE_PER_KILL,
  WAVE_CARD_MS,
  shouldRespawn,
  waveConfig,
  cyanRatioFor,
  cardPhase,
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

test('waveConfig never exceeds the 4x8 on-screen cap', () => {
  for (let n = 1; n <= 30; n++) {
    const cfg = waveConfig(n);
    assert.ok(cfg.rows <= 4, `wave ${n}: rows=${cfg.rows}`);
    assert.ok(cfg.cols <= 8, `wave ${n}: cols=${cfg.cols}`);
    assert.equal(cfg.count, cfg.rows * cfg.cols);
  }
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

test('wave difficulty plateaus TO wave 7, then keeps growing (v3-M8)', () => {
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
  // ...the fire-interval floor (260 ms) around wave 25-26...
  assert.equal(waveConfig(25).fire.intervalMs, 264);
  assert.equal(waveConfig(26).fire.intervalMs, 260);
  // ...and the bullet-speed growth caps at +40% (wave 47).
  assert.equal(waveConfig(47).bulletSpeedMul, 1.4);
  assert.equal(waveConfig(99).bulletSpeedMul, 1.4);
  // The untouched knobs stay put past the plateau.
  assert.deepEqual(waveConfig(30).dive.firstDelayMs,
    waveConfig(7).dive.firstDelayMs);
  assert.equal(waveConfig(30).dive.durationMinMs, 1600);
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
