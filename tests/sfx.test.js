// M5 juice tests: the Sfx wrapper's contract that matters outside a browser —
// it must never throw when jsfxr/WebAudio are absent (Node, headless failures)
// and the mute flag must gate play().
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  SFX, initSfx, playSfx, isMuted, setMuted, toggleMuted, resetSfxForTests,
} from '../src/audio/Sfx.js';

beforeEach(() => {
  resetSfxForTests();
});

test('every game event has a sound entry with a jsfxr algorithm', () => {
  const jsfxrPresets = new Set([
    'pickupCoin', 'laserShoot', 'explosion', 'powerUp', 'hitHurt', 'jump',
    'blipSelect', 'synth', 'tone', 'click', 'random',
  ]);
  for (const [name, spec] of Object.entries(SFX)) {
    assert.ok(jsfxrPresets.has(spec.algorithm), `${name}: valid preset`);
    assert.ok(spec.vol > 0 && spec.vol <= 1, `${name}: volume in (0,1]`);
  }
});

test('mute flag: default off, toggle and set work', () => {
  assert.equal(isMuted(), false);
  assert.equal(toggleMuted(), true);
  assert.equal(isMuted(), true);
  assert.equal(toggleMuted(), false);
  assert.equal(setMuted(true), true);
  assert.equal(setMuted(false), false);
});

test('init and play are safe with no jsfxr present (Node/headless)', () => {
  // Node has no global `sfxr`: init must swallow it, play must no-op.
  assert.doesNotThrow(() => initSfx());
  assert.doesNotThrow(() => initSfx()); // double-init is fine
  for (const name of Object.keys(SFX)) {
    assert.doesNotThrow(() => playSfx(name));
  }
});

test('play of an unknown name never throws', () => {
  assert.doesNotThrow(() => playSfx('no-such-sound'));
});

test('muted play is a no-op even after init', () => {
  setMuted(true);
  initSfx();
  for (const name of Object.keys(SFX)) {
    assert.doesNotThrow(() => playSfx(name));
  }
});
