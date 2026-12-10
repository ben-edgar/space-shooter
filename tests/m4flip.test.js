// v5-M4 "Upgrades that reward flipping" — pure logic tests
// (src/logic/upgrades.js pool changes + src/logic/flipUpgrades.js).
// Every DESIGN number is pinned at every level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  UPGRADE_POOL, EVOLUTIONS, upgradeById, isEvolved, evolutionOffer,
  cardFor, draftUpgrades, draftFilter, freshStacks, takeUpgrade,
  RARITIES, MAX_LEVEL,
} from '../src/logic/upgrades.js';
import {
  markMaxMarks, createMarks, marksOn, addMark, matchingHit,
  detonateAllMarks,
  isHueStorm, stormNovaRadiusMul, stormMarkDamage,
  FLIP_CHARGE_WINDOW_MS, createFlipCharge, flipChargeOnKill,
  flipChargeOnFlip, markFlipChargeBonus, flipChargeConsume,
  RHYTHM_STEP, rhythmCap, createRhythm, rhythmOnKill, rhythmBonus,
  parryWindowMs, isParry,
  overflowPct, overflowCarry,
  CHAIN_ARC_MIN_CHAIN, CHAIN_ARC_DAMAGE, chainArcTargets,
  chainArcActive, chainArcDamage,
  SECOND_WIND_INVULN_MS, SECOND_WIND_USES, createSecondWind,
  secondWindAvailable, secondWindTrigger,
  deriveFlipEffects,
} from '../src/logic/flipUpgrades.js';
import { deriveEffects } from '../src/logic/runEffects.js';

const rngLCG = (s0) => {
  let s = s0;
  return () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
};

// --- pool surgery: phaseRounds out, chromaticMark in its slot ---------------

test('phaseRounds is gone from the pool; chromaticMark holds its slot', () => {
  assert.equal(upgradeById('phaseRounds'), undefined,
    'phaseRounds must not exist anymore');
  assert.ok(!UPGRADE_POOL.some((u) => u.id === 'phaseRounds'));
  const cm = upgradeById('chromaticMark');
  assert.ok(cm, 'chromaticMark exists');
  assert.equal(cm.rarity, 'rare', 'same rarity phaseRounds had');
  assert.equal(cm.maxLevel, 3);
  assert.deepEqual(cm.levels, [1, 2, 3], 'levels are maxMarks 1/2/3');
  assert.equal(cm.evolvesWith, 'novaFlip', 'keeps the Hue Storm partner');
  assert.ok(cm.icon, 'chromaticMark carries an icon key');
  assert.ok(cm.desc.includes('mark'), 'card text mentions marking');
});

test('nothing persisted refers to phaseRounds (saves are sacred)', () => {
  // The v4 save fixture is a populated save exactly as the live game
  // writes it: it must never mention the removed id (no migration needed —
  // DESIGN v5-M4 claims this; this test enforces it).
  const fixture = readFileSync(
    new URL('./fixtures/save-v4.json', import.meta.url), 'utf8');
  assert.ok(!fixture.includes('phaseRounds'),
    'the live save format must not persist phaseRounds');
  // And no save-riding module names it either.
  for (const f of ['save.js', 'missions.js', 'highscore.js', 'hangar.js',
    'roster.js', 'shop.js']) {
    const src = readFileSync(
      new URL(`../src/logic/${f}`, import.meta.url), 'utf8');
    assert.ok(!src.includes('phaseRounds'),
      `src/logic/${f} must not reference phaseRounds`);
  }
  // freshStacks (the run-state shape) no longer contains it.
  assert.ok(!('phaseRounds' in freshStacks()));
});

test('rarity mix stays sane after the M4 additions', () => {
  const base = UPGRADE_POOL.filter((u) => !u.evolvesFrom);
  const evolved = UPGRADE_POOL.filter((u) => u.evolvesFrom);
  assert.equal(UPGRADE_POOL.length, 43, '39 base + 4 evolutions');
  assert.equal(base.length, 39);
  assert.equal(evolved.length, 4);
  const counts = { common: 0, rare: 0, epic: 0 };
  for (const u of base) counts[u.rarity]++;
  // before M4: 9/12/12; phaseRounds(rare) swapped for chromaticMark(rare);
  // M4 adds rhythm(common) + flipCharge/parry/overflow(rare) +
  // chainArc/secondWind(epic).
  assert.deepEqual(counts, { common: 10, rare: 15, epic: 14 });
  for (const u of UPGRADE_POOL) {
    assert.ok(RARITIES[u.rarity], `${u.id} rarity`);
    assert.equal(u.levels.length, u.maxLevel, `${u.id} levels`);
    assert.equal(u.levelDescs.length, u.maxLevel, `${u.id} levelDescs`);
  }
});

test('the six new M4 upgrades exist with the DESIGN numbers', () => {
  const expect = [
    ['rhythm', 'common', 3],
    ['flipCharge', 'rare', 3],
    ['parry', 'rare', 3],
    ['overflow', 'rare', 3],
    ['chainArc', 'epic', 3],
    ['secondWind', 'epic', 1],
  ];
  for (const [id, rarity, maxLevel] of expect) {
    const u = upgradeById(id);
    assert.ok(u, `${id} in the pool`);
    assert.equal(u.rarity, rarity, `${id} rarity`);
    assert.equal(u.maxLevel, maxLevel, `${id} maxLevel`);
    assert.ok(u.icon, `${id} carries an icon key`);
    assert.ok(!isEvolved(id));
  }
  // flipCharge bonus, overflow fraction, chainArc targets, parry windows,
  // rhythm caps: pinned per level.
  assert.deepEqual(upgradeById('flipCharge').levels, [1, 2, 3]);
  assert.deepEqual(upgradeById('parry').levels, [120, 160, 200]);
  assert.deepEqual(upgradeById('overflow').levels, [0.25, 0.5, 0.75]);
  assert.deepEqual(upgradeById('chainArc').levels, [1, 2, 3]);
  assert.deepEqual(upgradeById('secondWind').levels, [1]);
  assert.deepEqual(upgradeById('rhythm').levels, [
    { step: 0.04, cap: 0.12 },
    { step: 0.04, cap: 0.2 },
    { step: 0.04, cap: 0.28 },
  ]);
  // cards carry the icon + speedOnly flags through to the UI contract.
  assert.equal(cardFor('chromaticMark').icon, 'mark');
  assert.equal(cardFor('thrust').speedOnly, true);
});

// --- speedOnly + draftFilter --------------------------------------------------

test('thrust is the only speedOnly upgrade; draftFilter drops it on touch', () => {
  const speedOnly = UPGRADE_POOL.filter((u) => u.speedOnly);
  assert.deepEqual(speedOnly.map((u) => u.id), ['thrust'],
    'thrust is the only move-speed-only card');
  assert.equal(draftFilter(UPGRADE_POOL, {}).includes(upgradeById('thrust')),
    true, 'keyboard runs keep speed upgrades');
  assert.equal(draftFilter(UPGRADE_POOL, { touch: true })
    .some((u) => u.id === 'thrust'), false, 'touch runs drop them');
  assert.equal(draftFilter(UPGRADE_POOL, { touch: true }).length,
    UPGRADE_POOL.length - 1);
  // defensive: garbage lists
  assert.deepEqual(draftFilter(null, { touch: true }), []);
  assert.deepEqual(draftFilter(undefined), []);
  // it returns a NEW array, never mutating the pool
  const before = UPGRADE_POOL.length;
  draftFilter(UPGRADE_POOL, { touch: true });
  assert.equal(UPGRADE_POOL.length, before);
});

test('seeded drafts with the touch filter never offer speedOnly, and still draft', () => {
  // filter ON: thrust never appears across many seeds; drafts still 3 cards.
  for (let i = 0; i < 200; i++) {
    const cards = draftUpgrades({
      stacks: freshStacks(), wave: i % 20, touch: true, rng: rngLCG(i + 1),
    });
    assert.equal(cards.length, 3);
    assert.ok(!cards.some((c) => c.id === 'thrust'),
      `thrust leaked into a touch draft (seed ${i})`);
  }
  // filter OFF: the same drafts keep offering it (thrust is common, so it
  // shows up within a few seeds).
  let sawThrust = false;
  for (let i = 0; i < 200 && !sawThrust; i++) {
    const cards = draftUpgrades({ stacks: freshStacks(), rng: rngLCG(i + 1) });
    if (cards.some((c) => c.id === 'thrust')) sawThrust = true;
  }
  assert.ok(sawThrust, 'keyboard drafts still offer thrust');
  // the touch filter is deterministic: same seed + touch = same sequence.
  const a = draftUpgrades({ stacks: freshStacks(), touch: true, rng: rngLCG(42) });
  const b = draftUpgrades({ stacks: freshStacks(), touch: true, rng: rngLCG(42) });
  assert.deepEqual(a, b);
  // and the new upgrades are draftable at all.
  const offered = new Set();
  for (let i = 0; i < 400; i++) {
    for (const c of draftUpgrades({ stacks: freshStacks(), wave: 15, rng: rngLCG(i + 7) })) {
      offered.add(c.id);
    }
  }
  for (const id of ['chromaticMark', 'rhythm', 'flipCharge', 'parry',
    'overflow', 'chainArc', 'secondWind']) {
    assert.ok(offered.has(id), `${id} never appeared in seeded drafts`);
  }
});

// --- chromaticMark state machine ---------------------------------------------

test('chromaticMark: marks cap at the level, matching hits pay +1 each and clear', () => {
  for (const [level, max] of [[1, 1], [2, 2], [3, 3]]) {
    assert.equal(markMaxMarks(level), max);
    let marks = createMarks();
    // over-hitting past the cap saturates.
    for (let k = 0; k < max + 5; k++) marks = addMark(marks, 'e1', level);
    assert.equal(marksOn(marks, 'e1'), max, `level ${level} cap`);
    // the next MATCHING hit deals +1 per mark and clears them.
    const pay = matchingHit(marks, 'e1');
    assert.equal(pay.bonus, max, `level ${level} bonus`);
    assert.equal(marksOn(pay.marks, 'e1'), 0, 'marks cleared');
  }
  // level 0 (unowned): no marks at all.
  assert.equal(markMaxMarks(0), 0);
  assert.equal(markMaxMarks(4), 0, 'no level above 3');
  assert.equal(markMaxMarks('x'), 0);
  const none = addMark(createMarks(), 'e1', 0);
  assert.equal(marksOn(none, 'e1'), 0);
  // wrong-hue hits NEVER damage: addMark returns no damage (the chain still
  // breaks — chain.js is untouched), and unmarked matching hits pay 0.
  assert.deepEqual(matchingHit(createMarks(), 'e1'), { bonus: 0, marks: {} });
  // marks are per enemy: hitting e2 does not clear e1.
  let m = addMark(addMark(createMarks(), 'e1', 3), 'e2', 3);
  const pay1 = matchingHit(m, 'e1');
  assert.equal(pay1.bonus, 1);
  assert.equal(marksOn(pay1.marks, 'e2'), 1);
  // states are immutable (the scene never sees half-applied updates)
  const frozen = createMarks();
  addMark(frozen, 'e1', 3);
  assert.deepEqual(frozen, {});
});

// --- Hue Storm evolution -------------------------------------------------------

test('Hue Storm evolves from chromaticMark + novaFlip and detonates marks', () => {
  // the evolution table points at the new pair
  const storm = EVOLUTIONS.find((e) => e.id === 'hueStorm');
  assert.deepEqual([...storm.pair].sort(), ['chromaticMark', 'novaFlip']);
  assert.deepEqual(upgradeById('chromaticMark').evolvesWith, 'novaFlip');
  assert.deepEqual(upgradeById('novaFlip').evolvesWith, 'chromaticMark');
  assert.deepEqual(upgradeById('hueStorm').evolvesFrom,
    ['chromaticMark', 'novaFlip']);
  // gating: only both-at-3 offers it
  assert.equal(evolutionOffer(freshStacks()), null);
  const both = { ...freshStacks(), chromaticMark: 3, novaFlip: 3 };
  assert.equal(evolutionOffer(both), 'hueStorm');
  // the numbers, once the evolution is actually taken:
  const evolved = { ...both, hueStorm: 1 };
  assert.equal(stormNovaRadiusMul(evolved), 2);
  assert.equal(stormNovaRadiusMul(freshStacks()), 1);
  assert.equal(stormMarkDamage(evolved), 1);
  assert.equal(stormMarkDamage(freshStacks()), 0);
  assert.equal(isHueStorm(evolved), true);
  assert.equal(isHueStorm(freshStacks()), false);
  const levels = upgradeById('hueStorm').levels[0];
  assert.equal(levels.markDamage, 1, '1 damage per detonated mark');
  assert.equal(levels.novaRadiusMul, 2, 'nova radius doubles');
  // detonation: total = marks x 1, and every mark is gone.
  let marks = createMarks();
  marks = addMark(marks, 'a', 3);
  marks = addMark(addMark(marks, 'a', 3), 'b', 3); // a:2 (capped), b:1
  assert.equal(marksOn(marks, 'a'), 2);
  const boom = detonateAllMarks(marks, stormMarkDamage(evolved));
  assert.equal(boom.damage, 3, 'two marks on a + one on b, 1 damage each');
  assert.deepEqual(boom.marks, {});
  // default damage is 1 per mark too.
  assert.equal(detonateAllMarks(marks).damage, 3);
  // no marks, no damage.
  assert.equal(detonateAllMarks(createMarks()).damage, 0);
});

// --- flipCharge ----------------------------------------------------------------

test('flipCharge: flip within 1 s after a kill arms +1/+2/+3 for ONE volley', () => {
  assert.equal(FLIP_CHARGE_WINDOW_MS, 1000);
  for (const level of [1, 2, 3]) {
    let s = flipChargeOnKill(createFlipCharge(), 5000);
    const inWindow = flipChargeOnFlip(s, 5000 + 1000, level); // boundary: OK
    assert.equal(inWindow.bonus, level, `level ${level} at exactly 1000ms`);
    const tooLate = flipChargeOnFlip(s, 5000 + 1001, level);
    assert.equal(tooLate.bonus, 0, '1ms past the window pays nothing');
    const instant = flipChargeOnFlip(s, 5000, level);
    assert.equal(instant.bonus, level, 'flipping on the kill itself counts');
    // ONE volley only: after the volley fires the bonus is spent until a
    // new kill re-arms it.
    const spent = flipChargeConsume(inWindow.state);
    assert.equal(markFlipChargeBonus(spent, 5000, level), 0);
    // a flip BEFORE the kill never arms it
    assert.equal(flipChargeOnFlip(createFlipCharge(), 5000, level).bonus, 0);
    assert.equal(flipChargeOnFlip(flipChargeConsume(createFlipCharge()),
      6000, level).bonus, 0);
  }
  // unowned (level 0) or over-max levels arm nothing.
  const s = flipChargeOnKill(createFlipCharge(), 0);
  assert.equal(markFlipChargeBonus(s, 500, 0), 0);
  assert.equal(markFlipChargeBonus(s, 500, 4), 0);
  // a newer kill re-opens the window even right after spending.
  const rearmed = flipChargeOnKill(flipChargeConsume(s), 9000);
  assert.equal(markFlipChargeBonus(rearmed, 9500, 2), 2);
});

// --- rhythm ---------------------------------------------------------------------

test('rhythm: alternations add +4% each, capped +12/20/28%; same hue resets', () => {
  assert.equal(RHYTHM_STEP, 0.04);
  assert.deepEqual([0, 1, 2, 3].map(rhythmCap), [0, 0.12, 0.2, 0.28]);
  // M, C, M, C, ... alternates; the streak is the number of alternations.
  const seq = ['m', 'c', 'm', 'c', 'm', 'c', 'm', 'c'];
  let s = createRhythm();
  assert.equal(rhythmBonus(s, 3), 0, 'no kills yet');
  s = rhythmOnKill(s, seq[0]);
  assert.equal(rhythmBonus(s, 3), 0, 'first kill: nothing yet');
  const expected = [0, 1, 2, 3, 4, 5, 6, 7]; // alternations after each kill
  seq.forEach((hue, i) => {
    s = rhythmOnKill(s, hue);
    assert.equal(s.alternations, expected[i], `alternation count after kill ${i}`);
  });
  // caps bite per level: 7 alternations x 4% = 28% raw.
  assert.ok(Math.abs(rhythmBonus(s, 1) - 0.12) < 1e-12);
  assert.ok(Math.abs(rhythmBonus(s, 2) - 0.20) < 1e-12);
  assert.ok(Math.abs(rhythmBonus(s, 3) - 0.28) < 1e-12);
  // raw values below the caps are exact: 3 alternations = +12% at L1.
  let t = createRhythm();
  for (const hue of ['m', 'c', 'm', 'c']) t = rhythmOnKill(t, hue);
  assert.equal(t.alternations, 3);
  assert.ok(Math.abs(rhythmBonus(t, 1) - 0.12) < 1e-12);
  // two same-hue kills in a row reset to 0 — at EVERY level.
  for (const level of [1, 2, 3]) {
    const reset = rhythmOnKill(t, t.lastHue);
    assert.equal(reset.alternations, 0);
    assert.equal(rhythmBonus(reset, level), 0);
    // ...and it climbs again from there.
    const again = rhythmOnKill(reset, t.lastHue === 'm' ? 'c' : 'm');
    assert.equal(rhythmBonus(again, level), 0.04);
  }
  // unowned level pays nothing regardless of streak.
  assert.equal(rhythmBonus(s, 0), 0);
});

// --- parry ----------------------------------------------------------------------

test('parry: flipping within 120/160/200 ms BEFORE impact absorbs the bullet', () => {
  assert.deepEqual([0, 1, 2, 3].map(parryWindowMs), [0, 120, 160, 200]);
  for (const [level, window] of [[1, 120], [2, 160], [3, 200]]) {
    const impact = 10000;
    // inside the window, inclusive at both ends
    assert.ok(isParry(level, impact, impact - window), 'edge of window');
    assert.ok(isParry(level, impact, impact), 'flip exactly at impact');
    assert.ok(isParry(level, impact, impact - window + 1), 'inside window');
    // outside
    assert.ok(!isParry(level, impact, impact - window - 1), '1ms too early');
    assert.ok(!isParry(level, impact, impact + 1), 'flipping AFTER is no parry');
  }
  // unowned: never parries.
  assert.ok(!isParry(0, 10000, 9950));
  assert.ok(!isParry(4, 10000, 9950));
});

// --- overflow -------------------------------------------------------------------

test('overflow: 25/50/75% of the overkill carries, floored to whole damage', () => {
  assert.deepEqual([0, 1, 2, 3].map(overflowPct), [0, 0.25, 0.5, 0.75]);
  // pinned carry table: (overkill, level) -> carried
  const cases = [
    [1, 1, 0], [2, 1, 0], [3, 1, 0], [4, 1, 1], // 25%: needs 4 to carry 1
    [2, 2, 1], [3, 2, 1], [4, 2, 2], // 50%
    [1, 3, 0], [3, 3, 2], [4, 3, 3], [8, 3, 6], [10, 3, 7], // 75%
    [5, 0, 0], [-3, 3, 0], ['x', 3, 0], [5, 4, 0],
  ];
  for (const [overkill, level, want] of cases) {
    assert.equal(overflowCarry(overkill, level), want,
      `overflowCarry(${overkill}, ${level})`);
  }
});

// --- chainArc --------------------------------------------------------------------

test('chainArc: at chain 10+, kills arc 1 damage to 1/2/3 nearest same-hue foes', () => {
  assert.equal(CHAIN_ARC_MIN_CHAIN, 10);
  assert.equal(CHAIN_ARC_DAMAGE, 1);
  assert.deepEqual([0, 1, 2, 3, 4].map(chainArcTargets), [0, 1, 2, 3, 0]);
  // the predicate flips exactly at chain 10, at every level.
  for (const level of [1, 2, 3]) {
    assert.ok(!chainArcActive(9, level), `chain 9 at level ${level}`);
    assert.ok(chainArcActive(10, level), `chain 10 at level ${level}`);
    assert.ok(chainArcActive(25, level));
    assert.equal(chainArcDamage(10, level), 1);
    assert.equal(chainArcDamage(9, level), 0);
  }
  // unowned never arcs.
  assert.ok(!chainArcActive(50, 0));
  assert.equal(chainArcDamage(50, 0), 0);
});

// --- secondWind -------------------------------------------------------------------

test('secondWind: once per run, 2 s invulnerability, then gone', () => {
  assert.equal(SECOND_WIND_INVULN_MS, 2000);
  assert.equal(SECOND_WIND_USES, 1);
  assert.equal(upgradeById('secondWind').maxLevel, 1);
  let s = createSecondWind();
  assert.ok(secondWindAvailable(s));
  const save = secondWindTrigger(s);
  assert.ok(save, 'the lethal hit is survived');
  assert.equal(save.invulnMs, 2000);
  assert.ok(!secondWindAvailable(save.state), 'the use is spent');
  assert.equal(secondWindTrigger(save.state), null,
    'a second lethal hit in the same run is NOT survived');
  // unowned (never drafted): no state, no trigger semantics needed —
  // the scene only creates the state when the upgrade is owned.
  assert.ok(secondWindAvailable(createSecondWind()));
});

// --- derived effects object (the seam the wiring task consumes) ------------------

test('deriveFlipEffects: every M4 upgrade flips its field from 0 to a value', () => {
  const none = deriveFlipEffects({});
  assert.equal(none.chromaticMarkMax, 0);
  assert.equal(none.flipChargeBonus, 0);
  assert.equal(none.rhythmCap, 0);
  assert.equal(none.parryWindowMs, 0);
  assert.equal(none.overflowPct, 0);
  assert.equal(none.chainArcTargets, 0);
  assert.equal(none.secondWindInvulnMs, 0);
  assert.equal(none.hueStorm, false);
  const stacks = freshStacks();
  for (const id of ['chromaticMark', 'flipCharge', 'rhythm', 'parry',
    'overflow', 'chainArc', 'secondWind']) {
    const one = deriveFlipEffects({ ...stacks, [id]: 1 });
    assert.notDeepEqual(one, none, `${id} changes something`);
  }
  // level 3 values pinned
  const maxed = deriveFlipEffects({ ...stacks, chromaticMark: 3,
    flipCharge: 3, rhythm: 3, parry: 3, overflow: 3, chainArc: 3,
    secondWind: 1, hueStorm: 1 });
  assert.equal(maxed.chromaticMarkMax, 3);
  assert.equal(maxed.flipChargeWindowMs, 1000);
  assert.equal(maxed.flipChargeBonus, 3);
  assert.equal(maxed.rhythmStep, 0.04);
  assert.equal(maxed.rhythmCap, 0.28);
  assert.equal(maxed.parryWindowMs, 200);
  assert.equal(maxed.overflowPct, 0.75);
  assert.equal(maxed.chainArcMinChain, 10);
  assert.equal(maxed.chainArcTargets, 3);
  assert.equal(maxed.chainArcDamage, 1);
  assert.equal(maxed.secondWindInvulnMs, 2000);
  assert.equal(maxed.hueStormNovaMul, 2);
  assert.equal(maxed.markDetonateDamage, 1);
  // hueStorm without the pair still derives (the gating lives in drafts).
  assert.equal(deriveFlipEffects({ hueStorm: 1 }).hueStorm, true);
  // garbage stacks are tolerated
  assert.equal(deriveFlipEffects(null).chromaticMarkMax, 0);
});

test('takeUpgrade levels the new cards up to their maxLevel', () => {
  let s = freshStacks();
  for (let i = 0; i < 5; i++) s = takeUpgrade(s, 'chromaticMark');
  assert.equal(s.chromaticMark, 3);
  s = takeUpgrade(s, 'secondWind');
  s = takeUpgrade(s, 'secondWind');
  assert.equal(s.secondWind, 1, 'secondWind caps at 1');
  // the derived effects follow the levels through takeUpgrade
  assert.equal(deriveFlipEffects(s).secondWindInvulnMs, 2000);
});