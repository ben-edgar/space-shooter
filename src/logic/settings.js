// Settings helpers (v2 M10) — pure, Node-testable. The save's settings block
// (src/logic/save.js) holds { volume, screenShake }; this module owns the
// arithmetic around them: clamping, the stepper for keyboard adjustment, the
// slider-fraction mapping for taps, and immutable save updaters. Nothing here
// touches Phaser, the DOM or localStorage.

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

/**
 * A copy of the save with the screen-shake flag set (immutable updater).
 * @param {object} save
 * @param {boolean} on
 * @returns {object} a new save
 */
export function setScreenShake(save, on) {
  const next = { ...save, settings: { ...save.settings } };
  next.settings.screenShake = Boolean(on);
  return next;
}