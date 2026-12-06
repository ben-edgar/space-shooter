// M5 juice tests: the Sfx wrapper's contract that matters outside a browser —
// it must never throw when jsfxr/WebAudio are absent (Node, headless failures)
// and the mute flag must gate play().
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  SFX, initSfx, playSfx, isMuted, setMuted, toggleMuted,
  setVolume, getVolume, resetSfxForTests,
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

test('M10 master volume: set clamps to 0..1, hostile values fall back to 1', () => {
  assert.equal(getVolume(), 1, 'default is full volume');
  assert.equal(setVolume(0.5), 0.5);
  assert.equal(getVolume(), 0.5);
  assert.equal(setVolume(2), 1, 'above range clamps to 1');
  assert.equal(setVolume(-1), 0, 'below range clamps to 0');
  assert.equal(setVolume(NaN), 1, 'hostile falls back to full volume');
  assert.equal(setVolume('0.5'), 1);
  // Playing at any volume stays safe without jsfxr (the clamp is pure).
  setVolume(0);
  assert.doesNotThrow(() => playSfx('shoot'));
  setVolume(1);
});
