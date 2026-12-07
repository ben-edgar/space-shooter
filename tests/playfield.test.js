// v3 M1a: the pure playfield math behind the full-width playfield. The
// playfield is the FULL canvas width, 960 tall and vertically centred; ship
// speed and formation column spacing scale with its width; resize safety
// re-projects coordinates between rects. No Phaser, plain Node runner.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PLAYFIELD_H, PLAYFIELD_MARGIN, BASE_SPACING_X,
  playfieldRect, speedScale, columnSpacing, projectX, clampIntoField,
} from '../src/logic/playfield.js';

test('playfield constants: 960 tall, 16px margin, 68px base spacing', () => {
  assert.equal(PLAYFIELD_H, 960);
  assert.equal(PLAYFIELD_MARGIN, 16);
  assert.equal(BASE_SPACING_X, 68);
});

test('canvas exactly the base size: playfield fills it', () => {
  const r = playfieldRect(540, 960);
  assert.deepEqual({ x: r.x, y: r.y, width: r.width, height: r.height },
    { x: 0, y: 0, width: 540, height: 960 });
  assert.equal(r.cx, 270);
  assert.equal(r.right, 540);
  assert.equal(r.bottom, 960);
});

test('wide canvas (desktop): playfield is the FULL canvas width', () => {
  const r = playfieldRect(1280, 960);
  assert.equal(r.x, 0);
  assert.equal(r.y, 0);
  assert.equal(r.width, 1280); // not 540: the playfield spans the canvas
  assert.equal(r.height, 960);
  assert.equal(r.cx, 640);
  assert.equal(r.right, 1280);
  assert.equal(r.bottom, 960);
});

test('taller canvas: playfield stays 960 tall, centred like the base was', () => {
  const r = playfieldRect(540, 1168);
  assert.equal(r.x, 0);
  assert.equal(r.y, 104); // floor((1168-960)/2), same rule as baseRect
  assert.equal(r.width, 540);
  assert.equal(r.height, 960);
  assert.equal(r.bottom, 1064);
});

test('wide AND tall: full width, centred vertically', () => {
  const r = playfieldRect(1920, 1200);
  assert.equal(r.x, 0);
  assert.equal(r.y, 120); // floor((1200-960)/2)
  assert.equal(r.width, 1920);
  assert.equal(r.cx, 960);
  assert.equal(r.right, 1920);
  assert.equal(r.bottom, 1080);
});

test('degenerate short canvas: y clamps at 0 (never negative)', () => {
  const r = playfieldRect(800, 400);
  assert.equal(r.y, 0);
  assert.equal(r.width, 800);
});

test('speedScale: 1 at the 540 reference, sqrt growth, capped at 2', () => {
  assert.equal(speedScale(540), 1);
  assert.ok(Math.abs(speedScale(1080) - Math.SQRT2) < 1e-9); // sqrt(2)
  assert.ok(Math.abs(speedScale(135) - 0.5) < 1e-9); // sqrt(135/540) = 0.5
  assert.equal(speedScale(2160), 2); // sqrt(4) = 2, exactly at the cap
  assert.equal(speedScale(3840), 2); // capped, never more
  assert.equal(speedScale(0), 1); // degenerate widths fall back to 1x
  assert.equal(speedScale(-100), 1);
});

test('columnSpacing: 68 at 540, scales by speedScale, capped at 136', () => {
  assert.equal(columnSpacing(540), 68);
  assert.ok(Math.abs(columnSpacing(1080) - 68 * Math.SQRT2) < 1e-9);
  assert.equal(columnSpacing(2160), 136); // 68 * 2
  assert.equal(columnSpacing(9999), 136); // capped
});

test('projectX: preserves relative position across a rect change', () => {
  const oldR = { x: 0, width: 540 };
  const newR = { x: 0, width: 1080 };
  assert.equal(projectX(0, oldR, newR), 0);
  assert.equal(projectX(540, oldR, newR), 1080);
  assert.equal(projectX(270, oldR, newR), 540); // midpoint stays midpoint
  // Shrinking pulls everything in proportion.
  assert.equal(projectX(1080, newR, oldR), 540);
  assert.equal(projectX(810, newR, oldR), 405);
  // A missing/invalid old rect is a pass-through (first layout).
  assert.equal(projectX(123, null, newR), 123);
  assert.equal(projectX(123, { x: 0, width: 0 }, newR), 123);
});

test('clampIntoField: keeps x inside the rect with the margin', () => {
  const field = { x: 0, right: 1280 };
  assert.equal(clampIntoField(640, field), 640);
  assert.equal(clampIntoField(-50, field), 16); // default 16px margin
  assert.equal(clampIntoField(5000, field), 1264);
  assert.equal(clampIntoField(16, field), 16);
  assert.equal(clampIntoField(1264, field), 1264);
  assert.equal(clampIntoField(-50, field, 2), 2); // custom margin
});

test('projectX + clampIntoField compose into a resize that never strands x',
  () => {
    // A shard dropped near the right edge of a wide field, field shrinks.
    const wide = { x: 0, right: 1920 };
    const narrow = { x: 0, right: 540 };
    const x = clampIntoField(projectX(1900, wide, narrow), narrow);
    assert.ok(x >= 16 && x <= 524);
    assert.ok(Math.abs(x - 524) < 1e-9); // 1900/1920 ≈ 0.99 -> near the edge
  });