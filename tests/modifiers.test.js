// v3-M8 wave modifiers: the 30% seeded roll from wave 8 and the effects
// table the wiring reads. Pure data — no Phaser.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MODIFIER_IDS, MODIFIER_FIRST_WAVE, MODIFIER_CHANCE, MODIFIERS,
  rollModifier, modifierEffects,
} from '../src/logic/modifiers.js';
import { makeRng, makeRngChannels } from '../src/logic/rng.js';

test('rollModifier: waves 1-7 never roll — and never DRAW (channel untouched)', () => {
  let draws = 0;
  const counting = () => { draws++; return 0; };
  for (let w = 1; w < MODIFIER_FIRST_WAVE; w++) {
    assert.equal(rollModifier(w, counting), null);
  }
  assert.equal(draws, 0, 'an early-wave roll must not consume the channel');
  assert.equal(MODIFIER_FIRST_WAVE, 8);
});

test('rollModifier: ~30% of waves 8+ roll exactly one modifier', () => {
  const rng = makeRng(4242);
  let rolled = 0;
  const n = 100000;
  for (let i = 0; i < n; i++) {
    if (rollModifier(12, rng) !== null) rolled++;
  }
  const rate = rolled / n;
  assert.ok(rate > MODIFIER_CHANCE - 0.03 && rate < MODIFIER_CHANCE + 0.03,
    `roll rate ${rate.toFixed(3)} drifted from ${MODIFIER_CHANCE}`);
  assert.equal(MODIFIER_CHANCE, 0.3);
});

test('rollModifier: every modifier id comes up, draws stay event-fixed', () => {
  const rng = makeRng(7);
  const seen = new Set();
  for (let i = 0; i < 20000; i++) {
    const id = rollModifier(10, rng);
    if (id !== null) seen.add(id);
  }
  for (const id of MODIFIER_IDS) {
    assert.ok(seen.has(id), `${id} never rolled`);
  }
  // Same seed, same sequence (the whole point of the seeded channel).
  const a = makeRng(99);
  const b = makeRng(99);
  for (let i = 0; i < 500; i++) {
    assert.equal(rollModifier(9, a), rollModifier(9, b));
  }
});

test('rollModifier: exactly one draw when it misses, two when it hits', () => {
  // Event-fixed draw counts keep ?seed= honest: a miss consumes one draw,
  // a hit consumes two (chance, then which one). Drive it with a scripted
  // generator: 0.1 (< 0.3, a hit) + 0.0 (picks index 0), then 0.9 (a miss).
  let draws = 0;
  const script = [0.1, 0.0, 0.9];
  const scripted = () => script[Math.min(draws++, script.length - 1)];
  assert.equal(rollModifier(8, scripted), 'swiftWinds');
  assert.equal(draws, 2); // chance draw + pick draw
  assert.equal(rollModifier(8, scripted), null);
  assert.equal(draws, 3); // chance draw only (miss)
});

test('modifierEffects: the effects table matches DESIGN v3-M8', () => {
  assert.deepEqual(Object.keys(MODIFIERS).sort(),
    [...MODIFIER_IDS].sort());
  assert.equal(MODIFIER_IDS.length, 4);
  // Swift Winds: dives 40% faster.
  assert.equal(modifierEffects('swiftWinds').diveDurationMul, 0.6);
  // Mirror Hue: the hue roles swap (the cyan ratio inverts).
  assert.equal(modifierEffects('mirrorHue').hueMirror, true);
  // Shard Rush: drops x2.
  assert.equal(modifierEffects('shardRush').dropMul, 2);
  // Iron Rain: fire +50%, drops x1.5.
  const iron = modifierEffects('ironRain');
  assert.equal(iron.fireRateMul, 1.5);
  assert.equal(iron.dropMul, 1.5);
  // Every entry carries its card name.
  for (const id of MODIFIER_IDS) {
    assert.match(modifierEffects(id).name, /^[A-Z ]+$/);
    assert.equal(modifierEffects(id).id, id);
  }
  // Unknown / null ids give null.
  assert.equal(modifierEffects('nope'), null);
  assert.equal(modifierEffects(null), null);
});

test('the seeded channels roll a stable per-wave modifier sequence', () => {
  // The scene's channel-9 contract: same seed -> same wave modifiers.
  const a = makeRngChannels(19, 10)[9];
  const b = makeRngChannels(19, 10)[9];
  for (let w = 8; w <= 30; w++) {
    assert.equal(rollModifier(w, a), rollModifier(w, b));
  }
  // Seed 19, wave 12 rolls swiftWinds naturally (used by tests/e2e).
  assert.equal(rollModifier(12, makeRngChannels(19, 10)[9]), 'swiftWinds');
});