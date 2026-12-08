// M3 card-screen shop rules (src/logic/cardShop.js): reroll pricing,
// lock cost, and the pure state helpers the card screen wiring will call.
// Pure logic only — no Phaser, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  LOCK_COST, REROLL_BASE, REROLL_CAP,
  rerollCost, canReroll, canLock, applyReroll, applyLock, carryLockedCard,
  applyPick,
} from '../src/logic/cardShop.js';
import {
  freshStacks, takeUpgrade, draftUpgrades, UPGRADE_POOL,
} from '../src/logic/upgrades.js';

const rngLCG = (s0) => {
  let s = s0;
  return () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
};

test('rerollCost: 10, 20, 40, 80 then capped at 80', () => {
  assert.equal(rerollCost(0), 10);
  assert.equal(rerollCost(1), 20);
  assert.equal(rerollCost(2), 40);
  assert.equal(rerollCost(3), 80);
  assert.equal(rerollCost(4), 80);
  assert.equal(rerollCost(50), REROLL_CAP);
  // defensive: garbage counts as 0
  assert.equal(rerollCost(undefined), REROLL_BASE);
  assert.equal(rerollCost(-3), REROLL_BASE);
  assert.equal(rerollCost(NaN), REROLL_BASE);
});

test('canReroll / canLock respect the balance', () => {
  assert.ok(canReroll(10, 0));
  assert.ok(!canReroll(9, 0));
  assert.ok(canReroll(80, 3));
  assert.ok(!canReroll(79, 3));
  assert.ok(!canReroll(NaN, 0));
  assert.ok(canLock(10));
  assert.ok(!canLock(9));
  assert.ok(!canLock(undefined));
});

test('applyReroll: redraws, spends, bumps uses; null when unaffordable', () => {
  const stacks = freshStacks();
  const before = draftUpgrades({ stacks, rng: rngLCG(6) });
  const r = applyReroll({
    shards: 100, usesInRun: 0, stacks, rng: rngLCG(5),
  });
  assert.equal(r.cost, 10);
  assert.equal(r.shards, 90);
  assert.equal(r.usesInRun, 1);
  assert.equal(r.cards.length, 3);
  assert.equal(new Set(r.cards.map((c) => c.id)).size, 3);
  // same rng channel + state pins the redraw (deterministic)
  const r2 = applyReroll({
    shards: 100, usesInRun: 0, stacks, rng: rngLCG(5),
  });
  assert.deepEqual(r, r2);
  assert.notDeepEqual(r.cards, before); // a different channel redraws
  // unaffordable: null, no state change implied
  assert.equal(applyReroll({ shards: 9, usesInRun: 0, stacks }), null);
  assert.equal(applyReroll({ shards: 15, usesInRun: 3, stacks }), null); // 80
  // the doubled price really comes out of the balance
  const r3 = applyReroll({ shards: 100, usesInRun: 1, stacks, rng: rngLCG(9) });
  assert.equal(r3.cost, 20);
  assert.equal(r3.shards, 80);
  assert.equal(r3.usesInRun, 2);
});

test('applyLock: spends 10 and returns the locked card; null on bad input', () => {
  const cards = draftUpgrades({ stacks: freshStacks(), rng: rngLCG(11) });
  const lock = applyLock({ cards, index: 1, shards: 30 });
  assert.equal(LOCK_COST, 10);
  assert.equal(lock.shards, 20);
  assert.equal(lock.lockedId, cards[1].id);
  assert.deepEqual(lock.card, cards[1]);
  assert.equal(applyLock({ cards, index: 9, shards: 30 }), null);
  assert.equal(applyLock({ cards, index: 0, shards: 9 }), null);
  assert.equal(applyLock({ cards: null, index: 0, shards: 30 }), null);
});

test('carryLockedCard: locked card leads the next screen, rest refills', () => {
  const stacks = freshStacks();
  const lockedId = 'overcharge';
  const cards = carryLockedCard({ lockedId, stacks, rng: rngLCG(13) });
  assert.equal(cards.length, 3);
  assert.equal(cards[0].id, lockedId);
  assert.equal(new Set(cards.map((c) => c.id)).size, 3); // deduped
  // deterministic on the same channel
  assert.deepEqual(
    carryLockedCard({ lockedId, stacks, rng: rngLCG(13) }), cards);
  // an unknown locked id simply fills the screen from the draft
  const ghost = carryLockedCard({ lockedId: 'nope', stacks, rng: rngLCG(13) });
  assert.equal(ghost.length, 3);
  assert.ok(!ghost.some((c) => c.id === 'nope'));
});

test('applyPick is takeUpgrade (the scene picks through one seam)', () => {
  const stacks = applyPick(freshStacks(), 'spread');
  assert.equal(stacks.spread, 1);
  assert.equal(stacks.rapidFire, 0);
  assert.equal(Object.keys(applyPick(stacks, 'nope')).length,
    UPGRADE_POOL.length);
  assert.deepEqual(takeUpgrade(stacks, 'nope'), stacks);
});