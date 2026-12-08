// Music data and rules (v3-M9). PURE — no AudioContext, no Phaser, no DOM:
// note tables, 16-step sequencer patterns per track, tempos, the timing math
// the Web Audio lookahead scheduler (src/audio/Music.js) runs on, the
// chain-layer thresholds and the sector→key rotation. Everything here is
// Node-testable (tests/music.test.js); the engine that turns this data into
// oscillators lives in src/audio/Music.js.
//
// Pattern format: each voice is an array of exactly STEPS_PER_BAR (16) slots
// — one per 16th note. A slot is either:
// - null (silence),
// - { n, d, wave } — a MELODIC note `n` semitones above the track's key root,
//   `d` steps long, with an oscillator `wave` ('sine' | 'triangle' |
//   'sawtooth' | 'square'),
// - { drum: 'kick' | 'tom' | 'hat' } — a drum hit.
// The key root itself is data-free here: the engine adds it (menu/boss stay
// at the fixed root; the game track's root rotates with the sector — see
// rootForSector below).

/** Beats per minute per track (DESIGN v3-M9). */
export const TRACK_TEMPO = { menu: 92, game: 128, boss: 140 };

/** Steps (16th notes) per bar — every pattern loops on this. */
export const STEPS_PER_BAR = 16;

/** 16th notes per beat (4/4). */
export const STEPS_PER_BEAT = 4;

/** Chain at which layer A (the octave arp) joins the game track. */
export const CHAIN_LAYER_A_AT = 5;
/** Chain at which layer B (the shimmer) joins on top of layer A. */
export const CHAIN_LAYER_B_AT = 10;

/** The fixed key root (A3) used by the menu and boss tracks. */
export const FIXED_KEY_ROOT = 57;

/**
 * The minor-pentatonic scale offsets in semitones (the palette every track
 * is built from — consonant over any of the four sector roots).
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

// --- sector → key rotation ---------------------------------------------------

/**
 * The key root (MIDI note) per sector, rotating A3 → G3 → C4 → D4 with the
 * four-palette sector cycle (src/logic/sectors.js): the game track's key
 * follows the sector, so each sector sounds a little different. Pure.
 * @param {number} sector 1-based sector number
 * @returns {number} MIDI root note
 */
export const SECTOR_ROOTS = [57, 55, 60, 62];

/**
 * @param {number} sector 1-based sector number (hostile → sector 1)
 * @returns {number} MIDI root note (SECTOR_ROOTS[(sector-1) % 4])
 */
export function rootForSector(sector) {
  const s = Number.isFinite(sector) ? Math.max(1, Math.floor(sector)) : 1;
  return SECTOR_ROOTS[(s - 1) % SECTOR_ROOTS.length];
}

// --- track switching rules ---------------------------------------------------

/** The three track names. */
export const TRACKS = ['menu', 'game', 'boss'];

/**
 * Which track a wave plays: boss waves (every 5th) drive the boss track,
 * everything else the game track. Pure — tested.
 * @param {boolean} isBoss the wave is a boss wave
 * @returns {'game'|'boss'}
 */
export function trackForWave(isBoss) {
  return isBoss ? 'boss' : 'game';
}

/**
 * Every non-Game scene plays the menu track (Title, ShipSelect, Hangar,
 * HowTo, Settings, GameOver). The Game scene is driven by trackForWave
 * instead (it depends on the wave), hence null here. Pure — tested.
 */
const SCENE_TRACKS = {
  Title: 'menu',
  ShipSelect: 'menu',
  Hangar: 'menu',
  HowTo: 'menu',
  Settings: 'menu',
  GameOver: 'menu',
  Stats: 'menu',
  Game: null,
};

/**
 * The track a scene plays, or null when the scene owns its track choice
 * (Game: it follows the wave). Unknown keys → null (no switch). Pure.
 * @param {string} sceneKey a Phaser scene key
 * @returns {'menu'|'game'|'boss'|null}
 */
export function trackForScene(sceneKey) {
  return Object.prototype.hasOwnProperty.call(SCENE_TRACKS, sceneKey)
    ? SCENE_TRACKS[sceneKey] : null;
}

// --- chain layers ---------------------------------------------------------------

/**
 * Which chain layers join the game track at a chain length: layer A (the
 * octave arp) from CHAIN_LAYER_A_AT up, layer B (the shimmer) from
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

// --- patterns ---------------------------------------------------------------------

/** A melodic slot: `n` semitones above the root, `d` steps long. */
function note(n, d, wave) {
  return { n, d, wave: wave ?? 'square' };
}

/** A drum slot. */
function drum(kind) {
  return { drum: kind };
}

/** 16 nulls — the skeleton every pattern is written against. */
function blanks() {
  return new Array(STEPS_PER_BAR).fill(null);
}

// MENU — 92 bpm ambient pad + sparse bell. The pad breathes between the root
// and its minor third; two pentatonic bell tones sparkle over the bar.
const menuPad = blanks();
menuPad[0] = note(0, 15, 'triangle');
menuPad[8] = note(3, 15, 'triangle');
const menuBell = blanks();
menuBell[4] = note(15, 2, 'sine'); // C5: root + minor third + octave
menuBell[12] = note(22, 2, 'sine'); // E5: root + fifth + octave

// GAME — 128 bpm bass + arp + hats. The bass drives a syncopated root/fourth
// figure with an octave fill; the arp walks the pentatonic in 8th notes an
// octave above the root; hats tick every 8th.
const gameBass = blanks();
gameBass[0] = note(0, 2, 'sawtooth');
gameBass[3] = note(0, 1, 'sawtooth');
gameBass[6] = note(7, 1, 'sawtooth');
gameBass[8] = note(0, 2, 'sawtooth');
gameBass[11] = note(0, 1, 'sawtooth');
gameBass[14] = note(12, 2, 'sawtooth');
const gameArp = blanks();
const ARP_DEGREES = [0, 1, 2, 3, 4, 4, 3, 2];
for (let i = 0; i < ARP_DEGREES.length; i++) {
  gameArp[i * 2] = note(scaleSemis(ARP_DEGREES[i]) + 12, 1, 'sawtooth');
}
const gameHats = blanks();
for (let s = 0; s < STEPS_PER_BAR; s += 2) gameHats[s] = drum('hat');

// BOSS — 140 bpm driving bass + toms. The bass pounds straight 8ths on the
// root with a climb into the next bar; kicks anchor the halves, toms roll
// into the bar line.
const bossBass = blanks();
for (let s = 0; s < STEPS_PER_BAR; s += 2) bossBass[s] = note(0, 1, 'sawtooth');
bossBass[12] = note(5, 1, 'sawtooth');
bossBass[14] = note(7, 1, 'sawtooth');
const bossDrums = blanks();
bossDrums[0] = drum('kick');
bossDrums[4] = drum('tom');
bossDrums[8] = drum('kick');
bossDrums[12] = drum('tom');
bossDrums[14] = drum('tom');
bossDrums[15] = drum('tom');

/** The three tracks' step data (bass / arp / drum voices). */
export const TRACK_PATTERNS = {
  menu: { bass: menuPad, arp: menuBell, drums: blanks() },
  game: { bass: gameBass, arp: gameArp, drums: gameHats },
  boss: { bass: bossBass, arp: blanks(), drums: bossDrums },
};

// --- chain layer patterns (Game track only) -----------------------------------

// Layer A (chain >= 5): an octave arp an octave above the main arp, walking
// a brighter degree path in 8th notes.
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