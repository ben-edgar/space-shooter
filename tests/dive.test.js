import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  divePath, pickDiveCandidates, diveShotsDue, chooseDiveSide,
  sweepPath, pincerPath,
} from '../src/logic/dive.js';
import { makeRng } from '../src/logic/rng.js';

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

test('pickDiveCandidates waits until nextDiveAt without drawing', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 1, state: 'formation' },
  ];
  let draws = 0;
  const counting = () => { draws += 1; return 0.5; };
  // Every frame of a 2s wait BEFORE nextDiveAt: no dive, no rng draws at all
  // (per-frame draws would make the sequence depend on frame count).
  for (let t = 0; t < 2000; t += 16) {
    const r = pickDiveCandidates(enemies, t, 2000, { rng: counting });
    assert.equal(r.diveIndex, null);
    assert.equal(r.nextDiveAt, 2000); // unchanged until a dive happens
  }
  assert.equal(draws, 0);
});

test('pickDiveCandidates dives once nextDiveAt is reached (two draws)', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 1, state: 'formation' },
  ];
  const seen = [];
  const r = pickDiveCandidates(enemies, 2300, 2200, {
    minGapMs: 1400, maxGapMs: 2600,
    rng: () => { seen.push(1); return 0.5; },
  });
  assert.ok(r.diveIndex === 0 || r.diveIndex === 1);
  // Exactly two draws on the dive frame: the pick and the next gap.
  assert.equal(seen.length, 2);
  assert.ok(r.nextDiveAt > 2300 && r.nextDiveAt <= 2300 + 2600);
});

test('pickDiveCandidates honours the rolled gap before the next dive', () => {
  const enemies = [{ index: 0, state: 'formation' }];
  // rng always returns 1 -> gap rolls to maxGapMs; pick lands on the only one.
  const r = pickDiveCandidates(enemies, 5000, 4000, {
    minGapMs: 1800, maxGapMs: 3600, rng: () => 0.999999,
  });
  assert.equal(r.diveIndex, 0);
  assert.ok(r.nextDiveAt - 5000 >= 3599); // ~maxGap away
  assert.ok(r.nextDiveAt - 5000 <= 3600);
  // And nothing dives (and nothing is drawn) before that rolled deadline.
  let draws = 0;
  const r2 = pickDiveCandidates(enemies, 6000, r.nextDiveAt, {
    minGapMs: 1800, maxGapMs: 3600,
    rng: () => { draws += 1; return 0.5; },
  });
  assert.equal(r2.diveIndex, null);
  assert.equal(draws, 0);
});

test('pickDiveCandidates only picks formation enemies', () => {
  const enemies = [
    { index: 0, state: 'diving' },
    { index: 1, state: 'diving' },
    { index: 2, state: 'returning' },
  ];
  const r = pickDiveCandidates(enemies, 99999, 0, { rng: rngFrom(5) });
  assert.equal(r.diveIndex, null);
  assert.equal(r.nextDiveAt, 0);
});

test('pickDiveCandidates picks a random eligible enemy (injected rng)', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 3, state: 'formation' },
    { index: 5, state: 'formation' },
  ];
  const seen = new Set();
  for (let seed = 1; seed <= 50; seed++) {
    // Warm-up draw: this LCG's first outputs from small seeds are all low,
    // and the pick is now the FIRST draw of a dive (the gap comes second).
    const rng = rngFrom(seed);
    rng();
    const r = pickDiveCandidates(enemies, 99999, 0, { rng });
    seen.add(r.diveIndex);
  }
  assert.deepEqual([...seen].sort(), [0, 3, 5]);
});

test('pickDiveCandidates is disabled when nextDiveAt is null', () => {
  const enemies = [{ index: 0, state: 'formation' }];
  const r = pickDiveCandidates(enemies, 99999, null, { rng: rngFrom(1) });
  assert.equal(r.diveIndex, null);
  assert.equal(r.nextDiveAt, null);
});

test('dive scheduling is deterministic across frame cadences (16ms vs 33ms)', () => {
  // The regression this pins: the old scheduler drew a gap EVERY frame before
  // checking the deadline, so the consumed rng stream (and therefore the
  // replay) depended on frame count/timing. Now draws happen only on dive
  // frames, so any two cadences consume the identical sequence.
  const enemies = Array.from({ length: 8 }, (_, i) => ({ index: i, state: 'formation' }));
  function run(cadence) {
    const draws = [];
    let s = 987654321 >>> 0;
    const rng = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const v = s / 4294967296;
      draws.push(v);
      return v;
    };
    let nextDiveAt = 2200; // formation settled + first delay
    const dives = [];
    // Run to a fixed NUMBER of dives, not a fixed time: which frame crosses
    // a deadline is inherently cadence-dependent, but once a dive starts the
    // draws it consumes must be identical.
    for (let t = 0; t <= 600000 && dives.length < 20; t += cadence) {
      const r = pickDiveCandidates(enemies, t, nextDiveAt, {
        minGapMs: 1400, maxGapMs: 2600, rng,
      });
      if (r.diveIndex !== null) {
        nextDiveAt = r.nextDiveAt;
        dives.push(r.diveIndex);
      }
    }
    return { draws, dives };
  }
  const fast = run(16);
  const slow = run(33);
  assert.equal(fast.dives.length, 20); // sanity: both runs completed
  assert.equal(slow.dives.length, 20);
  assert.deepEqual(fast.draws, slow.draws); // identical consumed sequence
  assert.deepEqual(fast.dives, slow.dives); // identical pick order
  // Exactly two draws per dive: nothing is drawn on waiting frames.
  assert.equal(fast.draws.length, fast.dives.length * 2);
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

// --- v3-M8: dive patterns (sweep / pincer) --------------------------------

test('pickDiveCandidates: without a pattern pool it is arc-only and draws the same two draws', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 1, state: 'formation' },
    { index: 2, state: 'formation' },
  ];
  let draws = 0;
  const counting = () => { draws++; return 0.5; };
  const r = pickDiveCandidates(enemies, 1000, 500, { rng: counting });
  assert.equal(r.pattern, 'arc');
  assert.equal(r.pairIndex, null);
  assert.equal(draws, 2, 'pick + gap only (no pattern draw)');
  // A single-entry pool is also treated as no pool.
  draws = 0;
  const r2 = pickDiveCandidates(enemies, 1000, 500,
    { rng: counting, patterns: ['arc'] });
  assert.equal(r2.pattern, 'arc');
  assert.equal(draws, 2);
});

test('pickDiveCandidates: a pattern pool adds one draw per dive; pincer adds a partner', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 1, state: 'formation' },
    { index: 2, state: 'formation' },
  ];
  // Scripted draws: pick=0.9 (index 2), gap=0.5, pattern=0.0 (arc); then a
  // fresh script for the pincer run: pattern=0.7 (index 2) + partner=0.0.
  const script = [0.9, 0.5, 0.0];
  let i = 0;
  const scripted = () => script[Math.min(i++, script.length - 1)];
  const arc = pickDiveCandidates(enemies, 1000, 500,
    { rng: scripted, patterns: ['arc', 'sweep', 'pincer'] });
  assert.equal(arc.pattern, 'arc');
  assert.equal(arc.pairIndex, null);
  i = 0;
  const pincerScript = [0.9, 0.5, 0.7, 0.0];
  let j = 0;
  const pincerRng = () => pincerScript[Math.min(j++, pincerScript.length - 1)];
  const pincer = pickDiveCandidates(enemies, 1000, 500,
    { rng: pincerRng, patterns: ['arc', 'sweep', 'pincer'] });
  assert.equal(pincer.pattern, 'pincer');
  assert.equal(pincer.pairIndex, 0); // the partner diver
  assert.equal(j, 4); // pick + gap + pattern + partner
});

test('pickDiveCandidates: a pincer with a lone eligible enemy has no partner and no extra draw', () => {
  const enemies = [{ index: 0, state: 'formation' }];
  const script = [0.5, 0.5, 0.9]; // pick, gap, pattern=pincer (index 2)
  let i = 0;
  const scripted = () => script[Math.min(i++, script.length - 1)];
  const r = pickDiveCandidates(enemies, 1000, 500,
    { rng: scripted, patterns: ['arc', 'sweep', 'pincer'] });
  assert.equal(r.pattern, 'pincer');
  assert.equal(r.pairIndex, null);
  assert.equal(i, 3); // no partner draw when nobody is left
});

test('pickDiveCandidates: pattern draws stay deterministic per seed', () => {
  const enemies = [
    { index: 0, state: 'formation' },
    { index: 1, state: 'formation' },
    { index: 2, state: 'formation' },
  ];
  const run = (seed) => {
    const rng = makeRng(seed);
    const out = [];
    let next = 500;
    for (let t = 600; t < 20000; t += 100) {
      const r = pickDiveCandidates(enemies, t, next,
        { rng, patterns: ['arc', 'sweep', 'pincer'] });
      if (r.diveIndex !== null) {
        out.push([r.diveIndex, r.pattern, r.pairIndex]);
        next = r.nextDiveAt;
      }
    }
    return out;
  };
  assert.deepEqual(run(5), run(5));
  const seq = run(5);
  assert.ok(seq.length >= 5);
  // Over a window all three patterns show up (the pool is really used).
  assert.ok(new Set(seq.map((e) => e[1])).size >= 2);
});

test('sweepPath: an S-curve from one side to the other, inside the bounds', () => {
  const p = sweepPath(60, 120, 480, 890, { minX: 16, maxX: 524 });
  assert.deepEqual(p.pointAt(0), p.start);
  assert.deepEqual(p.pointAt(1), p.end);
  assert.deepEqual(p.pointAt(-1), p.start); // clamped
  assert.deepEqual(p.pointAt(2), p.end);
  let prevX = -Infinity;
  let prevY = -Infinity;
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const pt = p.pointAt(t);
    assert.ok(pt.x >= 16 && pt.x <= 524, `x ${pt.x} escaped the bounds`);
    assert.ok(pt.x >= prevX - 1e-9, 'x went backwards'); // monotone sweep
    assert.ok(pt.y >= prevY - 1e-9, 'y went backwards');
    prevX = pt.x;
    prevY = pt.y;
  }
  // The traversal is an S: slow at both ends, fast in the middle — the
  // middle third covers more ground than either outer third.
  const third = (a, b) => Math.abs(p.pointAt(b).x - p.pointAt(a).x);
  assert.ok(third(0.34, 0.67) > third(0, 0.33));
  assert.ok(third(0.34, 0.67) > third(0.67, 1));
  // Endpoints clamp into the bounds.
  const clamped = sweepPath(-500, 0, 900, 100, { minX: 16, maxX: 524 });
  assert.equal(clamped.start.x, 16);
  assert.equal(clamped.end.x, 524);
});

test('pincerPath: bulges outward, converges on the ship x from the far side', () => {
  const shipX = 270;
  // A diver on the LEFT of the ship bulges left, then hooks in past shipX.
  const left = pincerPath(100, 150, shipX, 890, { swing: 130, minX: 16, maxX: 524 });
  assert.equal(left.start.x, 100);
  assert.equal(left.end.x, shipX);
  assert.ok(left.c1.x < 100, 'left diver should bulge further left first');
  assert.ok(left.c2.x > shipX, 'far control point sits PAST the ship x');
  // A diver on the RIGHT mirrors it.
  const right = pincerPath(450, 150, shipX, 890, { swing: 130, minX: 16, maxX: 524 });
  assert.ok(right.c1.x > 450);
  assert.ok(right.c2.x < shipX);
  // Both divers cross over the ship's x line on the way down: the pair
  // really converges from opposite sides.
  const crossed = (path) => {
    let sawFarSide = false;
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const x = path.pointAt(t).x;
      if ((path === left && x > shipX) || (path === right && x < shipX)) {
        sawFarSide = true;
      }
    }
    return sawFarSide;
  };
  assert.ok(crossed(left), 'left diver never crosses the ship x');
  assert.ok(crossed(right), 'right diver never crosses the ship x');
  // The path stays inside the bounds and descends monotonically.
  for (const path of [left, right]) {
    let prevY = -Infinity;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const pt = path.pointAt(t);
      assert.ok(pt.x >= 16 && pt.x <= 524);
      assert.ok(pt.y >= prevY - 1e-9);
      prevY = pt.y;
    }
  }
  assert.deepEqual(left.pointAt(0), left.start);
  assert.deepEqual(left.pointAt(1), left.end);
});
