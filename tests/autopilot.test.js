import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  chooseTargetX,
  moveDirection,
  shouldFire,
  autopilotDecide,
  dodgeDirection,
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
  assert.deepEqual(empty, { targetX: null, moveDir: 0, fire: false, dodge: 0 });
});

test('autopilotDecide respects custom tolerances', () => {
  const d = autopilotDecide(200, [210], { fireTolerance: 20 });
  assert.equal(d.fire, true);
  const tight = autopilotDecide(200, [210], { fireTolerance: 5 });
  assert.equal(tight.fire, false);
  assert.equal(tight.moveDir, 1);
});

test('dodgeDirection moves away from a close threat above', () => {
  // Threat slightly right and close above: move left.
  assert.equal(dodgeDirection(200, 600, [{ x: 210, y: 500 }]), -1);
  // Threat on the left: move right.
  assert.equal(dodgeDirection(200, 600, [{ x: 180, y: 400 }]), 1);
});

test('dodgeDirection ignores far, wide, below and absent threats', () => {
  const ship = [200, 600];
  assert.equal(dodgeDirection(...ship, [{ x: 205, y: 100 }]), 0); // too high above
  assert.equal(dodgeDirection(...ship, [{ x: 300, y: 550 }]), 0); // outside the band
  assert.equal(dodgeDirection(...ship, [{ x: 205, y: 650 }]), 0); // below the ship
  assert.equal(dodgeDirection(...ship, [{ x: 205, y: 600 }]), 0); // level with it
  assert.equal(dodgeDirection(...ship, []), 0); // no threats
});

test('dodgeDirection respects the custom band', () => {
  const wide = { bandHalfWidth: 120 };
  assert.equal(dodgeDirection(200, 600, [{ x: 300, y: 550 }], wide), -1);
  const narrow = { bandHalfWidth: 10 };
  assert.equal(dodgeDirection(200, 600, [{ x: 300, y: 550 }], narrow), 0);
});

test('dodgeDirection clamps the dodge against the world bounds', () => {
  // Near the left wall a threat to the right wants a leftward dodge: it must
  // flip away from the wall instead of dodging into it.
  const wall = { worldWidth: 480, bandHalfWidth: 120 };
  assert.equal(dodgeDirection(4, 600, [{ x: 60, y: 500 }], wall), 1);
  // Near the right wall, mirrored: flip to the open left side.
  assert.equal(dodgeDirection(476, 600, [{ x: 420, y: 500 }], wall), -1);
  // Both sides blocked: stand still rather than dodge into a wall.
  assert.equal(dodgeDirection(4, 600, [{ x: 60, y: 500 }],
    { worldWidth: 10, bandHalfWidth: 120 }), 0);
  // Away from the walls, the clamp never kicks in.
  assert.equal(dodgeDirection(200, 600, [{ x: 210, y: 500 }], wall), -1);
  // Without worldWidth the behavior is unclamped (backwards compatible).
  assert.equal(dodgeDirection(4, 600, [{ x: 60, y: 500 }],
    { bandHalfWidth: 120 }), -1);
  // edgeMargin is configurable: default 12 treats x=4 as blocked (4-12 < 0).
  assert.equal(dodgeDirection(4, 600, [{ x: 60, y: 500 }],
    { worldWidth: 480, bandHalfWidth: 120, edgeMargin: 2 }), -1);
});

test('autopilotDecide passes world bounds through to the dodge clamp', () => {
  const d = autopilotDecide(4, [300], {
    threats: [{ x: 60, y: 500 }],
    shipY: 600,
    worldWidth: 480,
    bandHalfWidth: 120,
  });
  assert.equal(d.dodge, 1); // flipped away from the left wall
  assert.equal(d.moveDir, 1);
});

test('autopilotDecide dodges instead of chasing the target', () => {
  const d = autopilotDecide(200, [300], {
    threats: [{ x: 205, y: 520 }],
    shipY: 600,
  });
  assert.equal(d.dodge, -1);
  assert.equal(d.moveDir, -1); // dodge wins over tracking right
});