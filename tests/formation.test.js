import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  swayOffset,
  swayRamp,
  gridSlot,
  formationSlots,
  flyInDelay,
  flyInStart,
} from '../src/logic/formation.js';

test('swayOffset stays within amplitude and is zero at t=0 (phase 0)', () => {
  assert.equal(swayOffset(0, 40, 0.5), 0);
  for (let t = 0; t < 10; t += 0.01) {
    const v = swayOffset(t, 40, 0.5);
    assert.ok(v >= -40 && v <= 40, `out of range: ${v}`);
  }
});

test('swayOffset reaches its amplitude at quarter period', () => {
  // frequency 0.5 -> period 2s -> quarter period 0.5s -> sin(pi/2) = 1
  assert.ok(Math.abs(swayOffset(0.5, 30, 0.5) - 30) < 1e-9);
});

test('swayOffset is periodic with the given frequency', () => {
  const a = swayOffset(1.23, 25, 0.7, 0.4);
  const b = swayOffset(1.23 + 1 / 0.7, 25, 0.7, 0.4);
  assert.ok(Math.abs(a - b) < 1e-9);
});

test('swayOffset phase shifts the wave', () => {
  // phase = -pi/2 moves the zero crossing: sin(-pi/2) = -1 at t=0
  assert.ok(Math.abs(swayOffset(0, 10, 1, -Math.PI / 2) + 10) < 1e-9);
});

test('swayRamp goes 0 -> 1 smoothly over the ramp duration', () => {
  assert.equal(swayRamp(-1, 0.75), 0); // before settle: clamped to 0
  assert.equal(swayRamp(0, 0.75), 0); // at settle: no offset at all
  assert.equal(swayRamp(0.75, 0.75), 1); // at duration: full sway
  assert.equal(swayRamp(5, 0.75), 1); // clamped above
  // Monotonically non-decreasing in between.
  let prev = -1;
  for (let e = 0; e <= 0.75; e += 0.01) {
    const v = swayRamp(e, 0.75);
    assert.ok(v >= prev && v >= 0 && v <= 1, `bad ramp value at ${e}: ${v}`);
    prev = v;
  }
  // Smoothstep midpoint is exactly 0.5.
  assert.ok(Math.abs(swayRamp(0.375, 0.75) - 0.5) < 1e-12);
});

test('swayRamp with zero or negative duration is instantly full', () => {
  assert.equal(swayRamp(0, 0), 1);
  assert.equal(swayRamp(0, -1), 1);
});

test('gridSlot computes column/row offsets', () => {
  assert.deepEqual(gridSlot(0, 0, 60, 40), { x: 0, y: 0 });
  assert.deepEqual(gridSlot(2, 1, 60, 40), { x: 120, y: 40 });
  assert.deepEqual(gridSlot(1, 3), { x: 64, y: 144 }); // default spacing
});

test('formationSlots returns rows*cols slots in row-major order', () => {
  const slots = formationSlots(3, 4, 60, 40);
  assert.equal(slots.length, 12);
  // First row is the top row, left to right.
  assert.deepEqual(
    slots.slice(0, 4).map((s) => ({ col: s.col, row: s.row, x: s.x, y: s.y })),
    [
      { col: 0, row: 0, x: 0, y: 0 },
      { col: 1, row: 0, x: 60, y: 0 },
      { col: 2, row: 0, x: 120, y: 0 },
      { col: 3, row: 0, x: 180, y: 0 },
    ],
  );
  // Last slot is bottom-right.
  const last = slots[slots.length - 1];
  assert.equal(last.col, 3);
  assert.equal(last.row, 2);
  assert.equal(last.x, 180);
  assert.equal(last.y, 80);
});

test('flyInDelay staggers by index', () => {
  assert.equal(flyInDelay(0, 0.12), 0);
  assert.ok(Math.abs(flyInDelay(5, 0.12) - 0.6) < 1e-9);
});

test('flyInStart is above the slot and within scatter', () => {
  const slot = { x: 100, y: 120 };
  for (let i = 0; i < 20; i++) {
    const start = flyInStart(i, slot, { above: 80, scatter: 24 });
    assert.ok(start.y < slot.y - 80 + 1, `enemy ${i} not above screen: ${start.y}`);
    assert.ok(
      Math.abs(start.x - slot.x) <= 24 + 1e-9,
      `enemy ${i} scattered too far: ${start.x}`,
    );
  }
  // Deterministic: same index gives the same start.
  assert.deepEqual(flyInStart(7, slot), flyInStart(7, slot));
});
