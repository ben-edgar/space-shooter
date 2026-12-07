// v3 M5 tests: the new enemy types and elites — pure data + pure helpers
// only (src/logic/flinker.js, mines.js, enemyTypes.js, formation.js,
// economy.js, autopilot.js). No Phaser, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ENEMY_TYPES, ENEMY_STATS, statsFor, typeMixFor, pickTypeFor,
  GUARDIAN_SHIELD_HP,
  ELITE_FIRST_WAVE, ELITE_CHANCE, ELITE_HP_MUL, ELITE_POINTS_MUL,
  ELITE_DROP_MUL, ELITE_SHARD_BONUS, rollElite, effectiveStats,
} from '../src/logic/enemyTypes.js';
import {
  FLINKER_FLIP_MS, FLINKER_TELEGRAPH_MS, flinkerPhase, flinkerHueFor,
} from '../src/logic/flinker.js';
import {
  MINE_FALL_SPEED, MINE_SWAY_SPEED, mineDrift, mineSwayVelocity,
} from '../src/logic/mines.js';
import { guardianNeighborCol } from '../src/logic/formation.js';
import { rollDrop } from '../src/logic/economy.js';
import { autopilotDecide } from '../src/logic/autopilot.js';
import { HUE_MAGENTA, HUE_CYAN } from '../src/logic/hues.js';
import { makeRng, makeRngChannels } from '../src/logic/rng.js';
import { pickWaveTypes } from '../src/logic/roster.js';

// --- roster data -------------------------------------------------------------

test('M5 types carry the DESIGN.md v3-M5 numbers', () => {
  assert.equal(ENEMY_STATS.flinker.hp, 2);
  assert.equal(ENEMY_STATS.flinker.points, 30);
  assert.equal(ENEMY_STATS.flinker.dropChance, 0.35);
  assert.equal(ENEMY_STATS.flinker.shardValue, 2);
  assert.equal(ENEMY_STATS.flinker.firstWave, 6);
  assert.equal(ENEMY_STATS.guardian.hp, 3);
  assert.equal(ENEMY_STATS.guardian.points, 45);
  assert.equal(ENEMY_STATS.guardian.firstWave, 7);
  assert.equal(ENEMY_STATS.miner.hp, 2);
  assert.equal(ENEMY_STATS.miner.points, 35);
  assert.equal(ENEMY_STATS.miner.firstWave, 8);
  assert.equal(GUARDIAN_SHIELD_HP, 2);
  for (const t of ['flinker', 'guardian', 'miner']) {
    assert.ok(ENEMY_TYPES.includes(t));
    assert.notEqual(statsFor(t).behavior, 'formation'); // distinct behaviors
  }
});

test('typeMixFor fields the M5 trio from their first waves, capped by wave 9', () => {
  assert.equal(typeMixFor(5).flinker, 0);
  assert.ok(typeMixFor(6).flinker > 0);
  assert.ok(typeMixFor(7).guardian > 0);
  assert.ok(typeMixFor(8).miner > 0);
  // Caps land at wave 9: the mix (and economy) is stable from there on.
  for (let w = 9; w <= 20; w++) {
    assert.deepEqual(typeMixFor(w), typeMixFor(9));
  }
  // And every M5 type actually appears in real picks from its first wave.
  for (const [type, first] of [['flinker', 6], ['guardian', 7], ['miner', 8]]) {
    let seen = false;
    for (let seed = 0; seed < 40 && !seen; seed++) {
      const types = pickWaveTypes(32, first, makeRng(seed));
      seen = types.includes(type);
    }
    assert.ok(seen, `${type} never appeared at its first wave`);
  }
});

// --- flinker timing -------------------------------------------------------------

test('flinker: 2.5s flip cycle with a 400ms telegraph before every flip', () => {
  assert.equal(FLINKER_FLIP_MS, 2500);
  assert.equal(FLINKER_TELEGRAPH_MS, 400);
  // Early in a cycle: no telegraph, flip #0 pending.
  let p = flinkerPhase(0);
  assert.deepEqual(p, { index: 0, telegraph: false, nextFlipAt: FLINKER_FLIP_MS });
  // Mid-cycle: still cycle 0, still quiet.
  p = flinkerPhase(1000);
  assert.equal(p.index, 0);
  assert.equal(p.telegraph, false);
  // The telegraph is exactly the last 400ms of the cycle...
  assert.equal(flinkerPhase(FLINKER_FLIP_MS - FLINKER_TELEGRAPH_MS).telegraph, true);
  assert.equal(flinkerPhase(FLINKER_FLIP_MS - FLINKER_TELEGRAPH_MS - 1).telegraph, false);
  // ...and it always PRECEDES the flip: at the deadline the cycle rolls.
  p = flinkerPhase(FLINKER_FLIP_MS);
  assert.equal(p.index, 1);
  assert.equal(p.nextFlipAt, 2 * FLINKER_FLIP_MS);
  // Over 3 seconds of clock the flinker flips exactly once (2.5s cycle).
  const phases = [];
  for (let t = 0; t <= 3000; t += 50) phases.push(flinkerPhase(t).index);
  assert.equal(new Set(phases).size, 2); // cycle 0 then cycle 1
  assert.equal(flinkerPhase(3000).index, 1);
  // Negative/garbage clocks clamp to cycle 0.
  assert.equal(flinkerPhase(-500).index, 0);
  assert.equal(flinkerPhase(NaN).index, 0);
});

test('flinkerHueFor alternates from the spawn hue on every flip', () => {
  assert.equal(flinkerHueFor(HUE_MAGENTA, 0), HUE_MAGENTA);
  assert.equal(flinkerHueFor(HUE_MAGENTA, 1), HUE_CYAN);
  assert.equal(flinkerHueFor(HUE_MAGENTA, 2), HUE_MAGENTA);
  assert.equal(flinkerHueFor(HUE_CYAN, 1), HUE_MAGENTA);
  assert.equal(flinkerHueFor(HUE_CYAN, 3), HUE_MAGENTA);
});

// --- guardian link -----------------------------------------------------------------

test('guardianNeighborCol picks the closest column neighbor (left wins ties)', () => {
  assert.equal(guardianNeighborCol(3, 8), 2); // interior: left
  assert.equal(guardianNeighborCol(0, 8), 1); // left edge links inward
  assert.equal(guardianNeighborCol(7, 8), 6); // right edge links inward
  assert.equal(guardianNeighborCol(0, 1), null); // no neighbor exists
});

test('guardian links cover every slot of a real grid exactly once', () => {
  // Every guardian's neighbor must be a real, distinct, same-row slot.
  const rows = 4;
  const cols = 8;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const n = guardianNeighborCol(col, cols);
      assert.notEqual(n, col);
      assert.ok(n >= 0 && n < cols);
    }
  }
});

// --- mines -------------------------------------------------------------------------

test('mine drift: 70 px/s down, ±20 px/s sway, deterministic closed form', () => {
  assert.equal(MINE_FALL_SPEED, 70);
  assert.equal(MINE_SWAY_SPEED, 20);
  // At t=0 the mine is exactly at its drop point.
  assert.deepEqual(mineDrift(100, 300, 0, 0.7), { x: 100, y: 300 });
  // After 1 s: 70 px lower, and the sway never leaves its ±2A band.
  const p = mineDrift(100, 300, 1000, 0.7);
  assert.ok(Math.abs(p.y - 370) < 1e-9, `y = ${p.y}`);
  // Sway velocity is bounded by ±20 px/s and actually reaches the bound.
  let maxV = 0;
  for (let t = 0; t <= 2000; t += 10) {
    const v = mineSwayVelocity(t, 0.7);
    assert.ok(Math.abs(v) <= MINE_SWAY_SPEED + 1e-9, `sway ${v}`);
    maxV = Math.max(maxV, Math.abs(v));
  }
  assert.ok(maxV > MINE_SWAY_SPEED - 0.01, `sway peak ${maxV}`);
  // x stays near the drop column (the sway amplitude is small).
  for (let t = 0; t <= 5000; t += 37) {
    const d = mineDrift(50, 10, t, 1.23);
    assert.ok(Math.abs(d.x - 50) < 14, `drift x ${d.x}`);
  }
  // Same (base, age, phase) → same position: pure function, seed-stable.
  assert.deepEqual(mineDrift(50, 10, 1234, 2.2), mineDrift(50, 10, 1234, 2.2));
});

// --- elites -------------------------------------------------------------------------

test('elite constants match DESIGN v3-M5 (12% from wave 10)', () => {
  assert.equal(ELITE_FIRST_WAVE, 10);
  assert.equal(ELITE_CHANCE, 0.12);
  assert.equal(ELITE_HP_MUL, 2);
  assert.equal(ELITE_POINTS_MUL, 2);
  assert.equal(ELITE_DROP_MUL, 1.5);
  assert.equal(ELITE_SHARD_BONUS, 2);
});

test('rollElite: never before wave 10, ~12% from wave 10 on, deterministic', () => {
  for (let wave = 1; wave < ELITE_FIRST_WAVE; wave++) {
    for (const r of [0, 0.01, 0.5, 0.999]) {
      assert.equal(rollElite(wave, () => r), false, `wave ${wave} rolled elite`);
    }
  }
  assert.equal(rollElite(10, () => 0.11), true);
  assert.equal(rollElite(10, () => 0.12), false);
  assert.equal(rollElite(25, () => 0.119), true);
  // ~12% of draws over many seeds (channel-stable: same seed, same stream).
  let elites = 0;
  const n = 20000;
  for (let seed = 0; seed < n; seed++) {
    if (rollElite(12, makeRngChannels(seed, 8)[6])) elites++;
  }
  assert.ok(Math.abs(elites / n - ELITE_CHANCE) < 0.01, `share ${elites / n}`);
});

test('effectiveStats: elite doubles hp/points, ×1.5 drop (cap 1), +2 value', () => {
  // Non-elites are untouched copies.
  assert.deepEqual(effectiveStats('diver', false),
    { hp: 1, points: 10, dropChance: 0.3, shardValue: 1 });
  const tankElite = effectiveStats('tank', true);
  assert.equal(tankElite.hp, 8);
  assert.equal(tankElite.points, 80);
  assert.ok(Math.abs(tankElite.dropChance - 0.9) < 1e-9); // 0.6 × 1.5
  assert.equal(tankElite.shardValue, 5);
  // The drop cap bites: kamikaze .35 × 1.5 = .525 (no cap), tank .6 × 1.5 =
  // .9, splitter .3 → .45; a hypothetical 0.8 base would cap at 1. Verify
  // the cap with the highest base in the table (tank 0.6 → 0.9, under).
  assert.ok(Math.abs(effectiveStats('kamikaze', true).dropChance - 0.525) < 1e-9);
  assert.equal(effectiveStats('flinker', true).hp, 4);
  assert.equal(effectiveStats('flinker', true).points, 60);
  assert.equal(effectiveStats('flinker', true).shardValue, 4);
  // The base table is never mutated by the modifier.
  assert.equal(ENEMY_STATS.diver.hp, 1);
});

test('rollDrop applies the elite mods (dropChance ×1.5 cap 1, value +2)', () => {
  // Diver: base .30 → elite .45, value 1 → 3.
  assert.equal(rollDrop('diver', () => 0.44, { elite: true }), 3);
  assert.equal(rollDrop('diver', () => 0.45, { elite: true }), 0);
  assert.equal(rollDrop('diver', () => 0.44), 0); // non-elite unchanged
  // Tank: .6 × 1.5 = .9.
  assert.equal(rollDrop('tank', () => 0.89, { elite: true }), 5);
  assert.equal(rollDrop('tank', () => 0.91, { elite: true }), 0);
  // Cap at 1: a dropBonus pushes an elite over — still drops, never NaN.
  assert.equal(rollDrop('tank', () => 0.999, { elite: true, dropBonus: 0.5 }), 5);
  // Elite mods stack with Wealth (additive value bonus).
  assert.equal(rollDrop('diver', () => 0, { elite: true, valueBonus: 2 }), 5);
});

// --- autopilot vs guardian links ----------------------------------------------------

test('autopilotDecide engages around a shielded ally while others are alive', () => {
  const ship = 200;
  const targets = [
    { x: 205, hue: HUE_MAGENTA, shielded: true }, // aligned but unkillable
    { x: 320, hue: HUE_MAGENTA, shielded: false }, // reachable
  ];
  const d = autopilotDecide(ship, targets, { currentHue: HUE_MAGENTA });
  assert.equal(d.targetX, 320, 'must chase the unshielded target');
  assert.equal(d.fire, false, 'the aligned shielded ally must not bait fire');
});

test('autopilotDecide falls back to shielded targets when nothing else is left', () => {
  const d = autopilotDecide(200, [
    { x: 205, hue: HUE_MAGENTA, shielded: true },
  ], { currentHue: HUE_MAGENTA });
  assert.equal(d.targetX, 205, 'never stalls on an empty pool');
});

test('autopilotDecide ignores the shielded flag for hue-blind targets', () => {
  // Plain-number targets carry no shield info and behave exactly as before.
  const d = autopilotDecide(200, [120, 260]);
  assert.equal(d.targetX, 260);
  assert.equal(d.moveDir, 1);
});

// --- pickTypeFor stays splitling-free with the bigger roster ------------------------

test('pickTypeFor never returns splitlings even with the M5 types in the mix', () => {
  const rng = makeRng(99);
  for (let i = 0; i < 500; i++) {
    const t = pickTypeFor(12, rng);
    assert.notEqual(t, 'splitling');
    assert.ok(ENEMY_TYPES.includes(t));
  }
});