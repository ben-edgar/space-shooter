// v5-M15 unit tests: the transition contract numbers/curves/guard and the
// menu pulse phase math. Pure modules — no Phaser, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  TRANSITION_OUT_MS, TRANSITION_IN_MS, TRANSITION_TOTAL_MS,
  TRANSITION_MAX_MS, fadeProgress, fadeAlpha, TransitionLock,
} from '../src/logic/transition.js';
import {
  menuPulse, pulseToScale, MENU_BPM, MENU_STEPS_PER_BAR,
} from '../src/logic/menuPulse.js';
import { TRACK_TEMPO, STEPS_PER_BAR } from '../src/logic/music.js';

// --- transition contract ------------------------------------------------------

test('the full out+in transition stays under the 250 ms contract', () => {
  assert.ok(TRANSITION_TOTAL_MS < TRANSITION_MAX_MS,
    `total ${TRANSITION_TOTAL_MS} ms must be under ${TRANSITION_MAX_MS}`);
  assert.equal(TRANSITION_TOTAL_MS, TRANSITION_OUT_MS + TRANSITION_IN_MS);
});

test('fadeProgress: clamped 0..1 for hostile inputs', () => {
  assert.equal(fadeProgress(0, 100), 0);
  assert.equal(fadeProgress(50, 100), 0.5);
  assert.equal(fadeProgress(100, 100), 1);
  assert.equal(fadeProgress(500, 100), 1);
  assert.equal(fadeProgress(-50, 100), 0);
  assert.equal(fadeProgress(NaN, 100), 0);
  assert.equal(fadeProgress(50, 0), 1); // zero duration = done at once
  assert.equal(fadeProgress(50, NaN), 1);
});

test('fadeAlpha: eased endpoints and monotone between them', () => {
  assert.equal(fadeAlpha(0, 100), 0);
  assert.equal(fadeAlpha(100, 100), 1);
  // Smoothstep midpoint is exactly 0.5.
  assert.equal(fadeAlpha(50, 100), 0.5);
  let prev = -1;
  for (let t = 0; t <= 100; t += 5) {
    const a = fadeAlpha(t, 100);
    assert.ok(a >= prev, `monotone at ${t}`);
    assert.ok(a >= 0 && a <= 1, `bounded at ${t}`);
    prev = a;
  }
});

test('TransitionLock: swallows requests until the window elapses', () => {
  const lock = new TransitionLock();
  assert.equal(lock.isLocked(0), false);
  assert.equal(lock.tryLock(1000), true, 'first request owns the window');
  assert.equal(lock.isLocked(1000), true);
  assert.equal(lock.tryLock(1100), false, 'double-tap swallowed');
  assert.equal(lock.tryLock(1000 + TRANSITION_TOTAL_MS - 1), false);
  assert.equal(lock.isLocked(1000 + TRANSITION_TOTAL_MS), false,
    'released exactly at the window end');
  assert.equal(lock.tryLock(1000 + TRANSITION_TOTAL_MS), true,
    'the next transition may start');
  lock.unlock();
  assert.equal(lock.isLocked(99999), false);
  assert.equal(lock.tryLock(NaN), true, 'hostile clock never wedges the lock');
});

// --- menu pulse ----------------------------------------------------------------

test('menu grid constants mirror the music track', () => {
  assert.equal(MENU_BPM, TRACK_TEMPO.menu);
  assert.equal(MENU_STEPS_PER_BAR, STEPS_PER_BAR);
});

test('menuPulse: 1 on the bar line, decays to 0 across the bar', () => {
  const barMs = (60000 / MENU_BPM / MENU_STEPS_PER_BAR) * MENU_STEPS_PER_BAR;
  assert.equal(menuPulse(0), 1, 'anchored on a bar line');
  assert.equal(menuPulse(barMs), 1, 'every bar line resets to 1');
  assert.equal(menuPulse(barMs * 2), 1);
  const mid = menuPulse(barMs / 2);
  assert.ok(mid > 0 && mid < 0.3, `mid-bar is dim (${mid})`);
  // The quadratic decay matches conductorBarPulse's family: 0.25 at half.
  assert.ok(Math.abs(menuPulse(barMs * 0.5) - 0.25) < 1e-9);
  // Monotone decay within one bar.
  let prev = 2;
  for (let i = 0; i < 20; i++) { // strictly inside one bar (i=20 is the next bar line)
    const p = menuPulse((barMs / 20) * i);
    assert.ok(p <= prev + 1e-9, `decaying at step ${i}`);
    assert.ok(p >= 0 && p <= 1, `bounded at step ${i}`);
    prev = p;
  }
});

test('menuPulse: hostile inputs stay in 0..1', () => {
  for (const t of [NaN, -500, Infinity, undefined]) {
    const p = menuPulse(t);
    assert.ok(Number.isFinite(p) && p >= 0 && p <= 1, `t=${t}`);
  }
  assert.equal(menuPulse(100, 0), menuPulse(100),
    'zero bpm falls back to the menu tempo');
  assert.equal(menuPulse(100, NaN, 0), menuPulse(100),
    'hostile grid falls back to the menu grid too');
});

test('pulseToScale: gentle lift, clamped', () => {
  assert.equal(pulseToScale(0), 1);
  assert.equal(pulseToScale(1), 1.035);
  assert.equal(pulseToScale(1, 0.05), 1.05);
  assert.equal(pulseToScale(5), 1.035, 'clamped at full pulse');
  assert.equal(pulseToScale(NaN), 1, 'hostile input is neutral');
});