// Example test. Keep game logic (waves, dive paths, scoring) in plain modules
// under src/ that don't touch Phaser, and test them like this.
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('test runner works', () => {
  assert.equal(1 + 1, 2);
});
