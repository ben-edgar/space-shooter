// Arrangement model for v5-M6 Task 3 ("arrangements and finish"). PURE —
// no Web Audio, no Phaser, no DOM: the per-track ARRANGEMENT shapes the
// music engine (src/audio/musicArrangement.js) renders instead of the v4
// fixed 24-bar A/B/A′ loop. The data itself lives in
// src/logic/arrangementData.js; this file is the model, the pure
// selectors and the validator (tests/arrangements.test.js).
//
// MODEL — one arrangement per track:
// - `phrases`: a fixed sequence of 8-BAR phrases (the no-repeat unit).
//   Each phrase: { section, chords, drums, hook, hookAlt?, hookLift?,
//   counter?, arpShift? } —
//   - `section`: a label (intro / A / B / bridge / A′ ...); ≥4 distinct
//     labels per track, ≥64 bars total before any repeat.
//   - `chords`: a key of the arrangement's `chords` map — every phrase,
//     every section, has a chord progression under it (v5-M6 chords).
//   - `drums`: a key of `drumPatterns` (verse / chorus / halfTime; the
//     `fill` plays on the last bar of every phrase on top).
//   - `hook`: a key of `hooks` (2-3 variants per track) or null (an
//     instrumental phrase); `hookAlt`: a list of variant keys the per-wave
//     seed picks between; `hookLift`: the phrase repeats the hook an
//     octave up (the A′ key-lift variation); `counter`: the countermelody
//     plays under the hook; `arpShift`: scale degrees the arp rides up.
// - `chords`: { name: { barsPerChord, prog } } — progressions in scale
//   degrees (resolved through the track's mode by the engine).
// - `hooks`: { name: 128-step event arrays } — the hook variants.
// - `counter`: one 128-step countermelody.
// - `drumPatterns`: { verse, chorus, halfTime, fill } — ≥3 distinct
//   patterns per theme track (the drum kit the scheduler pulls from).
//
// PER-WAVE SEEDING: waveVariation(trackId, wave) draws a small seeded
// variation (the humanize-salt pattern from src/logic/chords.js — seeded
// by (track, wave), never by playback history): which hookAlt variant
// plays and how far each phrase's chord progression is ROTATED, so a long
// run hears different harmony on the same skeleton instead of the same
// 8 bars forever. The rotation only re-orders a progression, so phrases
// stay pairwise distinct (pinned by the tests).

import { makeRng } from './rng.js';
import { ARRANGEMENT_DATA } from './arrangementData.js';

/** Bars per phrase — the unit the no-repeat rule is checked on. */
export const PHRASE_BARS = 8;

/** Sixteenth steps per phrase (the hook grid every hook fits). */
export const PHRASE_STEPS = PHRASE_BARS * 16;

/**
 * The arrangement of a track, or null (v4 fixed-section rendering).
 * @param {string} trackId a TRACKS id, or 'menu'
 * @returns {?object}
 */
export function arrangementFor(trackId) {
  if (typeof trackId !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(ARRANGEMENT_DATA, trackId)
    ? ARRANGEMENT_DATA[trackId] : null;
}

/** Every track id that carries an arrangement. @returns {string[]} */
export function arrangedTrackIds() {
  return Object.keys(ARRANGEMENT_DATA);
}

/**
 * Total bars of one full pass through an arrangement (all phrases).
 * Hostile arrangement → 0. Pure.
 * @param {?object} arr
 * @returns {number}
 */
export function arrangementTotalBars(arr) {
  if (!arr || !Array.isArray(arr.phrases)) return 0;
  return arr.phrases.length * PHRASE_BARS;
}

/**
 * The phrase sounding at an absolute bar of the arrangement (wraps every
 * totalBars bars; hostile bars wrap safely). Pure — tested.
 * @param {object} arr
 * @param {number} bar absolute 0-based bar within the track
 * @returns {{index: number, phrase: object, barInPhrase: number}}
 */
export function phraseAt(arr, bar) {
  const phrases = arr && Array.isArray(arr.phrases) ? arr.phrases : [];
  if (phrases.length === 0) return { index: 0, phrase: null, barInPhrase: 0 };
  const total = phrases.length * PHRASE_BARS;
  const b = Number.isFinite(bar) ? Math.floor(bar) : 0;
  const w = ((b % total) + total) % total;
  const index = Math.floor(w / PHRASE_BARS);
  return {
    index,
    phrase: phrases[index],
    barInPhrase: w % PHRASE_BARS,
  };
}

/**
 * The section label at an absolute bar (the seam's section report).
 * Pure — tested. Unknown → null.
 * @param {object} arr
 * @param {number} bar
 * @returns {?string}
 */
export function sectionIdAtBar(arr, bar) {
  const { phrase } = phraseAt(arr, bar);
  return phrase && typeof phrase.section === 'string' ? phrase.section : null;
}

/** A tiny stable string hash (same recipe as chords.js's humanizer salt). */
function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return h >>> 0;
}

/**
 * The PER-WAVE seeded variation of an arrangement: `alt` picks between a
 * phrase's hookAlt variants, `rot` rotates every phrase's chord
 * progression. Deterministic in (trackId, wave) — the same salt pattern
 * the humanizer uses, so ?seed= stays reproducible and a long run does
 * not hear the same 8 bars on repeat. Pure — tested.
 * @param {string} trackId
 * @param {number} wave 1-based wave (0 = menu/unknown)
 * @returns {{alt: number, rot: number}}
 */
export function waveVariation(trackId, wave) {
  const w = Number.isFinite(wave) ? Math.max(0, Math.floor(wave)) : 0;
  const rng = makeRng(hashString(`${trackId}:${w}:arrangement`) | 0);
  rng(); // warm-up: the first draw of this PRNG is the weakest
  return { alt: Math.floor(rng() * 4), rot: Math.floor(rng() * 6) };
}

/**
 * A phrase's chord progression for a wave: the progression, ROTATED by
 * the wave's seed (a rotation re-orders — it can never merge two
 * progressions, so phrase distinctness survives seeding). Pure — tested.
 * @param {object} arr
 * @param {object} phrase a phrases[] entry
 * @param {{rot: number}} variation a waveVariation() result
 * @returns {?{barsPerChord: number, prog: number[][]}}
 */
export function chordsForPhrase(arr, phrase, variation) {
  const prog = phrase && arr && arr.chords
    && Object.prototype.hasOwnProperty.call(arr.chords, phrase.chords)
    ? arr.chords[phrase.chords] : null;
  if (!prog || !Array.isArray(prog.prog) || prog.prog.length === 0) {
    return null;
  }
  const rot = variation && Number.isFinite(variation.rot)
    ? ((Math.floor(variation.rot) % prog.prog.length) + prog.prog.length)
      % prog.prog.length
    : 0;
  const rotated = prog.prog.slice(rot).concat(prog.prog.slice(0, rot));
  return {
    barsPerChord: Number.isFinite(prog.barsPerChord) ? prog.barsPerChord : 1,
    prog: rotated,
  };
}

/**
 * The hook a phrase plays for a wave: the variant key (hookAlt resolved
 * by the seeded draw) plus its events and degree shift (hookLift = the
 * A′ octave-up variation). Pure — tested.
 * @param {object} arr
 * @param {object} phrase
 * @param {{alt: number}} variation
 * @returns {?{events: Array, degreeShift: number, name: string|null}}
 */
export function hookForPhrase(arr, phrase, variation) {
  if (!phrase) return null;
  let name = null;
  if (Array.isArray(phrase.hookAlt) && phrase.hookAlt.length > 0) {
    const a = variation && Number.isFinite(variation.alt)
      ? Math.floor(variation.alt) : 0;
    name = phrase.hookAlt[((a % phrase.hookAlt.length)
      + phrase.hookAlt.length) % phrase.hookAlt.length];
  } else if (typeof phrase.hook === 'string') {
    name = phrase.hook;
  }
  if (!name || !arr.hooks
    || !Object.prototype.hasOwnProperty.call(arr.hooks, name)) {
    return null;
  }
  const lift = phrase.hookLift && Number.isFinite(phrase.hookLift)
    ? Math.floor(phrase.hookLift) * 7 : 0;
  return { events: arr.hooks[name], degreeShift: lift, name };
}

/**
 * The drum pattern for a bar of a phrase: the `fill` on the last bar of
 * every 8-bar phrase (the v4 phrase-end rule), else the phrase's named
 * pattern. Unknown keys → null (the bar stays drumless). Pure — tested.
 * @param {object} arr
 * @param {object} phrase
 * @param {number} barInPhrase 0..7
 * @returns {?{kick: number[], snare: number[], hat: number[]}}
 */
export function drumPatternForBar(arr, phrase, barInPhrase) {
  if (!arr || !arr.drumPatterns
    || typeof arr.drumPatterns !== 'object') return null;
  const pats = arr.drumPatterns;
  if (barInPhrase === PHRASE_BARS - 1 && pats.fill) return pats.fill;
  const key = phrase && typeof phrase.drums === 'string' ? phrase.drums : null;
  return key && Object.prototype.hasOwnProperty.call(pats, key)
    ? pats[key] : null;
}

/**
 * The validator (tests pin every arrangement against it): the shape a
 * data file must hold. Hostile data → false. Pure.
 * @param {?object} arr
 * @returns {boolean}
 */
export function arrangementValid(arr) {
  if (!arr || !Array.isArray(arr.phrases) || arr.phrases.length === 0) {
    return false;
  }
  if (!arr.chords || !arr.hooks || !arr.counter || !arr.drumPatterns) {
    return false;
  }
  const chordsOk = Object.values(arr.chords).every((c) => c
    && Number.isFinite(c.barsPerChord) && c.barsPerChord >= 1
    && Array.isArray(c.prog) && c.prog.length > 0
    && c.prog.every((ch) => Array.isArray(ch) && ch.length > 0
      && ch.every((d) => Number.isFinite(d))));
  const hookOk = (events) => Array.isArray(events) && events.length > 0
    && events.every((e) => Array.isArray(e) && e.length === 3
      && Number.isFinite(e[0]) && e[0] >= 0 && e[0] < PHRASE_STEPS
      && Number.isFinite(e[1]) && Number.isFinite(e[2]) && e[2] >= 1
      && e[0] + e[2] <= PHRASE_STEPS);
  const hooksOk = Object.values(arr.hooks).every(hookOk)
    && hookOk(arr.counter);
  const drumOk = (d) => d && ['kick', 'snare', 'hat'].every((k) =>
    Array.isArray(d[k]) && d[k].every((s) => Number.isFinite(s)
      && s >= 0 && s < 16));
  const patternsOk = Object.values(arr.drumPatterns).every(drumOk);
  const phrasesOk = arr.phrases.every((p) => p
    && typeof p.section === 'string'
    && Object.prototype.hasOwnProperty.call(arr.chords, p.chords)
    && (p.hook === null || p.hook === undefined
      || typeof p.hook === 'string')
    && (p.hookAlt === undefined || (Array.isArray(p.hookAlt)
      && p.hookAlt.every((h) => typeof h === 'string')))
    && (p.hookLift === undefined || Number.isFinite(p.hookLift)));
  return chordsOk && hooksOk && patternsOk && phrasesOk;
}