// Unit tests for the pure touch-control rules (src/logic/touch.js): the
// capability check, the drag-zone boundary and the touch button geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasTouchSupport, isInDragZone, DRAG_ZONE_FRACTION,
  flipButtonRect, pauseButtonRect, abilityButtonRect,
  FLIP_BUTTON_RADIUS, ABILITY_BUTTON_RADIUS, PAUSE_BUTTON_SIZE,
} from '../src/logic/touch.js';
import { baseRect } from '../src/logic/layout.js';

test('hasTouchSupport: ontouchstart handler present', () => {
  assert.equal(hasTouchSupport({ ontouchstart: () => {} }), true);
  assert.equal(hasTouchSupport({ ontouchstart: null }), true);
});

test('hasTouchSupport: maxTouchPoints above zero', () => {
  assert.equal(hasTouchSupport({ navigator: { maxTouchPoints: 5 } }), true);
  assert.equal(hasTouchSupport({ navigator: { maxTouchPoints: 0 } }), false);
});

test('hasTouchSupport: desktop-like and missing windows are false', () => {
  assert.equal(hasTouchSupport({ navigator: { maxTouchPoints: 0 } }), false);
  assert.equal(hasTouchSupport({}), false);
  assert.equal(hasTouchSupport(null), false);
  assert.equal(hasTouchSupport(undefined), false);
});

test('drag zone: boundary is 55% down the base, inclusive', () => {
  const base = { x: 0, y: 0, width: 540, height: 960 };
  const edge = base.height * DRAG_ZONE_FRACTION; // 528
  assert.equal(DRAG_ZONE_FRACTION, 0.55);
  assert.equal(isInDragZone(edge, base), true);
  assert.equal(isInDragZone(edge + 1, base), true);
  assert.equal(isInDragZone(edge - 1, base), false);
  assert.equal(isInDragZone(0, base), false);
  assert.equal(isInDragZone(959, base), true);
});

test('drag zone: honours the base offset inside a taller canvas', () => {
  // Phone-like: base centred in a 540x1169 canvas -> base.y = 104.
  const base = baseRect(540, 1169);
  const edge = base.y + base.height * DRAG_ZONE_FRACTION;
  assert.equal(isInDragZone(edge - 1, base), false);
  assert.equal(isInDragZone(edge, base), true);
  // The whole canvas above the zone is excluded, starfield margin included.
  assert.equal(isInDragZone(0, base), false);
});

test('flip button: 72px thumb target inside the base bottom-right corner', () => {
  const base = baseRect(540, 960);
  const f = flipButtonRect(base);
  assert.equal(FLIP_BUTTON_RADIUS, 36);
  assert.ok(f.radius * 2 >= 72, 'flip button target must be >= 72px');
  // Fully inside the base rect.
  assert.ok(f.cx - f.radius >= base.x);
  assert.ok(f.cx + f.radius <= base.right);
  assert.ok(f.cy - f.radius >= base.y);
  assert.ok(f.cy + f.radius <= base.bottom);
  // Bottom-RIGHT corner (thumb reach): centre in the right/bottom quadrant.
  assert.ok(f.cx > base.cx && f.cy > base.y + base.height / 2);
});

test('ability button (v3 M4): 72px target mirroring the flip button bottom-LEFT', () => {
  const base = baseRect(540, 960);
  const a = abilityButtonRect({ x: base.x, bottom: base.bottom });
  const f = flipButtonRect(base);
  assert.equal(ABILITY_BUTTON_RADIUS, FLIP_BUTTON_RADIUS);
  assert.equal(a.radius, 36);
  assert.ok(a.radius * 2 >= 72, 'ability target must be >= 72px');
  // Same corner insets as the flip button, mirrored on the LEFT edge.
  assert.equal(a.cy, f.cy);
  assert.equal(a.cx, base.x + (base.right - f.cx));
  assert.ok(a.cx < base.cx && a.cy > base.y + base.height / 2);
  // Fully inside the rect.
  assert.ok(a.cx - a.radius >= base.x);
  assert.ok(a.cy + a.radius <= base.bottom);
});

test('ability and flip buttons never overlap, even on narrow screens', () => {
  const base = baseRect(390, 844);
  const a = abilityButtonRect({ x: base.x, bottom: base.bottom });
  const f = flipButtonRect(base);
  const dist = Math.hypot(a.cx - f.cx, a.cy - f.cy);
  assert.ok(dist > a.radius + f.radius, 'buttons must not overlap');
});

test('pause button: >= 44px tap target top-right, clear of the drag zone', () => {
  const base = baseRect(540, 960);
  const p = pauseButtonRect(base);
  assert.equal(PAUSE_BUTTON_SIZE, 48);
  assert.ok(p.width >= 44 && p.height >= 44, 'pause target must be >= 44px');
  assert.ok(p.x >= base.x && p.x + p.width <= base.right);
  assert.ok(p.y >= base.y && p.y + p.height <= base.bottom);
  // Entirely ABOVE the drag zone: a steering drag can never reach it.
  assert.ok(p.y + p.height <= base.y + base.height * DRAG_ZONE_FRACTION);
  // Right-hand side, below the LIVES/WAVE readouts (which end ~base.y + 51).
  assert.ok(p.x + p.width > base.cx);
  assert.ok(p.y >= base.y + 52);
});

test('touch buttons do not overlap each other', () => {
  const base = baseRect(1280, 1400);
  const f = flipButtonRect(base);
  const p = pauseButtonRect(base);
  const nearestX = Math.max(f.cx - f.radius, Math.min(p.x, f.cx + f.radius));
  const nearestY = Math.max(f.cy - f.radius, Math.min(p.y, f.cy + f.radius));
  const dx = Math.max(f.cx - nearestX, nearestX - (f.cx));
  const dy = Math.max(f.cy - nearestY, nearestY - (f.cy));
  assert.ok(dx * dx + dy * dy >= f.radius * f.radius, 'circles must not overlap');
});