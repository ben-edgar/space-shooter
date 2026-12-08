// M4 enemy roster: pure behavior math from src/logic/roster.js (aim vectors,
// kamikaze launch, tank dive tuning, splitling params, wave type picks) plus
// the retuned typeMixFor from enemyTypes.js. No Phaser, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  aimVelocity,
  kamikazeVelocity,
  kamikazeDiveDelayMs,
  tankDiveDurationMs,
  splitlingDiveParams,
  pickWaveTypes,
  SNIPER_BULLET_SPEED,
  KAMIKAZE_SPEED,
  KAMIKAZE_DIVE_DELAY_MIN,
  KAMIKAZE_DIVE_DELAY_JITTER,
  SNIPER_FIRST_SHOT_MS,
  SNIPER_COOLDOWN_MS,
  TANK_DIVE_SLOW_FACTOR,
  TANK_ENRAGE_FACTOR,
} from '../src/logic/roster.js';
import {
  ENEMY_TYPES, ENEMY_STATS, statsFor, typeMixFor,
} from '../src/logic/enemyTypes.js';
import { makeRng, makeRngChannels } from '../src/logic/rng.js';
import { waveConfig } from '../src/logic/waves.js';

// --- sniper aim ----------------------------------------------------------------

test('aimVelocity points from source at target at exactly `speed`', () => {
  const v = aimVelocity(100, 200, 100, 900, 250);
  assert.deepEqual(v, { vx: 0, vy: 250 }); // straight down
  const d = aimVelocity(0, 0, 3, 4, 100);
  assert.deepEqual(d, { vx: 60, vy: 80 }); // 3-4-5 triangle, speed 100
  const len = Math.hypot(v.vx, v.vy);
  assert.ok(Math.abs(len - SNIPER_BULLET_SPEED) < 1e-9);
});

test('aimVelocity keeps the sign of every axis (4 quadrants)', () => {
  const cases = [
    [0, 0, 10, 10, 1, 1],
    [0, 0, -10, 10, -1, 1],
    [0, 0, 10, -10, 1, -1],
    [0, 0, -10, -10, -1, -1],
  ];
  for (const [fx, fy, tx, ty, sx, sy] of cases) {
    const v = aimVelocity(fx, fy, tx, ty, 100);
    assert.ok(Math.sign(v.vx) === sx && Math.sign(v.vy) === sy,
      `quadrant (${sx},${sy}) got ${v.vx},${v.vy}`);
  }
});

test('aimVelocity returns null when source and target coincide', () => {
  assert.equal(aimVelocity(5, 5, 5, 5), null);
});

test('sniper shot timing constants match the design (~2.5s cadence)', () => {
  // DESIGN.md: "every ~2.5s fires one aimed white shot".
  assert.ok(SNIPER_COOLDOWN_MS >= 2000 && SNIPER_COOLDOWN_MS <= 3000);
  assert.ok(SNIPER_FIRST_SHOT_MS > 0);
  assert.ok(SNIPER_BULLET_SPEED > 0);
});

// --- kamikaze launch -------------------------------------------------------------

test('kamikazeVelocity is dead straight at the target and at full speed', () => {
  const v = kamikazeVelocity(200, 150, 200, 890, KAMIKAZE_SPEED);
  assert.deepEqual(v, { vx: 0, vy: KAMIKAZE_SPEED }); // straight down
  const d = kamikazeVelocity(400, 100, 100, 880, 500);
  const len = Math.hypot(d.vx, d.vy);
  assert.ok(Math.abs(len - 500) < 1e-9);
  assert.ok(d.vx < 0 && d.vy > 0); // left and down
  // Straight-line check: the path from origin hits the target exactly.
  const t = (880 - 100) / d.vy;
  assert.ok(Math.abs(400 + d.vx * t - 100) < 1e-6);
});

test('kamikazeVelocity defaults to the kamikaze speed and rejects coincident points', () => {
  const v = kamikazeVelocity(0, 0, 0, 100);
  assert.equal(v.vy, KAMIKAZE_SPEED);
  assert.equal(kamikazeVelocity(7, 7, 7, 7), null);
});

test('kamikazeDiveDelayMs stays inside its tuning window', () => {
  for (let i = 0; i < 200; i++) {
    const d = kamikazeDiveDelayMs(makeRng(i));
    assert.ok(d >= KAMIKAZE_DIVE_DELAY_MIN
      && d <= KAMIKAZE_DIVE_DELAY_MIN + KAMIKAZE_DIVE_DELAY_JITTER);
  }
  // The extremes pin the formula.
  assert.equal(kamikazeDiveDelayMs(() => 0), KAMIKAZE_DIVE_DELAY_MIN);
  assert.ok(kamikazeDiveDelayMs(() => 0.999999)
    < KAMIKAZE_DIVE_DELAY_MIN + KAMIKAZE_DIVE_DELAY_JITTER);
});

// --- tank ---------------------------------------------------------------------------

test('tankDiveDurationMs: slow diver, speeds up below half hp', () => {
  const base = 2000;
  const full = tankDiveDurationMs(base, 1);
  const half = tankDiveDurationMs(base, 0.5);
  const hurt = tankDiveDurationMs(base, 0.25);
  // Slower than a diver's base duration at full hp.
  assert.ok(full > base);
  assert.equal(full, base * TANK_DIVE_SLOW_FACTOR);
  // Below half hp: faster than at full hp — but never faster than a diver.
  assert.ok(hurt < full);
  assert.ok(hurt > base);
  assert.equal(half, base * TANK_DIVE_SLOW_FACTOR * TANK_ENRAGE_FACTOR);
  // Monotonic: every step below half hp is the enraged duration.
  for (const r of [0.4, 0.3, 0.1, 0.01]) {
    assert.equal(tankDiveDurationMs(base, r), half);
  }
});

test('tankDiveDurationMs ignores a nonsense hp ratio defensively', () => {
  const base = 1000;
  assert.equal(tankDiveDurationMs(base, 0), base * TANK_DIVE_SLOW_FACTOR);
  assert.equal(tankDiveDurationMs(base, 2), base * TANK_DIVE_SLOW_FACTOR);
});

// --- splitlings ----------------------------------------------------------------------

test('splitlingDiveParams: tight swings and quick durations, in range', () => {
  for (let i = 0; i < 200; i++) {
    const p = splitlingDiveParams(makeRng(i));
    // Tighter than a diver's 80..140px swing: splitlings jitter, not swoop.
    assert.ok(p.swing >= 26 && p.swing <= 48, `swing ${p.swing}`);
    // Quick: shorter than even the hardest waves' minimum dive duration.
    assert.ok(p.durationMs >= 1100 && p.durationMs <= 1500);
    assert.ok(p.durationMs < waveConfig(7).dive.durationMinMs + 1);
    assert.ok(p.targetScatter > 0);
  }
  const lo = splitlingDiveParams(() => 0);
  const hi = splitlingDiveParams(() => 0.999999);
  assert.ok(lo.swing < hi.swing);
  assert.ok(lo.durationMs < hi.durationMs);
});

// --- wave type picks --------------------------------------------------------------------

test('pickWaveTypes: one id per enemy, never splitlings, right count', () => {
  const types = pickWaveTypes(24, 5, makeRng(1));
  assert.equal(types.length, 24);
  for (const t of types) {
    assert.notEqual(t, 'splitling');
    assert.ok(ENEMY_TYPES.includes(t), `bad type ${t}`);
  }
  assert.deepEqual(pickWaveTypes(0, 3, makeRng(1)), []);
});

test('pickWaveTypes: wave 1 is ALL divers (v1-identical opener)', () => {
  for (let seed = 0; seed < 50; seed++) {
    const types = pickWaveTypes(24, 1, makeRng(seed));
    assert.ok(types.every((t) => t === 'diver'), `seed ${seed} leaked a type`);
  }
});

test('pickWaveTypes: no type appears before its firstWave', () => {
  const firstWaves = {
    sniper: ENEMY_STATS.sniper.firstWave,
    tank: ENEMY_STATS.tank.firstWave,
    splitter: ENEMY_STATS.splitter.firstWave,
    kamikaze: ENEMY_STATS.kamikaze.firstWave,
    flinker: ENEMY_STATS.flinker.firstWave,
    guardian: ENEMY_STATS.guardian.firstWave,
    miner: ENEMY_STATS.miner.firstWave,
  };
  for (let wave = 1; wave <= 9; wave++) {
    const types = pickWaveTypes(60, wave, makeRng(wave * 7 + 1));
    const seen = new Set(types);
    for (const [type, first] of Object.entries(firstWaves)) {
      if (wave < first) {
        assert.ok(!seen.has(type), `wave ${wave} spawned ${type}`);
      }
    }
  }
});

test('pickWaveTypes is deterministic per rng stream and differs across streams', () => {
  const a = pickWaveTypes(20, 6, makeRng(42));
  const b = pickWaveTypes(20, 6, makeRng(42));
  const c = pickWaveTypes(20, 6, makeRng(43));
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('pickWaveTypes through the real Game channel layout: types match a sim', () => {
  // Game.js uses channel 3 of the seeded channels for types; verify the
  // same expression is stable, so ?seed=N pins the roster exactly like the
  // hues. (Seed 3 fields the whole M4 roster at wave 6 under the M5 mix —
  // seed 1 no longer fields a tank there now that flinkers share the mix.)
  const types = pickWaveTypes(
    waveConfig(6).count, 6, makeRngChannels(3, 8)[3]);
  const again = pickWaveTypes(
    waveConfig(6).count, 6, makeRngChannels(3, 8)[3]);
  assert.deepEqual(types, again);
  assert.equal(types.length, 28);
  const set = new Set(types);
  for (const t of ['diver', 'sniper', 'tank', 'splitter', 'kamikaze']) {
    assert.ok(set.has(t), `seed 3 wave 6 lacks ${t}`);
  }
});

// --- retuned mix ------------------------------------------------------------------------

test('typeMixFor ramps new types in visibly from their first wave', () => {
  // A new type's debut weight must be big enough to actually field some in a
  // formation: at least ~3% of the total, not one-in-sixty stragglers.
  for (let wave = 1; wave <= 10; wave++) {
    const mix = typeMixFor(wave);
    const total = Object.values(mix).reduce((s, w) => s + w, 0);
    for (const [type, w] of Object.entries(mix)) {
      if (w > 0 && type !== 'splitling') {
        assert.ok(w / total >= 0.03,
          `wave ${wave}: ${type} weight ${w}/${total} is invisible`);
      }
    }
  }
});

test('typeMixFor: weights are non-negative and divers never vanish', () => {
  for (let wave = 1; wave <= 40; wave++) {
    const mix = typeMixFor(wave);
    for (const [type, w] of Object.entries(mix)) {
      assert.ok(w >= 0, `wave ${wave}: ${type} negative`);
    }
    assert.ok(mix.diver > 0);
    assert.equal(mix.splitling, 0); // only from splitter deaths
  }
});

test('statsFor covers every type in TYPE visuals used by the scene', () => {
  // The Enemies scene draws exactly these ids; guard against a rename drift.
  for (const type of ENEMY_TYPES) {
    assert.ok(statsFor(type).hp > 0);
    assert.ok(statsFor(type).points > 0);
  }
});