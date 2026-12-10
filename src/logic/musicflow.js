// Music FLOW rules for v4-M12 (DESIGN "v4-M12"): the pure scheduling
// decisions the Web Audio engine (src/audio/Music.js + src/audio/musicSynth.js)
// runs on top of the soundtrack data (src/logic/soundtrack.js) — which
// section a bar belongs to, which bars carry the phrase-end drum fill, the
// A' hook octave shift, the pending-track flip decision and the hook's
// onset map. PURE — no Web Audio, no Phaser, no DOM: Node-testable
// (tests/musicflow.test.js).

import {
  SECTIONS, STEPS_PER_BAR, SECTIONS_TOTAL_BARS,
} from './soundtrack.js';

/**
 * The section a bar of the track belongs to (A → B → A′, 8 bars each,
 * wrapping every SECTIONS_TOTAL_BARS bars). Hostile bars wrap safely.
 * Pure — tested.
 * @param {number} barIndex 0-based bar within the section cycle
 * @returns {{id: string, bars: number, variant?: object}} a SECTIONS entry
 */
export function sectionAt(barIndex) {
  const total = SECTIONS_TOTAL_BARS;
  const n = Number.isFinite(barIndex) ? Math.floor(barIndex) : 0;
  const b = ((n % total) + total) % total;
  let acc = 0;
  for (const s of SECTIONS) {
    acc += s.bars;
    if (b < acc) return s;
  }
  return SECTIONS[SECTIONS.length - 1];
}

/**
 * True when the bar is the LAST bar of an 8-bar phrase — the engine plays
 * the track's `fill` drum pattern on these bars (every 8-bar phrase ends
 * with the fill, DESIGN v4-M12). Pure — tested.
 * @param {number} barIndex 0-based bar within the section cycle
 * @returns {boolean}
 */
export function isFillBar(barIndex) {
  const phrase = SECTIONS[0].bars; // every phrase is `phrase` bars
  const n = Number.isFinite(barIndex) ? Math.floor(barIndex) : 0;
  return (((n % phrase) + phrase) % phrase) === phrase - 1;
}

/**
 * The hook's degree shift for a section: A and B play the hook as written,
 * A′ (variant hookOctave 1) repeats it an octave up — 7 scale degrees in
 * every mode the themes use. Pure — tested.
 * @param {{variant?: {hookOctave?: number}}|null} section a sectionAt() result
 * @returns {number} scale degrees to add to every hook degree
 */
export function hookDegreeShift(section) {
  const oct = section && section.variant
    && Number.isFinite(section.variant.hookOctave)
    ? Math.floor(section.variant.hookOctave) : 0;
  return oct * 7;
}

/**
 * The track-request decision for the engine's one-track invariant. The
 * engine has exactly ONE current track; a request for a different track is
 * remembered as PENDING and flipped at the next bar line (never stacked,
 * never mid-note). Pure — tested.
 * @param {?string} currentId the track playing now (null = silence)
 * @param {?string} requestedId the track asked for (null = silence)
 * @returns {'same'|'start'|'stop'|'pending'}
 *   'same': nothing to do (may still update layers);
 *   'start': nothing is playing — begin immediately;
 *   'stop': fade the current track out now;
 *   'pending': queue the switch for the next bar line.
 */
export function requestDecision(currentId, requestedId) {
  if (currentId === requestedId) return 'same';
  if (currentId === null || currentId === undefined) {
    return requestedId === null || requestedId === undefined
      ? 'same' : 'start';
  }
  return requestedId === null || requestedId === undefined
    ? 'stop' : 'pending';
}

// --- play-following tension (v5-M6 Task 3) ------------------------------------

/**
 * The play-tension levels the engine reads (src/audio/Music.js
 * setPlayTension → the renderers): 'normal' is the baseline groove,
 * 'tense' opens the filters and doubles the hats (several divers, or only
 * a few enemies left), 'breakdown' thins the kit for the wave-clear
 * moment, 'build' rolls the fill every bar into the boss WARNING.
 */
export const PLAY_TENSIONS = ['normal', 'tense', 'breakdown', 'build'];

/**
 * Hostile input → 'normal'. Pure — tested (tests/arrangements.test.js).
 * @param {{divers?: number, alive?: number, waveTotal?: number,
 *   waveClearing?: boolean, bossWarning?: boolean}} state the scene's live
 *   signals (divers = enemies diving right now; alive/waveTotal = the
 *   formation's remaining share; waveClearing = cleared, cards coming;
 *   bossWarning = the ⚠ WARNING card is up)
 * @returns {'normal'|'tense'|'breakdown'|'build'}
 */
export function intensityFor(state) {
  const s = state && typeof state === 'object' ? state : {};
  const int = (x, d) => (Number.isFinite(x) ? Math.floor(x) : d);
  if (s.bossWarning === true) return 'build';
  if (s.waveClearing === true) return 'breakdown';
  const divers = int(s.divers, 0);
  const alive = int(s.alive, 0);
  const total = int(s.waveTotal, 0);
  if (divers >= 2) return 'tense';
  // "Only a few remain": the last quarter of the formation (at least the
  // last two) still standing — the endgame push.
  if (total > 0 && alive >= 1
    && alive <= Math.max(2, Math.ceil(total * 0.25))) return 'tense';
  return 'normal';
}

/**
 * Sixteenth steps until the next bar line from `step` (0 AT a bar line —
 * the engine flips pending tracks exactly when this is 0). Pure — tested.
 * @param {number} step 0-based step within the current track
 * @returns {number} steps to the next boundary (0..15)
 */
export function stepsToNextBar(step) {
  const n = Number.isFinite(step) ? Math.floor(step) : 0;
  return (STEPS_PER_BAR - (((n % STEPS_PER_BAR) + STEPS_PER_BAR)
    % STEPS_PER_BAR)) % STEPS_PER_BAR;
}

/**
 * A track's hook as an onset map: step (0..127) → the events starting there
 * ([[step, degree, len], ...]). The engine looks up one bar's step per tick
 * instead of scanning the whole hook. Hostile tracks → an empty map.
 * Pure — tested.
 * @param {{hook?: Array}} track a TRACKS entry
 * @returns {Map<number, Array>}
 */
export function hookOnsets(track) {
  const map = new Map();
  const hook = track && Array.isArray(track.hook) ? track.hook : [];
  for (const e of hook) {
    if (!Array.isArray(e) || !Number.isFinite(e[0])) continue;
    const s = Math.floor(e[0]);
    if (!map.has(s)) map.set(s, []);
    map.get(s).push(e);
  }
  return map;
}