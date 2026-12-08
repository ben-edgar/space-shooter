import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleArea } from '../src/logic/visibleArea.js';

test('top-level or cross-origin: the window size, floored', () => {
  assert.deepEqual(visibleArea({ width: 411.4, height: 923.6 }), { width: 411, height: 923 });
});

test('a frame taller than the screen is cut to what the parent shows', () => {
  // Firefox Android: the frame below a 48 px bar laid out 1073 tall while
  // only 712 px of it are on screen.
  const vv = { width: 411, height: 760, offsetLeft: 0, offsetTop: 0 };
  assert.deepEqual(visibleArea({ width: 411, height: 1073 }, vv, { left: 0, top: 48 }),
    { width: 411, height: 712 });
});

test('a fullscreen frame is cut to the screen', () => {
  const vv = { width: 411, height: 923, offsetLeft: 0, offsetTop: 0 };
  assert.deepEqual(visibleArea({ width: 411, height: 1294 }, vv, { left: 0, top: 0 }),
    { width: 411, height: 923 });
});

test('the parent never makes the game bigger than its own window', () => {
  const vv = { width: 1200, height: 1000 };
  assert.deepEqual(visibleArea({ width: 800, height: 600 }, vv, { left: 0, top: 40 }),
    { width: 800, height: 600 });
});

test('odd parent readings are ignored', () => {
  assert.deepEqual(visibleArea({ width: 500, height: 900 }, { width: 0, height: 0 }, { left: 0, top: 0 }),
    { width: 500, height: 900 });
  assert.deepEqual(visibleArea({ width: 500, height: 900 }, { width: 500, height: 30 }, { left: 0, top: 48 }),
    { width: 500, height: 900 });
});
