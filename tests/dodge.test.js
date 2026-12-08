// Warp Drive dodge (v3 M3, src/logic/dodge.js): the PURE roll decision.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rollDodge } from '../src/logic/dodge.js';

test('rollDodge: no upgrade (0 / undefined / NaN) never dodges', () => {
  assert.equal(rollDodge(0), false);
  assert.equal(rollDodge(undefined), false);
  assert.equal(rollDodge(NaN), false);
  assert.equal(rollDodge(-0.5), false);
});

test('rollDodge: zero chance never draws the rng', () => {
  let draws = 0;
  assert.equal(rollDodge(0, () => { draws += 1; return 0; }), false);
  assert.equal(draws, 0);
});

test('rollDodge: chance 1 always dodges (rng < 1)', () => {
  assert.equal(rollDodge(1, () => 0), true);
  assert.equal(rollDodge(1, () => 0.999), true);
});

test('rollDodge: partial chance compares rng < chance (level II = 0.18)', () => {
  assert.equal(rollDodge(0.18, () => 0.17), true); // inside
  assert.equal(rollDodge(0.18, () => 0.18), false); // boundary: not <
  assert.equal(rollDodge(0.18, () => 0.9), false); // outside
});

test('rollDodge: level III (0.25) dodges roughly a quarter of rolls', () => {
  // Deterministic sweep: exactly the rng draws below 0.25 dodge.
  let dodges = 0;
  for (let r = 0; r < 100; r += 1) {
    if (rollDodge(0.25, () => r / 100)) dodges += 1;
  }
  assert.equal(dodges, 25);
});