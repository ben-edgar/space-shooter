// The ARRANGEMENT renderer (v5-M6 Task 3): one 16th-note step of a track
// whose shape comes from its arrangement (src/logic/arrangements.js data —
// 8 phrases × 8 bars over intro/A/B/bridge/A′, a chord progression under
// every phrase, 3 hook variants + a countermelody, 4 drum patterns)
// instead of the v4 fixed 24-bar A/B/A′ loop. Sibling of
// src/audio/musicTracks.js: PURE of scheduler state — the engine passes a
// view (track selection, chain, play tension, mix gain) and the voice
// builders from musicSynth.js do the rest.
//
// Play-following (v5-M6 Task 3, pure rules in src/logic/musicflow.js
// intensityFor, driven from src/scenes/game/music.js):
// - 'tense'  — several enemies diving or only a few left: the melodic
//   voices' low-passes OPEN (×1.6) and the hats DOUBLE (an extra hat on
//   every 16th the pattern leaves bare);
// - 'breakdown' — the wave-clear moment: the kit thins to kick + hats,
//   arp and hook step out, the pads carry it;
// - 'build' — the ⚠ WARNING card: the fill rolls EVERY bar into the boss
//   theme's bar-line crossfade.
// Per-wave variation (arrangements.waveVariation) rotates each phrase's
// chord progression and picks between hookAlt variants, seeded by
// (track, wave) — the same salt pattern the humanizer uses.

import { STEPS_PER_BAR, stepToTime, noteToFreq,
  layersForChain, patternAt, LAYER_PATTERNS } from '../logic/music.js';
import { scaleSemisFor } from '../logic/soundtrack.js';
import {
  phraseAt, waveVariation, chordsForPhrase, hookForPhrase,
  drumPatternForBar,
} from '../logic/arrangements.js';
import {
  chordForBar, chordStartStepInBar, chordLengthSteps,
  swingDelayS, humanJitter, TIMING_SPAN_S, VELOCITY_SPAN,
} from '../logic/chords.js';
import { hookOnsets } from '../logic/musicflow.js';
import * as synth from './musicSynth.js';

// Caches: the per-wave variation is a pure function of (track, wave) and
// the onset maps of pure function of the hook events — both safe to memo.
const variationCache = new Map();
const onsetsCache = new Map();

/** Tension opens the melodic filters by this factor (DESIGN: "open the
 * filter"). */
const TENSE_FILTER_MUL = 1.6;

/** Memoized waveVariation (pure; see arrangements.js). */
function variationFor(trackId, wave) {
  const key = `${trackId}:${wave}`;
  if (!variationCache.has(key)) {
    variationCache.set(key, waveVariation(trackId, wave));
  }
  return variationCache.get(key);
}

/** Memoized onset map for a hook's events (musicflow.hookOnsets). */
function onsetsFor(trackId, hookName, events) {
  const key = `${trackId}|${hookName}`;
  if (!onsetsCache.has(key)) {
    onsetsCache.set(key, hookOnsets({ hook: events }));
  }
  return onsetsCache.get(key);
}

/**
 * One 16th step of an arranged track.
 * @param {{trackId: string, sel: ?object, chain: number,
 *   mixGain: ?GainNode, play?: ?string, fireChain?: boolean}} view the
 *   engine's current state (play = intensityFor()'s level)
 * @param {number} s absolute 16th step within the track
 * @param {number} t ctx time the step sounds at
 * @param {object} arr the track's arrangement
 * @param {{id: string, scale: {root: number, mode: string},
 *   timbre: object, swing?: number}} theme the voice config
 */
export function renderArrangementStep(view, s, t, arr, theme) {
  const sel = view.sel;
  const layers = new Set(sel ? sel.layers : []);
  if (sel && sel.twist && sel.twist.extraLayer) layers.add(sel.twist.extraLayer);
  const { root, mode } = theme.scale;
  const timbre = theme.timbre;
  const bpm = sel && Number.isFinite(sel.bpm) ? sel.bpm : 120;
  const stepDur = stepToTime(1, bpm);
  const stepInBar = ((s % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
  const bar = Math.floor(s / STEPS_PER_BAR);
  const { phrase, barInPhrase } = phraseAt(arr, bar);
  if (!phrase) return;
  const variation = variationFor(theme.id,
    sel && Number.isFinite(sel.wave) ? sel.wave
      : (sel && sel.waveInSector) || 0);
  const play = view.play || 'normal';

  // Swing + deterministic humanization (the v5-M6 Task 2 salt pattern).
  const tSwung = t + swingDelayS(stepInBar, stepDur, theme.swing);
  const jitterFor = (salt) => humanJitter(theme.id,
    sel && sel.waveInSector ? sel.waveInSector : 0, s, salt);
  const human = (base, salt) => {
    const j = jitterFor(salt);
    return { t: base + j.t * TIMING_SPAN_S, m: 1 + j.v * VELOCITY_SPAN };
  };
  const mixGain = view.mixGain;
  const padDest = synth.getPadBus() || mixGain;
  // Tense play opens the melodic low-passes; a breakdown closes back down
  // (the moment is about space, not brightness).
  const cutoffMul = play === 'tense' ? TENSE_FILTER_MUL : 1;
  const cut = (hz) => Math.min(hz * cutoffMul, 12000);

  const note = (deg, octave, durS, o, salt = 0, dest) => {
    const h = human(tSwung, salt);
    synth.playNote(h.t,
      noteToFreq(root + scaleSemisFor(mode, deg) + 12 * (octave || 0)),
      durS, { ...o, peak: o.peak * h.m }, dest || mixGain);
  };

  // The chord under this bar (phrase-aligned: the rotation restarts each
  // phrase, so the progression always begins on its bar line).
  const chords = chordsForPhrase(arr, phrase, variation);
  const chord = chords ? chordForBar(chords, barInPhrase) : null;
  const chordStart = chords ? chordStartStepInBar(chords, barInPhrase) : -1;

  // --- drums ----------------------------------------------------------------
  // verse/chorus/halfTime per phrase, the fill on the last bar of every
  // phrase — and the fill EVERY bar while the boss WARNING builds. A
  // breakdown thins the kit to kick + hats. Tension doubles the hats.
  if (layers.has('drums')) {
    const pat = play === 'build'
      ? (arr.drumPatterns && arr.drumPatterns.fill)
      : drumPatternForBar(arr, phrase, barInPhrase);
    if (pat) {
      let kicked = false;
      for (const st of pat.kick) {
        if (st === stepInBar) {
          synth.playDrum('kick', t, mixGain);
          kicked = true;
        }
      }
      if (kicked && play !== 'breakdown') synth.duckPadsAt(t);
      if (play !== 'breakdown') {
        for (const st of pat.snare) {
          if (st === stepInBar) synth.playDrum('snare', t, mixGain);
        }
      }
      for (const st of pat.hat) {
        if (st === stepInBar) synth.playDrum('hat', t, mixGain);
      }
      // Tense: an extra hat on every bare 16th (the hats double).
      if (play === 'tense' && stepInBar % 2 === 1
        && !pat.hat.includes(stepInBar)) {
        synth.playDrum('hat', t, mixGain);
      }
    }
  }

  // --- bass: follows the chords (root, an octave under the key root) -------
  if (layers.has('bass') && chord && stepInBar === chordStart) {
    note(chord[0], -1, chordLengthSteps(chords) * stepDur, {
      osc: timbre.osc, detune: 0,
      cutoff: Math.min(timbre.cutoff, 800),
      cutoffEnd: Math.min(timbre.cutoff, 320),
      attack: 0.005, decay: Math.min(timbre.decay, 0.4),
      peak: synth.PEAKS.bass,
    }, 0);
  }

  // --- arp: the phrase's shift rides it up in the B/A′ sections ----------
  if (layers.has('arp') && play !== 'breakdown') {
    const arp = theme.arp;
    if (arp && Number.isFinite(arp.step) && arp.step > 0) {
      const offset = arp.offset ?? 0;
      if (s >= offset && (s - offset) % arp.step === 0) {
        const idx = Math.floor((s - offset) / arp.step) % arp.degrees.length;
        const deg = arp.degrees[idx] + (phrase.arpShift ?? 0);
        note(deg, 0, arp.step * stepDur * 0.9, {
          osc: timbre.osc, detune: timbre.detune, cutoff: cut(timbre.cutoff),
          cutoffEnd: cut(timbre.cutoff) * 0.5,
          attack: timbre.attack, decay: Math.min(timbre.decay, 0.3),
          peak: synth.PEAKS.arp, delay: 0.16, reverb: 0.12,
        }, 1);
      }
    }
  }

  // --- pad: the chord swells as a detuned unison on the chord's bar line --
  if (layers.has('pad') && chord && stepInBar === chordStart) {
    const len = chordLengthSteps(chords) * stepDur;
    for (const deg of chord) {
      note(deg, 0, len, {
        osc: 'sawtooth', detune: timbre.detune, unison: 2,
        cutoff: cut(Math.min(timbre.cutoff, 1200)),
        cutoffEnd: cut(Math.min(timbre.cutoff, 700)),
        attack: 0.22, decay: 0.6, peak: synth.PEAKS.pad, reverb: 0.4,
      }, 2, padDest);
    }
  }

  // --- hook: the phrase's variant (+ the A′ octave lift), silent under a
  // breakdown or the WARNING build ------------------------------------------
  if (layers.has('hook') && play !== 'breakdown' && play !== 'build') {
    const hook = hookForPhrase(arr, phrase, variation);
    if (hook) {
      const onsets = onsetsFor(theme.id, hook.name, hook.events)
        .get(stepInBar + STEPS_PER_BAR * barInPhrase);
      if (onsets) {
        for (const [, deg, len] of onsets) {
          note(deg + hook.degreeShift, 0, len * stepDur, {
            osc: timbre.osc, detune: timbre.detune,
            cutoff: cut(timbre.cutoff),
            cutoffEnd: cut(timbre.cutoff) * 0.6,
            attack: timbre.attack, decay: timbre.decay,
            peak: synth.PEAKS.hook, reverb: 0.18, delay: 0.1,
          }, 3);
        }
      }
    }
  }

  // --- countermelody: the bridge/A′ counter line under the hook -----------
  if (layers.has('hook') && phrase.counter && play !== 'breakdown'
    && play !== 'build') {
    const onsets = onsetsFor(theme.id, 'counter', arr.counter)
      .get(stepInBar + STEPS_PER_BAR * barInPhrase);
    if (onsets) {
      for (const [, deg, len] of onsets) {
        note(deg, -1, len * stepDur, {
          osc: 'triangle', detune: timbre.detune,
          cutoff: cut(Math.min(timbre.cutoff, 1600)),
          cutoffEnd: cut(Math.min(timbre.cutoff, 900)),
          attack: 0.06, decay: Math.min(timbre.decay, 0.5),
          peak: synth.PEAKS.hook * 0.8, reverb: 0.25,
        }, 6);
      }
    }
  }

  // --- the sector 5+ twist shimmer (unchanged from v4) ----------------------
  if (layers.has('shimmer') && stepInBar % 4 === 2) {
    note(11, 1, stepDur * 1.5, {
      osc: 'sine', cutoff: 6000, attack: 0.01, decay: 0.2,
      peak: synth.PEAKS.shimmer, reverb: 0.3,
    }, 4);
  }

  // --- chain layers ride on top (opt-out for the drumless menu track) -----
  if (view.fireChain !== false) {
    const chainLayers = layersForChain(view.chain);
    const fireChain = (pattern, peak) => {
      const slot = patternAt(pattern, s);
      if (!slot || slot.drum) return;
      const h = human(tSwung, 5);
      synth.playNote(h.t, noteToFreq(root + slot.n),
        Math.max(1, slot.d) * stepDur,
        { osc: slot.wave, cutoff: 5000, cutoffEnd: 2500,
          attack: 0.02, decay: 0.3, peak: peak * h.m, reverb: 0.1 },
        mixGain);
    };
    if (chainLayers.layerA) fireChain(LAYER_PATTERNS.a, synth.PEAKS.layerA);
    if (chainLayers.layerB) fireChain(LAYER_PATTERNS.b, synth.PEAKS.layerB);
  }
}