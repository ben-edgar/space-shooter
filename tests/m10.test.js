// v5-M10 "shots that feel good": pure math for the recoil settle and the
// wrong-hue glance deflection (src/logic/shotFeel.js), plus the contract's
// kill-pitch cap re-verified through the same pure functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  RECOIL_KICK_PX, RECOIL_SETTLE_MS, recoilOffsetY,
  GLANCE_LIFETIME_MS, GLANCE_MIN_SPEED, GLANCE_AWAY_FRACTION,
  glanceVelocity, KILL_HIT_PITCH_SEMIS,
} from '../src/logic/shotFeel.js';
import { killPitchSemis, CHAIN_PITCH_CAP } from '../src/logic/chain.js';

// --- recoil ----------------------------------------------------------------

test('recoilOffsetY: a fresh kick is at full height and "a couple of px"', () => {
  assert.equal(recoilOffsetY(0), RECOIL_KICK_PX);
  assert.ok(RECOIL_KICK_PX >= 2 && RECOIL_KICK_PX <= 4,
    'the nudge stays subtle (2..4 px)');
  assert.ok(RECOIL_SETTLE_MS > 0 && RECOIL_SETTLE_MS <= 200);
});

test('recoilOffsetY: decays monotonically to exactly 0 and stays there', () => {
  let prev = RECOIL_KICK_PX + 1;
  for (let t = 0; t <= RECOIL_SETTLE_MS; t += 5) {
    const off = recoilOffsetY(t);
    assert.ok(off >= 0 && off <= RECOIL_KICK_PX, `t=${t}: in range`);
    assert.ok(off <= prev + 1e-9, `t=${t}: never grows`);
    prev = off;
  }
  assert.equal(recoilOffsetY(RECOIL_SETTLE_MS), 0, 'settles exactly at 0');
  assert.equal(recoilOffsetY(RECOIL_SETTLE_MS * 3), 0, 'stays at 0 after');
  assert.equal(recoilOffsetY(100000), 0);
});

test('recoilOffsetY: hostile input never throws or goes out of range', () => {
  assert.equal(recoilOffsetY(NaN), 0);
  assert.equal(recoilOffsetY(Infinity), 0);
  assert.equal(recoilOffsetY(-Infinity), 0);
  // A negative elapsed reads as a fresh kick (clamped, not NaN).
  assert.equal(recoilOffsetY(-50), RECOIL_KICK_PX);
});

// --- glance ----------------------------------------------------------------

const SPEED = 520; // the stock bullet speed

test('glanceVelocity: an upward shot from below skips DOWN and away', () => {
  // Bullet flying up (vy < 0), touching an enemy just above it.
  const { vx, vy } = glanceVelocity(0, -SPEED, 100, 100, 100, 130);
  assert.ok(vy > 0, 'the glance moves away (downward) from the enemy');
  const away = vx * 0 + vy * 1; // normal is (0, +1) here
  assert.ok(away > 0);
});

test('glanceVelocity: an angled hit reflects to an angled skip', () => {
  // Shot from lower-left heading up-right at the enemy's lower-right rim:
  // a grazing skip keeps the sideways push and slides AWAY along the
  // normal (the away-floor guarantees it never curves back in).
  const { vx, vy } = glanceVelocity(200, -480, 100, 100, 120, 125);
  assert.ok(vx > 0, 'the sideways component survives');
  const nx = 20 / Math.hypot(20, 25);
  const ny = 25 / Math.hypot(20, 25);
  const speed = Math.hypot(vx, vy);
  const away = (vx * nx + vy * ny) / speed;
  assert.ok(away >= GLANCE_AWAY_FRACTION - 1e-6,
    'the skip moves away from the enemy');
});

test('glanceVelocity: a head-on skip preserves speed; the floor sets a min', () => {
  for (const [vx, vy] of [[0, -SPEED], [SPEED, 0], [0, SPEED], [-SPEED, 0]]) {
    const g = glanceVelocity(vx, vy, 100, 100, 118, 112);
    const speed = Math.hypot(g.vx, g.vy);
    assert.ok(speed >= GLANCE_MIN_SPEED - 1e-6,
      `(${vx},${vy}): at least the min speed`);
  }
  // Head-on (straight up into an enemy above): a pure reflection, no
  // blend needed — the speed is preserved exactly.
  const g = glanceVelocity(0, -SPEED, 100, 100, 100, 130);
  assert.ok(Math.abs(Math.hypot(g.vx, g.vy) - SPEED) < 1e-6,
    'head-on reflection preserves the speed');
  assert.ok(g.vy > 0, 'and flips it away');
});

test('glanceVelocity: the result ALWAYS moves away from the enemy', () => {
  // Sweep a grid of touch positions and incoming directions: the away
  // component must clear the fraction floor every time.
  for (const [vx, vy] of [[0, -SPEED], [SPEED, 0], [0, SPEED], [-SPEED, 0],
    [370, -370], [-370, -370]]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bx = 100 + Math.cos(a) * 30;
      const by = 100 + Math.sin(a) * 30;
      const g = glanceVelocity(vx, vy, 100, 100, bx, by);
      const nx = (bx - 100) / 30;
      const ny = (by - 100) / 30;
      const speed = Math.hypot(g.vx, g.vy);
      const away = (g.vx * nx + g.vy * ny) / speed;
      assert.ok(away >= GLANCE_AWAY_FRACTION - 1e-6,
        `away fraction ${away} at v=(${vx},${vy}) n=(${nx.toFixed(2)},${ny.toFixed(2)})`);
    }
  }
});

test('glanceVelocity: degenerate and hostile inputs stay finite', () => {
  // Bullet exactly at the enemy centre: falls back to a straight skip.
  const c = glanceVelocity(0, -SPEED, 100, 100, 100, 100);
  assert.ok(Number.isFinite(c.vx) && Number.isFinite(c.vy));
  assert.ok(c.vy > 0, 'the fallback skip goes downward');
  // NaN velocities / positions: never NaN out.
  const n = glanceVelocity(NaN, NaN, NaN, NaN, NaN, NaN);
  assert.ok(Number.isFinite(n.vx) && Number.isFinite(n.vy));
  assert.ok(Math.hypot(n.vx, n.vy) >= GLANCE_MIN_SPEED - 1e-6);
  const z = glanceVelocity(0, 0, 5, 5, 5, 5); // no motion at all
  assert.ok(Number.isFinite(z.vx) && Number.isFinite(z.vy));
  assert.ok(Math.hypot(z.vx, z.vy) >= GLANCE_MIN_SPEED - 1e-6);
});

test('glance lifetime is short (feedback, not a second bullet stream)', () => {
  assert.ok(GLANCE_LIFETIME_MS > 0 && GLANCE_LIFETIME_MS <= 1000);
});

// --- kill pitch (contract item 4: verify the cap holds) --------------------

test('kill pitch rises one semitone per chain step and CAPS (pure)', () => {
  // The chain rules already own this (src/logic/chain.js); M10 only layers
  // the punchy kill-hit tick. Verify the cap the contract demands.
  let prev = -1;
  for (let chain = 0; chain <= CHAIN_PITCH_CAP; chain++) {
    const semis = killPitchSemis(chain);
    assert.equal(semis, chain, `chain ${chain}: one semitone per step`);
    assert.ok(semis > prev, 'strictly rising');
    prev = semis;
  }
  for (const chain of [CHAIN_PITCH_CAP + 1, 50, 1000]) {
    assert.equal(killPitchSemis(chain), CHAIN_PITCH_CAP,
      `chain ${chain}: capped at +${CHAIN_PITCH_CAP}`);
  }
  assert.equal(killPitchSemis(NaN), 0);
  assert.equal(killPitchSemis(-5), 0);
});

test('the punchy kill-hit tick steps up by a SHORT fixed amount', () => {
  // A short pitch-up (a few semitones), not a chain-scale one — the chain
  // pitch is the explosion's job.
  assert.ok(KILL_HIT_PITCH_SEMIS >= 1 && KILL_HIT_PITCH_SEMIS <= 6);
  assert.ok(KILL_HIT_PITCH_SEMIS < CHAIN_PITCH_CAP);
});