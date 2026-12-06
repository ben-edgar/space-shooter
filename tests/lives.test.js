import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  STARTING_LIVES,
  createLivesState,
  loseLife,
  isGameOver,
} from '../src/logic/lives.js';

test('a new run starts with 3 lives', () => {
  assert.equal(STARTING_LIVES, 3);
  assert.deepEqual(createLivesState(), { lives: 3 });
  assert.deepEqual(createLivesState(5), { lives: 5 });
});

test('loseLife decrements and never goes below zero', () => {
  let state = createLivesState();
  state = loseLife(state);
  assert.deepEqual(state, { lives: 2 });
  state = loseLife(state);
  state = loseLife(state);
  assert.deepEqual(state, { lives: 0 });
  state = loseLife(state); // extra hits are harmless
  assert.deepEqual(state, { lives: 0 });
});

test('loseLife does not mutate the input state', () => {
  const before = createLivesState();
  loseLife(before);
  assert.deepEqual(before, { lives: 3 });
});

test('isGameOver only when lives are exhausted', () => {
  assert.equal(isGameOver(createLivesState()), false);
  assert.equal(isGameOver({ lives: 1 }), false);
  assert.equal(isGameOver({ lives: 0 }), true);
});

test('a full run: 3 hits end it', () => {
  let state = createLivesState();
  for (let i = 0; i < 3; i++) {
    assert.equal(isGameOver(state), false, `should survive hit ${i + 1}`);
    state = loseLife(state);
  }
  assert.equal(isGameOver(state), true);
});
