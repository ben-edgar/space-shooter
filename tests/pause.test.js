import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { shiftTimestamps, shouldAutoPause } from '../src/logic/pause.js';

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

test('v4 M8: a null target object is skipped, not crashed on', () => {
  // timeBookkeeping hands over scene.enemyCallout directly, and it is null
  // whenever no callout is live (the M7 review fix made every resume with
  // no live callout throw here). The helper must skip null/undefined objs.
  const live = { until: 5000 };
  const targets = [
    { obj: null, keys: ['until'] },
    { obj: undefined, keys: ['until'] },
    { obj: live, keys: ['until'] },
  ];
  shiftTimestamps(targets, 2000);
  assert.equal(live.until, 7000);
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

// v3 M4: the ship-ability cooldown and Bulwark's Aegis Wall window are
// loop-clock deadlines like every other one, so the scene's timeBookkeeping
// must list them (same source-pinning contract as the M3 test above).
test('v3 M4: timeBookkeeping shifts the ability cooldown and Aegis Wall', () => {
  const src = readFileSync(new URL('../src/scenes/game/pause.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export function timeBookkeeping'));
  for (const key of ['abilityReadyAt', 'aegisWallUntil']) {
    assert.match(fn, new RegExp(`'${key}'`), `timeBookkeeping should list ${key}`);
  }
  // And a pause window shifts them forward exactly like every other stamp:
  // a cooldown started before the pause still has its full time left.
  const scene = { abilityReadyAt: 10000, aegisWallUntil: 12000 };
  shiftTimestamps([{ obj: scene, keys: ['abilityReadyAt', 'aegisWallUntil'] }], 4000);
  assert.equal(scene.abilityReadyAt, 14000);
  assert.equal(scene.aegisWallUntil, 16000);
});

test('returns the same targets array for chaining', () => {
  const targets = [{ obj: { t: 0 }, keys: ['t'] }];
  assert.equal(shiftTimestamps(targets, 10), targets);
});

// v4-M8: the auto-pause gate. A live Game run pauses on hidden OR unfocused;
// every suppression case below must return false. The context default is the
// "nothing special" baseline: a live run that is visible and focused.
const live = { sceneKey: 'Game', running: true, focused: true };

test('v4 M8: a live run pauses when the page goes hidden', () => {
  assert.equal(shouldAutoPause({ ...live, pageHidden: true }), true);
});

test('v4 M8: a live run pauses when the window loses focus', () => {
  assert.equal(shouldAutoPause({ ...live, focused: false }), true);
});

test('v4 M8: a live run that is visible and focused never pauses', () => {
  assert.equal(shouldAutoPause(live), false);
  assert.equal(shouldAutoPause({ ...live, pageHidden: false, focused: true }), false);
});

test('v4 M8: suppressed in demo mode (?demo=1)', () => {
  assert.equal(shouldAutoPause({ ...live, demo: true, pageHidden: true }), false);
  assert.equal(shouldAutoPause({ ...live, demo: true, focused: false }), false);
});

test('v4 M8: suppressed in the Title attract backdrop run', () => {
  assert.equal(shouldAutoPause({ ...live, attract: true, pageHidden: true }), false);
  assert.equal(shouldAutoPause({ ...live, attract: true, focused: false }), false);
});

test('v4 M8: suppressed while the upgrade-draft card screen is open', () => {
  assert.equal(shouldAutoPause({ ...live, cardsOpen: true, pageHidden: true }), false);
  assert.equal(shouldAutoPause({ ...live, cardsOpen: true, focused: false }), false);
});

test('v4 M8: suppressed when the run is not live (paused, stopping, inactive)', () => {
  // Not running covers: already paused, game-over stopping, scene not up.
  assert.equal(shouldAutoPause({ ...live, running: false, pageHidden: true }), false);
  assert.equal(shouldAutoPause({ ...live, running: false, focused: false }), false);
});

test('v4 M8: suppressed outside the Game scene entirely', () => {
  assert.equal(shouldAutoPause({ ...live, sceneKey: 'Title', pageHidden: true }), false);
  assert.equal(shouldAutoPause({ ...live, sceneKey: '', focused: false }), false);
});

test('v4 M8: an empty/missing context is a safe no-pause', () => {
  assert.equal(shouldAutoPause(), false);
  assert.equal(shouldAutoPause({}), false);
  assert.equal(shouldAutoPause(null), false);
});

test('v4 M8: the tutorial is NOT a suppression — pausing during it is allowed', () => {
  // There is no tutorial flag in the context on purpose: the milestone
  // decision is that pausing during the tutorial's slow-mo is fine (the
  // timeScale restore rides finishTutorial after the resume).
  assert.equal(shouldAutoPause({ ...live, pageHidden: true }), true);
});

// v3 M3: the run-effect clocks (Shield Battery regen, Executor window,
// Frost Rounds chill deadline) are loop-clock timestamps like every other
// deadline, so the scene's timeBookkeeping must list them for shiftTimestamps.
// timeBookkeeping lives in a Phaser-importing module, so the contract is
// pinned by reading the source and by shifting a bag with the same keys.
test('v3 M3: timeBookkeeping shifts the new run-effect deadlines', () => {
  const src = readFileSync(new URL('../src/scenes/game/pause.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export function timeBookkeeping'));
  for (const key of ['shieldRegenAt', 'executorUntil', 'frostUntil']) {
    assert.match(fn, new RegExp(`'${key}'`), `timeBookkeeping should list ${key}`);
  }
  // And shiftTimestamps does the right thing with those exact keys, including
  // per-enemy frostUntil left null on un-chilled enemies.
  const scene = { shieldRegenAt: 1000, executorUntil: 2000 };
  const chilled = { frostUntil: 5000 };
  const fresh = { frostUntil: null };
  shiftTimestamps([
    { obj: scene, keys: ['shieldRegenAt', 'executorUntil'] },
    { obj: chilled, keys: ['frostUntil'] },
    { obj: fresh, keys: ['frostUntil'] },
  ], 3000);
  assert.equal(scene.shieldRegenAt, 4000);
  assert.equal(scene.executorUntil, 5000);
  assert.equal(chilled.frostUntil, 8000);
  assert.equal(fresh.frostUntil, null);
});
