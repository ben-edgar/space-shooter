// M8 hangar logic: the pure purchase/equip state transitions and the hull /
// precision folds into the run's derived stats. No Phaser, no storage.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { defaultSave } from '../src/logic/save.js';
import {
  buyShip, equipShip, buyPerm, buyCosmetic, equipCosmetic,
} from '../src/logic/hangar.js';
import { startLives, shipById } from '../src/logic/ships.js';
import {
  deriveEffects, fireCooldownMs, PERM_PRECISION_RATE,
} from '../src/logic/runEffects.js';

/** A save with money in it. */
function rich(overrides = {}) {
  return { ...defaultSave(), shards: 500, ...overrides };
}

// --- buyShip / equipShip ----------------------------------------------------

test('buyShip deducts, unlocks and equips — input save untouched', () => {
  const save = rich();
  const next = buyShip(save, 'wasp');
  assert.ok(next);
  assert.equal(next.shards, 400);
  assert.ok(next.unlockedShips.includes('wasp'));
  assert.equal(next.equippedShip, 'wasp');
  // The original is NOT mutated.
  assert.equal(save.shards, 500);
  assert.equal(save.equippedShip, 'whisper');
  assert.ok(!save.unlockedShips.includes('wasp'));
});

test('buyShip refuses unknown, already-unlocked and unaffordable ships', () => {
  assert.equal(buyShip(rich(), 'bogus'), null);
  assert.equal(buyShip(rich(), 'whisper'), null); // starter: already unlocked
  const poor = rich({ shards: 99 });
  assert.equal(buyShip(poor, 'wasp'), null); // wasp costs 100
  const exact = rich({ shards: 100 });
  assert.equal(buyShip(exact, 'wasp').shards, 0);
});

test('equipShip equips unlocked ships only', () => {
  const save = rich({ unlockedShips: ['whisper', 'prism'] });
  assert.equal(equipShip(save, 'prism').equippedShip, 'prism');
  assert.equal(equipShip(save, 'wasp'), null); // locked
  assert.equal(equipShip(save, 'bogus'), null);
  assert.equal(save.equippedShip, 'whisper'); // input untouched
});

// --- buyPerm ----------------------------------------------------------------

test('buyPerm buys the next tier and deducts the tier price', () => {
  const next = buyPerm(rich(), 'hull');
  assert.equal(next.perm.hull, 1);
  assert.equal(next.shards, 350); // 500 - 150
  // Other tracks untouched, input untouched.
  assert.equal(next.perm.precision, 0);
  assert.equal(rich().perm.hull, 0);
});

test('buyPerm refuses unknown, maxed and unaffordable tracks', () => {
  assert.equal(buyPerm(rich(), 'bogus'), null);
  const maxed = rich({ perm: { ...defaultSave().perm, hull: 2 } });
  assert.equal(buyPerm(maxed, 'hull'), null); // hull maxTier is 2
  const poor = rich({ shards: 149 });
  assert.equal(buyPerm(poor, 'hull'), null);
  assert.equal(buyPerm(rich({ shards: 150 }), 'hull').shards, 0);
  // Tiers stack one at a time (hull tier 2 costs 400 — needs the bigger purse).
  assert.equal(buyPerm(buyPerm(rich({ shards: 750 }), 'hull'), 'hull').perm.hull, 2);
  assert.equal(buyPerm(buyPerm(rich({ shards: 549 }), 'hull'), 'hull'), null); // 549-150=399 < 400
  assert.equal(buyPerm(rich(), 'hull').shards, 350);
});

test('buyPerm: Coolant (v3 M4) buys 125 then 300, maxes at tier 2', () => {
  const one = buyPerm(rich(), 'coolant');
  assert.equal(one.perm.coolant, 1);
  assert.equal(one.shards, 375); // 500 - 125
  const two = buyPerm(one, 'coolant');
  assert.equal(two.perm.coolant, 2);
  assert.equal(two.shards, 75); // 375 - 300
  assert.equal(buyPerm(two, 'coolant'), null); // maxed (maxTier 2)
  assert.equal(buyPerm(rich({ shards: 124 }), 'coolant'), null); // unaffordable
  assert.equal(buyPerm(rich({ shards: 125 }), 'coolant').shards, 0);
  // Other tracks untouched; the input save is never mutated.
  assert.equal(one.perm.hull, 0);
  assert.equal(rich().perm.coolant, 0);
});

// --- cosmetics --------------------------------------------------------------

test('buyCosmetic deducts, owns and auto-equips in its category', () => {
  const next = buyCosmetic(rich(), 'trail.ribbon');
  assert.equal(next.shards, 440); // 500 - 60
  assert.ok(next.ownedCosmetics.includes('trail.ribbon'));
  assert.equal(next.equippedCosmetics.trail, 'trail.ribbon');
  // The other categories keep their defaults.
  assert.equal(next.equippedCosmetics.boom, 'boom.burst');
  assert.equal(next.equippedCosmetics.color, 'color.neon');
});

test('buyCosmetic refuses unknown, owned and unaffordable items', () => {
  assert.equal(buyCosmetic(rich(), 'bogus'), null);
  assert.equal(buyCosmetic(rich(), 'color.neon'), null); // default-owned
  const poor = rich({ shards: 59 });
  assert.equal(buyCosmetic(poor, 'trail.ribbon'), null); // costs 60
  assert.equal(buyCosmetic(rich({ shards: 60 }), 'trail.ribbon').shards, 0);
});

test('equipCosmetic equips owned items in the right category only', () => {
  const save = rich({ ownedCosmetics: [...defaultSave().ownedCosmetics, 'boom.ring'] });
  assert.equal(equipCosmetic(save, 'boom', 'boom.ring').equippedCosmetics.boom, 'boom.ring');
  assert.equal(equipCosmetic(save, 'trail', 'boom.ring'), null); // wrong category
  assert.equal(equipCosmetic(save, 'boom', 'trail.dot'), null); // not owned
  assert.equal(equipCosmetic(save, 'boom', 'bogus'), null);
  assert.equal(save.equippedCosmetics.boom, 'boom.burst'); // input untouched
});

// --- hull lives + precision fire rate (M8 "make purchases matter") ----------

test('startLives: ship lives plus one per Hull tier, hostile tiers safe', () => {
  assert.equal(startLives(shipById('whisper')), 3);
  assert.equal(startLives(shipById('whisper'), 0), 3);
  assert.equal(startLives(shipById('whisper'), 2), 5);
  assert.equal(startLives(shipById('wasp'), 1), 3);
  assert.equal(startLives(shipById('bulwark'), 2), 6);
  assert.equal(startLives(shipById('wasp'), NaN), 2);
  assert.equal(startLives(shipById('wasp'), -1), 2);
});

test('precision: fire cooldown divided by (1 + 0.08*tier)', () => {
  const p = PERM_PRECISION_RATE;
  assert.equal(p, 0.08);
  // Unupgraded: unchanged (backwards compatible).
  assert.equal(fireCooldownMs({}), 220);
  assert.equal(fireCooldownMs({}, undefined, 0), 220);
  // Precision alone: 220 / 1.08, 220 / 1.24 at tier 3.
  assert.ok(Math.abs(fireCooldownMs({}, 220, 1) - 220 / 1.08) < 1e-9);
  assert.ok(Math.abs(fireCooldownMs({}, 220, 3) - 220 / (1 + 3 * p)) < 1e-9);
  // Hostile tiers degrade to 0.
  assert.equal(fireCooldownMs({}, 220, NaN), 220);
  assert.equal(fireCooldownMs({}, 220, -2), 220);
});

test('deriveEffects folds perm precision with the ship and rapidFire levels', () => {
  // No perm arg: identical to the old two-arg behaviour.
  const base = deriveEffects({}, null);
  assert.equal(base.fireCooldownMs, 220);
  const wasp = shipById('wasp');
  assert.equal(deriveEffects({}, wasp).fireCooldownMs, 160);
  // Ship + precision: 160 / 1.08.
  const eff = deriveEffects({}, wasp, { precision: 1 });
  assert.ok(Math.abs(eff.fireCooldownMs - 160 / 1.08) < 1e-9);
  // Precision + Rapid Fire level II (+40%, M3 level table): both apply.
  const both = deriveEffects({ rapidFire: 2 }, wasp, { precision: 1 });
  assert.ok(Math.abs(
    both.fireCooldownMs - 160 / (1 + 0.40) / (1 + 0.08)) < 1e-9);
  // Hostile perm objects are safe.
  assert.equal(deriveEffects({}, null, { precision: NaN }).fireCooldownMs, 220);
  assert.equal(deriveEffects({}, null, null).fireCooldownMs, 220);
});