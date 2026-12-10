// v5-M5 "Fair on phones — the pillar fix": the reaction-gap clamp for every
// formation shape and the width-scaled bullet density math. Pure logic only
// (src/logic/playfield.js + src/logic/formation.js), Node's built-in runner.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PLAYFIELD_H, REACTION_GAP_RATIO, SHIP_ROW_INSET,
  reactionGapMinY, reactionGapSlotMaxY,
  widthScale, scaledFireIntervalMs, effectiveDiverCap,
  DENSITY_MIN_SCALE,
} from '../src/logic/playfield.js';
import {
  FORMATION_SHAPES, NARROW_PILLAR_WIDTH, shapeSlots, slotSpanX,
} from '../src/logic/formation.js';

// The formation's slot geometry, as behavior.js places it: a slot at
// (field.y + TOP_Y + slot.y) with TOP_Y = 110 (entities/enemies/constants).
const TOP_Y = 110;
const SPACING_Y = 46;

const lowestY = (slots) => Math.max(...slots.map((s) => s.y));

test('reactionGapMinY: 45% of the field above the ship row (960 -> 478)', () => {
  const minY = reactionGapMinY(PLAYFIELD_H);
  // shipY (relative to field.y) = 960 - 50 = 910; 910 - 432 = 478.
  assert.equal(minY, 478);
  assert.equal(REACTION_GAP_RATIO, 0.45);
  assert.equal(SHIP_ROW_INSET, 50);
  // The contract itself: shipY - minY === 45% of the height.
  assert.equal((PLAYFIELD_H - SHIP_ROW_INSET) - minY,
    REACTION_GAP_RATIO * PLAYFIELD_H);
});

test('reactionGapSlotMaxY: the ceiling in slot-relative coords', () => {
  assert.equal(reactionGapSlotMaxY(PLAYFIELD_H, TOP_Y), 368);
  // Other heights follow the same math.
  assert.ok(Math.abs(reactionGapSlotMaxY(800, 110)
    - (800 * 0.55 - 50 - 110)) < 1e-9);
});

test('v5-M5: every shape clamps its lowest slot to the reaction gap', () => {
  const maxBand = reactionGapSlotMaxY(PLAYFIELD_H, TOP_Y);
  // Wave-sized grids (tallest is the wide 5x10), phone spacing.
  const cases = [[4, 8], [4, 9], [5, 9], [5, 10], [3, 6], [2, 4]];
  for (const [rows, cols] of cases) {
    for (const shape of FORMATION_SHAPES) {
      const slots = shapeSlots(shape, rows, cols, 58, SPACING_Y,
        { maxBandY: maxBand });
      assert.ok(lowestY(slots) <= maxBand + 1e-9,
        `${shape} ${rows}x${cols}: lowest slot ${lowestY(slots)} > ${maxBand}`);
      // Slot COUNT is never touched by the clamp.
      assert.equal(slots.length, rows * cols, `${shape} ${rows}x${cols}`);
    }
  }
});

test('v5-M5: the clamp never engages for grid/wedge/stagger at real sizes', () => {
  // Tallest real grid row: 5 rows -> 4 * 46 = 184, far above the ceiling.
  const grid = shapeSlots('grid', 5, 10, 58, SPACING_Y,
    { maxBandY: reactionGapSlotMaxY(PLAYFIELD_H, TOP_Y) });
  assert.equal(lowestY(grid), 4 * SPACING_Y);
  const wedge = shapeSlots('wedge', 5, 10, 58, SPACING_Y,
    { maxBandY: reactionGapSlotMaxY(PLAYFIELD_H, TOP_Y) });
  assert.equal(lowestY(wedge), 4 * SPACING_Y);
  const stagger = shapeSlots('stagger', 5, 10, 58, SPACING_Y,
    { maxBandY: reactionGapSlotMaxY(PLAYFIELD_H, TOP_Y) });
  assert.equal(lowestY(stagger), 4 * SPACING_Y);
});

test('v5-M5: pillars COMPRESS to the band on every screen (wide included)', () => {
  const maxBand = reactionGapSlotMaxY(PLAYFIELD_H, TOP_Y);
  // 4x8 wave: 32 enemies, 16 per column. Pre-M5 the band was 620px (lowest
  // slot at field.y + 730 — 180px BELOW the gap ceiling); now it fits.
  const slots = shapeSlots('pillars', 4, 8, 58, SPACING_Y,
    { maxBandY: maxBand });
  assert.equal(slots.length, 32);
  assert.ok(lowestY(slots) <= maxBand + 1e-9);
  // Left and right halves each reach the ceiling (both are band-limited).
  const left = slots.filter((s) => s.x < 0);
  const right = slots.filter((s) => s.x > 0);
  assert.ok(lowestY(left) <= maxBand + 1e-9);
  assert.ok(lowestY(right) <= maxBand + 1e-9);
  // Without opts the pre-M5 geometry is untouched (620px band).
  const legacy = shapeSlots('pillars', 4, 8, 58, SPACING_Y);
  assert.equal(lowestY(legacy), Math.min(15 * SPACING_Y, 620));
  assert.equal(lowestY(legacy), 620);
});

test('v5-M5: narrow pillars are 4 edge columns with compressed rows', () => {
  const maxBand = reactionGapSlotMaxY(PLAYFIELD_H, TOP_Y);
  const width = 390; // a phone playfield (< NARROW_PILLAR_WIDTH = 500)
  assert.ok(width < NARROW_PILLAR_WIDTH);
  const spacingX = 58;
  const slots = shapeSlots('pillars', 4, 8, spacingX, SPACING_Y, {
    narrow: true, fieldWidth: width, maxBandY: maxBand,
  });
  assert.equal(slots.length, 32);
  // Four distinct columns, two per side, hugging the edges:
  const edgeX = width / 2 - 26; // PILLAR_EDGE_INSET
  const xs = [...new Set(slots.map((s) => s.x))].sort((a, b) => a - b);
  assert.deepEqual(xs, [-edgeX, -edgeX + spacingX,
    edgeX - spacingX, edgeX]);
  // 8 per column at 4x8 (i % 4 fill), rows strictly inside the band.
  for (const x of xs) {
    assert.equal(slots.filter((s) => s.x === x).length, 8);
  }
  assert.ok(lowestY(slots) <= maxBand + 1e-9);
  // The span fits the field: the outer columns sit inside it.
  assert.ok(slotSpanX(slots) + 52 <= width);
});

test('v5-M5: narrow mode needs a fieldWidth; wide cols keep 2 columns', () => {
  const slots = shapeSlots('pillars', 4, 8, 58, SPACING_Y,
    { narrow: true, maxBandY: 368 }); // no fieldWidth: falls back to wide
  const xs = [...new Set(slots.map((s) => s.x))];
  assert.equal(xs.length, 2);
  // A 500px-wide playfield is NOT narrow (the boundary is exclusive).
  const wide = shapeSlots('pillars', 4, 8, 58, SPACING_Y,
    { narrow: false, fieldWidth: NARROW_PILLAR_WIDTH, maxBandY: 368 });
  assert.equal([...new Set(wide.map((s) => s.x))].length, 2);
});

test('v5-M5: slotSpanX measures the x extent', () => {
  assert.equal(slotSpanX([]), 0);
  assert.equal(slotSpanX([{ x: 5 }, { x: 5 }]), 0);
  assert.equal(slotSpanX([{ x: -30 }, { x: 12 }]), 42);
});

test('v5-M5 widthScale: clamp(width/540, 0.55, 1)', () => {
  assert.equal(widthScale(540), 1);
  assert.equal(widthScale(844), 1);
  assert.equal(widthScale(1280), 1);
  assert.ok(Math.abs(widthScale(390) - 390 / 540) < 1e-12);
  assert.equal(widthScale(297), DENSITY_MIN_SCALE); // 0.55 floor
  assert.equal(widthScale(100), DENSITY_MIN_SCALE);
  assert.equal(widthScale(0), 1); // degenerate: desktop cadence
  assert.equal(widthScale(-5), 1);
});

test('v5-M5 scaledFireIntervalMs: interval x 1/widthScale', () => {
  assert.equal(scaledFireIntervalMs(600, 540), 600);
  assert.equal(scaledFireIntervalMs(600, 1280), 600);
  assert.ok(Math.abs(scaledFireIntervalMs(600, 390) - 600 / (390 / 540)) < 1e-9);
  assert.ok(Math.abs(scaledFireIntervalMs(200, 200) - 200 / 0.55) < 1e-9);
  // Always >= the raw interval (never faster than desktop).
  assert.ok(scaledFireIntervalMs(650, 320) >= 650);
});

test('v5-M5 effectiveDiverCap: max(1, round(maxDivers x widthScale))', () => {
  // Desktop: the M3 caps are unchanged.
  for (const cap of [1, 2, 3, 4]) {
    assert.equal(effectiveDiverCap(cap, 540), cap);
    assert.equal(effectiveDiverCap(cap, 1280), cap);
  }
  // A 390px phone (widthScale 0.722): 3 -> 2, 2 -> 1, 1 stays 1.
  assert.equal(effectiveDiverCap(3, 390), 2);
  assert.equal(effectiveDiverCap(2, 390), 1);
  assert.equal(effectiveDiverCap(1, 390), 1);
  // The narrowest screen (0.55): everything floors at 1 except 4 -> 2.
  assert.equal(effectiveDiverCap(4, 297), 2);
  assert.equal(effectiveDiverCap(3, 297), 2);
  assert.equal(effectiveDiverCap(2, 297), 1);
  assert.equal(effectiveDiverCap(1, 297), 1);
  assert.equal(effectiveDiverCap(0, 390), 1); // floor holds even at 0
});

test('v5-M5: squad rows fit the gap at every wave size', () => {
  // spawnSquad places its row at TOP_Y + cfg.rows * SPACING_Y; the clamp is
  // min(that, reactionGapMinY). Waves 1-24 top out at 5 rows (5x10 wide).
  for (const rows of [2, 3, 4, 5]) {
    const raw = TOP_Y + rows * SPACING_Y;
    const clamped = Math.min(raw, reactionGapMinY(PLAYFIELD_H));
    assert.ok(clamped <= reactionGapMinY(PLAYFIELD_H) + 1e-9);
    assert.equal(clamped, raw); // the clamp never binds at real row counts
  }
});