import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  HUE_MAGENTA,
  HUE_CYAN,
  HUES,
  canDamage,
  flipHue,
  hueHex,
  altHueForShot,
  assignWaveHues,
} from '../src/logic/hues.js';

// Deterministic LCG so assignment tests never flake.
function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('hue constants match the design palette', () => {
  assert.equal(HUE_MAGENTA, 0xff2bd6);
  assert.equal(HUE_CYAN, 0x22e6ff);
  assert.deepEqual(HUES, [HUE_MAGENTA, HUE_CYAN]);
});

test('canDamage is true only for an exact hue match', () => {
  assert.equal(canDamage(HUE_MAGENTA, HUE_MAGENTA), true);
  assert.equal(canDamage(HUE_CYAN, HUE_CYAN), true);
  assert.equal(canDamage(HUE_MAGENTA, HUE_CYAN), false);
  assert.equal(canDamage(HUE_CYAN, HUE_MAGENTA), false);
});

test('flipHue swaps the two hues and is an involution', () => {
  assert.equal(flipHue(HUE_MAGENTA), HUE_CYAN);
  assert.equal(flipHue(HUE_CYAN), HUE_MAGENTA);
  assert.equal(flipHue(flipHue(HUE_MAGENTA)), HUE_MAGENTA);
  // Unknown values fall back to magenta (defensive).
  assert.equal(flipHue(0), HUE_MAGENTA);
  assert.equal(flipHue(12345), HUE_MAGENTA);
});

test('hueHex renders CSS hex strings', () => {
  assert.equal(hueHex(HUE_MAGENTA), '#ff2bd6');
  assert.equal(hueHex(HUE_CYAN), '#22e6ff');
});

test('assignWaveHues: ratio 0 gives an all-magenta wave', () => {
  const rng = rngFrom(1);
  const hues = assignWaveHues(12, 0, rng);
  assert.equal(hues.length, 12);
  assert.ok(hues.every((h) => h === HUE_MAGENTA));
});

test('assignWaveHues: ratio 1 gives an all-cyan wave', () => {
  const hues = assignWaveHues(10, 1, rngFrom(2));
  assert.ok(hues.every((h) => h === HUE_CYAN));
});

test('assignWaveHues: a mixed wave always shows both hues', () => {
  // Even with a deliberately skewed rng sequence that could come out pure,
  // the mix guarantee must kick in for count >= 2 and 0 < ratio < 1.
  const allHigh = () => 0.99; // never below ratio: would be all magenta
  const hues = assignWaveHues(6, 0.4, allHigh);
  assert.ok(hues.includes(HUE_CYAN), 'must guarantee at least one cyan');
  assert.ok(hues.includes(HUE_MAGENTA));
  const allLow = () => 0.01; // would be all cyan
  const mixed = assignWaveHues(6, 0.4, allLow);
  assert.ok(mixed.includes(HUE_MAGENTA), 'must guarantee at least one magenta');
  assert.ok(mixed.includes(HUE_CYAN));
});

test('assignWaveHues is deterministic with an injected rng', () => {
  const a = assignWaveHues(16, 0.5, rngFrom(42));
  const b = assignWaveHues(16, 0.5, rngFrom(42));
  assert.deepEqual(a, b);
  // And with a healthy rng the mix roughly tracks the ratio.
  const hues = assignWaveHues(200, 0.5, rngFrom(7));
  const cyan = hues.filter((h) => h === HUE_CYAN).length;
  assert.ok(cyan > 60 && cyan < 140, `cyan share drifted: ${cyan}/200`);
});

test('assignWaveHues clamps the ratio and handles tiny counts', () => {
  const single = assignWaveHues(1, 0.5, rngFrom(3));
  assert.equal(single.length, 1);
  assert.ok(single[0] === HUE_MAGENTA || single[0] === HUE_CYAN);
  const over = assignWaveHues(5, 1.7, rngFrom(3)); // ratio clamped to 1
  assert.ok(over.every((h) => h === HUE_CYAN));
  const under = assignWaveHues(5, -0.5, rngFrom(3)); // clamped to 0
  assert.ok(under.every((h) => h === HUE_MAGENTA));
});

test('altHueForShot alternates magenta/cyan by shot index (Prism, M7)', () => {
  assert.equal(altHueForShot(0), HUE_MAGENTA);
  assert.equal(altHueForShot(1), HUE_CYAN);
  assert.equal(altHueForShot(2), HUE_MAGENTA);
  assert.equal(altHueForShot(3), HUE_CYAN);
  // Defensive: hostile indices fall back to the first shot's hue.
  assert.equal(altHueForShot(-1), HUE_MAGENTA);
  assert.equal(altHueForShot(NaN), HUE_MAGENTA);
  assert.equal(altHueForShot(1.9), HUE_CYAN); // floor(1.9) = 1 -> cyan
  assert.equal(altHueForShot(4), altHueForShot(0)); // cycles every 2 shots
});
