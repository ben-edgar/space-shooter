// Tests for the v2 data tables: enemy roster, economy, upgrades, ships,
// shop and save shape. Deterministic (no Math.random).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ENEMY_TYPES, ENEMY_STATS, statsFor, typeMixFor, pickTypeFor,
  SPLITTER_CHILD, SPLITTER_CHILD_COUNT,
} from '../src/logic/enemyTypes.js';
import { rollDrop, addShards, canAfford, trySpend } from '../src/logic/economy.js';
import {
  UPGRADE_POOL, RARITIES, upgradeById, draftUpgrades, freshStacks, takeUpgrade,
} from '../src/logic/upgrades.js';
import { SHIPS, STARTER_SHIP_ID, shipById, normalizeUnlocked, isUnlocked, isShipId } from '../src/logic/ships.js';
import {
  PERM_TRACKS, trackById, nextTierPrice,
  COSMETICS, DEFAULT_COSMETICS, cosmeticById, totalCosmeticCost,
} from '../src/logic/shop.js';
import { SAVE_KEY, SAVE_VERSION, defaultSave } from '../src/logic/save.js';

// --- enemy roster -----------------------------------------------------------

test('roster has at least 5 behaviors plus splitlings', () => {
  const behaviors = new Set(ENEMY_TYPES.map((t) => ENEMY_STATS[t].behavior));
  assert.ok(ENEMY_TYPES.length >= 6);
  for (const b of ['formation', 'sniper', 'tank', 'splitter', 'kamikaze']) {
    assert.ok(behaviors.has(b), `missing behavior ${b}`);
  }
});

test('tank is the toughest, splitlings the weakest', () => {
  assert.equal(ENEMY_STATS.tank.hp, 4);
  assert.equal(ENEMY_STATS.splitling.hp, 1);
  assert.equal(ENEMY_STATS.splitling.points, 5);
  assert.equal(SPLITTER_CHILD, 'splitling');
  assert.equal(SPLITTER_CHILD_COUNT, 2);
});

test('statsFor falls back to diver for unknown ids', () => {
  assert.equal(statsFor('bogus'), ENEMY_STATS.diver);
  assert.equal(statsFor(undefined), ENEMY_STATS.diver);
});

test('type mix: wave 1 is all divers, tougher types arrive on schedule', () => {
  assert.deepEqual(typeMixFor(1), { diver: 60, sniper: 0, tank: 0, splitter: 0, kamikaze: 0, splitling: 0 });
  assert.ok(typeMixFor(2).sniper > 0);
  assert.equal(typeMixFor(2).tank, 0);
  assert.ok(typeMixFor(3).tank > 0);
  assert.ok(typeMixFor(4).splitter > 0);
  assert.ok(typeMixFor(5).kamikaze > 0);
  // divers thin out but never vanish
  assert.ok(typeMixFor(20).diver > 0);
  assert.ok(typeMixFor(20).tank >= typeMixFor(3).tank);
});

test('pickTypeFor never returns splitlings and respects the mix', () => {
  const rng = (() => { let s = 42; return () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31; })();
  for (let i = 0; i < 500; i++) {
    const t = pickTypeFor(6, rng);
    assert.notEqual(t, 'splitling');
    assert.ok(ENEMY_TYPES.includes(t));
  }
  // wave 1 always diver regardless of rng
  assert.equal(pickTypeFor(1, () => 0.999), 'diver');
  assert.equal(pickTypeFor(1, () => 0), 'diver');
});

// --- economy ----------------------------------------------------------------

test('rollDrop: rng below chance drops the shard value', () => {
  assert.equal(rollDrop('diver', () => 0.0), 1); // 0.0 < 0.30
  assert.equal(rollDrop('diver', () => 0.29), 1);
  assert.equal(rollDrop('diver', () => 0.31), 0); // 0.31 >= 0.30
  assert.equal(rollDrop('tank', () => 0.59), 3);
  assert.equal(rollDrop('tank', () => 0.61), 0); // M9: tank dropChance 0.60
});

test('rollDrop mods: dropBonus and valueBonus apply and clamp', () => {
  assert.equal(rollDrop('splitling', () => 0.05, { dropBonus: 0.1 }), 1); // 0.05 < 0.1+0.1
  assert.equal(rollDrop('splitling', () => 0.25, { dropBonus: 0.1 }), 0);
  assert.equal(rollDrop('diver', () => 0.0, { valueBonus: 1 }), 2);
  assert.equal(rollDrop('diver', () => 0.0, { dropBonus: 2 }), 1); // chance clamps to 1
});

test('addShards sanitizes and adds', () => {
  assert.equal(addShards(10, 5), 15);
  assert.equal(addShards(-3, 5), 5);
  assert.equal(addShards(NaN, 2.7), 2);
});

test('canAfford / trySpend', () => {
  assert.ok(canAfford(100, 100));
  assert.ok(!canAfford(99, 100));
  assert.equal(trySpend(100, 100), 0);
  assert.equal(trySpend(99, 100), null);
});

// --- upgrades ---------------------------------------------------------------

test('pool has at least 12 upgrades with valid rarities', () => {
  assert.ok(UPGRADE_POOL.length >= 12);
  const ids = new Set();
  for (const u of UPGRADE_POOL) {
    assert.ok(RARITIES[u.rarity], `${u.id} has bad rarity ${u.rarity}`);
    assert.ok(u.maxStacks >= 1);
    assert.ok(!ids.has(u.id), `duplicate id ${u.id}`);
    ids.add(u.id);
  }
  // hue-playing upgrades are in the pool
  for (const id of ['phaseRounds', 'novaFlip', 'wingDrone']) {
    assert.ok(upgradeById(id), `missing hue upgrade ${id}`);
  }
});

test('draftUpgrades is deterministic and duplicate-free', () => {
  const rng = (() => { let s = 7; return () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31; })();
  const a = draftUpgrades({ rng });
  const b = draftUpgrades({ rng: (() => { let s = 7; return () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31; })() });
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  assert.equal(new Set(a.map((c) => c.id)).size, 3);
});

test('draftUpgrades respects stack caps', () => {
  const stacks = freshStacks();
  for (const u of UPGRADE_POOL) stacks[u.id] = u.maxStacks; // nothing eligible
  assert.deepEqual(draftUpgrades({ stacks }), []);
  // only one eligible
  const almost = freshStacks();
  for (const u of UPGRADE_POOL) if (u.id !== 'overcharge') almost[u.id] = u.maxStacks;
  const cards = draftUpgrades({ stacks: almost, count: 3 });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].id, 'overcharge');
});

test('takeUpgrade increments and clamps', () => {
  let stacks = freshStacks();
  stacks = takeUpgrade(stacks, 'rapidFire');
  stacks = takeUpgrade(stacks, 'rapidFire');
  assert.equal(stacks.rapidFire, 2);
  for (let i = 0; i < 10; i++) stacks = takeUpgrade(stacks, 'rapidFire');
  assert.equal(stacks.rapidFire, 5);
  // unknown id is a no-op
  assert.deepEqual(takeUpgrade(stacks, 'nope'), stacks);
});

// --- ships ------------------------------------------------------------------

test('four ships with distinct feels; starter is free and balanced', () => {
  assert.equal(SHIPS.length, 4);
  const starter = shipById(STARTER_SHIP_ID);
  assert.equal(starter.price, 0);
  assert.equal(starter.lives, 3);
  const wasp = shipById('wasp');
  assert.ok(wasp.speed > starter.speed);
  assert.ok(wasp.lives < starter.lives);
  assert.ok(wasp.hitboxScale < 1);
  const bulwark = shipById('bulwark');
  assert.ok(bulwark.speed < starter.speed);
  assert.ok(bulwark.lives > starter.lives);
  assert.equal(bulwark.special, 'shieldStart');
  assert.equal(shipById('prism').special, 'altHue');
  // prices ascend after the starter
  assert.ok(wasp.price < bulwark.price);
  assert.ok(bulwark.price < shipById('prism').price);
});

test('isShipId accepts only real ship ids', () => {
  assert.ok(isShipId('wasp'));
  assert.ok(!isShipId('bogus'));
  assert.ok(!isShipId(null));
});

test('shipById falls back to the starter; normalizeUnlocked is defensive', () => {
  assert.equal(shipById('ghost').id, STARTER_SHIP_ID);
  assert.deepEqual(normalizeUnlocked(['wasp', 'fake', 'prism', 'wasp']), ['whisper', 'wasp', 'prism']);
  assert.deepEqual(normalizeUnlocked(undefined), ['whisper']);
});

// --- shop -------------------------------------------------------------------

test('perm tracks are tiered with rising prices', () => {
  assert.equal(PERM_TRACKS.length, 4);
  for (const t of PERM_TRACKS) {
    assert.equal(t.prices.length, t.maxTier);
    for (let i = 1; i < t.prices.length; i++) {
      assert.ok(t.prices[i] > t.prices[i - 1], `${t.id} prices must rise`);
    }
  }
  assert.equal(nextTierPrice('hull', 0), 150);
  assert.equal(nextTierPrice('hull', 1), 400);
  assert.equal(nextTierPrice('hull', 2), null); // maxed
  assert.equal(nextTierPrice('bogus', 0), null);
  assert.equal(trackById('precision').maxTier, 3);
});

test('cosmetics catalog: 3 categories, defaults are free, prices sane', () => {
  const cats = new Set(COSMETICS.map((c) => c.category));
  assert.deepEqual([...cats].sort(), ['boom', 'color', 'trail']);
  for (const id of DEFAULT_COSMETICS) assert.equal(cosmeticById(id).price, 0);
  assert.equal(DEFAULT_COSMETICS.length, 3);
  assert.ok(totalCosmeticCost() > 0);
  assert.equal(cosmeticById('nope'), undefined);
});

// --- save shape -------------------------------------------------------------

test('defaultSave matches the documented v2 format', () => {
  const s = defaultSave();
  assert.equal(SAVE_VERSION, 2);
  assert.equal(s.version, 2);
  assert.equal(SAVE_KEY, 'huebreaker.save.v2');
  assert.equal(s.shards, 0);
  assert.equal(s.equippedShip, STARTER_SHIP_ID);
  assert.deepEqual(s.unlockedShips, [STARTER_SHIP_ID]);
  assert.deepEqual(s.perm, { hull: 0, precision: 0, magnetism: 0, scavenger: 0 });
  assert.deepEqual(s.ownedCosmetics, DEFAULT_COSMETICS);
  assert.equal(s.settings.volume, 0.8);
  assert.equal(s.settings.screenShake, true);
  // defaults are independent objects (mutating one save must not leak)
  s.ownedCosmetics.push('x');
  assert.ok(!defaultSave().ownedCosmetics.includes('x'));
});
