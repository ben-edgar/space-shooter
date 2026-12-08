// v3 M3 part B wiring tests: the pure pieces the card screen / pause panel
// share (roman level badges) and the how-to documentation of the new keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { romanNumeral, upgradeCardRects, moveHighlight } from '../src/logic/cards.js';
import { KEYBOARD_CONTROLS, TOUCH_CONTROLS } from '../src/logic/howto.js';

test('romanNumeral: I..X, clamped and garbage-tolerant', () => {
  assert.equal(romanNumeral(1), 'I');
  assert.equal(romanNumeral(2), 'II');
  assert.equal(romanNumeral(3), 'III');
  assert.equal(romanNumeral(4), 'IV');
  assert.equal(romanNumeral(10), 'X');
  // clamps below 1 and above 10, floors non-integers, defaults garbage to I
  assert.equal(romanNumeral(0), 'I');
  assert.equal(romanNumeral(-3), 'I');
  assert.equal(romanNumeral(99), 'X');
  assert.equal(romanNumeral(2.7), 'II');
  assert.equal(romanNumeral(NaN), 'I');
  assert.equal(romanNumeral(undefined), 'I');
});

test('the card screen geometry and highlight helpers still behave', () => {
  // romanNumeral landed in the same pure module — keep its neighbours pinned.
  const base = { x: 0, y: 0, width: 540, height: 960, cx: 270 };
  const rects = upgradeCardRects(base, 3);
  assert.equal(rects.length, 3);
  assert.equal(rects[0].width, 460);
  assert.ok(rects[0].y > rects[1].y - 1000); // stack runs downward
  assert.equal(moveHighlight(0, -1, 3), 2);
});

test('how-to documents the card-screen shop keys (R reroll, L lock)', () => {
  const kb = KEYBOARD_CONTROLS.join('\n').toUpperCase();
  assert.match(kb, /R\s+REROLL/);
  assert.match(kb, /L\s+LOCK/);
  assert.match(kb, /PICK UPGRADE CARD/);
  const touch = TOUCH_CONTROLS.join('\n').toUpperCase();
  assert.match(touch, /REROLL/);
  assert.match(touch, /LOCK/);
});