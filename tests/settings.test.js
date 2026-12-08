// M10 settings math: clamping, the save → volume read, the stepper and the
// slider-fraction mapping. All pure (src/logic/settings.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_VOLUME, DEFAULT_MUSIC_VOLUME, VOLUME_STEP, clampVolume,
  clampMusicVolume, volumeFor, musicVolumeFor, volumePercent,
  adjustVolume, volumeFromFraction, setVolumeInSave, setMusicVolumeInSave,
  DEFAULT_SHAKE_STRENGTH, SHAKE_STEP, REDUCED_FLASH_SHAKE_CAP,
  clampShakeStrength, shakeStrengthFor, effectiveShakeStrength,
  shakeStrengthFromLegacyScreenShake, adjustShakeStrength, shakeFromFraction,
  setShakeStrengthInSave, setColorblindInSave, setReducedFlashInSave,
  setTutorialDoneInSave,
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

test('setVolumeInSave: immutable updater, values clamped', () => {
  const save = { shards: 5, settings: { volume: 0.8 } };
  const next = setVolumeInSave(save, 0.3);
  assert.equal(next.settings.volume, 0.3);
  assert.equal(save.settings.volume, 0.8, 'original untouched');
  // Clamping applies through the updater too.
  assert.equal(setVolumeInSave(save, 5).settings.volume, 1);
});

// --- v3-M11 accessibility: shake strength, toggles, tutorial flag ---------------

test('clampShakeStrength: whole percents 0..100, hostile → default 80', () => {
  assert.equal(DEFAULT_SHAKE_STRENGTH, 80);
  assert.equal(clampShakeStrength(0), 0);
  assert.equal(clampShakeStrength(100), 100);
  assert.equal(clampShakeStrength(62.6), 63);
  assert.equal(clampShakeStrength(-4), 0);
  assert.equal(clampShakeStrength(900), 100);
  assert.equal(clampShakeStrength(NaN), DEFAULT_SHAKE_STRENGTH);
  assert.equal(clampShakeStrength('80'), DEFAULT_SHAKE_STRENGTH);
});

test('shakeStrengthFor / effectiveShakeStrength read the save', () => {
  assert.equal(shakeStrengthFor({ settings: { shakeStrength: 45 } }), 45);
  // Old saves (no field) and hostile saves get the default.
  assert.equal(shakeStrengthFor({ settings: {} }), DEFAULT_SHAKE_STRENGTH);
  assert.equal(shakeStrengthFor(null), DEFAULT_SHAKE_STRENGTH);
  // Reduced Flashing clamps to ≤30.
  const reduced = { settings: { shakeStrength: 90, reducedFlash: true } };
  assert.equal(effectiveShakeStrength(reduced), REDUCED_FLASH_SHAKE_CAP);
  const below = { settings: { shakeStrength: 20, reducedFlash: true } };
  assert.equal(effectiveShakeStrength(below), 20);
  const off = { settings: { shakeStrength: 90, reducedFlash: false } };
  assert.equal(effectiveShakeStrength(off), 90);
});

test('shakeStrengthFromLegacyScreenShake: the v2→v3 migration mapping', () => {
  assert.equal(shakeStrengthFromLegacyScreenShake(false), 0);
  assert.equal(shakeStrengthFromLegacyScreenShake(true), 80);
  // Missing/hostile v2 values are not "off": the default stands.
  assert.equal(shakeStrengthFromLegacyScreenShake(undefined), 80);
  assert.equal(shakeStrengthFromLegacyScreenShake('no'), 80);
});

test('adjustShakeStrength / shakeFromFraction step and map taps', () => {
  assert.equal(SHAKE_STEP, 10);
  assert.equal(adjustShakeStrength(80, SHAKE_STEP), 90);
  assert.equal(adjustShakeStrength(80, -SHAKE_STEP), 70);
  assert.equal(adjustShakeStrength(5, -SHAKE_STEP), 0);
  assert.equal(adjustShakeStrength(95, SHAKE_STEP), 100);
  assert.equal(shakeFromFraction(0), 0);
  assert.equal(shakeFromFraction(1), 100);
  assert.equal(shakeFromFraction(0.5), 50);
  assert.equal(shakeFromFraction(0.62), 62);
  assert.equal(shakeFromFraction(-2), 0);
  assert.equal(shakeFromFraction('x'), 0);
});

test('accessibility updaters are immutable and clamp like everything else', () => {
  const save = { shards: 5, settings: { volume: 0.8, shakeStrength: 80 } };
  const strength = setShakeStrengthInSave(save, 500);
  assert.equal(strength.settings.shakeStrength, 100);
  assert.equal(save.settings.shakeStrength, 80, 'original untouched');
  const cb = setColorblindInSave(save, 1);
  assert.equal(cb.settings.colorblind, true);
  assert.equal(save.settings.colorblind, undefined);
  const rf = setReducedFlashInSave(cb, 0);
  assert.equal(rf.settings.reducedFlash, false);
  const done = setTutorialDoneInSave(rf, true);
  assert.equal(done.tutorialDone, true);
  assert.equal(rf.tutorialDone, undefined);
  assert.equal(setTutorialDoneInSave(done, 0).tutorialDone, false);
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
  const save = { settings: { volume: 0.8, musicVolume: 0.6, shakeStrength: 80 } };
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
