// Menu music data and rules (v3-M9, refreshed for v4-M12). PURE — no
// AudioContext, no Phaser, no DOM: the menu track's pattern, the chain-layer
// thresholds, the timing math the Web Audio lookahead scheduler
// (src/audio/Music.js) runs on and the scene→track routing. Everything here
// is Node-testable (tests/music.test.js).
//
// v4-M12: the GAME and BOSS tracks moved to the soundtrack data in
// src/logic/soundtrack.js (seven themes with sections, fills, per-theme
// timbre and stings); this module keeps the MENU track only — every
// non-Game scene plays it, and its chain layers (octave arp >= 5, shimmer
// >= 10) still ride on top of whatever the Game is playing.
//
// Pattern format: each voice is an array of exactly STEPS_PER_BAR (16)
// slots — one per 16th note. A slot is either:
// - null (silence),
// - { n, d, wave } — a MELODIC note `n` semitones above the fixed key root,
//   `d` steps long, with an oscillator `wave` ('sine' | 'triangle' |
//   'sawtooth' | 'square'),
// - { drum: 'kick' | 'tom' | 'hat' } — a drum hit.

/** Beats per minute of the menu track (DESIGN v3-M9). */
export const TRACK_TEMPO = { menu: 92 };

/** Steps (16th notes) per bar — every pattern loops on this. */
export const STEPS_PER_BAR = 16;

/** 16th notes per beat (4/4). */
export const STEPS_PER_BEAT = 4;

/** Chain at which layer A (the octave arp) joins on top of the music. */
export const CHAIN_LAYER_A_AT = 5;
/** Chain at which layer B (the shimmer) joins on top of layer A. */
export const CHAIN_LAYER_B_AT = 10;

/** The fixed key root (A3) the menu track and the chain layers use. */
export const FIXED_KEY_ROOT = 57;

/**
 * The minor-pentatonic scale offsets in semitones (the palette the chain
 * layers are built from — consonant over any theme root).
 */
export const PENTATONIC = [0, 3, 5, 7, 10];

// --- timing / pitch math -----------------------------------------------------

/**
 * When step `step` sounds, in seconds from step 0, at `bpm`: a step is a
 * 16th note, so one step is 60 / bpm / STEPS_PER_BEAT seconds. Hostile bpm
 * (non-finite, <= 0) yields 0 — the engine would rather be silent than
 * schedule garbage. Pure — tested.
 * @param {number} step 0-based step index (may exceed one bar)
 * @param {number} bpm
 * @returns {number} seconds
 */
export function stepToTime(step, bpm) {
  if (!Number.isFinite(bpm) || bpm <= 0) return 0;
  const s = Number.isFinite(step) ? step : 0;
  return s * 60 / bpm / STEPS_PER_BEAT;
}

/**
 * MIDI note number → frequency in Hz (A4 = 69 = 440). Pure — tested.
 * @param {number} midi
 * @returns {number} frequency
 */
export function noteToFreq(midi) {
  const m = Number.isFinite(midi) ? midi : 69;
  return 440 * Math.pow(2, (m - 69) / 12);
}

/**
 * Semitones above the root for a minor-pentatonic scale degree. Degrees
 * wrap across octaves and support negatives, so an arp can walk freely:
 * degree 0 → 0, 1 → 3, 2 → 5, 3 → 7, 4 → 10, 5 → 12, -1 → -2. Pure.
 * @param {number} degree
 * @returns {number} semitones above the root
 */
export function scaleSemis(degree) {
  const n = Math.floor(Number.isFinite(degree) ? degree : 0);
  const octave = Math.floor(n / PENTATONIC.length);
  const i = ((n % PENTATONIC.length) + PENTATONIC.length)
    % PENTATONIC.length;
  return PENTATONIC[i] + 12 * octave;
}

// --- scene → track routing ------------------------------------------------------

/**
 * Every non-Game scene plays the menu track (Title, ShipSelect, Hangar,
 * HowTo, Settings, GameOver, Stats). The Game scene is driven by the
 * soundtrack data instead (src/logic/soundtrack.js trackForRunWave), hence
 * null here. Pure — tested.
 */
const SCENE_TRACKS = {
  Title: 'menu',
  ShipSelect: 'menu',
  Hangar: 'menu',
  HowTo: 'menu',
  Settings: 'menu',
  GameOver: 'menu',
  Stats: 'menu',
  Codex: 'menu', // v5-M14: the codex screen rides the menu track
  Game: null,
};

/**
 * The track a scene plays, or null when the scene owns its track choice
 * (Game: it follows the wave via the soundtrack). Unknown keys → null (no
 * switch). Pure.
 * @param {string} sceneKey a Phaser scene key
 * @returns {'menu'|null}
 */
export function trackForScene(sceneKey) {
  return Object.prototype.hasOwnProperty.call(SCENE_TRACKS, sceneKey)
    ? SCENE_TRACKS[sceneKey] : null;
}

// --- chain layers ---------------------------------------------------------------

/**
 * Which chain layers join on top of the music at a chain length: layer A
 * (the octave arp) from CHAIN_LAYER_A_AT up, layer B (the shimmer) from
 * CHAIN_LAYER_B_AT up (B never without A — A's threshold is lower). Hostile
 * input → no layers. Pure — tested.
 * @param {number} chain the run's current hue chain
 * @returns {{layerA: boolean, layerB: boolean}}
 */
export function layersForChain(chain) {
  const c = typeof chain === 'number' && Number.isFinite(chain)
    ? Math.max(0, Math.floor(chain)) : 0;
  return {
    layerA: c >= CHAIN_LAYER_A_AT,
    layerB: c >= CHAIN_LAYER_B_AT,
  };
}

// --- the menu pattern (v4-M12 refresh) ----------------------------------------------

/** A melodic slot: `n` semitones above the root, `d` steps long. */
function note(n, d, wave) {
  return { n, d, wave: wave ?? 'square' };
}

/** 16 nulls — the skeleton every pattern is written against. */
function blanks() {
  return new Array(STEPS_PER_BAR).fill(null);
}

// MENU — 92 bpm ambient pad + sparse bells. The v4-M12 refresh: the pad
// breathes between the root and its FIFTH (a warmer open than the old
// minor third) and three pentatonic bells sparkle across the bar instead
// of two — still no drums, still unhurried.
const menuPad = blanks();
menuPad[0] = note(0, 14, 'triangle');
menuPad[8] = note(7, 14, 'triangle');
const menuBell = blanks();
menuBell[4] = note(12, 2, 'sine'); // A4: root + octave
menuBell[10] = note(15, 2, 'sine'); // C5: root + minor third + octave
menuBell[12] = note(24, 2, 'sine'); // A5: two octaves up

/** The menu track's step data (pad / bell voices; no drums). */
export const TRACK_PATTERNS = {
  menu: { bass: menuPad, arp: menuBell, drums: blanks() },
};

// --- chain layer patterns (ride on top of whatever plays) -------------------------

// Layer A (chain >= 5): an octave arp an octave above the root, walking a
// brighter degree path in 8th notes.
const layerAArp = blanks();
const LAYER_A_DEGREES = [0, 2, 4, 2, 0, 2, 4, 6];
for (let i = 0; i < LAYER_A_DEGREES.length; i++) {
  layerAArp[i * 2] = note(scaleSemis(LAYER_A_DEGREES[i]) + 24, 1, 'square');
}

// Layer B (chain >= 10): the shimmer — two long, high, soft sine tones
// hovering over everything.
const layerBShimmer = blanks();
layerBShimmer[0] = note(scaleSemis(4) + 24, 15, 'sine');
layerBShimmer[8] = note(scaleSemis(1) + 24, 15, 'sine');

/** The chain-layer step data (a: octave arp, b: shimmer). */
export const LAYER_PATTERNS = { a: layerAArp, b: layerBShimmer };

/**
 * The pattern slot at a step (wraps across bars, hostile steps safe).
 * @param {Array|null} pattern a voice's 16-slot array
 * @param {number} step
 * @returns {object|null} the slot ({n,d,wave} | {drum} | null)
 */
export function patternAt(pattern, step) {
  if (!Array.isArray(pattern) || pattern.length === 0) return null;
  const s = Number.isFinite(step) ? Math.floor(step) : 0;
  return pattern[((s % pattern.length) + pattern.length) % pattern.length];
}