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
  rarityWeightsFor, evolutionOffer, EVOLUTIONS, descFor, isEvolved,
  levelValue, levelStat, MAX_LEVEL,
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
  assert.deepEqual(typeMixFor(1), { diver: 60, sniper: 0, tank: 0, splitter: 0, kamikaze: 0, flinker: 0, guardian: 0, miner: 0, binary: 0, bastion: 0, lancer: 0, weaver: 0, splitling: 0 });
  assert.ok(typeMixFor(2).sniper > 0);
  assert.equal(typeMixFor(2).tank, 0);
  assert.ok(typeMixFor(3).tank > 0);
  assert.ok(typeMixFor(4).splitter > 0);
  assert.ok(typeMixFor(5).kamikaze > 0);
  // v3 M5: the late trio arrives on its DESIGN schedule (6/7/8).
  assert.equal(typeMixFor(5).flinker, 0);
  assert.ok(typeMixFor(6).flinker > 0);
  assert.equal(typeMixFor(6).guardian, 0);
  assert.ok(typeMixFor(7).guardian > 0);
  assert.equal(typeMixFor(7).miner, 0);
  assert.ok(typeMixFor(8).miner > 0);
  // v5-M7: the harder quartet arrives on its DESIGN schedule (7/9/12/14).
  assert.equal(typeMixFor(6).binary, 0);
  assert.ok(typeMixFor(7).binary > 0);
  assert.equal(typeMixFor(8).bastion, 0);
  assert.ok(typeMixFor(9).bastion > 0);
  assert.equal(typeMixFor(11).lancer, 0);
  assert.ok(typeMixFor(12).lancer > 0);
  assert.equal(typeMixFor(13).weaver, 0);
  assert.ok(typeMixFor(14).weaver > 0);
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

// --- upgrades (v3 M3: base + 4 evolutions, LEVELS not maxStacks; v5 M4 adds
// 7 flip-reward upgrades and retires phaseRounds) -----------------------------

const NEW_IDS = [
  'twinCannon', 'ricochet', 'slowField', 'heavyCaliber', 'greedy',
  'frostRounds', 'berserk', 'thornBurst', 'luckyCharm', 'quickDraw',
  'stormBarrel', 'shieldBattery', 'warpDrive', 'bloodOath', 'midasTouch',
  'feverDream', 'kineticLeap', 'executor',
  // v5-M4 flip rewards + the phaseRounds replacement (same slot/rarity)
  'chromaticMark', 'rhythm', 'flipCharge', 'parry', 'overflow', 'chainArc',
  'secondWind',
];
// v2 ids kept in the v3 pool. phaseRounds was REMOVED in v5-M4 (wrong-hue
// shots never damage again — the core rule); 14 v2 ids are kept.
const OLD_IDS = [
  'rapidFire', 'bulletSpeed', 'thrust', 'magnet', 'spread',
  'scavengerRun', 'wealth', 'aegis', 'homing', 'piercing', 'extraLife',
  'novaFlip', 'wingDrone', 'overcharge',
];

const rngLCG = (s0) => {
  let s = s0;
  return () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
};

test('pool is the 39 base upgrades (14 v2 ids kept) + 4 evolutions', () => {
  const ids = new Set();
  for (const u of UPGRADE_POOL) {
    assert.ok(RARITIES[u.rarity], `${u.id} has bad rarity ${u.rarity}`);
    assert.ok(!ids.has(u.id), `duplicate id ${u.id}`);
    ids.add(u.id);
    assert.equal(u.levels.length, u.maxLevel, `${u.id} levels vs maxLevel`);
    assert.equal(u.levelDescs.length, u.maxLevel, `${u.id} levelDescs length`);
    if (isEvolved(u.id)) {
      assert.equal(u.maxLevel, 1, `${u.id} evolves max at level 1`);
      assert.equal(u.rarity, 'epic');
      assert.equal(u.evolvesFrom.length, 2);
    } else {
      // v5-M4: base cards max at 3, except the one designed max-1 card.
      assert.ok(u.maxLevel === MAX_LEVEL || u.maxLevel === 1,
        `${u.id} base maxLevel`);
      if (u.maxLevel === 1) {
        assert.equal(u.id, 'secondWind',
          'v5-M4: secondWind is the only max-1 base card');
      }
    }
  }
  assert.equal(UPGRADE_POOL.length, 43);
  for (const id of [...OLD_IDS, ...NEW_IDS]) {
    assert.ok(upgradeById(id), `missing upgrade ${id}`);
    assert.ok(!isEvolved(id), `${id} must not be an evolution`);
  }
  // hue-playing upgrades are in the pool (chromaticMark replaced the
  // removed phaseRounds in its slot — wrong-hue hits mark, never damage).
  for (const id of ['chromaticMark', 'novaFlip', 'wingDrone']) {
    assert.ok(upgradeById(id), `missing hue upgrade ${id}`);
  }
});

test('evolution table matches DESIGN: 4 pairs, partners carry evolvesWith', () => {
  assert.deepEqual(EVOLUTIONS.map((e) => [e.pair, e.id]), [
    [['spread', 'piercing'], 'prismLance'],
    // v5-M4: the Hue Storm pair is chromaticMark + novaFlip (phaseRounds
    // is gone; flipping detonates the marks instead of chipping).
    [['chromaticMark', 'novaFlip'], 'hueStorm'],
    [['wingDrone', 'overcharge'], 'swarmCore'],
    [['magnet', 'scavengerRun'], 'singularity'],
  ]);
  for (const e of EVOLUTIONS) {
    for (const pid of e.pair) {
      assert.equal(upgradeById(pid).evolvesWith,
        e.pair.find((q) => q !== pid),
        `${pid} must evolve with its partner`);
    }
  }
});

test('cursed cards: bloodOath, midasTouch, feverDream carry a downside', () => {
  for (const id of ['bloodOath', 'midasTouch', 'feverDream']) {
    const u = upgradeById(id);
    assert.ok(u.cursed, `${id} must be cursed`);
    assert.ok(u.downside && u.downside.length > 10, `${id} downside text`);
    assert.equal(u.rarity, 'epic');
  }
  for (const u of UPGRADE_POOL) {
    if (!['bloodOath', 'midasTouch', 'feverDream'].includes(u.id)) {
      assert.ok(!u.cursed, `${u.id} must not be cursed`);
    }
  }
});

test('rarityWeightsFor: wave curve, v2 weights at wave 0, cap at 20+', () => {
  assert.deepEqual(rarityWeightsFor(0), { common: 60, rare: 30, epic: 10 });
  assert.deepEqual(rarityWeightsFor(), { common: 60, rare: 30, epic: 10 });
  assert.deepEqual(rarityWeightsFor(1), { common: 59, rare: 30, epic: 11 });
  assert.deepEqual(rarityWeightsFor(12), { common: 48, rare: 30, epic: 22 });
  assert.deepEqual(rarityWeightsFor(20), { common: 40, rare: 30, epic: 25 });
  assert.deepEqual(rarityWeightsFor(99), { common: 40, rare: 30, epic: 25 });
  for (const w of [0, 1, 5, 13, 20, 50]) {
    const { common, rare, epic } = rarityWeightsFor(w);
    assert.ok(common > 0 && rare > 0 && epic > 0);
    assert.ok(common + rare + epic > 0);
  }
  // epic share strictly grows with the wave
  assert.ok(rarityWeightsFor(10).epic > rarityWeightsFor(5).epic);
  assert.ok(rarityWeightsFor(10).common < rarityWeightsFor(5).common);
});

test('levelValue/levelStat/descFor read the per-level tables', () => {
  assert.equal(levelValue('rapidFire', 0), 0);
  assert.equal(levelValue('rapidFire', 1), 0.18);
  assert.equal(levelValue('rapidFire', 3), 0.7);
  assert.equal(levelValue('rapidFire', 9), 0.7); // clamps to max
  assert.equal(levelValue('nope', 2), 0);
  assert.equal(levelStat('heavyCaliber', 2, 'damage'), 2);
  assert.equal(levelStat('heavyCaliber', 1, 'cooldownMul'), 1.15);
  assert.equal(levelStat('rapidFire', 2, 'whatever'), 0);
  assert.equal(descFor('rapidFire', 2), '+40% fire rate');
  assert.equal(descFor('prismLance'), '3-bullet volley, pierces 3 enemies, +1 damage per pierce');
  assert.equal(descFor('nope'), '');
});

test('draftUpgrades is deterministic and duplicate-free', () => {
  const a = draftUpgrades({ rng: rngLCG(7) });
  const b = draftUpgrades({ rng: rngLCG(7) });
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  assert.equal(new Set(a.map((c) => c.id)).size, 3);
  // v2 card shape fields survive on every offered card
  for (const c of a) {
    assert.ok(c.id && c.name && c.rarity && c.desc);
    assert.ok(c.level >= 1 && c.level <= c.maxLevel);
  }
});

test('draftUpgrades respects level caps (v3: maxLevel, was maxStacks)', () => {
  const stacks = freshStacks();
  for (const u of UPGRADE_POOL) stacks[u.id] = u.maxLevel; // nothing eligible
  assert.deepEqual(draftUpgrades({ stacks }), []);
  // only one eligible
  const almost = freshStacks();
  for (const u of UPGRADE_POOL) if (u.id !== 'overcharge') almost[u.id] = u.maxLevel;
  const cards = draftUpgrades({ stacks: almost, count: 3 });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].id, 'overcharge');
  assert.equal(cards[0].level, 1); // first take of an untouched upgrade
});

test('owned upgrades below max stay eligible (the level-up path)', () => {
  // rapidFire at level 1 must be offerable again: draft until it appears.
  const stacks = freshStacks();
  stacks.rapidFire = 1;
  let saw = false;
  for (let i = 0; i < 200 && !saw; i++) {
    const cards = draftUpgrades({ stacks, rng: rngLCG(i + 1) });
    if (cards.some((c) => c.id === 'rapidFire' && c.level === 2)) saw = true;
  }
  assert.ok(saw, 'a level-1 upgrade was never re-offered as a level-up');
});

test('takeUpgrade increments LEVELS and clamps at maxLevel', () => {
  let stacks = freshStacks();
  stacks = takeUpgrade(stacks, 'rapidFire');
  stacks = takeUpgrade(stacks, 'rapidFire');
  assert.equal(stacks.rapidFire, 2);
  for (let i = 0; i < 10; i++) stacks = takeUpgrade(stacks, 'rapidFire');
  assert.equal(stacks.rapidFire, MAX_LEVEL);
  // evolutions clamp at 1
  let evo = freshStacks();
  evo = takeUpgrade(evo, 'prismLance');
  evo = takeUpgrade(evo, 'prismLance');
  assert.equal(evo.prismLance, 1);
  // unknown id is a no-op
  assert.deepEqual(takeUpgrade(stacks, 'nope'), stacks);
  // freshStacks covers every id including evolutions, at 0
  const fresh = freshStacks();
  assert.equal(Object.keys(fresh).length, UPGRADE_POOL.length);
  assert.ok(Object.values(fresh).every((v) => v === 0));
});

test('evolutionOffer: gated on both pair levels at 3 and evolution untaken', () => {
  assert.equal(evolutionOffer(freshStacks()), null);
  const half = { ...freshStacks(), spread: 3 };
  assert.equal(evolutionOffer(half), null); // piercing not maxed
  const both = { ...freshStacks(), spread: 3, piercing: 3 };
  assert.equal(evolutionOffer(both), 'prismLance');
  const taken = { ...both, prismLance: 1 };
  assert.equal(evolutionOffer(taken), null); // already evolved
  // several pairs qualify: rng picks one of them, deterministically
  const multi = {
    ...freshStacks(), spread: 3, piercing: 3, magnet: 3, scavengerRun: 3,
  };
  assert.equal(evolutionOffer(multi, () => 0), 'prismLance');
  assert.equal(evolutionOffer(multi, () => 0.99), 'singularity');
  assert.equal(evolutionOffer(multi, () => 0.5),
    evolutionOffer(multi, () => 0.5));
});

test('draftUpgrades offers an evolution only when its pair qualifies', () => {
  const rng = rngLCG(3);
  for (let i = 0; i < 100; i++) {
    const cards = draftUpgrades({ stacks: freshStacks(), rng: rngLCG(i) });
    for (const c of cards) assert.ok(!isEvolved(c.id), 'evolved card leaked');
  }
  const half = { ...freshStacks(), spread: 3 };
  for (let i = 0; i < 100; i++) {
    const cards = draftUpgrades({ stacks: half, rng: rngLCG(i + 500) });
    for (const c of cards) assert.ok(!isEvolved(c.id), 'evolved card leaked (half pair)');
  }
  const both = { ...freshStacks(), spread: 3, piercing: 3 };
  const cards = draftUpgrades({ stacks: both, rng: rngLCG(9) });
  assert.equal(cards[0].id, 'prismLance'); // qualified: guaranteed first
  assert.equal(cards[0].evolvesFrom.join(','), 'spread,piercing');
  assert.equal(cards.filter((c) => c.id === 'prismLance').length, 1);
  // once taken it never appears again
  const taken = { ...both, prismLance: 1 };
  for (let i = 0; i < 100; i++) {
    const c2 = draftUpgrades({ stacks: taken, rng: rngLCG(i + 900) });
    for (const c of c2) assert.notEqual(c.id, 'prismLance');
  }
});

// --- ships ------------------------------------------------------------------

test('ships with distinct feels; starter is free and balanced', () => {
  // v5-M9: the full nine-ship roster (Task B closed it out with echo/halo —
  // the count rides the roster, never a pin of four).
  assert.equal(SHIPS.length, 9);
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
  // v5-M9: the new hulls price above Prism, in contract order.
  assert.ok(shipById('prism').price < shipById('lancet').price);
  assert.ok(shipById('lancet').price < shipById('moth').price);
  assert.ok(shipById('moth').price < shipById('anvil').price);
  assert.ok(shipById('anvil').price < shipById('echo').price);
  assert.ok(shipById('echo').price < shipById('halo').price);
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
  // Five tracks since v3 M4 (Coolant: -15% ability cooldown per tier).
  assert.equal(PERM_TRACKS.length, 5);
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
  // v3 M4 Coolant: 2 tiers, 125 then 300.
  assert.equal(trackById('coolant').maxTier, 2);
  assert.equal(nextTierPrice('coolant', 0), 125);
  assert.equal(nextTierPrice('coolant', 1), 300);
  assert.equal(nextTierPrice('coolant', 2), null);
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

test('defaultSave matches the documented format (v3, v3-M11)', () => {
  const s = defaultSave();
  assert.equal(SAVE_VERSION, 3);
  assert.equal(s.version, 3);
  // The KEY keeps its historical v2 name on purpose (the migration folds
  // what's already on disk); the payload version is authoritative.
  assert.equal(SAVE_KEY, 'huebreaker.save.v2');
  assert.equal(s.shards, 0);
  assert.equal(s.equippedShip, STARTER_SHIP_ID);
  assert.deepEqual(s.unlockedShips, [STARTER_SHIP_ID]);
  // Coolant (v3 M4) joins the perm block WITHOUT a save-version bump:
  // saves written before it sanitize to coolant: 0 on load.
  assert.deepEqual(s.perm,
    { hull: 0, precision: 0, magnetism: 0, scavenger: 0, coolant: 0 });
  assert.deepEqual(s.ownedCosmetics, DEFAULT_COSMETICS);
  assert.equal(s.settings.volume, 0.8);
  // v3-M11 accessibility block: strength slider + the two toggles, and the
  // first-run tutorial flag starts false.
  assert.equal(s.settings.shakeStrength, 80);
  assert.equal(s.settings.colorblind, false);
  assert.equal(s.settings.reducedFlash, false);
  assert.equal(s.settings.screenShake, undefined);
  assert.equal(s.tutorialDone, false);
  // defaults are independent objects (mutating one save must not leak)
  s.ownedCosmetics.push('x');
  assert.ok(!defaultSave().ownedCosmetics.includes('x'));
});
