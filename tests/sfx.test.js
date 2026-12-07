// M5 juice tests: the Sfx wrapper's contract that matters outside a browser —
// it must never throw when jsfxr/WebAudio are absent (Node, headless failures)
// and the mute flag must gate play().
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  SFX, initSfx, playSfx, isMuted, setMuted, toggleMuted,
  setVolume, getVolume, resetSfxForTests, freqForSemitones,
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

test('M7 hue chain: freqForSemitones steps the pitch one semitone at a time', () => {
  // jsfxr pitch ∝ 1/(f*f + 0.001): the shifted parameter must multiply the
  // frequency by 2^(semis/12), i.e. divide the period by the same ratio.
  const period = (f) => 100 / (f * f + 0.001);
  const f0 = 0.45;
  assert.equal(freqForSemitones(f0, 0), f0, 'zero semitones: unchanged');
  for (let semis = 1; semis <= 12; semis++) {
    const f1 = freqForSemitones(f0, semis);
    const ratio = period(f0) / period(f1);
    assert.ok(Math.abs(ratio - Math.pow(2, semis / 12)) < 1e-9,
      `+${semis} semitones doubles the frequency every 12`);
  }
  // +12 semitones is exactly one octave (frequency doubled).
  const octave = freqForSemitones(f0, 12);
  assert.ok(Math.abs(octave * octave + 0.001
    - 2 * (f0 * f0 + 0.001)) < 1e-9);
  // Hostile inputs degrade, never NaN or throw.
  assert.equal(freqForSemitones(NaN, 3), freqForSemitones(0, 3));
  assert.equal(freqForSemitones(0.5, -4), 0.5, 'negative semitones: no shift');
  assert.equal(freqForSemitones(0.5, NaN), 0.5);
  assert.ok(freqForSemitones(1, 12) <= 2, 'clamped sane');
  // Playing a pitched sound is safe with no jsfxr present (falls back).
  assert.doesNotThrow(() => playSfx('explosion', 7));
  assert.doesNotThrow(() => playSfx('explosion', 99));
  assert.doesNotThrow(() => playSfx('explosion', NaN));
});
