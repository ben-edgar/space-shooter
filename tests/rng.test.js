// v2 M1: the seeded PRNG behind ?seed=N. Determinism is the whole point —
// the same seed must replay the same gameplay sequence, different seeds must
// diverge, and every value must be a legal uniform [0,1) draw.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { makeRng, makeRngChannels, pick } from '../src/logic/rng.js';

test('makeRng: same seed produces the identical sequence', () => {
  const a = makeRng(123);
  const b = makeRng(123);
  const seqA = Array.from({ length: 200 }, () => a());
  const seqB = Array.from({ length: 200 }, () => b());
  assert.deepEqual(seqA, seqB);
});

test('makeRng: different seeds diverge quickly', () => {
  const a = makeRng(1);
  const b = makeRng(2);
  const seqA = Array.from({ length: 20 }, () => a());
  const seqB = Array.from({ length: 20 }, () => b());
  assert.notDeepEqual(seqA, seqB);
  // Not just "differ once": the bulk of the draws must differ too.
  let same = 0;
  for (let i = 0; i < seqA.length; i++) if (seqA[i] === seqB[i]) same++;
  assert.ok(same <= 2, `only ${same}/20 draws matched by chance`);
});

test('makeRng: values stay in [0, 1) with sane spread', () => {
  const rng = makeRng(42);
  let min = 1;
  let max = 0;
  for (let i = 0; i < 10000; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1, `value in [0,1): ${v}`);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  // A millionths-precision 32-bit generator over 10k draws must cover both
  // ends well (guards against a degenerate low-bit generator).
  assert.ok(min < 0.001, `min near 0: ${min}`);
  assert.ok(max > 0.999, `max near 1: ${max}`);
});

test('makeRng: non-finite seeds fall back to a working generator', () => {
  for (const seed of [NaN, Infinity, undefined]) {
    const v = makeRng(seed)();
    assert.ok(v >= 0 && v < 1);
  }
});

test('makeRngChannels: same seed -> identical channels, different seeds diverge', () => {
  const a = makeRngChannels(42, 3).map((rng) => [rng(), rng(), rng()]);
  const b = makeRngChannels(42, 3).map((rng) => [rng(), rng(), rng()]);
  assert.deepEqual(a, b); // channels are a pure function of the seed
  // Channels are independent streams: channel 0 of seed 42 is not the same
  // sequence as channel 1 (or any other seed's channel 0).
  const c = makeRngChannels(43, 3).map((rng) => [rng(), rng(), rng()]);
  assert.notDeepEqual(a[0], c[0]);
  assert.notDeepEqual(a[0], a[1]);
  assert.notDeepEqual(a[1], a[2]);
});

test('makeRngChannels: non-finite seed still yields working channels', () => {
  const channels = makeRngChannels(NaN, 2);
  assert.equal(channels.length, 2);
  for (const rng of channels) {
    const v = rng();
    assert.ok(v >= 0 && v < 1);
  }
});

test('pick: chooses uniformly by index and handles empty lists', () => {
  const items = ['a', 'b', 'c'];
  // rng() = 0 -> first, 0.5 -> middle, ~1 -> last; out-of-range guarded by
  // the generator contract, pick itself just indexes.
  assert.equal(pick(items, () => 0), 'a');
  assert.equal(pick(items, () => 0.5), 'b');
  assert.equal(pick(items, () => 0.999), 'c');
  assert.equal(pick([], Math.random), undefined);
});
