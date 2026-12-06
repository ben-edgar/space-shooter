// v2 M1: the pure base-rect layout behind "any screen size". The 540x960
// base is centred in the (possibly larger) EXPAND canvas; every scene lays
// out against what baseRect returns.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BASE_W, BASE_H, baseRect, clamp } from '../src/logic/layout.js';

test('base size is the 540x960 portrait region', () => {
  assert.equal(BASE_W, 540);
  assert.equal(BASE_H, 960);
});

test('canvas exactly the base size: base fills it, no offset', () => {
  const r = baseRect(540, 960);
  assert.deepEqual({ x: r.x, y: r.y, width: r.width, height: r.height },
    { x: 0, y: 0, width: 540, height: 960 });
  assert.equal(r.cx, 270);
  assert.equal(r.right, 540);
  assert.equal(r.bottom, 960);
});

test('wider canvas (desktop): base centred horizontally, full height', () => {
  const r = baseRect(1280, 960);
  assert.equal(r.x, 370); // (1280-540)/2
  assert.equal(r.y, 0);
  assert.equal(r.cx, 640); // canvas centre
  assert.equal(r.right, 910);
  assert.equal(r.bottom, 960);
});

test('taller canvas (portrait phone): base centred vertically, full width', () => {
  const r = baseRect(540, 1168);
  assert.equal(r.x, 0);
  assert.equal(r.y, 104); // floor((1168-960)/2)
  assert.equal(r.cx, 270);
  assert.equal(r.bottom, 1064);
});

test('bigger canvas: offsets floor to whole pixels and stay centred', () => {
  const r = baseRect(2077, 1001);
  assert.equal(Number.isInteger(r.x), true);
  assert.equal(Number.isInteger(r.y), true);
  assert.ok(Math.abs((r.x + 0.5 * 540) - 2077 / 2) <= 0.5);
  assert.ok(Math.abs((r.y + 0.5 * 960) - 1001 / 2) <= 0.5);
});

test('degenerate smaller-than-base canvas: offsets clamp at 0', () => {
  const r = baseRect(100, 100);
  assert.equal(r.x, 0);
  assert.equal(r.y, 0);
});

test('clamp: normal, inverted-range and edge cases', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(13, 0, 10), 10);
  assert.equal(clamp(7, 10, 0), 7); // inverted range tolerated, unchanged
});
