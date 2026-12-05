import { test } from 'node:test';
import assert from 'node:assert/strict';

import { divePath, pickDiveCandidates, diveShotsDue, chooseDiveSide } from '../src/logic/dive.js';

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

test('chooseDiveSide flips the swing inward near the screen edges', () => {
  // Middle of a 480px screen: swing outward (left half left, right half right).
  assert.equal(chooseDiveSide(240, 480, 110), 1);
  assert.equal(chooseDiveSide(150, 480, 110), -1); // 150-110=40, inside margin
  assert.equal(chooseDiveSide(380, 480, 60), 1); // 380+60=440, inside margin
  // Outward swing would leave the margin: flip inward even in the left half.
  assert.equal(chooseDiveSide(100, 480, 110), 1); // 100-110 < margin → right
  // Near the left edge: flip right.
  assert.equal(chooseDiveSide(10, 480, 110), 1);
  // Near the right edge: flip to the left.
  assert.equal(chooseDiveSide(470, 480, 110), -1);
  // Margin is configurable.
  assert.equal(chooseDiveSide(40, 480, 20, { margin: 4 }), -1);
  assert.equal(chooseDiveSide(40, 480, 40, { margin: 4 }), 1); // 40-40=0 < 4
});

test('dive paths stay within the horizontal margin near the edges', () => {
  // Enemies at the edges of a realistic formation (on-screen positions are
  // always inside the margin), worst-case swing, both sides, targets at the
  // opposite edge: with minX/maxX clamping the whole bezier must stay within
  // [margin, width - margin] (a bezier lies in the convex hull of its control
  // points, endpoints included).
  const width = 480;
  const margin = 8;
  const cases = [
    { start: margin, target: width - margin },
    { start: 24, target: width - margin },
    { start: width - margin, target: margin },
    { start: width - 24, target: margin },
    { start: 240, target: margin },
    { start: 240, target: width - margin },
  ];
  for (const { start, target } of cases) {
    for (const side of [-1, 1]) {
      const p = divePath(start, 96, target, 560,
        { swing: 140, side, minX: margin, maxX: width - margin });
      for (let i = 0; i <= 40; i++) {
        const { x } = p.pointAt(i / 40);
        assert.ok(x >= margin - 1e-6 && x <= width - margin + 1e-6,
          `path bulged to x=${x} (start=${start}, side=${side})`);
      }
    }
  }
});

test('chooseDiveSide + clamped divePath keeps edge divers on-screen', () => {
  // The real beginDive pipeline: pick the side, clamp the control points;
  // sweep start/target positions across the whole screen.
  const width = 480;
  const margin = 8;
  // Enemies breaking off a formation are on-screen inside the margin, and so
  // is the player (the ship collides with the world bounds): sweep both
  // within [margin, width - margin] and require the path to stay there.
  for (let startX = margin; startX <= width - margin; startX += 16) {
    for (let targetX = margin; targetX <= width - margin; targetX += 32) {
      const swing = 140;
      const side = chooseDiveSide(startX, width, swing, { margin });
      const p = divePath(startX, 96, targetX, 560,
        { swing, side, minX: margin, maxX: width - margin });
      for (let i = 0; i <= 20; i++) {
        const { x } = p.pointAt(i / 20);
        assert.ok(x >= margin - 1e-6 && x <= width - margin + 1e-6,
          `off-screen bulge x=${x} (start=${startX}, target=${targetX})`);
      }
    }
  }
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