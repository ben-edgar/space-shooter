// v5-M12 "Readable in the busiest waves": unit tests for the PURE parts —
// the proximity dim (radius, smoothstep curve, dim factor) and the pre-dive
// tell (timing floor, steady glint ramp). Node's built-in runner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROX_BULLET_RADIUS_PX, PROX_MOTIF_DIM, PROX_PARTICLE_DIM,
  dangerFromDistance, dimFactor,
} from '../src/logic/readability.js';
import {
  PRE_DIVE_TELL_MS, preDiveDone, preDiveGlintAlpha,
} from '../src/logic/preadive.js';

test('the proximity radius is a sane "near the ship" window', () => {
  // The DESIGN says "~N px" — the contract's ballpark, and big enough to
  // cover a bullet mid-approach but small enough that the dim is local.
  assert.ok(PROX_BULLET_RADIUS_PX >= 150 && PROX_BULLET_RADIUS_PX <= 400);
  assert.ok(PROX_MOTIF_DIM > 0 && PROX_MOTIF_DIM < 1);
  assert.ok(PROX_PARTICLE_DIM > 0 && PROX_PARTICLE_DIM < 1);
});

test('dangerFromDistance: 0 outside the radius, 1 at contact', () => {
  assert.equal(dangerFromDistance(Infinity), 0);
  assert.equal(dangerFromDistance(PROX_BULLET_RADIUS_PX), 0);
  assert.equal(dangerFromDistance(PROX_BULLET_RADIUS_PX + 1), 0);
  assert.equal(dangerFromDistance(0), 1);
});

test('dangerFromDistance: strictly harder the closer the bullet', () => {
  let prev = -1;
  for (let d = PROX_BULLET_RADIUS_PX; d >= 0; d -= 10) {
    const v = dangerFromDistance(d);
    assert.ok(v >= prev, `non-monotonic at d=${d}`);
    assert.ok(v >= 0 && v <= 1, `out of range at d=${d}: ${v}`);
    prev = v;
  }
  // Strictly increasing inside the radius (no flat spots to flicker on).
  assert.ok(dangerFromDistance(200) < dangerFromDistance(120));
  assert.ok(dangerFromDistance(120) < dangerFromDistance(40));
  // The smoothstep midpoint sits at half the radius.
  assert.ok(Math.abs(dangerFromDistance(PROX_BULLET_RADIUS_PX / 2) - 0.5) < 1e-9);
});

test('dangerFromDistance: junk in, 0 out', () => {
  assert.equal(dangerFromDistance(NaN), 0);
  assert.equal(dangerFromDistance(-5), 1); // clamped to contact
});

test('dimFactor: full at danger 0, 1-maxDim at danger 1, monotone down', () => {
  assert.equal(dimFactor(0, 0.5), 1);
  assert.equal(dimFactor(1, 0.5), 0.5);
  let prev = 2;
  for (let d = 0; d <= 1.0001; d += 0.1) {
    const v = dimFactor(d, 0.5);
    assert.ok(v <= prev + 1e-12, `non-monotonic at d=${d}`);
    assert.ok(v > 0 && v <= 1);
    prev = v;
  }
  // Clamped beyond both ends; maxDim clamped to [0,1].
  assert.equal(dimFactor(5, 0.5), 0.5);
  assert.equal(dimFactor(-3, 0.5), 1);
  assert.equal(dimFactor(1, 9), 0);
});

test('the dim only ever scales DOWN — bullets are never touched', () => {
  // Contract guard: every danger level maps every cosmetic to <= 1.
  for (let d = 0; d <= 1; d += 0.25) {
    assert.ok(dimFactor(d, PROX_MOTIF_DIM) <= 1);
    assert.ok(dimFactor(d, PROX_PARTICLE_DIM) <= 1);
  }
});

test('the pre-dive tell is long enough to react (>= 300 ms)', () => {
  assert.ok(PRE_DIVE_TELL_MS >= 300, `tell too short: ${PRE_DIVE_TELL_MS}`);
  // ...and short enough to keep the pressure (under half a second).
  assert.ok(PRE_DIVE_TELL_MS <= 500);
});

test('preDiveDone flips exactly at the tell length', () => {
  assert.equal(preDiveDone(PRE_DIVE_TELL_MS - 1), false);
  assert.equal(preDiveDone(PRE_DIVE_TELL_MS), true);
  assert.equal(preDiveDone(PRE_DIVE_TELL_MS + 200), true);
});

test('the glint is a STEADY ramp 0 -> 1 (never a strobe)', () => {
  assert.equal(preDiveGlintAlpha(0), 0);
  assert.equal(preDiveGlintAlpha(-50), 0);
  assert.equal(preDiveGlintAlpha(PRE_DIVE_TELL_MS), 1);
  assert.equal(preDiveGlintAlpha(PRE_DIVE_TELL_MS * 3), 1); // clamped
  // Monotonic AND non-decreasing everywhere: a brightening glint can never
  // oscillate, so Reduced Flashing mode sees no flash at all.
  let prev = -1;
  for (let t = 0; t <= PRE_DIVE_TELL_MS + 50; t += 5) {
    const a = preDiveGlintAlpha(t);
    assert.ok(a >= prev - 1e-12, `glint dipped at t=${t}`);
    assert.ok(a >= 0 && a <= 1);
    prev = a;
  }
  // Linear in the middle (steady, not eased-pumpy).
  assert.ok(Math.abs(preDiveGlintAlpha(PRE_DIVE_TELL_MS / 2) - 0.5) < 1e-9);
});