import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  chooseTargetX,
  moveDirection,
  shouldFire,
  autopilotDecide,
} from '../src/logic/autopilot.js';

test('chooseTargetX picks the nearest target', () => {
  assert.equal(chooseTargetX([100, 300, 250], 240), 250);
  assert.equal(chooseTargetX([100, 300], 10), 100);
  assert.equal(chooseTargetX([100, 300], 299), 300);
});

test('chooseTargetX returns null with no targets', () => {
  assert.equal(chooseTargetX([], 240), null);
});

test('moveDirection moves toward the target and stops in the deadzone', () => {
  assert.equal(moveDirection(100, 200), 1);
  assert.equal(moveDirection(200, 100), -1);
  assert.equal(moveDirection(100, 103, 4), 0); // inside deadzone
  assert.equal(moveDirection(100, 104, 4), 0); // on the edge
  assert.equal(moveDirection(100, 105, 4), 1);
  assert.equal(moveDirection(100, null), 0); // no target: hold still
});

test('shouldFire only within tolerance of the target', () => {
  assert.equal(shouldFire(200, 190, 16), true);
  assert.equal(shouldFire(200, 216, 16), true);
  assert.equal(shouldFire(200, 217, 16), false);
  assert.equal(shouldFire(null, 0, 16), false);
});

test('autopilotDecide combines target, movement and firing', () => {
  const d = autopilotDecide(200, [120, 260]);
  assert.equal(d.targetX, 260);
  assert.equal(d.moveDir, 1);
  assert.equal(d.fire, false); // 60px away, outside tolerance

  const aligned = autopilotDecide(258, [260, 100]);
  assert.equal(aligned.targetX, 260);
  assert.equal(aligned.moveDir, 0);
  assert.equal(aligned.fire, true);

  const empty = autopilotDecide(240, []);
  assert.deepEqual(empty, { targetX: null, moveDir: 0, fire: false });
});

test('autopilotDecide respects custom tolerances', () => {
  const d = autopilotDecide(200, [210], { fireTolerance: 20 });
  assert.equal(d.fire, true);
  const tight = autopilotDecide(200, [210], { fireTolerance: 5 });
  assert.equal(tight.fire, false);
  assert.equal(tight.moveDir, 1);
});