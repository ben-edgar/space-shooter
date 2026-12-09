// Settings helpers (v2 M10, v3-M11 accessibility) — pure, Node-testable.
// The save's settings block (src/logic/save.js) holds { volume,
// musicVolume, shakeStrength, colorblind, reducedFlash } plus the top-level
// tutorialDone flag; this module owns the arithmetic around them: clamping,
// the steppers for keyboard adjustment, the slider-fraction mapping for
// taps, the legacy screenShake→shakeStrength migration mapping and the
// immutable save updaters. Nothing here touches Phaser, the DOM or
// localStorage.

/** The default sound volume a fresh save is born with (0..1). */
export const DEFAULT_VOLUME = 0.8;

/** The default MUSIC volume a fresh save is born with (v3-M9, 0..1). */
export const DEFAULT_MUSIC_VOLUME = 0.6;

/** One ←/→ press moves the volume by this much (0..1). */
export const VOLUME_STEP = 0.1;

/**
 * Clamp any value into a valid volume: finite numbers clamp to 0..1,
 * anything hostile (NaN, strings, undefined) falls back to DEFAULT_VOLUME.
 * @param {*} volume
 * @returns {number} 0..1
 */
export function clampVolume(volume) {
  const n = typeof volume === 'number' && Number.isFinite(volume)
    ? volume : DEFAULT_VOLUME;
  return Math.min(Math.max(n, 0), 1);
}

/**
 * Clamp any value into a valid MUSIC volume: same 0..1 rules as
 * clampVolume, but hostile values fall back to DEFAULT_MUSIC_VOLUME
 * (the music bus defaults lower than sfx by design).
 * @param {*} volume
 * @returns {number} 0..1
 */
export function clampMusicVolume(volume) {
  const n = typeof volume === 'number' && Number.isFinite(volume)
    ? volume : DEFAULT_MUSIC_VOLUME;
  return Math.min(Math.max(n, 0), 1);
}

/**
 * The volume a save asks for: its settings.volume clamped, or the default
 * when the save (or its settings) is missing/hostile.
 * @param {{settings?: {volume?: unknown}}|null|undefined} save
 * @returns {number} 0..1
 */
export function volumeFor(save) {
  const settings = save && typeof save === 'object' ? save.settings : null;
  return settings ? clampVolume(settings.volume) : DEFAULT_VOLUME;
}

/**
 * The music volume a save asks for: its settings.musicVolume clamped, or
 * DEFAULT_MUSIC_VOLUME when the save (or its settings) is missing/hostile
 * (v3-M9; every save written before M9 lacks the field and sanitises here).
 * @param {{settings?: {musicVolume?: unknown}}|null|undefined} save
 * @returns {number} 0..1
 */
export function musicVolumeFor(save) {
  const settings = save && typeof save === 'object' ? save.settings : null;
  return settings ? clampMusicVolume(settings.musicVolume)
    : DEFAULT_MUSIC_VOLUME;
}

/**
 * The volume as a whole percentage for display (0..100).
 * @param {number} volume 0..1 (hostile values clamp first)
 * @returns {number} 0..100
 */
export function volumePercent(volume) {
  return Math.round(clampVolume(volume) * 100);
}

/**
 * Step the volume by delta, clamped to 0..1 and rounded to whole percent so
 * repeated presses never leave float dust (0.5 + 0.1 + 0.1 === 0.7, not
 * 0.7000000000000001).
 * @param {number} volume current 0..1
 * @param {number} delta signed step (typically ±VOLUME_STEP)
 * @returns {number} the new 0..1 volume
 */
export function adjustVolume(volume, delta) {
  const step = Number.isFinite(delta) ? delta : 0;
  return clampVolume(
    Math.round((clampVolume(volume) + step) * 100) / 100);
}

/**
 * Map a tap on the volume slider track to a volume: the 0..1 fraction across
 * the track quantises to VOLUME_STEP notches (center tap → 0.5).
 * @param {number} fraction 0 = track left, 1 = track right (clamped)
 * @returns {number} the new 0..1 volume
 */
export function volumeFromFraction(fraction) {
  const f = typeof fraction === 'number' && Number.isFinite(fraction)
    ? Math.min(Math.max(fraction, 0), 1) : 0;
  // Quantise to VOLUME_STEP notches through integer percents, so 6 * 0.1
  // (or 0.5 + 0.1 + 0.1) can never leave float dust behind.
  const percent = Math.round(f * 100);
  const notched = Math.round(percent / (VOLUME_STEP * 100)) * (VOLUME_STEP * 100);
  return clampVolume(notched / 100);
}

/**
 * A copy of the save with a new volume (immutable updater).
 * @param {object} save
 * @param {number} volume 0..1 (clamped)
 * @returns {object} a new save
 */
export function setVolumeInSave(save, volume) {
  const next = { ...save, settings: { ...save.settings } };
  next.settings.volume = clampVolume(volume);
  return next;
}

/**
 * A copy of the save with a new MUSIC volume (immutable updater, v3-M9).
 * @param {object} save
 * @param {number} volume 0..1 (clamped)
 * @returns {object} a new save
 */
export function setMusicVolumeInSave(save, volume) {
  const next = { ...save, settings: { ...save.settings } };
  next.settings.musicVolume = clampMusicVolume(volume);
  return next;
}

// --- v3-M11 accessibility ---------------------------------------------------

/** The default shake strength a fresh save is born with (0..100 percent). */
export const DEFAULT_SHAKE_STRENGTH = 80;

/** One ←/→ press on the SHAKE STRENGTH row moves it by this many points. */
export const SHAKE_STEP = 10;

/** Reduced Flashing clamps every shake to at most this percent. */
export const REDUCED_FLASH_SHAKE_CAP = 30;

/**
 * Clamp any value into a valid shake strength: finite numbers clamp to
 * 0..100 (rounded to whole percent), anything hostile (NaN, strings,
 * undefined) falls back to DEFAULT_SHAKE_STRENGTH.
 * @param {*} strength
 * @returns {number} 0..100
 */
export function clampShakeStrength(strength) {
  const n = typeof strength === 'number' && Number.isFinite(strength)
    ? Math.round(strength) : DEFAULT_SHAKE_STRENGTH;
  return Math.min(Math.max(n, 0), 100);
}

/**
 * The shake strength a save asks for: its settings.shakeStrength clamped,
 * or the default when the save (or its settings) is missing/hostile.
 * @param {{settings?: {shakeStrength?: unknown}}|null|undefined} save
 * @returns {number} 0..100
 */
export function shakeStrengthFor(save) {
  const settings = save && typeof save === 'object' ? save.settings : null;
  return settings ? clampShakeStrength(settings.shakeStrength)
    : DEFAULT_SHAKE_STRENGTH;
}

/**
 * The shake strength after the Reduced Flashing clamp: at most
 * REDUCED_FLASH_SHAKE_CAP percent while the flag is on.
 * @param {object|null|undefined} save
 * @returns {number} 0..100
 */
export function effectiveShakeStrength(save) {
  const strength = shakeStrengthFor(save);
  const reduced = Boolean(save?.settings?.reducedFlash);
  return reduced ? Math.min(strength, REDUCED_FLASH_SHAKE_CAP) : strength;
}

/**
 * The v2 → v3 migration mapping for the old SCREEN SHAKE toggle: false
 * becomes 0, anything else (true, missing, hostile) becomes the 80% default.
 * @param {*} screenShake the v2 settings.screenShake value
 * @returns {number} 0 or DEFAULT_SHAKE_STRENGTH
 */
export function shakeStrengthFromLegacyScreenShake(screenShake) {
  return screenShake === false ? 0 : DEFAULT_SHAKE_STRENGTH;
}

/**
 * Step the shake strength by delta (percent points), clamped 0..100.
 * @param {number} strength current 0..100
 * @param {number} delta signed step (typically ±SHAKE_STEP)
 * @returns {number} the new 0..100 strength
 */
export function adjustShakeStrength(strength, delta) {
  const step = Number.isFinite(delta) ? delta : 0;
  return clampShakeStrength(clampShakeStrength(strength) + step);
}

/**
 * Map a tap on the shake slider track to a strength: the 0..1 fraction
 * across the track becomes whole percents.
 * @param {number} fraction 0 = track left, 1 = track right (clamped)
 * @returns {number} the new 0..100 strength
 */
export function shakeFromFraction(fraction) {
  const f = typeof fraction === 'number' && Number.isFinite(fraction)
    ? Math.min(Math.max(fraction, 0), 1) : 0;
  return clampShakeStrength(Math.round(f * 100));
}

/**
 * A copy of the save with the shake strength set (immutable updater).
 * @param {object} save
 * @param {number} strength 0..100 (clamped)
 * @returns {object} a new save
 */
export function setShakeStrengthInSave(save, strength) {
  const next = { ...save, settings: { ...save.settings } };
  next.settings.shakeStrength = clampShakeStrength(strength);
  return next;
}

/**
 * A copy of the save with the COLORBLIND MARKS flag set (immutable updater).
 * @param {object} save
 * @param {boolean} on
 * @returns {object} a new save
 */
export function setColorblindInSave(save, on) {
  const next = { ...save, settings: { ...save.settings } };
  next.settings.colorblind = Boolean(on);
  return next;
}

/**
 * A copy of the save with the REDUCED FLASHING flag set (immutable updater).
 * @param {object} save
 * @param {boolean} on
 * @returns {object} a new save
 */
export function setReducedFlashInSave(save, on) {
  const next = { ...save, settings: { ...save.settings } };
  next.settings.reducedFlash = Boolean(on);
  return next;
}

/**
 * A copy of the save with the VIBRATION (haptics) flag set (immutable
 * updater, v4-M9). The default (fresh save / hostile stored value) is ON:
 * vibration is feature-gated at every fire site and the Settings row only
 * renders where navigator.vibrate exists, so ON is inert on desktops.
 * @param {object} save
 * @param {boolean} on
 * @returns {object} a new save
 */
export function setVibrationInSave(save, on) {
  const next = { ...save, settings: { ...save.settings } };
  next.settings.vibration = Boolean(on);
  return next;
}

/**
 * A copy of the save with tutorialDone set (immutable updater, v3-M11):
 * the first-run tutorial never shows again once this is true. A fresh save
 * carries false; the v2 → v3 migration sets it true (v2 players already
 * played before the tutorial existed) and the HowTo TUTORIAL button resets
 * it to false to replay.
 * @param {object} save
 * @param {boolean} done
 * @returns {object} a new save
 */
export function setTutorialDoneInSave(save, done) {
  return { ...save, tutorialDone: Boolean(done) };
}