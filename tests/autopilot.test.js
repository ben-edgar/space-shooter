import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  chooseTargetX,
  chooseTarget,
  moveDirection,
  shouldFire,
  flipDecision,
  autopilotDecide,
  dodgeDirection,
} from '../src/logic/autopilot.js';

const MAGENTA = 0xff2bd6;
const CYAN = 0x22e6ff;

test('chooseTargetX picks the nearest target', () => {
  assert.equal(chooseTargetX([100, 300, 250], 240), 250);
  assert.equal(chooseTargetX([100, 300], 10), 100);
  assert.equal(chooseTargetX([100, 300], 299), 300);
});

test('chooseTargetX returns null with no targets', () => {
  assert.equal(chooseTargetX([], 240), null);
});

test('chooseTarget returns the nearest {x, hue} entry', () => {
  const t = chooseTarget([{ x: 100, hue: MAGENTA }, { x: 250, hue: CYAN }], 240);
  // v3 M5: normalizeTargets adds the guardian-link `shielded` flag.
  assert.deepEqual(t, { x: 250, hue: CYAN, shielded: false });
  assert.equal(chooseTarget([], 0), null);
  // Plain numbers still work (hue-blind targets).
  assert.deepEqual(chooseTarget([300], 290), { x: 300, hue: null, shielded: false });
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

test('shouldFire respects hue matching when hues are known', () => {
  // Matching hue within tolerance: fire.
  assert.equal(shouldFire(200, 205, 16, MAGENTA, MAGENTA), true);
  // Mismatched hue: hold fire even when aligned (no pass-through volleys).
  assert.equal(shouldFire(200, 205, 16, MAGENTA, CYAN), false);
  // Hue-blind callers keep the old behaviour.
  assert.equal(shouldFire(200, 205, 16, null, null), true);
});

test('flipDecision flips only on a mismatch after the cooldown', () => {
  // Mismatch, no previous flip: flip.
  assert.equal(flipDecision(MAGENTA, CYAN, 1000, null), true);
  // Matching hue: never flip.
  assert.equal(flipDecision(MAGENTA, MAGENTA, 1000, null), false);
  // Cooldown: too soon after the last flip, hold.
  assert.equal(flipDecision(MAGENTA, CYAN, 1000, 700, 600), false);
  assert.equal(flipDecision(MAGENTA, CYAN, 1300, 700, 600), true);
  // Hue-blind inputs never flip.
  assert.equal(flipDecision(null, CYAN, 1000, null), false);
  assert.equal(flipDecision(MAGENTA, null, 1000, null), false);
});

test('autopilotDecide combines target, movement and firing', () => {
  const d = autopilotDecide(200, [120, 260]);
  assert.equal(d.targetX, 260);
  assert.equal(d.targetHue, null);
  assert.equal(d.moveDir, 1);
  assert.equal(d.fire, false); // 60px away, outside tolerance

  const aligned = autopilotDecide(258, [260, 100]);
  assert.equal(aligned.targetX, 260);
  assert.equal(aligned.moveDir, 0);
  assert.equal(aligned.fire, true);
  assert.equal(aligned.flip, false);

  const empty = autopilotDecide(240, []);
  assert.deepEqual(empty, {
    targetX: null, targetHue: null, moveDir: 0, fire: false, dodge: 0,
    flip: false, commitHue: null,
  });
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

test('autopilotDecide flips hue toward a mismatched target', () => {
  const d = autopilotDecide(200, [{ x: 210, hue: CYAN }], {
    currentHue: MAGENTA,
    now: 5000,
    lastFlipAt: null,
  });
  assert.equal(d.flip, true);
  assert.equal(d.targetHue, CYAN);
  // After the flip the hue matches, so firing is allowed once aligned.
  assert.equal(d.fire, true);
});

test('autopilotDecide does not flip when the hue already matches', () => {
  const d = autopilotDecide(200, [{ x: 210, hue: MAGENTA }], {
    currentHue: MAGENTA,
    now: 5000,
  });
  assert.equal(d.flip, false);
  assert.equal(d.fire, true);
});

test('autopilotDecide respects the flip cooldown (no flicker)', () => {
  const opts = {
    currentHue: MAGENTA,
    now: 5000,
    lastFlipAt: 4800,
    flipCooldownMs: 600,
  };
  const d = autopilotDecide(200, [{ x: 210, hue: CYAN }], opts);
  assert.equal(d.flip, false); // flipped 200ms ago
  // Mismatched and cooling down: no fire either (bullets would pass through).
  assert.equal(d.fire, false);
});

test('autopilotDecide stays hue-blind without currentHue', () => {
  const d = autopilotDecide(200, [{ x: 210, hue: CYAN }], { now: 1000 });
  assert.equal(d.flip, false);
  assert.equal(d.fire, true); // hue-blind: old behaviour
});

test('autopilotDecide commits to one hue when opposite hues flank the ship', () => {
  // Two opposite-hue targets flank the ship. Picking purely by nearest would
  // strobe: every cooldown expiry re-flips toward whichever side is nearer.
  const targets = [{ x: 160, hue: CYAN }, { x: 320, hue: MAGENTA }];
  // Frame 1: nearest is cyan, nothing matching is shootable → flip and
  // commit to cyan.
  const a = autopilotDecide(240, targets, {
    currentHue: MAGENTA, now: 1000, committedHue: null,
  });
  assert.equal(a.flip, true);
  assert.equal(a.commitHue, CYAN);
  // Frame 2 (ship drifts right, nearer the magenta one): the commitment
  // holds — still engaging cyan, no flip strobe.
  const b = autopilotDecide(260, targets, {
    currentHue: CYAN, now: 1200, lastFlipAt: 1000, committedHue: CYAN,
  });
  assert.equal(b.flip, false);
  assert.equal(b.targetHue, CYAN); // committed target, not the nearer one
  assert.equal(b.commitHue, CYAN);
  // Even well past the cooldown, with both targets alive the commitment
  // persists (this is exactly where nearest-only logic strobed).
  const c = autopilotDecide(280, targets, {
    currentHue: CYAN, now: 5000, lastFlipAt: 1000, committedHue: CYAN,
  });
  assert.equal(c.flip, false);
  // Once every committed-hue target is gone, the commitment releases and
  // the autopilot flips onto the remaining hue.
  const d = autopilotDecide(300, [{ x: 320, hue: MAGENTA }], {
    currentHue: CYAN, now: 6000, lastFlipAt: 1000, committedHue: CYAN,
  });
  assert.equal(d.targetHue, MAGENTA);
  assert.equal(d.flip, true);
  assert.equal(d.commitHue, MAGENTA);
});

test('autopilotDecide fires at a matching target even when a nearer opposite-hue one exists', () => {
  // Ship magenta. The nearest target is cyan (mismatch) but the flip is on
  // cooldown, and a magenta target sits in the firing window: the ship must
  // shoot the matching one, not sit in a dead zone.
  const targets = [{ x: 250, hue: CYAN }, { x: 255, hue: MAGENTA }];
  const d = autopilotDecide(240, targets, {
    currentHue: MAGENTA,
    now: 1000,
    lastFlipAt: 800, // flip cooldown active
    flipCooldownMs: 600,
  });
  assert.equal(d.targetHue, CYAN); // nearest is still the engagement target
  assert.equal(d.flip, false); // ...but no strobe-flip: a match is shootable
  assert.equal(d.fire, true); // and it fires at the matching target
  // Commitment points at the hue it will keep shooting (magenta here).
  assert.equal(d.commitHue, MAGENTA);
});

test('autopilotDecide honours the commitment over a nearer opposite-hue target', () => {
  // Committed to cyan; the cyan target is far and a magenta one is near.
  const d = autopilotDecide(240, [{ x: 340, hue: CYAN }, { x: 200, hue: MAGENTA }], {
    currentHue: MAGENTA, now: 2000, committedHue: CYAN,
  });
  assert.equal(d.targetHue, CYAN); // commitment wins over proximity
  assert.equal(d.moveDir, 1); // ...and the ship heads for it
});
