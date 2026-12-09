// Step renderers for the music engine (v4-M12): the part of
// src/audio/Music.js that turns ONE 16th-note step of a track into synth
// voices. PURE of scheduler state — the engine passes a view of what is
// playing (track id, run selection, chain, the track's crossfade mix gain)
// and the voice builders from src/audio/musicSynth.js do the rest.
//
// The soundtrack themes (src/logic/soundtrack.js) render section-aware:
// drums swap to the fill on the last bar of every 8-bar phrase, the B
// section rides the arp an octave up, A′ repeats the hook an octave up
// (pure section rules in src/logic/musicflow.js), pads fire on the bar
// line and the sector 5+ twist adds a light shimmer — each gated by the
// wave's layer set. The chain layers (octave arp >= 5, shimmer >= 10) ride
// on top of whatever plays, exactly as pre-M12.

import {
  TRACK_TEMPO, TRACK_PATTERNS, LAYER_PATTERNS, STEPS_PER_BAR,
  stepToTime, noteToFreq, layersForChain, patternAt, FIXED_KEY_ROOT,
} from '../logic/music.js';
import { TRACKS, scaleSemisFor } from '../logic/soundtrack.js';
import {
  sectionAt, isFillBar, hookDegreeShift, hookOnsets,
} from '../logic/musicflow.js';
import * as synth from './musicSynth.js';

// Hook onset maps, built lazily per theme id.
const onsetCache = new Map();

/**
 * One 16th step of the MENU track (legacy pattern data, fixed key).
 * @param {{mixGain: ?GainNode}} view the engine's current mix state
 * @param {number} s step index within the track
 * @param {number} t ctx time the step sounds at
 */
export function renderMenuStep(view, s, t) {
  const spec = TRACK_PATTERNS.menu;
  if (!spec) return;
  const root = FIXED_KEY_ROOT;
  const stepDur = stepToTime(1, TRACK_TEMPO.menu);
  const fire = (slot, peak) => {
    if (!slot) return;
    if (slot.drum) {
      synth.playDrum(slot.drum, t, view.mixGain);
      return;
    }
    synth.playNote(t, noteToFreq(root + slot.n),
      Math.max(1, slot.d) * stepDur,
      { osc: slot.wave, cutoff: 4000, attack: 0.05, decay: 0.4, peak },
      view.mixGain);
  };
  fire(patternAt(spec.bass, s), synth.PEAKS.pad * 3);
  fire(patternAt(spec.arp, s), synth.PEAKS.arp);
  fire(patternAt(spec.drums, s), synth.PEAKS.hat);
}

/**
 * One 16th step of a soundtrack theme.
 * @param {{trackId: string, sel: ?object, chain: number,
 *   mixGain: ?GainNode}} view the engine's current track state
 *   (sel = the trackForRunWave selection: layers + bpm with twist)
 * @param {number} s step index within the track
 * @param {number} t ctx time the step sounds at
 */
export function renderThemeStep(view, s, t) {
  const theme = TRACKS[view.trackId];
  if (!theme) return;
  const sel = view.sel;
  const layers = new Set(sel ? sel.layers : []);
  if (sel && sel.twist && sel.twist.extraLayer) layers.add(sel.twist.extraLayer);
  const { root, mode } = theme.scale;
  const timbre = theme.timbre;
  const bpm = sel ? sel.bpm : theme.bpm;
  const stepDur = stepToTime(1, bpm);
  const stepInBar = ((s % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
  const bar = Math.floor(s / STEPS_PER_BAR);
  const barInPhrase = ((bar % 24) + 24) % 24;
  const section = sectionAt(barInPhrase);
  const hookShift = hookDegreeShift(section);
  const mixGain = view.mixGain;
  const note = (deg, octave, durS, o) => synth.playNote(t,
    noteToFreq(root + scaleSemisFor(mode, deg) + 12 * (octave || 0)),
    durS, o, mixGain);

  // Drums: the fill replaces the pattern on the last bar of each phrase.
  if (layers.has('drums')) {
    const pat = isFillBar(barInPhrase) ? theme.fill : theme.drums;
    for (const st of pat.kick) {
      if (st === stepInBar) synth.playDrum('kick', t, mixGain);
    }
    for (const st of pat.snare) {
      if (st === stepInBar) synth.playDrum('snare', t, mixGain);
    }
    for (const st of pat.hat) {
      if (st === stepInBar) synth.playDrum('hat', t, mixGain);
    }
  }

  // Bass: the bar's slot, an octave under the theme root, warm and short.
  if (layers.has('bass')) {
    const slot = theme.bass[stepInBar];
    if (slot) {
      note(slot.deg, -1, slot.len * stepDur, {
        osc: timbre.osc, detune: 0,
        cutoff: Math.min(timbre.cutoff, 800),
        attack: 0.005, decay: Math.min(timbre.decay, 0.3),
        peak: synth.PEAKS.bass,
      });
    }
  }

  // Arpeggio: cycle the degree list every `step` steps (B rides an octave up).
  if (layers.has('arp')) {
    const arp = theme.arp;
    const offset = arp.offset ?? 0;
    if (s >= offset && (s - offset) % arp.step === 0) {
      const idx = Math.floor((s - offset) / arp.step) % arp.degrees.length;
      const deg = arp.degrees[idx] + (section.id === 'B' ? 7 : 0);
      note(deg, 0, arp.step * stepDur * 0.9, {
        osc: timbre.osc, detune: timbre.detune, cutoff: timbre.cutoff,
        attack: timbre.attack, decay: Math.min(timbre.decay, 0.3),
        peak: synth.PEAKS.arp,
      });
    }
  }

  // Pad: sustained tones fired on the bar line.
  if (layers.has('pad') && stepInBar === 0) {
    for (const e of theme.pad) {
      note(e.deg, 0, e.len * stepDur, {
        osc: 'sawtooth', detune: timbre.detune,
        cutoff: Math.min(timbre.cutoff, 1200),
        attack: 0.18, decay: 0.5, peak: synth.PEAKS.pad,
      });
    }
  }

  // Hook (lead): the 8-bar melody repeats all track long; A′ rides +7 degrees.
  if (layers.has('hook')) {
    if (!onsetCache.has(theme.id)) {
      onsetCache.set(theme.id, hookOnsets(theme));
    }
    const onsets = onsetCache.get(theme.id).get(stepInBar + 16 * (bar % 8));
    if (onsets) {
      for (const [, deg, len] of onsets) {
        note(deg + hookShift, 0, len * stepDur, {
          osc: timbre.osc, detune: timbre.detune, cutoff: timbre.cutoff,
          attack: timbre.attack, decay: timbre.decay, peak: synth.PEAKS.hook,
        });
      }
    }
  }

  // Sector 5+ twist: a light high shimmer over everything.
  if (layers.has('shimmer') && stepInBar % 4 === 2) {
    note(11, 1, stepDur * 1.5, {
      osc: 'sine', cutoff: 6000, attack: 0.01, decay: 0.2,
      peak: synth.PEAKS.shimmer,
    });
  }

  // Chain layers ride on top (pre-M12 behaviour: the run's hue chain adds
  // an octave arp at 5 and a shimmer at 10, in the theme's key).
  const chainLayers = layersForChain(view.chain);
  const fireChain = (pattern, peak) => {
    const slot = patternAt(pattern, s);
    if (!slot || slot.drum) return;
    synth.playNote(t, noteToFreq(root + slot.n),
      Math.max(1, slot.d) * stepDur,
      { osc: slot.wave, cutoff: 5000, attack: 0.02, decay: 0.3, peak },
      mixGain);
  };
  if (chainLayers.layerA) fireChain(LAYER_PATTERNS.a, synth.PEAKS.layerA);
  if (chainLayers.layerB) fireChain(LAYER_PATTERNS.b, synth.PEAKS.layerB);
}