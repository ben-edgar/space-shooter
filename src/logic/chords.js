// Chord progressions, swing and humanized timing for the v5-M6 music
// engine. PURE — no Web Audio, no Phaser, no DOM (tests/chords.test.js).
//
// The v4 soundtrack data (src/logic/soundtrack.js) is mostly monophonic
// lead lines with a fixed pad per bar. v5-M6 gives the engine CHORDS: a
// progression of scale-degree triads under which the pad voices and the
// bass play (the bass FOLLOWS the chords). Tracks without `chords` render
// exactly as they did in v4 — the old data keeps working.
//
// Three things live here:
// - chordForBar(): which chord of the progression sounds in a given bar;
// - swingDelayS(): the swing-ratio time shift the scheduler applies to
//   off-beat 16th steps (per-track `swing` field);
// - humanJitter(): small, DETERMINISTIC timing/velocity humanization,
//   seeded purely from (track id, wave, step) so it never depends on how
//   long the engine has been running — ?seed= stays reproducible.

import { makeRng } from './rng.js';

/**
 * The chord sounding in a bar of a track's progression.
 * `chords` data: { barsPerChord: positive int, prog: [[deg, ...], ...] }
 * — one chord per `barsPerChord` bars, cycling through `prog`. Degrees
 * are scale degrees (resolved by the engine via scaleSemisFor, so they
 * always land in the track's mode).
 * Missing/hostile data → null (the track renders its v4 pad/bass lines).
 * @param {?{barsPerChord: number, prog: number[][]}} chords the track's data
 * @param {number} bar absolute bar index within the track
 * @returns {?number[]} the chord's scale degrees, or null
 */
export function chordForBar(chords, bar) {
  if (!chords || !Array.isArray(chords.prog) || chords.prog.length === 0) {
    return null;
  }
  const n = Number.isFinite(chords.barsPerChord)
    ? Math.max(1, Math.floor(chords.barsPerChord)) : 1;
  const b = Number.isFinite(bar) ? Math.floor(bar) : 0;
  const idx = ((Math.floor(b / n) % chords.prog.length) + chords.prog.length)
    % chords.prog.length;
  const chord = chords.prog[idx];
  return Array.isArray(chord) && chord.length > 0 ? chord : null;
}

/**
 * The step of a bar at which the CURRENT chord starts: chords change every
 * `barsPerChord` bars, so within a bar that is always step 0 when the bar
 * begins a chord. Returns the stepInBar where a new chord sounds, or -1
 * when the chord continues from the previous bar (barsPerChord > 1 and the
 * bar is not the chord's first).
 * @param {?{barsPerChord: number, prog: number[][]}} chords
 * @param {number} bar absolute bar index
 * @returns {number} 0..15 stepInBar, or -1 (no new chord this bar)
 */
export function chordStartStepInBar(chords, bar) {
  if (!chords || !Array.isArray(chords.prog) || chords.prog.length === 0) {
    return -1;
  }
  const n = Number.isFinite(chords.barsPerChord)
    ? Math.max(1, Math.floor(chords.barsPerChord)) : 1;
  const b = Number.isFinite(bar) ? Math.floor(bar) : 0;
  return b % n === 0 ? 0 : -1;
}

/**
 * Steps of the chord's length (16th notes) — the bass note / pad swell
 * lasts until the next chord starts.
 * @param {?{barsPerChord: number}} chords
 * @returns {number} steps (>= 16)
 */
export function chordLengthSteps(chords) {
  const n = chords && Number.isFinite(chords.barsPerChord)
    ? Math.max(1, Math.floor(chords.barsPerChord)) : 1;
  return n * 16;
}

// --- swing ----------------------------------------------------------------------

/**
 * The time shift (seconds) a swung 16th-note step gets. `swing` is the
 * per-track ratio: 0.5 (or missing) = dead straight; higher values push
 * every ODD 16th step later (0.58 ≈ a light shuffle, 2/3 ≈ a triplet feel).
 * Even steps never move. Hostile swing → 0. Pure — tested.
 * @param {number} stepInBar 0..15 step position within the bar
 * @param {number} stepDur seconds per 16th step at the track's bpm
 * @param {?number} swing the track's swing ratio
 * @returns {number} extra seconds (>= 0)
 */
export function swingDelayS(stepInBar, stepDur, swing) {
  if (!Number.isFinite(swing) || swing <= 0.5) return 0;
  const s = Number.isFinite(stepInBar) ? Math.floor(stepInBar) : 0;
  if (s % 2 === 0) return 0;
  const d = Number.isFinite(stepDur) && stepDur > 0 ? stepDur : 0;
  // swing 0.5 → 0, swing 0.667 → a third of a step; clamped sane.
  return Math.min(Math.max((swing - 0.5) * 2, 0), 1) * d;
}

// --- deterministic humanization ---------------------------------------------------

/** A tiny stable string hash (djb2) — same string, same number, everywhere. */
function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return h >>> 0;
}

// The jitter spans (v5-M6: "small"): timing never exceeds TIMING_SPAN_S and
// velocity never exceeds VELOCITY_SPAN — the groove stays tight.
export const TIMING_SPAN_S = 0.012; // ≤ 12 ms of feel
export const VELOCITY_SPAN = 0.14; // ≤ 14 % of dynamics

/**
 * A DETERMINISTIC (track, wave, step)-seeded jitter pair for the engine's
 * humanizer: { t, v } both in [-1, 1]. The seed mixes the track id, the
 * wave-in-sector (so a run's waves feel different but reproducible) and
 * the absolute step — never playback history, never wall time — so the
 * same track renders identically under ?seed= on every run. `salt` lets
 * one call site (e.g. arp vs pad) draw its own stream for the same step.
 * Pure — tested.
 * @param {string} trackId
 * @param {number} waveInSector 1-based (0 = menu/unknown)
 * @param {number} step absolute 16th step within the track
 * @param {number} [salt=0] which voice stream this is
 * @returns {{t: number, v: number}} both in [-1, 1]
 */
export function humanJitter(trackId, waveInSector, step, salt = 0) {
  const key = `${trackId}:${waveInSector}:${step}:${salt}`;
  const rng = makeRng((hashString(key) ^ Math.imul(step | 0, 2654435761)) | 0);
  return { t: rng() * 2 - 1, v: rng() * 2 - 1 };
}