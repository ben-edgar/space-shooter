import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MIN_FIRE_Y_RATIO, MAX_AIM_ANGLE_DEG,
  fireLineY, canFireY, aimAngleDeg, clampAimVelocity,
} from '../src/logic/fairShots.js';

test('constants match the DESIGN v3-M1 fair-shot rule', () => {
  assert.equal(MIN_FIRE_Y_RATIO, 0.90);
  assert.equal(MAX_AIM_ANGLE_DEG, 60);
});

test('fireLineY is 90% of the playfield height', () => {
  assert.equal(fireLineY(960), 864);
  assert.equal(fireLineY(1000), 900);
});

test('canFireY: at or above the line is fair, below is not', () => {
  assert.equal(canFireY(864, 960), true); // exactly on the line
  assert.equal(canFireY(0, 960), true);
  assert.equal(canFireY(863, 960), true);
  assert.equal(canFireY(865, 960), false); // one px below the line
  assert.equal(canFireY(890, 960), false); // the player's row: undodgeable
});

test('aimAngleDeg: 0 straight down, 90 horizontal, symmetric, 180 up', () => {
  assert.equal(aimAngleDeg(0, 250), 0);
  assert.equal(aimAngleDeg(250, 0), 90);
  assert.equal(aimAngleDeg(-250, 0), 90);
  assert.equal(aimAngleDeg(0, -250), 180);
  // 45 degrees: equal components.
  assert.ok(Math.abs(aimAngleDeg(100, 100) - 45) < 1e-9);
});

test('clampAimVelocity passes through anything inside the 60-degree cone', () => {
  const inside = clampAimVelocity(100, 250); // ~21.8 degrees off straight down
  assert.equal(inside.vx, 100);
  assert.equal(inside.vy, 250);
  const edge = clampAimVelocity(Math.sin(Math.PI / 3) * 250, Math.cos(Math.PI / 3) * 250);
  assert.ok(aimAngleDeg(edge.vx, edge.vy) <= MAX_AIM_ANGLE_DEG + 1e-9);
});

test('clampAimVelocity clamps a too-wide aimed shot to 60 degrees, keeping speed', () => {
  const out = clampAimVelocity(400, 100); // ~76 degrees off straight down
  assert.ok(aimAngleDeg(out.vx, out.vy) <= MAX_AIM_ANGLE_DEG + 1e-9);
  assert.ok(Math.abs(Math.hypot(out.vx, out.vy) - Math.hypot(400, 100)) < 1e-9);
  // Clamped to the cone edge on the same side (still down-right).
  assert.ok(out.vx > 0 && out.vy > 0);
  assert.ok(Math.abs(aimAngleDeg(out.vx, out.vy) - MAX_AIM_ANGLE_DEG) < 1e-9);
});

test('clampAimVelocity mirrors for leftward shots', () => {
  const out = clampAimVelocity(-400, 100);
  assert.ok(aimAngleDeg(out.vx, out.vy) <= MAX_AIM_ANGLE_DEG + 1e-9);
  assert.ok(out.vx < 0 && out.vy > 0);
  const right = clampAimVelocity(400, 100);
  assert.ok(Math.abs(out.vx + right.vx) < 1e-9);
  assert.ok(Math.abs(out.vy - right.vy) < 1e-9);
});

test('clampAimVelocity clamps horizontal and UPWARD shots too (never skips)', () => {
  // Horizontal: clamped to 60 degrees down, same speed.
  const side = clampAimVelocity(250, 0);
  assert.ok(Math.abs(aimAngleDeg(side.vx, side.vy) - MAX_AIM_ANGLE_DEG) < 1e-9);
  assert.ok(side.vy > 0); // always ends with a downward component
  assert.ok(Math.abs(Math.hypot(side.vx, side.vy) - 250) < 1e-9);
  // Straight up: clamped to 60 degrees, still fired (not skipped).
  const up = clampAimVelocity(0, -250);
  assert.ok(aimAngleDeg(up.vx, up.vy) <= MAX_AIM_ANGLE_DEG + 1e-9);
  assert.ok(up.vy > 0);
});

test('clampAimVelocity handles zero and degenerate vectors', () => {
  assert.deepEqual(clampAimVelocity(0, 0), { vx: 0, vy: 0 });
  // Non-finite input passes through untouched (garbage in, garbage out).
  const nan = clampAimVelocity(NaN, 100);
  assert.ok(Number.isNaN(nan.vx));
});

test('clampAimVelocity honors a custom cone angle', () => {
  const out = clampAimVelocity(200, 100, 30); // 63 degrees -> 30
  assert.ok(Math.abs(aimAngleDeg(out.vx, out.vy) - 30) < 1e-9);
  assert.ok(Math.abs(Math.hypot(out.vx, out.vy) - Math.hypot(200, 100)) < 1e-9);
});

test('a realistic unfair sniper shot (wide screen, edge sniper) is clamped', () => {
  // Full-width playfield: a sniper at the far right aiming at a player at
  // the far left near the bottom is a near-horizontal, undodgeable shot.
  const from = { x: 1260, y: 200 };
  const to = { x: 20, y: 890 };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const speed = 250;
  const vx = (dx / Math.hypot(dx, dy)) * speed;
  const vy = (dy / Math.hypot(dx, dy)) * speed;
  assert.ok(aimAngleDeg(vx, vy) > MAX_AIM_ANGLE_DEG); // unfair before
  const out = clampAimVelocity(vx, vy, MAX_AIM_ANGLE_DEG);
  assert.ok(aimAngleDeg(out.vx, out.vy) <= MAX_AIM_ANGLE_DEG + 1e-9);
  assert.ok(Math.abs(Math.hypot(out.vx, out.vy) - speed) < 1e-9);
});