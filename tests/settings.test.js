// M10 settings math: clamping, the save → volume read, the stepper and the
// slider-fraction mapping. All pure (src/logic/settings.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_VOLUME, DEFAULT_MUSIC_VOLUME, VOLUME_STEP, clampVolume,
  clampMusicVolume, volumeFor, musicVolumeFor, volumePercent,
  adjustVolume, volumeFromFraction, setVolumeInSave, setMusicVolumeInSave,
  setScreenShake,
} from '../src/logic/settings.js';

test('clampVolume: finite values clamp to 0..1, hostile values use the default', () => {
  assert.equal(clampVolume(0), 0);
  assert.equal(clampVolume(1), 1);
  assert.equal(clampVolume(0.42), 0.42);
  assert.equal(clampVolume(-3), 0);
  assert.equal(clampVolume(7), 1);
  assert.equal(clampVolume(NaN), DEFAULT_VOLUME);
  assert.equal(clampVolume(Infinity), DEFAULT_VOLUME);
  assert.equal(clampVolume('0.5'), DEFAULT_VOLUME);
  assert.equal(clampVolume(undefined), DEFAULT_VOLUME);
});

test('volumeFor: reads the save settings, degrading hostile saves to the default', () => {
  assert.equal(volumeFor({ settings: { volume: 0.3 } }), 0.3);
  assert.equal(volumeFor({ settings: { volume: 2 } }), 1);
  assert.equal(volumeFor({ settings: {} }), DEFAULT_VOLUME);
  assert.equal(volumeFor({ settings: 'nope' }), DEFAULT_VOLUME);
  assert.equal(volumeFor(null), DEFAULT_VOLUME);
  assert.equal(volumeFor(undefined), DEFAULT_VOLUME);
});

test('volumePercent: whole percentages for display', () => {
  assert.equal(volumePercent(0), 0);
  assert.equal(volumePercent(1), 100);
  assert.equal(volumePercent(0.8), 80);
  assert.equal(volumePercent(0.333), 33);
  assert.equal(volumePercent(-1), 0);
  assert.equal(volumePercent(NaN), Math.round(DEFAULT_VOLUME * 100));
});

test('adjustVolume: steps by VOLUME_STEP, clamps at both ends, no float dust', () => {
  assert.equal(adjustVolume(0.5, VOLUME_STEP), 0.6);
  assert.equal(adjustVolume(0.5, -VOLUME_STEP), 0.4);
  // 0.5 + 0.1 + 0.1 must be exactly 0.7 (the settings screen persists this).
  let v = adjustVolume(0.5, VOLUME_STEP);
  v = adjustVolume(v, VOLUME_STEP);
  assert.equal(v, 0.7);
  // Ends clamp.
  assert.equal(adjustVolume(1, VOLUME_STEP), 1);
  assert.equal(adjustVolume(0, -VOLUME_STEP), 0);
  // A hostile delta steps nowhere.
  assert.equal(adjustVolume(0.4, NaN), 0.4);
  // Steps from 0 reach 0.1, not 0.09999...
  assert.equal(adjustVolume(0, VOLUME_STEP), 0.1);
});

test('volumeFromFraction: taps map to notched volumes (center → 0.5)', () => {
  assert.equal(volumeFromFraction(0.5), 0.5);
  assert.equal(volumeFromFraction(0), 0);
  assert.equal(volumeFromFraction(1), 1);
  // Quantised to 10% notches.
  assert.equal(volumeFromFraction(0.53), 0.5);
  assert.equal(volumeFromFraction(0.56), 0.6);
  // Out-of-range fractions clamp instead of exploding.
  assert.equal(volumeFromFraction(-2), 0);
  assert.equal(volumeFromFraction(4), 1);
  assert.equal(volumeFromFraction('x'), 0);
});

test('setVolumeInSave / setScreenShake: immutable updaters, values clamped', () => {
  const save = { shards: 5, settings: { volume: 0.8, screenShake: true } };
  const next = setVolumeInSave(save, 0.3);
  assert.equal(next.settings.volume, 0.3);
  assert.equal(next.settings.screenShake, true);
  assert.equal(save.settings.volume, 0.8, 'original untouched');
  // Clamping applies through the updater too.
  assert.equal(setVolumeInSave(save, 5).settings.volume, 1);
  assert.equal(setScreenShake(save, false).settings.screenShake, false);
  assert.equal(save.settings.screenShake, true, 'original untouched');
  // Truthiness, not just booleans.
  assert.equal(setScreenShake(save, 0).settings.screenShake, false);
});
// --- v3-M9 music volume ---------------------------------------------------------

test('clampMusicVolume: same 0..1 rules, hostile values fall back to the MUSIC default', () => {
  assert.equal(clampMusicVolume(0), 0);
  assert.equal(clampMusicVolume(0.6), 0.6);
  assert.equal(clampMusicVolume(-1), 0);
  assert.equal(clampMusicVolume(3), 1);
  assert.equal(clampMusicVolume(NaN), DEFAULT_MUSIC_VOLUME);
  assert.equal(clampMusicVolume('x'), DEFAULT_MUSIC_VOLUME);
  assert.equal(DEFAULT_MUSIC_VOLUME, 0.6);
});

test('musicVolumeFor: reads settings.musicVolume, old saves (no field) get the default', () => {
  assert.equal(musicVolumeFor({ settings: { musicVolume: 0.3 } }), 0.3);
  assert.equal(musicVolumeFor({ settings: { musicVolume: 2 } }), 1);
  // A save written before M9 has no musicVolume: the default stands.
  assert.equal(musicVolumeFor({ settings: { volume: 0.4 } }),
    DEFAULT_MUSIC_VOLUME);
  assert.equal(musicVolumeFor({ settings: {} }), DEFAULT_MUSIC_VOLUME);
  assert.equal(musicVolumeFor(null), DEFAULT_MUSIC_VOLUME);
});

test('setMusicVolumeInSave: immutable updater, clamped like every volume', () => {
  const save = { settings: { volume: 0.8, musicVolume: 0.6, screenShake: true } };
  const next = setMusicVolumeInSave(save, 0.2);
  assert.equal(next.settings.musicVolume, 0.2);
  assert.equal(next.settings.volume, 0.8);
  assert.equal(save.settings.musicVolume, 0.6, 'original untouched');
  assert.equal(setMusicVolumeInSave(save, 9).settings.musicVolume, 1);
  assert.equal(setMusicVolumeInSave(save, -9).settings.musicVolume, 0);
  // No float dust when stepping like the settings screen does.
  let v = 0.6;
  v = adjustVolume(v, -VOLUME_STEP);
  assert.equal(v, 0.5);
});
