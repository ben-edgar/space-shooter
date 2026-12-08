import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  swayOffset,
  swayRamp,
  gridSlot,
  formationSlots,
  flyInDelay,
  flyInStart,
  FORMATION_SHAPES,
  pickFormationShape,
  shapeSlots,
} from '../src/logic/formation.js';
import { makeRng } from '../src/logic/rng.js';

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

// --- v3-M8: formation SHAPES (endless variety) ---------------------------

test('pickFormationShape: waves 1-5 are always grid and draw NOTHING', () => {
  let draws = 0;
  const counting = () => { draws++; return 0; };
  for (let w = 1; w <= 5; w++) {
    assert.equal(pickFormationShape(w, counting), 'grid');
  }
  assert.equal(draws, 0, 'the shape channel must stay untouched before wave 6');
});

test('pickFormationShape: wave 6+ draws exactly once and returns a real shape', () => {
  for (let w = 6; w <= 30; w++) {
    let draws = 0;
    const rng = () => { draws++; return 0.999; }; // last shape (stagger)
    assert.equal(pickFormationShape(w, rng), 'stagger');
    assert.equal(draws, 1);
  }
  const seen = new Set();
  const rng = makeRng(11);
  for (let i = 0; i < 400; i++) seen.add(pickFormationShape(12, rng));
  for (const shape of FORMATION_SHAPES) {
    assert.ok(seen.has(shape), `${shape} never picked`);
  }
});

test('shapeSlots("grid") reproduces the centered formationSlots exactly', () => {
  const rows = 4, cols = 8, sx = 68, sy = 46;
  const grid = formationSlots(rows, cols, sx, sy);
  const shaped = shapeSlots('grid', rows, cols, sx, sy);
  assert.equal(shaped.length, grid.length);
  const off = ((cols - 1) * sx) / 2;
  for (let i = 0; i < grid.length; i++) {
    assert.equal(shaped[i].x, grid[i].x - off);
    assert.equal(shaped[i].y, grid[i].y);
    assert.equal(shaped[i].col, grid[i].col);
    assert.equal(shaped[i].row, grid[i].row);
  }
  // Unknown shape ids fall back to grid (defensive).
  assert.deepEqual(shapeSlots('nope', rows, cols, sx, sy), shaped);
});

test('shapeSlots("wedge"): a V pointing down, count and rows preserved', () => {
  const rows = 4, cols = 8, sx = 68, sy = 46;
  const slots = shapeSlots('wedge', rows, cols, sx, sy);
  assert.equal(slots.length, rows * cols);
  // Every slot's row/col index survives (roster, guardian links, relayout).
  const grid = shapeSlots('grid', rows, cols, sx, sy);
  for (let i = 0; i < slots.length; i++) {
    assert.equal(slots[i].row, grid[i].row);
    assert.equal(slots[i].col, grid[i].col);
    assert.equal(slots[i].y, grid[i].y);
  }
  // Row spans shrink toward the tip: each row is narrower than the one above.
  const spanOf = (row) => {
    const xs = slots.filter((s) => s.row === row).map((s) => s.x);
    return Math.max(...xs) - Math.min(...xs);
  };
  for (let row = 1; row < rows; row++) {
    assert.ok(spanOf(row) < spanOf(row - 1),
      `wedge row ${row} not narrower than row ${row - 1}`);
  }
  assert.ok(spanOf(rows - 1) < spanOf(0) * 0.5, 'tip should be clearly narrow');
  // Symmetric around x = 0.
  for (const s of slots) {
    const mirror = slots.find((o) => o.row === s.row
      && Math.abs(o.x + s.x) < 1e-9);
    assert.ok(mirror, `wedge slot (${s.x}) has no mirror`);
  }
});

test('shapeSlots("pillars"): two vertical columns, count preserved', () => {
  const rows = 4, cols = 8, sx = 68, sy = 46;
  const slots = shapeSlots('pillars', rows, cols, sx, sy);
  assert.equal(slots.length, rows * cols);
  // Exactly TWO distinct x positions, mirrored around 0.
  const xs = [...new Set(slots.map((s) => s.x))];
  assert.equal(xs.length, 2);
  assert.equal(xs[0], -xs[1]);
  // Each pillar holds half the enemies (ceil/floor), stacked monotonically.
  const left = slots.filter((s) => s.x === xs[0]).map((s) => s.y);
  const right = slots.filter((s) => s.x === xs[1]).map((s) => s.y);
  assert.equal(left.length, Math.ceil(32 / 2));
  assert.equal(right.length, Math.floor(32 / 2));
  for (const ys of [left, right]) {
    for (let i = 1; i < ys.length; i++) {
      assert.ok(ys[i] > ys[i - 1], 'pillar not stacked monotonically');
    }
  }
  // The pillars fit the screen: the raw stack is compressed when it would
  // run past the band (16 * 46 = 736 px would be too tall).
  assert.ok(Math.max(...left, ...right) <= 620);
  // Row-major grid indices survive (guardian links + relayout read them).
  for (let i = 0; i < slots.length; i++) {
    assert.equal(slots[i].col, i % cols);
    assert.equal(slots[i].row, Math.floor(i / cols));
  }
});

test('shapeSlots("stagger"): checkerboard rows offset by half a column', () => {
  const rows = 4, cols = 8, sx = 68, sy = 46;
  const slots = shapeSlots('stagger', rows, cols, sx, sy);
  assert.equal(slots.length, rows * cols);
  const xsOf = (row) => slots.filter((s) => s.row === row)
    .map((s) => s.x).sort((a, b) => a - b);
  const even = xsOf(0);
  const odd = xsOf(1);
  // Even rows sit on the base lattice; odd rows are shifted half a column.
  assert.ok(Math.abs((odd[0] - even[0]) - sx / 2) < 1e-9);
  for (let i = 1; i < even.length; i++) {
    assert.ok(Math.abs((even[i] - even[0]) - i * sx) < 1e-9);
  }
  // Even rows share one lattice, odd rows the offset one (checkerboard).
  assert.deepEqual(xsOf(0), xsOf(2));
  assert.deepEqual(xsOf(1), xsOf(3));
  // The bounding box stays centered on x = 0.
  const all = slots.map((s) => s.x);
  const mid = (Math.max(...all) + Math.min(...all)) / 2;
  assert.ok(Math.abs(mid) <= sx / 4 + 1e-9);
});
