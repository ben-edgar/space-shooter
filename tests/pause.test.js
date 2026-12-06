import { test } from 'node:test';
import assert from 'node:assert/strict';

import { shiftTimestamps } from '../src/logic/pause.js';

test('shiftTimestamps shifts every numeric field by delta', () => {
  const state = { diveLastAt: 1000, respawnAt: 2000, invulnUntil: 3000 };
  const targets = [{ obj: state, keys: ['diveLastAt', 'respawnAt', 'invulnUntil'] }];
  shiftTimestamps(targets, 500);
  assert.deepEqual(state, { diveLastAt: 1500, respawnAt: 2500, invulnUntil: 3500 });
});

test('null/undefined/missing fields are left untouched', () => {
  const state = { waveCardStart: null, respawnSince: undefined, nextFireAt: 800 };
  const targets = [{
    obj: state,
    keys: ['waveCardStart', 'respawnSince', 'nextFireAt', 'doesNotExist'],
  }];
  shiftTimestamps(targets, 250);
  assert.deepEqual(state, {
    waveCardStart: null, respawnSince: undefined, nextFireAt: 1050,
  });
});

test('zero and non-finite deltas are no-ops', () => {
  const state = { t: 100 };
  const targets = [{ obj: state, keys: ['t'] }];
  shiftTimestamps(targets, 0);
  shiftTimestamps(targets, NaN);
  shiftTimestamps(targets, undefined);
  shiftTimestamps(targets, Infinity);
  assert.equal(state.t, 100);
});

test('works across many objects at once (the scene bookkeeping shape)', () => {
  const scene = { stoppingAt: 5000, respawnSince: null };
  const player = { nextFireAt: 100, lastFlipAt: null };
  const bullet = { lastSparkAt: -Infinity };
  const dive = { startedAt: 4200 };
  const targets = [
    { obj: scene, keys: ['stoppingAt', 'respawnSince'] },
    { obj: player, keys: ['nextFireAt', 'lastFlipAt'] },
    { obj: bullet, keys: ['lastSparkAt'] },
    { obj: dive, keys: ['startedAt'] },
  ];
  shiftTimestamps(targets, 1000);
  assert.equal(scene.stoppingAt, 6000);
  assert.equal(scene.respawnSince, null);
  assert.equal(player.nextFireAt, 1100);
  assert.equal(player.lastFlipAt, null);
  assert.equal(bullet.lastSparkAt, -Infinity); // -Inf + delta stays -Inf
  assert.equal(dive.startedAt, 5200);
});

test('returns the same targets array for chaining', () => {
  const targets = [{ obj: { t: 0 }, keys: ['t'] }];
  assert.equal(shiftTimestamps(targets, 10), targets);
});
