import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SCORE_PER_KILL,
  RESPAWN_DELAY_MS,
  shouldRespawn,
} from '../src/logic/waves.js';

test('score and respawn constants have expected values', () => {
  assert.equal(SCORE_PER_KILL, 10);
  assert.equal(RESPAWN_DELAY_MS, 800);
});

test('shouldRespawn is false while nothing has been cleared (null)', () => {
  assert.equal(shouldRespawn(5000, null), false);
});

test('shouldRespawn waits out the delay', () => {
  assert.equal(shouldRespawn(1000, 600), false); // only 400ms elapsed
  assert.equal(shouldRespawn(1399, 600), false); // just shy of 800ms
  assert.equal(shouldRespawn(1400, 600), true); // exactly 800ms elapsed
  assert.equal(shouldRespawn(9000, 600), true); // long past
});

test('shouldRespawn honours a custom delay', () => {
  assert.equal(shouldRespawn(1200, 1000, 200), true);
  assert.equal(shouldRespawn(1199, 1000, 200), false);
});

test('shouldRespawn is monotonic: once true, stays true', () => {
  const since = 1234;
  let seenTrue = false;
  for (let now = since; now < since + 2000; now += 50) {
    const result = shouldRespawn(now, since);
    if (seenTrue) assert.equal(result, true, `went false at now=${now}`);
    seenTrue = seenTrue || result;
  }
});