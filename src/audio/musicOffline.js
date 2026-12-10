// The music engine's OFFLINE render seam (v5-M6 Task 2): renders tracks
// and stings through the real schedulers into an OfflineAudioContext and
// reports the peak sample level — the "no clipping" check the M6 Task 3
// spec extends (tests/e2e/m6b-offline.json). Split out of Music.js and
// musicSynth.js to keep each file one responsibility (~500-line rule).
//
// The renderers (src/audio/musicTracks.js) are pure functions of the
// track data + the seeded humanizer, so an offline render is DETERMINISTIC
// and needs no live AudioContext, no gesture and no user — the module's
// context is swapped for the offline one while the schedule is recorded
// (musicSynth.beginContextSwap / musicBuses.resetForNewContext), then put
// back before rendering runs on its own clock.

import {
  TRACK_TEMPO, stepToTime, noteToFreq,
} from '../logic/music.js';
import { TRACKS, transposeSting, LAYER_ORDER } from '../logic/soundtrack.js';
import { renderMenuStep, renderThemeStep } from './musicTracks.js';
import * as synth from './musicSynth.js';
import * as buses from './musicBuses.js';

// --- sting scheduling (shared by the live playSting and the offline seam) -----------

/**
 * Render a `pad` sting (v5-M6 waveClear): the pure spec from
 * src/logic/soundtrack.js — a two-chord pad swell plus a soft low-passed
 * pluck. Every voice is low-passed (spec cutoff, well under 2.5 kHz),
 * attacks over ≥ 30 ms and peaks below an enemy kill; the low register and
 * slow swell are what replaced the old bright triangle ping.
 * @param {object} st a transposed sting carrying `.pad`
 * @param {GainNode} dest the sting bus
 * @param {number} t0 ctx time of the first note
 */
function renderPadSting(st, dest, t0) {
  const pad = st.pad;
  const endT = t0 + st.durMs / 1000;
  // Chord swell: each chord's tones share its peak, so a bigger chord is no
  // louder; the long decay lets the second chord bloom UNDER the first.
  for (const chord of pad.chords) {
    const t = t0 + (Number.isFinite(chord.atS) ? chord.atS : 0);
    const lenS = Math.max(0.25, endT - t + 0.2);
    const per = pad.peak / Math.max(1, chord.offsets.length);
    for (const off of chord.offsets) {
      synth.playNote(t, noteToFreq(st.root + off), lenS,
        { osc: pad.osc, cutoff: pad.cutoffHz,
          attack: pad.attackS, decay: lenS * 0.6, peak: per },
        dest);
    }
  }
  // The pluck: one soft note on the second chord, low-passed harder so it
  // reads as a touch, not a ping.
  const pl = pad.pluck;
  if (pl) {
    synth.playNote(t0 + (Number.isFinite(pl.atS) ? pl.atS : 0),
      noteToFreq(st.root + pl.offset), 0.3,
      { osc: pad.osc, cutoff: pl.cutoffHz,
        attack: pad.attackS, decay: pl.decayS, peak: pl.peak },
      dest);
  }
}

/**
 * Schedule a sting's notes at absolute time `t0` into `dest` — the ONE
 * place a sting becomes voices (Music.js playSting and the offline seam
 * below both ride it).
 * @param {object} st a transposed sting
 * @param {GainNode} dest the sting bus (or an offline mix gain)
 * @param {number} t0 ctx time of the first note
 */
export function scheduleStingNotes(st, dest, t0) {
  if (st.pad) {
    renderPadSting(st, dest, t0);
    return;
  }
  const interval = st.durMs / st.offsets.length / 1000;
  st.offsets.forEach((off, i) => {
    synth.playNote(t0 + i * interval,
      noteToFreq(st.root + off), interval * 0.9,
      { osc: st.osc, cutoff: 5200, attack: 0.008, decay: 0.25,
        peak: synth.PEAKS.sting, reverb: 0.15 },
      dest);
  });
}

// --- the offline renderer ---------------------------------------------------------------

/**
 * Render the schedule `scheduleFn(mixGain)` builds, OFFSCREEN, in an
 * OfflineAudioContext. The engine's context is temporarily swapped for the
 * offline one (the voice builders all read it), the SAME bus graph is
 * rebuilt on it, and the rendered AudioBuffer resolves. The live session
 * is restored before rendering runs; returns null when offline rendering
 * is impossible (Node, hostile browsers).
 * @param {number} seconds render length
 * @param {(mixGain: ?GainNode) => void} scheduleFn schedules the voices
 * @returns {?Promise<?AudioBuffer>}
 */
export function renderOfflineAsync(seconds, scheduleFn) {
  if (typeof OfflineAudioContext !== 'function') return null;
  const dur = Number.isFinite(seconds) && seconds > 0 ? seconds : 1;
  let oc;
  try {
    const sr = 44100;
    oc = new OfflineAudioContext(2, Math.max(1, Math.round(sr * dur)), sr);
  } catch {
    return null;
  }
  try {
    // Swap in the offline world; the send/duck/pad buses rebuild lazily
    // against it (scheduleFn may use them through the renderers).
    const busesSave = buses.snapshot();
    buses.resetForNewContext();
    const synthSave = synth.beginContextSwap(oc);
    const voicesSave = synth.detachVoices();
    try {
      const mix = synth.makeMixGain(1);
      scheduleFn(mix);
    } finally {
      // scheduleFn has run synchronously: put EVERYTHING back now (the
      // offline rendering proceeds on its own clock with its own nodes).
      synth.endContextSwap(synthSave);
      synth.restoreVoices(voicesSave);
      buses.restore(busesSave);
    }
    return oc.startRendering().catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

/** Max absolute sample across every channel of a rendered buffer. */
function peakOfBuffer(buf) {
  let peak = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
    }
  }
  return peak;
}

/**
 * Render `seconds` of a track OFFSCREEN at its WORST-CASE layers
 * (everything on, twist tempo, a full chain) and resolve {peak} — the
 * v5-M6 "no clipping" seam (the M6 Task 3 spec extends it). Null when
 * offline rendering is impossible. Deterministic: the renderers are pure
 * functions of the track data + the seeded humanizer.
 * @param {string} trackId a TRACKS id, or 'menu'
 * @param {number} seconds
 * @returns {?Promise<?{peak: number}>}
 */
export function renderTrackOfflineForTests(trackId, seconds) {
  const isMenu = trackId === 'menu';
  const theme = isMenu ? null : TRACKS[trackId];
  if (!isMenu && !theme) return Promise.resolve(null);
  const bpm = isMenu ? TRACK_TEMPO.menu : theme.bpm + 8; // twist tempo
  const stepDur = stepToTime(1, bpm);
  const steps = Math.max(1, Math.ceil(seconds / stepDur));
  const sel = isMenu ? null : {
    trackId, kind: theme.kind, layers: [...LAYER_ORDER, 'shimmer'],
    bpm, waveInSector: 1, twist: null,
  };
  return renderOfflineAsync(seconds + 0.5, (mix) => {
    synth.setPadBusDest(mix);
    for (let i = 0; i < steps; i++) {
      const t = 0.05 + stepToTime(i, bpm);
      if (isMenu) renderMenuStep({ mixGain: mix }, i, t);
      else renderThemeStep({ trackId, sel, chain: 12, mixGain: mix }, i, t);
    }
  }).then((buf) => (buf ? { peak: peakOfBuffer(buf) } : null));
}

/**
 * Render a sting OFFSCREEN and resolve {peak} (the same no-clipping seam
 * as renderTrackOfflineForTests).
 * @param {string} stingId a STING_IDS entry
 * @param {number} seconds
 * @returns {?Promise<?{peak: number}>}
 */
export function renderStingOfflineForTests(stingId, seconds) {
  const st = transposeSting(stingId, 57);
  if (!st) return Promise.resolve(null);
  return renderOfflineAsync(seconds + 0.5, (mix) => {
    scheduleStingNotes(st, synth.getStingBus() || mix, 0.02);
  }).then((buf) => (buf ? { peak: peakOfBuffer(buf) } : null));
}

// The e2e seam (tests/e2e/m6b-offline.json): render offscreen, read the
// peak. Exists as soon as this module loads in a browser.
if (typeof window !== 'undefined') {
  window.__musicRenderTrack = (id, secs) => renderTrackOfflineForTests(id, secs);
  window.__musicRenderSting = (id, secs) => renderStingOfflineForTests(id, secs);
}