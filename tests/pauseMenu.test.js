// M10 pause-menu data (src/logic/pauseMenu.js): items, wrap-around cursor,
// quick keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PAUSE_ITEMS, PAUSE_ITEM_COUNT, cyclePauseIndex,
  PAUSE_QUICK_KEYS, quickPauseAction, pauseItemIndex,
} from '../src/logic/pauseMenu.js';

test('the pause menu is RESUME / SETTINGS / QUIT TO HANGAR, in order', () => {
  assert.deepEqual(
    PAUSE_ITEMS.map((item) => item.id),
    ['resume', 'settings', 'quit']);
  assert.equal(PAUSE_ITEM_COUNT, 3);
  for (const item of PAUSE_ITEMS) {
    assert.equal(typeof item.label, 'string');
    assert.ok(item.label.length > 0);
  }
});

test('cyclePauseIndex wraps at both ends and stays in range', () => {
  assert.equal(cyclePauseIndex(0, -1), 2);
  assert.equal(cyclePauseIndex(2, 1), 0);
  assert.equal(cyclePauseIndex(1, 1), 2);
  assert.equal(cyclePauseIndex(1, -1), 0);
  // Multi-step wraps too.
  assert.equal(cyclePauseIndex(0, 4), 1);
  assert.equal(cyclePauseIndex(0, -4), 2);
  // Hostile inputs degrade to the current index.
  assert.equal(cyclePauseIndex(1, NaN), 1);
  assert.equal(cyclePauseIndex(NaN, 1), 1);
  // A custom count keeps the helper general.
  assert.equal(cyclePauseIndex(0, -1, 2), 1);
});

test('quick keys: R resumes, Q quits, everything else is null', () => {
  assert.equal(quickPauseAction('r'), 'resume');
  assert.equal(quickPauseAction('R'), 'resume');
  assert.equal(quickPauseAction('q'), 'quit');
  assert.equal(quickPauseAction('Q'), 'quit');
  assert.equal(quickPauseAction('p'), null);
  assert.equal(quickPauseAction(''), null);
  assert.equal(quickPauseAction(null), null);
  assert.equal(Object.keys(PAUSE_QUICK_KEYS).length, 2);
});

test('pauseItemIndex finds items by id', () => {
  assert.equal(pauseItemIndex('resume'), 0);
  assert.equal(pauseItemIndex('settings'), 1);
  assert.equal(pauseItemIndex('quit'), 2);
  assert.equal(pauseItemIndex('nope'), -1);
});