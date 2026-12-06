// M6 currency rules (src/logic/shards.js + the economy.rollDrop wiring the
// scene uses): perm/run drop-mods merge, pickup/drift/sweep geometry, and
// the wave-sweep target list.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SCAVENGER_PERM_BONUS, MAGNETISM_PERM_RATE, SHARD_DRIFT_FACTOR,
  permDropMods, mergeDropMods, permPickupMultiplier, effectivePickupRadius,
  driftRadius, shouldCollect, sweepTargets,
} from '../src/logic/shards.js';
import { rollDrop } from '../src/logic/economy.js';

test('permDropMods: Scavenger tiers add 5% drop chance each, never a value bonus', () => {
  assert.deepEqual(permDropMods({ scavenger: 0 }), { dropBonus: 0, valueBonus: 0 });
  assert.deepEqual(permDropMods({ scavenger: 2 }), { dropBonus: 0.1, valueBonus: 0 });
  assert.equal(permDropMods(undefined).dropBonus, 0);
  assert.equal(permDropMods({}).dropBonus, 0);
  // Hostile tiers degrade to zero.
  assert.equal(permDropMods({ scavenger: -3 }).dropBonus, 0);
  assert.equal(permDropMods({ scavenger: NaN }).dropBonus, 0);
  assert.equal(SCAVENGER_PERM_BONUS, 0.05); // matches shop.js track desc
});

test('mergeDropMods: run + perm bonuses add up; missing inputs are zero', () => {
  const merged = mergeDropMods(
    { dropBonus: 0.2, valueBonus: 1 }, { dropBonus: 0.1, valueBonus: 0 });
  // Float adds drift by ulps; compare with a tiny tolerance.
  assert.ok(Math.abs(merged.dropBonus - 0.3) < 1e-9);
  assert.equal(merged.valueBonus, 1);
  assert.deepEqual(mergeDropMods(undefined, undefined), { dropBonus: 0, valueBonus: 0 });
  assert.deepEqual(
    mergeDropMods({ dropBonus: 0.1, valueBonus: 2 }, undefined),
    { dropBonus: 0.1, valueBonus: 2 },
  );
});

test('merged mods feed rollDrop: scavenger raises chance, wealth raises value', () => {
  const mods = mergeDropMods(
    { dropBonus: 0.1, valueBonus: 1 }, // 1 Scavenger + 1 Wealth stack
    permDropMods({ scavenger: 2 }), // 2 perm Scavenger tiers
  );
  assert.ok(Math.abs(mods.dropBonus - 0.2) < 1e-9);
  assert.equal(mods.valueBonus, 1);
  // Tank: 0.6 base (M9 balance pass) + 0.2 = 0.8 chance, value 3 + 1 = 4.
  assert.equal(rollDrop('tank', () => 0.79, mods), 4);
  assert.equal(rollDrop('tank', () => 0.81, mods), 0);
  // Diver: 0.3 + 0.2 = 0.5 chance — drops below, not above, the line.
  assert.equal(rollDrop('diver', () => 0.49, mods), 2); // 1 + 1
  assert.equal(rollDrop('diver', () => 0.51, mods), 0);
});

test('permPickupMultiplier / effectivePickupRadius: +20% per Magnetism tier', () => {
  assert.equal(permPickupMultiplier(0), 1);
  assert.equal(permPickupMultiplier(3), 1 + 3 * MAGNETISM_PERM_RATE);
  assert.equal(MAGNETISM_PERM_RATE, 0.2); // matches shop.js track desc
  assert.equal(permPickupMultiplier(-2), 1); // hostile tier → no bonus
  assert.equal(permPickupMultiplier(NaN), 1);
  // The run's magnet-stack radius AND the perm tier compound.
  assert.equal(effectivePickupRadius(70, 2), 70 * 1.4);
  assert.equal(effectivePickupRadius(0, 3), 0);
  assert.equal(effectivePickupRadius(NaN, 3), 0);
});

test('driftRadius is the pickup radius scaled by the drift factor', () => {
  assert.equal(driftRadius(50), 50 * SHARD_DRIFT_FACTOR);
  assert.equal(SHARD_DRIFT_FACTOR, 1.6);
  assert.ok(driftRadius(70) > 70, 'drift band is larger than the pickup radius');
  assert.equal(driftRadius(-5), 0);
});

test('shouldCollect: within-or-on the radius, hostile input never collects', () => {
  assert.equal(shouldCollect(39, 40), true);
  assert.equal(shouldCollect(40, 40), true); // on the line collects
  assert.equal(shouldCollect(40.1, 40), false);
  assert.equal(shouldCollect(0, 0), true); // standing on it collects
  assert.equal(shouldCollect(NaN, 40), false);
  assert.equal(shouldCollect(10, NaN), false);
  assert.equal(shouldCollect(Infinity, 40), false);
  assert.equal(shouldCollect(-1, 40), false);
  assert.equal(shouldCollect(10, -1), false);
});

test('sweepTargets: uncollected, not-already-sweeping records only', () => {
  const a = { collected: false, sweeping: false };
  const b = { collected: true, sweeping: false };
  const c = { collected: false, sweeping: true };
  const d = { collected: false, sweeping: false };
  assert.deepEqual(sweepTargets([a, b, c, d]), [a, d]);
  assert.deepEqual(sweepTargets([]), []);
  assert.deepEqual(sweepTargets([null, undefined]), []);
});