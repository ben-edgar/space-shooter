// Soundtrack data for v4-M12 (DESIGN "v4-M12"). PURE — no Web Audio, no
// Phaser, no DOM: the note tables, tempos, modes, section shapes, layer
// rules, track selection and stings the engine (src/audio/Music.js, owned
// by the engine worker) schedules. Node-testable (tests/soundtrack.test.js).
//
// CONTRACT (the engine worker's data shapes):
// - scale: { root: MIDI note, mode: key of MODES }. A DEGREE is an index
//   into the mode's semitone set that wraps across octaves (degree 0 = the
//   root, 7 = the octave, -1 = the note below the root) — see
//   scaleSemisFor/degreeToMidi. Any integer degree lands in the scale.
// - hook: an 8-bar melody (HOOK_STEPS = 128 sixteenth steps) as a flat
//   array of [step, degree, len] events, sorted, non-overlapping,
//   step + len <= 128. It REPEATS for the whole track.
// - bass: one bar of 16 slots, each null or { deg, len } (scale degree,
//   steps long). Loops every bar.
// - arp: { degrees: [ints], step: n, offset?: n } — cycle the degree list
//   one entry every `step` steps, starting `offset` steps into the bar.
// - pad: [{ deg, len }] sustained tones for the bar (overlaps allowed).
// - drums: { kick: [steps], snare: [steps], hat: [steps] } — sixteenth
//   positions (0..15) within one bar. `fill` has the same shape: the drum
//   pattern for the LAST bar of every 8-bar phrase.
// - timbre: { osc, detune (cents), cutoff (Hz), attack (s), decay (s) }
//   — the lead voice's synth descriptor.
//
// v5-M6 optional fields (the v4 tracks omit them and render unchanged):
// - chords: { barsPerChord: positive int, prog: [[deg, ...], ...] } — a
//   chord progression in scale degrees; when present the pad plays the
//   chord tones and the BASS FOLLOWS the chords (its root, an octave
//   down), replacing the fixed theme.pad/theme.bass lines.
//   See src/logic/chords.js (chordForBar and friends).
// - swing: number in (0.5, 0.67] — the per-track swing ratio the
//   scheduler applies to odd 16th steps (see swingDelayS).

import { sectorFor, SECTOR_WAVES } from './sectors.js';
import { BOSS_ROTATION } from './bosses.js';

// --- scales ------------------------------------------------------------------

/** The modes every theme is built from (semitone sets, DESIGN v4-M12). */
export const MODES = {
  aeolian: [0, 2, 3, 5, 7, 8, 10], // natural minor
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};

/**
 * Semitones above the root for a scale DEGREE of a mode: degrees wrap
 * across octaves and support negatives (degree 0 → 0, 7 → 12, -1 → the
 * last scale tone below the root). Unknown mode or hostile degree → 0.
 * Pure — tested.
 * @param {string} mode a key of MODES
 * @param {number} degree scale degree (integer)
 * @returns {number} semitones above the root
 */
export function scaleSemisFor(mode, degree) {
  const m = Object.prototype.hasOwnProperty.call(MODES, mode) ? MODES[mode] : null;
  if (!m) return 0;
  const d = Math.floor(Number.isFinite(degree) ? degree : 0);
  const octave = Math.floor(d / m.length);
  const i = ((d % m.length) + m.length) % m.length;
  return m[i] + 12 * octave;
}

/**
 * MIDI note for a degree of a mode over a root. Pure — tested.
 * @param {number} rootMidi the key root
 * @param {string} mode a key of MODES
 * @param {number} degree scale degree
 * @returns {number} MIDI note number
 */
export function degreeToMidi(rootMidi, mode, degree) {
  const root = Number.isFinite(rootMidi) ? rootMidi : 57;
  return root + scaleSemisFor(mode, degree);
}

// --- sections ------------------------------------------------------------------

/**
 * The phrase shape every track uses: A (8 bars) → B (8 bars) → A′ (8 bars).
 * A′ is A with a variation flag (the hook repeats an octave up). All 8-bar
 * phrases end with the track's `fill` on the last bar.
 */
export const SECTIONS = [
  { id: 'A', bars: 8 },
  { id: 'B', bars: 8 },
  { id: "A'", bars: 8, variant: { hookOctave: 1 } },
];

/** Sixteenths per bar (the sequencer grid every track shares). */
export const STEPS_PER_BAR = 16;

/** Total bars of one full pass through a track's sections. */
export const SECTIONS_TOTAL_BARS = SECTIONS.reduce((n, s) => n + s.bars, 0);

/** Sixteenth steps in one hook: the 8-bar A section (8 bars × 16 = 128). */
export const HOOK_STEPS = SECTIONS[0].bars * STEPS_PER_BAR;

// --- layers ---------------------------------------------------------------------

/** Layer ids, in join order: 1 drums+bass, 2 +arp, 3 +hook, 4 +pad. */
export const LAYER_ORDER = ['drums', 'bass', 'arp', 'hook', 'pad'];

/** The sector 5+ twist layer (a light high shimmer over everything). */
export const TWIST_EXTRA_LAYER = 'shimmer';
/** The BPM jump the twist adds from sector 5 on. */
export const TWIST_BPM_DELTA = 8;

/**
 * Which layers are active at a wave's position within its sector
 * (DESIGN v4-M12): wave 1 drums+bass, wave 2 +arpeggio, wave 3 +lead
 * hook, wave 4 +pad/percussion (and stays there). Hostile n → wave 1.
 * Pure — tested.
 * @param {number} n 1-based wave-in-sector
 * @returns {string[]} the active layer ids, in join order
 */
export function layersForWaveInSector(n) {
  const k = Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
  return LAYER_ORDER.slice(0, Math.min(LAYER_ORDER.length, k + 1));
}

/**
 * The sector 5+ twist: the four themes cycle at +8 BPM with one extra
 * layer, so loop runs feel new (DESIGN v4-M12). Pure — tested.
 * @param {number} sector 1-based sector number
 * @returns {{bpmDelta: number, extraLayer: ?string}}
 */
export function twistForSector(sector) {
  const s = Number.isFinite(sector) ? Math.max(1, Math.floor(sector)) : 1;
  return s >= 5
    ? { bpmDelta: TWIST_BPM_DELTA, extraLayer: TWIST_EXTRA_LAYER }
    : { bpmDelta: 0, extraLayer: null };
}

// --- theme data helpers -----------------------------------------------------

/** A bass slot pair for `bar`: [step, degree, len] → { deg, len } at step. */
function bar(pairs) {
  const p = new Array(STEPS_PER_BAR).fill(null);
  for (const [s, deg, len] of pairs) p[s] = { deg, len };
  return p;
}

/** A hook event. */
function ev(s, deg, len) { return [s, deg, len]; }

/** Every 8th-note slot of a bar. */
function eighths(deg) {
  const pairs = [];
  for (let s = 0; s < STEPS_PER_BAR; s += 2) pairs.push([s, deg, 1]);
  return pairs;
}

/** The amber gallop: a 3-3-2 sixteenth grouping per beat. */
const GALLOP = [0, 1, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15];

/** A full 16th-note hat roll. */
const SIXTEENTHS = Array.from({ length: STEPS_PER_BAR }, (_, i) => i);

// --- the seven themes --------------------------------------------------------------

// AZURE DRIFT — 112, A aeolian. Airy half-time; sparse bell-like hook of
// long tones, detuned-saw pad, wide soft hats.
const azure = {
  id: 'azure', name: 'Azure Drift', kind: 'sector',
  bpm: 112, scale: { root: 57, mode: 'aeolian' },
  timbre: { osc: 'triangle', detune: 10, cutoff: 3200, attack: 0.02, decay: 1.2 },
  bass: bar([[0, 0, 6], [8, 4, 6]]),
  arp: { degrees: [0, 2, 4, 7], step: 4 },
  pad: [{ deg: 0, len: 16 }, { deg: 4, len: 16 }],
  drums: { kick: [0, 8], snare: [8], hat: [2, 6, 10, 14] },
  fill: { kick: [0], snare: [8, 10, 12, 14], hat: [] },
  hook: [
    ev(0, 7, 6), ev(8, 4, 8), ev(16, 2, 6), ev(24, 4, 8),
    ev(32, 7, 4), ev(36, 9, 4), ev(40, 7, 8), ev(48, 5, 6), ev(56, 2, 8),
    ev(64, 7, 4), ev(68, 5, 4), ev(72, 4, 8), ev(80, 2, 6), ev(88, 0, 8),
    ev(96, 9, 6), ev(104, 7, 8), ev(112, 5, 6), ev(120, 4, 8),
  ],
};

// ROSE NEBULA — 124, F# dorian. Warm pulse: 8th-note bass, 16th arp,
// soft square lead, swung hats; bouncy 8th hook.
const rose = {
  id: 'rose', name: 'Rose Pulse', kind: 'sector',
  bpm: 124, scale: { root: 54, mode: 'dorian' },
  timbre: { osc: 'square', detune: 6, cutoff: 1800, attack: 0.02, decay: 0.4 },
  swing: 0.58, // v5-M6: the "swung hats" this track was designed with
  bass: bar([...eighths(0).slice(0, -1), [14, 4, 1]]),
  arp: { degrees: [0, 2, 4, 7, 4, 2], step: 1 },
  pad: [{ deg: 0, len: 16 }, { deg: 2, len: 16 }, { deg: 5, len: 16 }],
  drums: { kick: [0, 8], snare: [4, 12], hat: [0, 3, 4, 7, 8, 11, 12, 15] },
  fill: { kick: [0, 8], snare: [10, 12, 14, 15], hat: [] },
  hook: [
    ev(0, 4, 2), ev(2, 4, 2), ev(4, 5, 2), ev(6, 4, 2), ev(8, 7, 4), ev(12, 5, 4),
    ev(16, 4, 2), ev(18, 5, 2), ev(20, 7, 4), ev(24, 6, 2), ev(26, 5, 2), ev(28, 4, 4),
    ev(32, 4, 2), ev(34, 4, 2), ev(36, 5, 2), ev(38, 4, 2), ev(40, 7, 4), ev(44, 9, 4),
    ev(48, 7, 2), ev(50, 6, 2), ev(52, 5, 4), ev(56, 4, 8),
    ev(64, 4, 2), ev(66, 4, 2), ev(68, 5, 2), ev(70, 4, 2), ev(72, 7, 4), ev(76, 11, 4),
    ev(80, 9, 2), ev(82, 7, 2), ev(84, 5, 4), ev(88, 4, 2), ev(90, 5, 2), ev(92, 7, 4),
    ev(96, 7, 2), ev(98, 9, 2), ev(100, 11, 4), ev(104, 9, 2), ev(106, 7, 2), ev(108, 5, 4),
    ev(112, 4, 4), ev(116, 2, 2), ev(118, 0, 2), ev(120, 0, 8),
  ],
};

// EMERALD DEPTHS — 96, C phrygian. Deep and dark: sub bass, off-beat
// snares, plucked minor-second hook, murky filter.
const emerald = {
  id: 'emerald', name: 'Emerald Deep', kind: 'sector',
  bpm: 96, scale: { root: 48, mode: 'phrygian' },
  timbre: { osc: 'sawtooth', detune: 0, cutoff: 700, attack: 0.005, decay: 0.25 },
  bass: bar([[0, 0, 6], [8, 1, 2], [10, 0, 5]]),
  arp: { degrees: [0, 1, 0, 4], step: 4, offset: 2 },
  pad: [{ deg: 0, len: 16 }, { deg: 1, len: 16 }],
  drums: { kick: [0, 10], snare: [6, 14], hat: [0, 4, 8, 12] },
  fill: { kick: [0, 12], snare: [8, 11, 14], hat: [0, 4, 8, 12] },
  hook: [
    ev(0, 1, 3), ev(4, 0, 3), ev(8, 1, 3), ev(12, 0, 4),
    ev(16, 4, 4), ev(20, 3, 4), ev(24, 1, 8),
    ev(32, 1, 3), ev(36, 0, 3), ev(40, 5, 3), ev(44, 4, 4),
    ev(48, 3, 4), ev(52, 1, 4), ev(56, 0, 8),
    ev(64, 8, 4), ev(68, 7, 4), ev(72, 5, 6),
    ev(80, 4, 4), ev(84, 3, 4), ev(88, 1, 8),
    ev(96, 1, 3), ev(100, 0, 3), ev(104, 1, 3), ev(108, 3, 4),
    ev(112, 4, 4), ev(116, 1, 4), ev(120, 0, 8),
  ],
};

// AMBER WASTES — 138, D minor. Driving and gritty: galloping bass,
// distorted-ish saw, punchy square lead, four-on-floor.
const amber = {
  id: 'amber', name: 'Amber Grind', kind: 'sector',
  bpm: 138, scale: { root: 50, mode: 'aeolian' },
  timbre: { osc: 'square', detune: 4, cutoff: 2600, attack: 0.005, decay: 0.15 },
  bass: bar(GALLOP.map((s) => [s, s === 15 ? 4 : 0, 1])),
  arp: { degrees: [0, 4, 7, 4], step: 1 },
  pad: [{ deg: 0, len: 16 }, { deg: 4, len: 16 }],
  drums: { kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
  fill: { kick: [0, 4, 8, 10, 12], snare: [12, 13, 14, 15], hat: SIXTEENTHS },
  hook: [
    ev(0, 0, 1), ev(1, 0, 1), ev(2, 0, 2), ev(4, 3, 1), ev(5, 3, 1), ev(6, 4, 2),
    ev(8, 0, 1), ev(9, 0, 1), ev(10, 0, 2), ev(12, 7, 4),
    ev(16, 0, 1), ev(17, 0, 1), ev(18, 0, 2), ev(20, 3, 1), ev(21, 3, 1), ev(22, 5, 2),
    ev(24, 7, 2), ev(26, 5, 2), ev(28, 4, 4),
    ev(32, 0, 1), ev(33, 0, 1), ev(34, 0, 2), ev(36, 3, 1), ev(37, 3, 1), ev(38, 4, 2),
    ev(40, 5, 1), ev(41, 5, 1), ev(42, 7, 2), ev(44, 8, 4),
    ev(48, 7, 2), ev(50, 5, 2), ev(52, 4, 2), ev(54, 3, 2), ev(56, 2, 2), ev(58, 1, 2),
    ev(60, 0, 4),
    ev(64, 4, 1), ev(65, 4, 1), ev(66, 4, 2), ev(68, 7, 1), ev(69, 7, 1), ev(70, 8, 2),
    ev(72, 9, 2), ev(74, 8, 2), ev(76, 7, 4),
    ev(80, 5, 1), ev(81, 5, 1), ev(82, 5, 2), ev(84, 9, 2), ev(86, 7, 2),
    ev(88, 5, 1), ev(89, 5, 1), ev(90, 4, 2), ev(92, 3, 4),
    ev(96, 7, 1), ev(97, 7, 1), ev(98, 8, 2), ev(100, 9, 1), ev(101, 9, 1), ev(102, 11, 2),
    ev(104, 9, 2), ev(106, 7, 2), ev(108, 5, 4),
    ev(112, 4, 2), ev(114, 3, 2), ev(116, 1, 2), ev(118, 0, 2), ev(120, 0, 8),
  ],
};

// GATEKEEPER — 148, A minor. Twin alternating-hue motifs, march-like.
const gate = {
  id: 'gate', name: 'Gatekeeper', kind: 'boss',
  bpm: 148, scale: { root: 57, mode: 'aeolian' },
  timbre: { osc: 'sawtooth', detune: 14, cutoff: 2400, attack: 0.01, decay: 0.3 },
  bass: bar([[0, 0, 3], [4, 0, 1], [8, 0, 3], [12, 4, 1]]),
  arp: { degrees: [0, 4, 0, 4, 3, 7, 3, 7], step: 2 },
  pad: [{ deg: 0, len: 16 }, { deg: 3, len: 16 }, { deg: 7, len: 16 }],
  drums: { kick: [0, 8], snare: [0, 2, 4, 6, 8, 10, 12, 14], hat: [] },
  fill: { kick: [0, 4, 8, 12], snare: [8, 10, 12, 13, 14, 15], hat: [] },
  hook: [
    ev(0, 0, 2), ev(2, 0, 2), ev(4, 4, 4), ev(8, 0, 2), ev(10, 4, 2), ev(12, 7, 4),
    ev(16, 3, 2), ev(18, 3, 2), ev(20, 7, 4), ev(24, 3, 2), ev(26, 7, 2), ev(28, 10, 4),
    ev(32, 0, 2), ev(34, 0, 2), ev(36, 4, 4), ev(40, 5, 4), ev(44, 4, 4),
    ev(48, 7, 4), ev(52, 4, 2), ev(54, 3, 2), ev(56, 0, 8),
    ev(64, 0, 2), ev(66, 0, 2), ev(68, 4, 4), ev(72, 7, 2), ev(74, 8, 2), ev(76, 7, 4),
    ev(80, 3, 2), ev(82, 3, 2), ev(84, 7, 4), ev(88, 10, 2), ev(90, 9, 2), ev(92, 7, 4),
    ev(96, 4, 2), ev(98, 5, 2), ev(100, 7, 2), ev(102, 8, 2), ev(104, 10, 4), ev(108, 12, 4),
    ev(112, 10, 2), ev(114, 8, 2), ev(116, 7, 2), ev(118, 5, 2), ev(120, 4, 2),
    ev(122, 3, 2), ev(124, 0, 4),
  ],
};

// IRON CHOIR — 152, E minor. Chugging minor riff, tolling low hits
// (the kicks at 0 and 8 are the tolls — long decay in the engine).
const warden = {
  id: 'warden', name: 'Iron Choir', kind: 'boss',
  bpm: 152, scale: { root: 52, mode: 'aeolian' },
  timbre: { osc: 'sawtooth', detune: 8, cutoff: 1400, attack: 0.01, decay: 0.2 },
  bass: bar([[0, 0, 1], [2, 0, 1], [4, 0, 1], [6, 0, 1], [8, 0, 1],
    [10, 3, 1], [12, 1, 1], [14, 0, 1]]),
  arp: { degrees: [0, 0, 3, 0], step: 2 },
  pad: [{ deg: 0, len: 16 }, { deg: 4, len: 16 }],
  drums: { kick: [0, 8], snare: [4, 12], hat: [2, 6, 10, 14] },
  fill: { kick: [8, 10, 12, 14], snare: [4, 12], hat: [] },
  hook: [
    ev(0, 0, 1), ev(2, 0, 1), ev(4, 0, 1), ev(6, 0, 1),
    ev(8, 3, 1), ev(10, 3, 1), ev(12, 1, 1), ev(14, 0, 2),
    ev(16, 0, 1), ev(18, 0, 1), ev(20, 0, 1), ev(22, 0, 1),
    ev(24, 5, 1), ev(26, 3, 1), ev(28, 1, 1), ev(30, 0, 2),
    ev(32, 0, 1), ev(33, 0, 1), ev(34, 0, 1), ev(36, 0, 1), ev(37, 0, 1), ev(38, 0, 1),
    ev(40, 3, 1), ev(42, 3, 1), ev(44, 4, 2), ev(46, 3, 2),
    ev(48, 1, 2), ev(50, 0, 2), ev(52, 0, 4), ev(56, 0, 8),
    ev(64, 0, 1), ev(66, 0, 1), ev(68, 0, 1), ev(70, 0, 1),
    ev(72, 3, 1), ev(74, 3, 1), ev(76, 5, 1), ev(78, 5, 1),
    ev(80, 6, 2), ev(82, 5, 2), ev(84, 3, 2), ev(86, 1, 2), ev(88, 0, 4),
    ev(96, 7, 2), ev(98, 5, 2), ev(100, 3, 2), ev(102, 1, 2),
    ev(104, 0, 1), ev(105, 0, 1), ev(106, 0, 1), ev(108, 3, 1), ev(110, 3, 1),
    ev(112, 1, 2), ev(114, 0, 2), ev(116, 0, 4), ev(120, 0, 8),
  ],
};

// QUEEN'S SWARM — 156, A minor. Restless 16th-note swarm arp, rising
// lines that keep climbing.
const hive = {
  id: 'hive', name: "Queen's Swarm", kind: 'boss',
  bpm: 156, scale: { root: 57, mode: 'aeolian' },
  timbre: { osc: 'square', detune: 20, cutoff: 3000, attack: 0.005, decay: 0.1 },
  bass: bar([[0, 0, 1], [2, 0, 1], [4, 4, 1], [6, 0, 1], [8, 2, 1], [10, 0, 1],
    [12, 4, 1], [14, 2, 1]]),
  arp: { degrees: [0, 2, 4, 6, 7, 6, 4, 2], step: 1 },
  pad: [{ deg: 0, len: 16 }, { deg: 2, len: 16 }, { deg: 4, len: 16 }],
  drums: { kick: [0, 6, 8, 14], snare: [4, 12], hat: SIXTEENTHS },
  fill: { kick: [0, 4, 8, 12], snare: [12, 13, 14, 15], hat: SIXTEENTHS },
  hook: [
    ev(0, 0, 1), ev(1, 2, 1), ev(2, 4, 1), ev(3, 2, 1),
    ev(4, 0, 1), ev(5, 2, 1), ev(6, 4, 1), ev(7, 5, 1),
    ev(8, 4, 1), ev(9, 5, 1), ev(10, 7, 1), ev(11, 5, 1),
    ev(12, 4, 1), ev(13, 2, 1), ev(14, 0, 2),
    ev(16, 1, 1), ev(17, 3, 1), ev(18, 5, 1), ev(19, 3, 1), ev(20, 1, 1), ev(22, 3, 1),
    ev(24, 6, 1), ev(25, 5, 1), ev(26, 4, 1), ev(27, 3, 1), ev(28, 2, 2), ev(30, 1, 2),
    ev(32, 0, 1), ev(33, 0, 1), ev(34, 4, 1), ev(35, 4, 1),
    ev(36, 7, 1), ev(37, 7, 1), ev(38, 5, 1), ev(39, 5, 1),
    ev(40, 9, 1), ev(41, 7, 1), ev(42, 5, 1), ev(43, 4, 1),
    ev(44, 5, 2), ev(46, 4, 2), ev(48, 2, 4), ev(52, 0, 4),
    ev(56, 0, 1), ev(57, 2, 1), ev(58, 4, 1), ev(59, 6, 1),
    ev(60, 7, 1), ev(61, 6, 1), ev(62, 4, 1), ev(63, 2, 1),
    ev(64, 0, 1), ev(65, 2, 1), ev(66, 4, 1), ev(67, 6, 1),
    ev(68, 7, 2), ev(70, 9, 2), ev(72, 11, 2), ev(74, 9, 2), ev(76, 7, 4),
    ev(80, 4, 1), ev(81, 5, 1), ev(82, 7, 1), ev(83, 9, 1),
    ev(84, 10, 2), ev(86, 9, 2), ev(88, 7, 1), ev(89, 6, 1), ev(90, 5, 1), ev(91, 4, 1),
    ev(92, 2, 2), ev(94, 0, 2),
    ev(96, 2, 1), ev(97, 4, 1), ev(98, 5, 1), ev(99, 7, 1),
    ev(100, 9, 1), ev(101, 8, 1), ev(102, 7, 1), ev(103, 5, 1),
    ev(104, 4, 1), ev(105, 5, 1), ev(106, 7, 1), ev(107, 8, 1),
    ev(108, 9, 2), ev(110, 7, 2), ev(112, 5, 2), ev(114, 4, 2),
    ev(116, 2, 2), ev(118, 0, 2), ev(120, 0, 4), ev(124, 4, 4),
  ],
};

// TWIN UMBRA — 144, F phrygian (ECLIPSE, v5-M8). The two orbs' duel in
// sound: every phrase CALLS on the root and answers on the phrygian
// flat-second — the minor second is the tension between the hues. Deep
// saw lead, wide detune, march-snare verse.
const eclipse = {
  id: 'eclipse', name: 'Twin Umbra', kind: 'boss',
  bpm: 144, scale: { root: 53, mode: 'phrygian' },
  timbre: { osc: 'sawtooth', detune: 12, cutoff: 2000, attack: 0.01, decay: 0.35 },
  bass: bar([[0, 0, 3], [4, 0, 1], [8, 1, 3], [12, 0, 1]]),
  arp: { degrees: [0, 3, 7, 3, 1, 3, 7, 10], step: 2 },
  pad: [{ deg: 0, len: 16 }, { deg: 3, len: 16 }, { deg: 8, len: 16 }],
  drums: { kick: [0, 6, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
  fill: { kick: [0, 4, 8, 12], snare: [10, 12, 13, 14, 15], hat: [] },
  hook: [
    ev(0, 0, 2), ev(2, 0, 2), ev(4, 4, 4), ev(8, 1, 2), ev(10, 0, 2), ev(12, 4, 4),
    ev(16, 0, 2), ev(18, 0, 2), ev(20, 3, 4), ev(24, 1, 2), ev(26, 0, 2), ev(28, 3, 4),
    ev(32, 4, 2), ev(34, 4, 2), ev(36, 7, 4), ev(40, 4, 2), ev(42, 3, 2), ev(44, 1, 4),
    ev(48, 0, 4), ev(52, 1, 4), ev(56, 0, 8),
    ev(64, 7, 2), ev(66, 7, 2), ev(68, 8, 4), ev(72, 7, 2), ev(74, 4, 2), ev(76, 3, 4),
    ev(80, 7, 2), ev(82, 7, 2), ev(84, 10, 4), ev(88, 8, 2), ev(90, 7, 2), ev(92, 4, 4),
    ev(96, 3, 2), ev(98, 4, 2), ev(100, 7, 2), ev(102, 8, 2), ev(104, 10, 4), ev(108, 12, 4),
    ev(112, 10, 2), ev(114, 8, 2), ev(116, 7, 2), ev(118, 4, 2), ev(120, 1, 4), ev(124, 0, 4),
  ],
};

// WARP BOUND — 150, G dorian (THE LOOM, v5-M8). A weaving machine: a
// 16th-note arp that never stops crossing itself over an even 8th drive,
// square lead, busy hats like a shuttle running its row.
const loom = {
  id: 'loom', name: 'Warp Bound', kind: 'boss',
  bpm: 150, scale: { root: 55, mode: 'dorian' },
  timbre: { osc: 'square', detune: 8, cutoff: 2600, attack: 0.005, decay: 0.18 },
  bass: bar([[0, 0, 1], [2, 0, 1], [4, 3, 1], [6, 0, 1],
    [8, 5, 1], [10, 0, 1], [12, 3, 1], [14, 2, 1]]),
  arp: { degrees: [0, 2, 4, 7, 9, 7, 4, 2], step: 1 },
  pad: [{ deg: 0, len: 16 }, { deg: 4, len: 16 }, { deg: 9, len: 16 }],
  drums: { kick: [0, 4, 8, 10, 12], snare: [4, 12], hat: SIXTEENTHS },
  fill: { kick: [8, 10, 12, 14], snare: [4, 12], hat: SIXTEENTHS },
  hook: [
    ev(0, 0, 1), ev(1, 2, 1), ev(2, 4, 1), ev(3, 2, 1),
    ev(4, 0, 1), ev(5, 2, 1), ev(6, 4, 1), ev(7, 6, 1),
    ev(8, 7, 2), ev(10, 6, 2), ev(12, 4, 4),
    ev(16, 5, 1), ev(17, 4, 1), ev(18, 5, 1), ev(19, 7, 1),
    ev(20, 9, 2), ev(22, 7, 2), ev(24, 5, 4),
    ev(32, 0, 1), ev(33, 2, 1), ev(34, 4, 1), ev(35, 5, 1),
    ev(36, 7, 1), ev(37, 6, 1), ev(38, 7, 1), ev(39, 9, 1),
    ev(40, 10, 2), ev(42, 9, 2), ev(44, 7, 4),
    ev(48, 4, 2), ev(50, 5, 2), ev(52, 7, 2), ev(54, 9, 2),
    ev(56, 11, 4), ev(60, 9, 4),
    ev(64, 12, 2), ev(66, 11, 2), ev(68, 9, 2), ev(70, 7, 2),
    ev(72, 5, 4), ev(76, 7, 4),
    ev(80, 4, 1), ev(81, 5, 1), ev(82, 7, 1), ev(83, 9, 1),
    ev(84, 10, 2), ev(86, 12, 2), ev(88, 11, 4),
    ev(96, 9, 1), ev(97, 7, 1), ev(98, 5, 1), ev(99, 4, 1),
    ev(100, 5, 2), ev(102, 7, 2), ev(104, 9, 4),
    ev(112, 7, 2), ev(114, 5, 2), ev(116, 4, 2), ev(118, 2, 2),
    ev(120, 0, 8),
  ],
};

// SILVER ANSWER — 128, C# aeolian (MIRROR SENTINEL, v5-M8 task 3). The
// shield's trick in sound: every phrase CALLS low and ANSWERS itself a
// third higher — the reflection is the melody. Cool triangle lead, eighth
// shimmer, a mirrored second half answering the first bar for bar.
const mirror = {
  id: 'mirror', name: 'Silver Answer', kind: 'boss',
  bpm: 128, scale: { root: 49, mode: 'aeolian' },
  timbre: { osc: 'triangle', detune: 8, cutoff: 2400, attack: 0.012, decay: 0.6 },
  bass: bar([[0, 0, 5], [8, 4, 3], [12, 2, 3]]),
  arp: { degrees: [0, 4, 7, 11, 7, 4], step: 2 },
  pad: [{ deg: 0, len: 16 }, { deg: 4, len: 16 }, { deg: 9, len: 16 }],
  drums: { kick: [0, 6, 8, 14], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
  fill: { kick: [0, 4, 8, 12], snare: [10, 12, 13, 14, 15], hat: [] },
  hook: [
    ev(0, 0, 4), ev(4, 2, 2), ev(6, 4, 2), ev(8, 7, 4), ev(12, 4, 4),
    ev(16, 0, 4), ev(20, 2, 2), ev(22, 4, 2), ev(24, 9, 4), ev(28, 7, 4),
    ev(32, 4, 2), ev(34, 4, 2), ev(36, 7, 4), ev(40, 5, 4), ev(44, 4, 4),
    ev(48, 2, 4), ev(52, 4, 4), ev(56, 7, 4), ev(60, 9, 4),
    ev(64, 7, 2), ev(66, 9, 2), ev(68, 11, 4), ev(72, 9, 4), ev(76, 7, 4),
    ev(80, 5, 4), ev(84, 7, 4), ev(88, 4, 8),
    ev(96, 0, 2), ev(98, 2, 2), ev(100, 4, 4), ev(104, 2, 4), ev(108, 0, 4),
    ev(112, 4, 4), ev(116, 2, 4), ev(120, 0, 8),
  ],
};

// COPPER COIL — 158, E dorian (COIL SERPENT, v5-M8 task 3). A drive that
// never lifts: a 16th-note bass gallop under a slithering square lead
// that climbs and falls like the body winding. The fastest boss tempo —
// the fight's speed ramp in sound.
const coil = {
  id: 'coil', name: 'Copper Coil', kind: 'boss',
  bpm: 158, scale: { root: 52, mode: 'dorian' },
  timbre: { osc: 'square', detune: 10, cutoff: 2800, attack: 0.005, decay: 0.16 },
  bass: bar([[0, 0, 1], [2, 0, 1], [4, 3, 1], [6, 0, 1],
    [8, 4, 1], [10, 0, 1], [12, 2, 1], [14, 6, 1]]),
  arp: { degrees: [0, 2, 4, 6, 4, 2], step: 1 },
  pad: [{ deg: 0, len: 16 }, { deg: 3, len: 16 }, { deg: 6, len: 16 }],
  drums: { kick: [0, 3, 6, 8, 11, 14], snare: [4, 12], hat: SIXTEENTHS },
  fill: { kick: [0, 4, 8, 10, 12, 14], snare: [4, 12], hat: SIXTEENTHS },
  hook: [
    ev(0, 0, 2), ev(2, 1, 2), ev(4, 2, 2), ev(6, 1, 2),
    ev(8, 0, 2), ev(10, 2, 2), ev(12, 4, 4),
    ev(16, 5, 2), ev(18, 4, 2), ev(20, 5, 2), ev(22, 6, 2),
    ev(24, 7, 4), ev(28, 5, 4),
    ev(32, 4, 2), ev(34, 5, 2), ev(36, 4, 2), ev(38, 2, 2),
    ev(40, 0, 2), ev(42, 2, 2), ev(44, 4, 4),
    ev(48, 6, 2), ev(50, 7, 2), ev(52, 9, 4), ev(56, 7, 4),
    ev(64, 9, 2), ev(66, 7, 2), ev(68, 6, 4), ev(72, 4, 4), ev(76, 2, 4),
    ev(80, 0, 2), ev(82, 1, 2), ev(84, 2, 2), ev(86, 4, 2),
    ev(88, 5, 4), ev(92, 4, 4),
    ev(96, 2, 2), ev(98, 4, 2), ev(100, 5, 4), ev(104, 4, 4), ev(108, 2, 4),
    ev(112, 0, 4), ev(116, 2, 4), ev(120, 0, 8),
  ],
};

// GRAND FERMATA — 132, D dorian (THE CONDUCTOR, v5-M8 task 4). The theme
// that COUNTS THE FIGHT: a long root STAB on the downbeat of every hook
// bar-one under a baton-like 8th arp, a kick that lands on beat 1 and
// lifts the bar — the strong bar-1 accent every volley rides.
const conductor = {
  id: 'conductor', name: 'Grand Fermata', kind: 'boss',
  bpm: 132, scale: { root: 50, mode: 'dorian' },
  timbre: { osc: 'square', detune: 6, cutoff: 2400, attack: 0.006, decay: 0.26 },
  bass: bar([[0, 0, 3], [6, 0, 1], [8, 4, 3], [14, 2, 1]]),
  arp: { degrees: [0, 4, 7, 4, 2, 4, 7, 9], step: 2 },
  pad: [{ deg: 0, len: 16 }, { deg: 4, len: 16 }, { deg: 7, len: 16 }],
  drums: { kick: [0, 6, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
  fill: { kick: [0, 4, 8, 10, 12, 14], snare: [12, 13, 14, 15], hat: [] },
  hook: [
    ev(0, 0, 4), ev(4, 4, 2), ev(6, 7, 2), ev(8, 4, 4), ev(12, 2, 4),
    ev(16, 0, 4), ev(20, 2, 2), ev(22, 4, 2), ev(24, 7, 4), ev(28, 4, 4),
    ev(32, 5, 2), ev(34, 4, 2), ev(36, 2, 4), ev(40, 0, 4), ev(44, 2, 4),
    ev(48, 4, 2), ev(50, 5, 2), ev(52, 7, 4), ev(56, 9, 4), ev(60, 7, 4),
    ev(64, 0, 4), ev(68, 2, 2), ev(70, 4, 2), ev(72, 5, 4), ev(76, 4, 4),
    ev(80, 2, 2), ev(82, 4, 2), ev(84, 7, 4), ev(88, 4, 4), ev(92, 2, 4),
    ev(96, 0, 2), ev(98, 2, 2), ev(100, 4, 4), ev(104, 7, 4), ev(108, 9, 4),
    ev(112, 7, 2), ev(114, 5, 2), ev(116, 4, 4), ev(120, 2, 4), ev(124, 0, 4),
  ],
};

/** The four sector themes, in palette-cycle order (src/logic/sectors.js). */
export const SECTOR_THEMES = [azure, rose, emerald, amber];
/** The boss themes, keyed by boss id (src/logic/bosses.js). */
export const BOSS_THEMES = {
  twinGate: gate, warden, hiveQueen: hive, eclipse, loom, mirror, coil,
  conductor,
};
/** Boss id → boss theme id, following the BOSS_ROTATION. */
export const BOSS_THEME_FOR_BOSS = {
  twinGate: 'gate', warden: 'warden', hiveQueen: 'hive',
  eclipse: 'eclipse', loom: 'loom', mirror: 'mirror', coil: 'coil',
  conductor: 'conductor',
};
/** Every track by id — the engine's lookup table. */
export const TRACKS = Object.fromEntries(
  [...SECTOR_THEMES, gate, warden, hive, eclipse, loom, mirror, coil,
    conductor].map((t) => [t.id, t]));

/**
 * The sector theme id for a sector: the four themes cycle with the
 * palettes (sector 1 → azure, 5 → azure again). Hostile → sector 1.
 * @param {number} sector 1-based
 * @returns {string} a SECTOR_THEMES id
 */
export function themeForSector(sector) {
  const s = Number.isFinite(sector) ? Math.max(1, Math.floor(sector)) : 1;
  return SECTOR_THEMES[(s - 1) % SECTOR_THEMES.length].id;
}

// --- selection ----------------------------------------------------------------------

/**
 * The section ids a track plays, in order (A → B → A′). Unknown track
 * → [] (the scene can't switch to a track that doesn't exist). Pure.
 * @param {string} trackId
 * @returns {string[]}
 */
export function sectionOrder(trackId) {
  return Object.prototype.hasOwnProperty.call(TRACKS, trackId)
    ? SECTIONS.map((s) => s.id) : [];
}

/**
 * What a run wave plays (DESIGN v4-M12): the sector theme with the
 * wave-in-sector layers and the sector 5+ twist, or — on a boss wave —
 * the rotating boss theme at full layers (bosses land on the sector's
 * 5th wave; the rotation is the same one the hp scaling uses). Bosses
 * never twist. Hostile wave → wave 1. `trackId` is the theme id (the
 * TRACKS lookup key); `kind` says which table it came from.
 * @param {number} wave 1-based wave number
 * @param {boolean} isBoss the wave is a boss wave
 * @returns {{trackId: string, kind: 'sector'|'boss', themeId: string,
 *   waveInSector: number, layers: string[], bpm: number,
 *   twist: {bpmDelta: number, extraLayer: ?string}}}
 */
export function trackForRunWave(wave, isBoss) {
  const w = Math.max(1, Math.floor(Number.isFinite(wave) ? wave : 1));
  const sector = sectorFor(w);
  const boss = !!isBoss;
  const bossRotationId = BOSS_ROTATION[(sector - 1) % BOSS_ROTATION.length];
  const themeId = boss
    ? (BOSS_THEME_FOR_BOSS[bossRotationId] ?? 'gate')
    : themeForSector(sector);
  const waveInSector = boss ? SECTOR_WAVES : ((w - 1) % SECTOR_WAVES) + 1;
  const twist = boss
    ? { bpmDelta: 0, extraLayer: null }
    : twistForSector(sector);
  return {
    trackId: themeId,
    kind: boss ? 'boss' : 'sector',
    themeId,
    waveInSector,
    layers: boss ? [...LAYER_ORDER] : layersForWaveInSector(waveInSector),
    bpm: TRACKS[themeId].bpm + twist.bpmDelta,
    twist,
  };
}

// --- stings ----------------------------------------------------------------------------

/** The sting ids (DESIGN v4-M12): warning, victory + three short ones. */
export const STING_IDS = ['warning', 'victory', 'waveClear', 'newBest', 'gameOver'];

/**
 * The stings: `offsets` are semitones above the key root, `stepLen` the
 * note length in steps, `durMs` the DESIGN-specified duration. CONVENTION:
 * a sting plays in the key of whatever is playing — the engine adds the
 * CURRENT root (degreeToMidi-style, or plain offsets over the root) and
 * switches back to the track on the next bar line. Pure data.
 *
 * v5-M6: `waveClear` carries a `pad` spec — a two-chord pad swell with a
 * soft low-passed pluck, replacing the old bright triangle
 * root-fifth-octave ping (playtest: "a kind of terrible ping noise").
 * src/audio/Music.js renders `pad` stings through that spec instead of the
 * generic sequencer: nothing much above ~2.5 kHz (the low-pass sits at
 * 1.5 kHz), every voice attacks over ≥ 30 ms, and the peaks are well under
 * an enemy kill (PEAKS.sting's 0.3). The `offsets`/`stepLen` fields stay
 * (the seam's contract and the tests read them); the pad renderer owns
 * playback. Pure data — tests/soundtrack.test.js pins the shape.
 */
export const STINGS = {
  warning: { id: 'warning', durMs: 1200, osc: 'square', stepLen: 3, offsets: [0, 6, 0, 6] },
  victory: { id: 'victory', durMs: 1800, osc: 'square', stepLen: 4, offsets: [0, 4, 7, 12] },
  waveClear: {
    id: 'waveClear', durMs: 750, osc: 'triangle', stepLen: 3,
    offsets: [0, 3, 7], // the tonic triad (kept for the seam contract)
    pad: {
      osc: 'triangle',
      cutoffHz: 1500, // low-passed swell: no content worth hearing above it
      peak: 0.13, // per-chord total — quieter than an enemy kill (0.3)
      attackS: 0.04, // ≥ 30 ms soft swell, never a percussive ping
      chords: [
        { atS: 0, offsets: [-12, -9, -5] }, // i triad an octave down (root, m3, 5)
        { atS: 0.32, offsets: [-4, 0, 3] }, // VI (relative major) swells over it
      ],
      pluck: { atS: 0.32, offset: 12, cutoffHz: 900, peak: 0.11, decayS: 0.16 },
    },
  },
  newBest: { id: 'newBest', durMs: 900, osc: 'triangle', stepLen: 2, offsets: [0, 4, 7, 12, 16] },
  gameOver: { id: 'gameOver', durMs: 1500, osc: 'sawtooth', stepLen: 5, offsets: [12, 10, 7, 3, 0] },
};

/**
 * A sting ready to play in a given key: the sting data plus the root the
 * engine adds to every offset. Unknown id → null; hostile root → A3 (57).
 * Pure — tested.
 * @param {string} stingId
 * @param {number} rootMidi the MIDI root of whatever is playing
 * @returns {?object}
 */
export function transposeSting(stingId, rootMidi) {
  const st = Object.prototype.hasOwnProperty.call(STINGS, stingId)
    ? STINGS[stingId] : null;
  if (!st) return null;
  return { ...st, root: Number.isFinite(rootMidi) ? rootMidi : 57 };
}

// --- scale discipline ------------------------------------------------------------------

/**
 * The validator: is every note of a track well-formed AND inside its
 * scale? By construction a degree always resolves to a scale tone
 * (scaleSemisFor wraps), so this checks the DATA can only produce scale
 * tones: every degree/step/len an integer, hook events in range, sorted,
 * non-overlapping, and the drums/timbre/sections present. Unknown id →
 * false. Pure — the tests assert every track passes.
 * @param {string} trackId
 * @returns {boolean}
 */
export function allNotesInScale(trackId) {
  const t = Object.prototype.hasOwnProperty.call(TRACKS, trackId)
    ? TRACKS[trackId] : null;
  if (!t) return false;
  if (!Object.prototype.hasOwnProperty.call(MODES, t.scale.mode)) return false;
  if (!Number.isFinite(t.scale.root) || !Number.isFinite(t.bpm) || t.bpm <= 0) {
    return false;
  }
  const int = (x) => Number.isFinite(x) && Math.floor(x) === x;
  const posInt = (x) => int(x) && x >= 1;
  const timbreOk = t.timbre
    && ['triangle', 'sine', 'sawtooth', 'square'].includes(t.timbre.osc)
    && Number.isFinite(t.timbre.detune)
    && Number.isFinite(t.timbre.cutoff) && t.timbre.cutoff > 0
    && Number.isFinite(t.timbre.attack) && t.timbre.attack >= 0
    && Number.isFinite(t.timbre.decay) && t.timbre.decay > 0;
  const bassOk = Array.isArray(t.bass) && t.bass.length === STEPS_PER_BAR
    && t.bass.every((s) => s === null || (int(s.deg) && posInt(s.len)));
  const arpOk = t.arp && posInt(t.arp.step) && Array.isArray(t.arp.degrees)
    && t.arp.degrees.length > 0 && t.arp.degrees.every(int)
    && (t.arp.offset === undefined || int(t.arp.offset));
  const padOk = Array.isArray(t.pad) && t.pad.length > 0
    && t.pad.every((e) => int(e.deg) && posInt(e.len));
  const drumOk = (d) => d && ['kick', 'snare', 'hat'].every((k) =>
    Array.isArray(d[k]) && d[k].every((s) => int(s) && s >= 0 && s < STEPS_PER_BAR));
  const hookOk = Array.isArray(t.hook) && t.hook.length > 0
    && t.hook.every((e) => Array.isArray(e) && e.length === 3
      && int(e[0]) && int(e[1]) && posInt(e[2])
      && e[0] >= 0 && e[0] < HOOK_STEPS && e[0] + e[2] <= HOOK_STEPS)
    && t.hook.every((e, i) => i === 0
      || (e[0] >= t.hook[i - 1][0] + t.hook[i - 1][2]));
  // v5-M6 optional fields: chords + swing (absent = the v4 behavior).
  const chordsOk = t.chords === undefined
    || (t.chords && posInt(t.chords.barsPerChord)
      && Array.isArray(t.chords.prog) && t.chords.prog.length > 0
      && t.chords.prog.every((c) => Array.isArray(c) && c.length > 0
        && c.every(int)));
  const swingOk = t.swing === undefined
    || (Number.isFinite(t.swing) && t.swing > 0.5 && t.swing <= 2 / 3);
  return timbreOk && bassOk && arpOk && padOk && drumOk(t.drums)
    && drumOk(t.fill) && hookOk && chordsOk && swingOk;
}