import { test } from 'node:test';
import assert from 'node:assert/strict';

import { divePath, pickDiveCandidates, diveShotsDue } from '../src/logic/dive.js';

// Deterministic LCG so scheduling tests never flake.
function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('divePath starts at the enemy and ends at the target', () => {
  const p = divePath(100, 100, 200, 500);
  const a = p.pointAt(0);
  assert.equal(a.x, 100);
  assert.equal(a.y, 100);
  const b = p.pointAt(1);
  assert.equal(b.x, 200);
  assert.equal(b.y, 500);
});

test('divePath swings out to the side before curving at the target', () => {
  // Straight-down dive with a rightward swing: mid-path it must bulge right
  // of both endpoints, then come back to the target x at t = 1.
  const p = divePath(200, 100, 200, 500, { swing: 100, side: 1 });
  const early = p.pointAt(0.35);
  assert.ok(early.x > 220, `expected rightward bulge, got x=${early.x}`);
  assert.ok(early.y > 100 && early.y < 500, 'descends while swinging');
  const end = p.pointAt(1);
  assert.equal(end.x, 200);
  assert.equal(end.y, 500);
});

test('divePath with side -1 swings left', () => {
  const p = divePath(200, 100, 200, 500, { swing: 100, side: -1 });
  const early = p.pointAt(0.35);
  assert.ok(early.x < 180, `expected leftward bulge, got x=${early.x}`);
});

test('divePath pointAt clamps t and stays deterministic', () => {
  const p = divePath(50, 80, 300, 600, { swing: 120, side: 1 });
  assert.deepEqual(p.pointAt(-0.5), p.pointAt(0));
  assert.deepEqual(p.pointAt(1.5), p.pointAt(1));
  assert.deepEqual(p.pointAt(0.4), p.pointAt(0.4));
});

test('pickDiveCandidates waits out the first delay', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 1, state: 'formation' },
  ];
  const r = pickDiveCandidates(enemies, 1000, 0, {
    first: true, firstDelayMs: 2200, rng: rngFrom(1),
  });
  assert.equal(r.diveIndex, null);
  assert.equal(r.lastDiveAt, 0); // unchanged until a dive happens
});

test('pickDiveCandidates dives once the first delay elapses', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 1, state: 'formation' },
  ];
  const r = pickDiveCandidates(enemies, 2300, 100, {
    first: true, firstDelayMs: 2200, rng: rngFrom(7),
  });
  assert.ok(r.diveIndex === 0 || r.diveIndex === 1);
  assert.equal(r.lastDiveAt, 2300); // caller stores this as the new base
});

test('pickDiveCandidates enforces the minimum gap between dives', () => {
  const enemies = [{ index: 0, state: 'formation' }];
  const opts = { minGapMs: 1800, maxGapMs: 3600, rng: rngFrom(3) };
  // 1700ms after the last dive: below minGapMs, never dives with any rng.
  for (let seed = 1; seed <= 20; seed++) {
    const r = pickDiveCandidates(enemies, 4000, 2300, { ...opts, rng: rngFrom(seed) });
    assert.equal(r.diveIndex, null);
    assert.equal(r.lastDiveAt, 2300);
  }
});

test('pickDiveCandidates always dives after maxGapMs', () => {
  const enemies = [{ index: 0, state: 'formation' }];
  for (let seed = 1; seed <= 20; seed++) {
    const r = pickDiveCandidates(enemies, 6000, 2300, {
      minGapMs: 1800, maxGapMs: 3600, rng: rngFrom(seed),
    });
    assert.equal(r.diveIndex, 0);
    assert.equal(r.lastDiveAt, 6000);
  }
});

test('pickDiveCandidates only picks formation enemies', () => {
  const enemies = [
    { index: 0, state: 'diving' },
    { index: 1, state: 'diving' },
    { index: 2, state: 'returning' },
  ];
  const r = pickDiveCandidates(enemies, 99999, 0, { rng: rngFrom(5) });
  assert.equal(r.diveIndex, null);
  assert.equal(r.lastDiveAt, 0);
});

test('pickDiveCandidates picks a random eligible enemy (injected rng)', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 3, state: 'formation' },
    { index: 5, state: 'formation' },
  ];
  const seen = new Set();
  for (let seed = 1; seed <= 50; seed++) {
    const r = pickDiveCandidates(enemies, 99999, 0, { rng: rngFrom(seed) });
    seen.add(r.diveIndex);
  }
  assert.deepEqual([...seen].sort(), [0, 3, 5]);
});

test('pickDiveCandidates is disabled when lastDiveAt is null', () => {
  const enemies = [{ index: 0, state: 'formation' }];
  const r = pickDiveCandidates(enemies, 99999, null, { rng: rngFrom(1) });
  assert.equal(r.diveIndex, null);
  assert.equal(r.lastDiveAt, null);
});

test('diveShotsDue follows the fire schedule and caps', () => {
  assert.equal(diveShotsDue(0), 0);
  assert.equal(diveShotsDue(399), 0);
  assert.equal(diveShotsDue(400), 1); // first shot at 400ms
  assert.equal(diveShotsDue(999), 1);
  assert.equal(diveShotsDue(1000), 2); // +600ms interval
  assert.equal(diveShotsDue(1599), 2);
  assert.equal(diveShotsDue(1600), 3); // second interval elapses
  assert.equal(diveShotsDue(2200), 4);
  assert.equal(diveShotsDue(999999), 4); // capped at maxShots
});

test('diveShotsDue respects custom tuning', () => {
  const opts = { firstShotMs: 300, intervalMs: 200, maxShots: 2 };
  assert.equal(diveShotsDue(299, opts), 0);
  assert.equal(diveShotsDue(300, opts), 1);
  assert.equal(diveShotsDue(500, opts), 2);
  assert.equal(diveShotsDue(5000, opts), 2);
});