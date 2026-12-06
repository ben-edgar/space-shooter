import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  HIGH_SCORE_KEY,
  MAX_HIGH_SCORE,
  parseHighScore,
  loadHighScore,
  commitRun,
} from '../src/logic/highscore.js';

/** Minimal in-memory storage double (Node has no localStorage). */
function mockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    _map: map,
  };
}

test('the storage key is stable', () => {
  assert.equal(HIGH_SCORE_KEY, 'huebreaker.highscore');
});

test('parseHighScore handles missing, blank and corrupt values', () => {
  assert.equal(parseHighScore(null), 0);
  assert.equal(parseHighScore(undefined), 0);
  assert.equal(parseHighScore(''), 0);
  assert.equal(parseHighScore('   '), 0);
  assert.equal(parseHighScore('abc'), 0);
  assert.equal(parseHighScore(NaN), 0);
  assert.equal(parseHighScore('NaN'), 0);
});

test('parseHighScore rejects negatives and infinities', () => {
  assert.equal(parseHighScore('-5'), 0);
  assert.equal(parseHighScore(-5), 0);
  assert.equal(parseHighScore('-0.5'), 0);
  assert.equal(parseHighScore('Infinity'), 0);
  assert.equal(parseHighScore(Infinity), 0);
  assert.equal(parseHighScore('-Infinity'), 0);
  assert.equal(parseHighScore('1e999'), 0); // parses to Infinity
});

test('parseHighScore rejects everything but plain decimal digits', () => {
  // M6 review fix: strict /^\d+$/ after trim — hex, exponent, signed,
  // fractional and other Number()-friendly forms are corrupt and → 0.
  assert.equal(parseHighScore('0x1f'), 0);
  assert.equal(parseHighScore('1e2'), 0);
  assert.equal(parseHighScore('0X1F'), 0);
  assert.equal(parseHighScore('.5'), 0);
  assert.equal(parseHighScore('5.'), 0);
  assert.equal(parseHighScore('+7'), 0);
  assert.equal(parseHighScore(' 7 '), 7); // trim is allowed
  assert.equal(parseHighScore('007'), 7); // leading zeros are still digits
  assert.equal(parseHighScore('0'), 0);
});

test('parseHighScore clamps huge values', () => {
  assert.equal(parseHighScore(250), 250);
  assert.equal(parseHighScore(' 250 '), 250);
  assert.equal(parseHighScore('9007199254740993'), MAX_HIGH_SCORE);
  assert.equal(parseHighScore('1'.padEnd(400, '0')), MAX_HIGH_SCORE);
});

test('loadHighScore reads a valid stored value', () => {
  const storage = mockStorage({ [HIGH_SCORE_KEY]: '250' });
  assert.equal(loadHighScore(storage), 250);
});

test('loadHighScore degrades to 0 for missing/corrupt/no storage', () => {
  assert.equal(loadHighScore(mockStorage()), 0); // missing key
  assert.equal(loadHighScore(mockStorage({ [HIGH_SCORE_KEY]: 'oops' })), 0);
  assert.equal(loadHighScore(null), 0);
  assert.equal(loadHighScore({}), 0); // no getItem
  const thrower = { getItem() { throw new Error('private mode'); } };
  assert.equal(loadHighScore(thrower), 0);
});

test('commitRun stores and flags a new high score', () => {
  const storage = mockStorage();
  const result = commitRun(120, storage);
  assert.deepEqual(result, { score: 120, highScore: 120, isNewHighScore: true });
  assert.equal(storage.getItem(HIGH_SCORE_KEY), '120');
});

test('commitRun keeps an existing higher score', () => {
  const storage = mockStorage({ [HIGH_SCORE_KEY]: '500' });
  const result = commitRun(120, storage);
  assert.deepEqual(result, { score: 120, highScore: 500, isNewHighScore: false });
  assert.equal(storage.getItem(HIGH_SCORE_KEY), '500'); // untouched
});

test('commitRun ties are not a new high score', () => {
  const storage = mockStorage({ [HIGH_SCORE_KEY]: '120' });
  const result = commitRun(120, storage);
  assert.equal(result.isNewHighScore, false);
  assert.equal(result.highScore, 120);
});

test('commitRun sanitises a bad incoming score', () => {
  const storage = mockStorage();
  assert.deepEqual(commitRun(NaN, storage),
    { score: 0, highScore: 0, isNewHighScore: false });
  assert.deepEqual(commitRun(-30, storage),
    { score: 0, highScore: 0, isNewHighScore: false });
  assert.equal(storage.getItem(HIGH_SCORE_KEY), null); // nothing written
  assert.deepEqual(commitRun(99.9, storage),
    { score: 99, highScore: 99, isNewHighScore: true });
});

test('commitRun survives corrupt stored values and throwing storage', () => {
  const corrupt = mockStorage({ [HIGH_SCORE_KEY]: 'not-a-number' });
  const result = commitRun(50, corrupt);
  assert.deepEqual(result, { score: 50, highScore: 50, isNewHighScore: true });

  const thrower = {
    getItem() { throw new Error('nope'); },
    setItem() { throw new Error('nope'); },
  };
  // Storage throws on both ends: the run's score is still reported as the
  // (unpersisted) new high, and nothing crashes.
  assert.deepEqual(commitRun(50, thrower),
    { score: 50, highScore: 50, isNewHighScore: true });
});
