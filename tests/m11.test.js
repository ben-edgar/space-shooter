// v5-M11 "a ship that feels alive": pure math for the banking tilt +
// settle, the speed-stretched thruster trail, the hue-flip swirl timing/
// recolor and the respawn shield shimmer wave (src/logic/shipFeel.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_BANK_DEG, BANK_SETTLE_TAU_MS, bankAngleDeg, settleToward,
  TRAIL_IDLE_PX, TRAIL_MAX_PX, trailLengthPx,
  SWIRL_MS, swirlProgress, mixHueColors, swirlTrailColor,
  SHIMMER_PERIOD_MS, SHIMMER_REDUCED_PERIOD_MS,
  SHIMMER_MIN_ALPHA, SHIMMER_REDUCED_MIN_ALPHA, shimmerAlpha,
} from '../src/logic/shipFeel.js';
import { HUE_MAGENTA, HUE_CYAN } from '../src/logic/hues.js';

// --- bank angle from vx ----------------------------------------------------

test('bankAngleDeg: tilts toward the move direction, a few degrees max', () => {
  assert.equal(bankAngleDeg(0, 300), 0, 'idle does not bank');
  assert.ok(bankAngleDeg(300, 300) > 0, 'moving right banks right');
  assert.ok(bankAngleDeg(-300, 300) < 0, 'moving left banks left');
  assert.ok(MAX_BANK_DEG >= 3 && MAX_BANK_DEG <= 12,
    'the tilt stays "a few degrees"');
  assert.equal(bankAngleDeg(300, 300), MAX_BANK_DEG);
  assert.equal(bankAngleDeg(-300, 300), -MAX_BANK_DEG);
});

test('bankAngleDeg: proportional below full speed, clamped above it', () => {
  assert.ok(Math.abs(bankAngleDeg(150, 300) - MAX_BANK_DEG / 2) < 1e-9);
  assert.equal(bankAngleDeg(900, 300), MAX_BANK_DEG, 'clamped at full tilt');
  assert.equal(bankAngleDeg(-900, 300), -MAX_BANK_DEG);
});

test('bankAngleDeg: hostile input never throws and stays in range', () => {
  for (const [vx, max] of [[NaN, 300], [Infinity, 300], [-Infinity, 300],
    [100, 0], [100, NaN], [100, -5]]) {
    const a = bankAngleDeg(vx, max);
    assert.ok(Number.isFinite(a) && Math.abs(a) <= MAX_BANK_DEG);
  }
});

// --- settle easing ----------------------------------------------------------

test('settleToward: eases toward the target without overshooting', () => {
  let v = 0;
  const target = 7;
  let prev = 0;
  for (let i = 0; i < 60; i++) {
    v = settleToward(v, target, 16);
    assert.ok(v >= prev - 1e-9 && v <= target, `step ${i}: monotone, no overshoot`);
    prev = v;
  }
  assert.ok(v > prev - 1e-9);
});

test('settleToward: an idle ship settles to EXACTLY 0 (the e2e contract)', () => {
  let v = -MAX_BANK_DEG; // banked hard left, then the key is released
  for (let i = 0; i < 200 && v !== 0; i++) v = settleToward(v, 0, 16);
  assert.equal(v, 0, 'snaps onto 0 exactly');
  // ...and stays there.
  assert.equal(settleToward(0, 0, 16), 0);
});

test('settleToward: roughly frame-rate independent (same total over time)', () => {
  // 1 second of 60 fps steps vs 10 fps steps should land close together.
  let a = 0;
  for (let i = 0; i < 60; i++) a = settleToward(a, 5, 1000 / 60);
  let b = 0;
  for (let i = 0; i < 10; i++) b = settleToward(b, 5, 100);
  assert.ok(Math.abs(a - b) < 0.05, `60fps=${a} vs 10fps=${b}`);
});

test('settleToward: hostile dt holds, NaN target snaps safely', () => {
  assert.equal(settleToward(3, 7, 0), 3, 'dt 0 holds');
  assert.equal(settleToward(3, 7, -5), 3, 'negative dt holds');
  assert.equal(settleToward(3, 7, NaN), 3);
  assert.equal(settleToward(3, NaN, 16), 3, 'NaN target holds current');
  assert.equal(settleToward(NaN, 5, 16), 5, 'NaN current snaps to target');
  assert.ok(BANK_SETTLE_TAU_MS > 0 && BANK_SETTLE_TAU_MS <= 250);
});

// --- trail length from speed -------------------------------------------------

test('trailLengthPx: stretches from a short idle plume to full at speed', () => {
  assert.equal(trailLengthPx(0, 300), TRAIL_IDLE_PX, 'idle: short');
  assert.equal(trailLengthPx(300, 300), TRAIL_MAX_PX, 'full speed: max');
  const half = trailLengthPx(150, 300);
  assert.ok(half > TRAIL_IDLE_PX && half < TRAIL_MAX_PX);
  assert.ok(Math.abs(half - (TRAIL_IDLE_PX + TRAIL_MAX_PX) / 2) < 1e-9);
});

test('trailLengthPx: speed is monotone (and |vx| counts either direction)', () => {
  let prev = -1;
  for (let s = 0; s <= 400; s += 10) {
    const len = trailLengthPx(s, 300);
    assert.ok(len >= prev, `s=${s}: never shrinks with speed`);
    prev = len;
  }
  assert.equal(trailLengthPx(-300, 300), TRAIL_MAX_PX, 'magnitude used');
  assert.ok(trailLengthPx(9999, 300) <= TRAIL_MAX_PX, 'capped');
});

test('trailLengthPx: stays short and finite for hostile input', () => {
  for (const [s, m] of [[NaN, 300], [Infinity, 300], [-50, 0], [50, NaN]]) {
    const len = trailLengthPx(s, m);
    assert.ok(Number.isFinite(len) && len >= 0 && len <= TRAIL_MAX_PX);
  }
  assert.ok(TRAIL_IDLE_PX > 0 && TRAIL_IDLE_PX < TRAIL_MAX_PX);
});

// --- flip swirl ---------------------------------------------------------------

test('swirl: ~150 ms, clamped 0..1, NaN reads as finished', () => {
  assert.ok(SWIRL_MS >= 120 && SWIRL_MS <= 200, 'DESIGN says ~150 ms');
  assert.equal(swirlProgress(0), 0);
  assert.equal(swirlProgress(SWIRL_MS / 2), 0.5);
  assert.equal(swirlProgress(SWIRL_MS), 1);
  assert.equal(swirlProgress(SWIRL_MS * 3), 1, 'held at 1 after');
  assert.equal(swirlProgress(-10), 0, 'negative clamps to start');
  assert.equal(swirlProgress(NaN), 1);
});

test('mixHueColors: runs old -> new through the swirl', () => {
  assert.equal(mixHueColors(HUE_MAGENTA, HUE_CYAN, 0), HUE_MAGENTA);
  assert.equal(mixHueColors(HUE_MAGENTA, HUE_CYAN, 1), HUE_CYAN);
  const mid = mixHueColors(HUE_MAGENTA, HUE_CYAN, 0.5);
  // The midpoint is a blend, not either endpoint — the recolor is visible.
  assert.notEqual(mid, HUE_MAGENTA);
  assert.notEqual(mid, HUE_CYAN);
  assert.ok(mid >= 0 && mid <= 0xffffff);
  // Clamped, NaN-safe.
  assert.equal(mixHueColors(HUE_MAGENTA, HUE_CYAN, -3), HUE_MAGENTA);
  assert.equal(mixHueColors(HUE_MAGENTA, HUE_CYAN, 9), HUE_CYAN);
  assert.equal(mixHueColors(HUE_MAGENTA, HUE_CYAN, NaN), HUE_CYAN);
});

test('swirlTrailColor: the trail recolors old -> new across SWIRL_MS', () => {
  assert.equal(swirlTrailColor(HUE_MAGENTA, HUE_CYAN, 0), HUE_MAGENTA);
  assert.equal(swirlTrailColor(HUE_MAGENTA, HUE_CYAN, SWIRL_MS), HUE_CYAN);
  assert.equal(swirlTrailColor(HUE_CYAN, HUE_MAGENTA, SWIRL_MS * 2),
    HUE_MAGENTA, 'stays at the new hue after');
  const mid = swirlTrailColor(HUE_CYAN, HUE_MAGENTA, SWIRL_MS / 2);
  assert.notEqual(mid, HUE_CYAN);
  assert.notEqual(mid, HUE_MAGENTA);
});

// --- respawn shimmer ------------------------------------------------------------

test('shimmer: a soft wave between a readable floor and 1 — never a blink-out', () => {
  assert.equal(shimmerAlpha(0), 1, 'starts at full alpha');
  for (let t = 0; t <= SHIMMER_PERIOD_MS * 2; t += 7) {
    const a = shimmerAlpha(t);
    assert.ok(a >= SHIMMER_MIN_ALPHA - 1e-9 && a <= 1 + 1e-9,
      `t=${t}: in range`);
  }
  assert.ok(SHIMMER_MIN_ALPHA >= 0.4,
    'the old hard 0.2 blink is gone — the floor stays readable');
  // The wave actually oscillates (not a flat line).
  const lows = [];
  for (let t = 0; t < SHIMMER_PERIOD_MS; t += 5) lows.push(shimmerAlpha(t));
  assert.ok(Math.min(...lows) < 1 && Math.max(...lows) >= 0.99);
});

test('shimmer: Reduced Flashing is slower AND shallower', () => {
  assert.ok(SHIMMER_REDUCED_PERIOD_MS > SHIMMER_PERIOD_MS, 'slower');
  assert.ok(SHIMMER_REDUCED_MIN_ALPHA > SHIMMER_MIN_ALPHA, 'shallower');
  assert.ok(SHIMMER_REDUCED_MIN_ALPHA >= 0.8, 'stays clearly visible');
  for (let t = 0; t <= SHIMMER_REDUCED_PERIOD_MS; t += 7) {
    const a = shimmerAlpha(t, true);
    assert.ok(a >= SHIMMER_REDUCED_MIN_ALPHA - 1e-9 && a <= 1 + 1e-9);
  }
});

test('shimmer: hostile input reads as a fresh, full-alpha shimmer', () => {
  assert.equal(shimmerAlpha(NaN), 1);
  assert.equal(shimmerAlpha(-500), 1, 'negative clamps to the fresh start');
  assert.ok(Number.isFinite(shimmerAlpha(Infinity)));
});