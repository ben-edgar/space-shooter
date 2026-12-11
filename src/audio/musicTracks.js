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
//
// v5-M6: themes may carry OPTIONAL `chords` (a progression the pad plays
// and the bass FOLLOWS) and `swing` (off-beat time shift) — see
// src/logic/chords.js. Tracks without them render byte-for-byte as v4.
// Melodic voices also get small DETERMINISTIC timing/velocity humanization
// (seeded by track + wave + step, never by playback history), pads ride the
// duck bus the kicks dip, and arp/hook/pad send a little to the reverb and
// tempo-delay buses.

import { TRACK_TEMPO, TRACK_PATTERNS, LAYER_PATTERNS, STEPS_PER_BAR,
  stepToTime, noteToFreq, layersForChain, patternAt, FIXED_KEY_ROOT,
} from '../logic/music.js';
import { TRACKS, scaleSemisFor } from '../logic/soundtrack.js';
import {
  sectionAt, isFillBar, hookDegreeShift, hookOnsets,
} from '../logic/musicflow.js';
import { arrangementFor } from '../logic/arrangements.js';
import { renderArrangementStep } from './musicArrangement.js';
import { MENU_THEME } from '../logic/arrangementData.js';
import {
  chordForBar, chordStartStepInBar, chordLengthSteps,
  swingDelayS, humanJitter, TIMING_SPAN_S, VELOCITY_SPAN,
} from '../logic/chords.js';
import * as synth from './musicSynth.js';

// Hook onset maps, built lazily per theme id.
const onsetCache = new Map();

/**
 * One 16th step of the MENU track. v5-M6 Task 3: the menu track got the
 * same arrangement care as the themes (src/logic/arrangementData.js —
 * sections, progressions under every phrase, bell-hook variants), so it
 * renders through the arrangement renderer; the drumless character stays
 * (its drum patterns are silent) and the chain layers keep staying out of
 * the menus. The legacy pattern path below only runs if the arrangement
 * ever goes away.
 * @param {{mixGain: ?GainNode, play?: ?string}} view the engine's state
 * @param {number} s step index within the track
 * @param {number} t ctx time the step sounds at
 */
export function renderMenuStep(view, s, t) {
  const arr = arrangementFor('menu');
  if (arr) {
    renderArrangementStep({
      ...view,
      sel: { layers: ['bass', 'pad', 'hook'], bpm: TRACK_TEMPO.menu,
        wave: 0, twist: null },
      fireChain: false,
    }, s, t, arr, MENU_THEME);
    return;
  }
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
  // v5-M6 Task 3: every soundtrack theme carries an arrangement (8
  // phrases × 8 bars, progressions under every phrase, hook variants +
  // countermelody, 4 drum patterns) — it renders through the arrangement
  // renderer; the v4 path below is the fallback for data without one.
  const arrangement = arrangementFor(view.trackId);
  if (arrangement) {
    renderArrangementStep(view, s, t, arrangement, theme);
    return;
  }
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

  // v5-M6: swing — every odd 16th step lands a touch late (the track's
  // ratio; 0/0.5 = straight, so the v4 tracks are untouched).
  const tSwung = t + swingDelayS(stepInBar, stepDur, theme.swing);
  // v5-M6: deterministic humanization — seeded by (track, wave, step), so
  // the SAME groove every run; ?seed= stays reproducible.
  const wave = sel && Number.isFinite(sel.waveInSector) ? sel.waveInSector : 0;
  const jitterFor = (salt) => humanJitter(theme.id, wave, s, salt);
  const human = (base, salt) => {
    const j = jitterFor(salt);
    return { t: base + j.t * TIMING_SPAN_S, m: 1 + j.v * VELOCITY_SPAN };
  };
  // The pad/chord voices ride the duck bus (the kicks dip it); when the bus
  // is unavailable they fall back to the track's mix gain.
  const padDest = synth.getPadBus() || mixGain;

  const note = (deg, octave, durS, o, salt = 0, dest) => {
    const h = human(tSwung, salt);
    synth.playNote(h.t,
      noteToFreq(root + scaleSemisFor(mode, deg) + 12 * (octave || 0)),
      durS, { ...o, peak: o.peak * h.m }, dest || mixGain);
  };

  // The chord under this bar (v5-M6 optional progression): when present,
  // the pad plays ITS tones and the bass follows its root.
  const chords = theme.chords;
  const chord = chords ? chordForBar(chords, bar) : null;
  const chordStart = chords ? chordStartStepInBar(chords, bar) : -1;

  // Drums: the fill replaces the pattern on the last bar of each phrase.
  // A kick also DUCKS the pads (sidechain-style, on the beat grid).
  if (layers.has('drums')) {
    const pat = isFillBar(barInPhrase) ? theme.fill : theme.drums;
    let kicked = false;
    for (const st of pat.kick) {
      if (st === stepInBar) {
        synth.playDrum('kick', t, mixGain);
        kicked = true;
      }
    }
    if (kicked) synth.duckPadsAt(t);
    for (const st of pat.snare) {
      if (st === stepInBar) synth.playDrum('snare', t, mixGain);
    }
    for (const st of pat.hat) {
      if (st === stepInBar) synth.playDrum('hat', t, mixGain);
    }
  }

  // Bass: with a chord progression the bass FOLLOWS the chords (the chord's
  // root, an octave under the root key, for the chord's full length);
  // without one it is the v4 bar slot, warm and short.
  if (layers.has('bass')) {
    if (chord && stepInBar === chordStart) {
      note(chord[0], -1, chordLengthSteps(chords) * stepDur, {
        osc: timbre.osc, detune: 0,
        cutoff: Math.min(timbre.cutoff, 800),
        cutoffEnd: Math.min(timbre.cutoff, 320),
        attack: 0.005, decay: Math.min(timbre.decay, 0.4),
        peak: synth.PEAKS.bass,
      }, 0);
    } else if (!chord) {
      const slot = theme.bass[stepInBar];
      if (slot) {
        note(slot.deg, -1, slot.len * stepDur, {
          osc: timbre.osc, detune: 0,
          cutoff: Math.min(timbre.cutoff, 800),
          cutoffEnd: Math.min(timbre.cutoff, 320),
          attack: 0.005, decay: Math.min(timbre.decay, 0.3),
          peak: synth.PEAKS.bass,
        }, 0);
      }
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
        cutoffEnd: timbre.cutoff * 0.5,
        attack: timbre.attack, decay: Math.min(timbre.decay, 0.3),
        peak: synth.PEAKS.arp, delay: 0.16, reverb: 0.12,
      }, 1);
    }
  }

  // Pad: sustained tones fired when the chord (or, v4-style, the bar) starts.
  if (layers.has('pad') && ((chord && stepInBar === chordStart)
    || (!chord && stepInBar === 0))) {
    const tones = chord || theme.pad.map((e) => [e.deg, e.len]);
    if (chord) {
      // Chord progression: the tones swell together as a detuned unison.
      const len = chordLengthSteps(chords) * stepDur;
      for (const deg of tones) {
        note(deg, 0, len, {
          osc: 'sawtooth', detune: timbre.detune, unison: 2,
          cutoff: Math.min(timbre.cutoff, 1200),
          cutoffEnd: Math.min(timbre.cutoff, 700),
          attack: 0.22, decay: 0.6, peak: synth.PEAKS.pad, reverb: 0.4,
        }, 2, padDest);
      }
    } else {
      for (const [deg, len] of tones) {
        note(deg, 0, len * stepDur, {
          osc: 'sawtooth', detune: timbre.detune,
          cutoff: Math.min(timbre.cutoff, 1200),
          cutoffEnd: Math.min(timbre.cutoff, 700),
          attack: 0.18, decay: 0.5, peak: synth.PEAKS.pad, reverb: 0.4,
        }, 2, padDest);
      }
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
          cutoffEnd: timbre.cutoff * 0.6,
          attack: timbre.attack, decay: timbre.decay, peak: synth.PEAKS.hook,
          reverb: 0.18, delay: 0.1,
        }, 3);
      }
    }
  }

  // Sector 5+ twist: a light high shimmer over everything.
  if (layers.has('shimmer') && stepInBar % 4 === 2) {
    note(11, 1, stepDur * 1.5, {
      osc: 'sine', cutoff: 6000, attack: 0.01, decay: 0.2,
      peak: synth.PEAKS.shimmer, reverb: 0.3,
    }, 4);
  }

  // Chain layers ride on top (pre-M12 behaviour: the run's hue chain adds
  // an octave arp at 5 and a shimmer at 10, in the theme's key).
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