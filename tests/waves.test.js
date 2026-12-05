import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SCORE_PER_KILL,
  RESPAWN_DELAY_MS,
  WAVE_CARD_MS,
  shouldRespawn,
  waveConfig,
  cyanRatioFor,
  cardPhase,
} from '../src/logic/waves.js';

test('score and respawn constants have expected values', () => {
  assert.equal(SCORE_PER_KILL, 10);
  assert.equal(RESPAWN_DELAY_MS, 800);
});

test('shouldRespawn is false while nothing has been cleared (null)', () => {
  assert.equal(shouldRespawn(5000, null), false);
});

test('shouldRespawn waits out the delay', () => {
  assert.equal(shouldRespawn(1000, 600), false); // only 400ms elapsed
  assert.equal(shouldRespawn(1399, 600), false); // just shy of 800ms
  assert.equal(shouldRespawn(1400, 600), true); // exactly 800ms elapsed
  assert.equal(shouldRespawn(9000, 600), true); // long past
});

test('shouldRespawn honours a custom delay', () => {
  assert.equal(shouldRespawn(1200, 1000, 200), true);
  assert.equal(shouldRespawn(1199, 1000, 200), false);
});

test('shouldRespawn is monotonic: once true, stays true', () => {
  const since = 1234;
  let seenTrue = false;
  for (let now = since; now < since + 2000; now += 50) {
    const result = shouldRespawn(now, since);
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

test('wave difficulty plateaus around wave 7-8', () => {
  const plateau = waveConfig(7);
  const later = waveConfig(9);
  assert.deepEqual(later.dive, plateau.dive);
  assert.deepEqual(later.fire, plateau.fire);
  assert.equal(later.cyanRatio, plateau.cyanRatio);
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