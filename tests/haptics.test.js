// v4-M9 haptics: the pure pattern table (src/logic/haptics.js) and the
// gating rule, plus the save-side sanitisation of settings.vibration
// (hostile values must degrade deterministically). Node, no Phaser.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HAPTIC_PATTERNS, HAPTIC_EVENTS, patternFor, shouldVibrate, shouldShowVibrationRow,
} from '../src/logic/haptics.js';
import { setVibrationInSave } from '../src/logic/settings.js';
import {
  loadSave, defaultSave, SAVE_KEY, SAVE_VERSION, saveGame,
} from '../src/logic/save.js';

// --- the pattern table (DESIGN v4-M9 contract) ------------------------------

test('the pattern table matches the DESIGN v4-M9 contract exactly', () => {
  assert.deepEqual(HAPTIC_PATTERNS.abilityUsed, [30]);
  assert.deepEqual(HAPTIC_PATTERNS.abilityReady, [12]);
  assert.deepEqual(HAPTIC_PATTERNS.lifeLost, [0, 70, 50, 70]);
  assert.deepEqual(HAPTIC_PATTERNS.bossKill, [0, 100, 50, 100, 50, 140]);
  assert.deepEqual([...HAPTIC_EVENTS],
    ['abilityUsed', 'abilityReady', 'lifeLost', 'bossKill']);
});

test('the table is frozen and patternFor hands back a mutable copy', () => {
  assert.ok(Object.isFrozen(HAPTIC_PATTERNS));
  const pattern = patternFor('bossKill');
  pattern.push(999); // mutating the copy must never touch the table
  assert.deepEqual(HAPTIC_PATTERNS.bossKill, [0, 100, 50, 100, 50, 140]);
  assert.notEqual(patternFor('lifeLost'), patternFor('lifeLost'));
});

test('patternFor returns null for unknown/hostile event names', () => {
  for (const bad of ['nope', '', 'ABILITYUSED', null, undefined, 42,
    {}, ['lifeLost']]) {
    assert.equal(patternFor(bad), null, `expected null for ${String(bad)}`);
  }
});

// --- the gate (pure) ---------------------------------------------------------

test('shouldVibrate: on + not demo + visible → true', () => {
  assert.equal(shouldVibrate(
    { enabled: true, demo: false, hidden: false }), true);
});

test('shouldVibrate: the setting off never vibrates', () => {
  for (const enabled of [false, undefined, null, 'true', 1, 0, {}]) {
    assert.equal(shouldVibrate({ enabled, demo: false, hidden: false }),
      false, `enabled=${String(enabled)}`);
  }
});

test('shouldVibrate: demo/attract mode never vibrates', () => {
  assert.equal(shouldVibrate(
    { enabled: true, demo: true, hidden: false }), false);
});

test('shouldVibrate: a hidden page never vibrates', () => {
  assert.equal(shouldVibrate(
    { enabled: true, demo: false, hidden: true }), false);
});

test('shouldVibrate: hostile/missing input means NO (safe default)', () => {
  for (const bad of [undefined, null, 42, 'yes', []]) {
    assert.equal(shouldVibrate(bad), false);
  }
});

// --- the immutable updater ----------------------------------------------------

test('setVibrationInSave flips a boolean and never mutates the old save', () => {
  const save = defaultSave();
  save.settings.vibration = true;
  const off = setVibrationInSave(save, false);
  assert.equal(off.settings.vibration, false);
  assert.equal(save.settings.vibration, true); // original untouched
  assert.equal(setVibrationInSave(off, 'yes').settings.vibration, true);
});

// --- save sanitisation of settings.vibration -----------------------------------

function storageWith(value) {
  const map = new Map([[SAVE_KEY, typeof value === 'string'
    ? value : JSON.stringify(value)]]);
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };
}

test('a fresh save is born with vibration ON (the touch default)', () => {
  assert.equal(defaultSave().settings.vibration, true);
  assert.equal(loadSave({ getItem: () => null }).settings.vibration, true);
});

test('a real boolean survives the round trip untouched', () => {
  const on = loadSave(storageWith({
    version: SAVE_VERSION, settings: { vibration: true } }));
  assert.equal(on.settings.vibration, true);
  const off = loadSave(storageWith({
    version: SAVE_VERSION, settings: { vibration: false } }));
  assert.equal(off.settings.vibration, false); // the player said OFF
});

test('hostile settings.vibration values degrade to the default, not a crash', () => {
  for (const hostile of ['true', 'off', 0, 1, null, [], {},
    { vibrate: true }]) {
    const save = loadSave(storageWith({
      version: SAVE_VERSION, settings: { vibration: hostile } }));
    assert.equal(save.settings.vibration, true,
      `hostile ${JSON.stringify(hostile)} must default to ON`);
  }
});

test('a save written before M9 (no vibration field) sanitises to ON', () => {
  const legacy = loadSave(storageWith({
    version: SAVE_VERSION,
    settings: { volume: 0.5, musicVolume: 0.5, shakeStrength: 80,
      colorblind: false, reducedFlash: false } }));
  assert.equal(legacy.settings.vibration, true);
});

test('vibration OFF written by saveGame survives the next load', () => {
  const store = storageWith({ version: SAVE_VERSION });
  const save = loadSave(store);
  saveGame(store, setVibrationInSave(save, false));
  assert.equal(loadSave(store).settings.vibration, false);
});
// --- v5-M2h: the Settings VIBRATION row only on touch devices with the API ----------

test('shouldShowVibrationRow: touch + vibrate → true; anything else false', () => {
  assert.equal(shouldShowVibrationRow({ vibrate: true, touch: true }), true);
  assert.equal(shouldShowVibrationRow({ vibrate: true, touch: false }), false);
  assert.equal(shouldShowVibrationRow({ vibrate: false, touch: true }), false);
  assert.equal(shouldShowVibrationRow({ vibrate: true }), false);
  assert.equal(shouldShowVibrationRow({}), false);
  assert.equal(shouldShowVibrationRow(undefined), false);
  assert.equal(shouldShowVibrationRow(null), false);
});
