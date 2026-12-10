// Web Audio synthesis primitives for the music engine (v4-M12, expanded
// v5-M6). The LOW layer of src/audio/Music.js: the AudioContext, the
// master bus graph and the voice builders (notes with a timbre
// descriptor, unison voices, filter envelopes, drums). The persistent
// SEND/duck buses live in src/audio/musicBuses.js; the offline
// no-clipping render seam in src/audio/musicOffline.js.
//
// v5-M6 graph (all built in code, nothing loaded, everything guarded):
//
//   voices ──► mixGain (per track, crossfaded)
//   pads   ──► padDuck ──┐          persistent (musicBuses); kicks dip it
//   stings ──► stingBus ─┤
//                        ├─► bus ──► [compressor] ──► destination
//   voice sends ─► reverbSend ─► [convolver, GENERATED decaying-noise IR]
//   voice sends ─► delaySend  ─► [tempo-synced delay + damped feedback]
//
// The compressor and convolver are optional: contexts without them
// (the fake AudioContext in tests/musicPending.test.js) simply skip the
// node — every touch is feature-checked and wrapped, so a dropped bus
// beats a dead game.
//
// Voices are STOPPED and DISCONNECTED when they end: every oscillator
// schedules stop(), and its onended disconnects the whole chain the voice
// built (filter, sends) — the live node count stays bounded no matter how
// long the game plays (tests/e2e/perf.json + music.json guard it).
//
// Hard rules (mirroring src/audio/Sfx.js):
// - the AudioContext is created only AFTER a real user gesture (Music.js
//   calls ensureSynth() from its scheduler start, which is gesture-gated);
// - every Web Audio touch is wrapped — a dropped voice beats a dead game.

import * as buses from './musicBuses.js';

let ctx = null;
let ctxFailed = false; // context creation threw once: never retry
let bus = null; // persistent GainNode -> (compressor) -> destination
let stingBus = null; // stings bypass the per-track mix gains
let voices = new Set(); // live voice entries (reset ramps them out)

// Per-voice peak gains (the bus multiplies these by the music volume).
export const PEAKS = {
  bass: 0.4, arp: 0.14, hook: 0.16, pad: 0.08, shimmer: 0.045,
  layerA: 0.1, layerB: 0.06,
  kick: 0.5, snare: 0.28, tom: 0.3, hat: 0.09,
  sting: 0.3,
};

/** @returns {?AudioContext} the context, or null (never throws) */
export function getCtx() {
  return ctx;
}

/** @returns {?GainNode} the music bus (null before the first gesture) */
export function getBus() {
  return bus;
}

/** @returns {number} how many voices are live right now (bounded) */
export function voiceCount() {
  return voices.size;
}

/**
 * The master graph on a context: bus -> gentle compressor -> destination.
 * The compressor is OPTIONAL (feature-checked): contexts without
 * DynamicsCompressorNode just skip it. Shared by the live ensureSynth and
 * the offline test renderer.
 */
function buildBusGraph(c) {
  bus = c.createGain();
  bus.gain.value = 0.6;
  let tail = c.destination;
  if (typeof c.createDynamicsCompressor === 'function') {
    // A gentle master limiter-style glue: nothing is crushed, the mix just
    // stops stacking peaks when a hook lands on a kick.
    const comp = c.createDynamicsCompressor();
    try {
      comp.threshold.value = -14;
      comp.knee.value = 24;
      comp.ratio.value = 3;
      comp.attack.value = 0.01;
      comp.release.value = 0.25;
    } catch {
      // Hostile params: the defaults stand.
    }
    comp.connect(tail);
    tail = comp;
  }
  bus.connect(tail);
}

/**
 * Create the context + bus on demand. Only called once a user gesture has
 * happened (see Music.js initMusic); returns null when audio is impossible.
 * @returns {?AudioContext}
 */
export function ensureSynth() {
  if (ctxFailed) return null;
  if (ctx) return ctx;
  try {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (typeof Ctor !== 'function') {
      ctxFailed = true;
      return null;
    }
    ctx = new Ctor();
    buildBusGraph(ctx);
    return ctx;
  } catch {
    ctxFailed = true;
    ctx = null;
    bus = null;
    return null;
  }
}

/** @returns {number} the audio clock in seconds (0 without a context) */
export function now() {
  return ctx ? ctx.currentTime : 0;
}

/** Resume a suspended context (Chrome keeps it suspended post-gesture). */
export function resumeCtx() {
  try {
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch {
    // Never let audio problems reach the game loop.
  }
}

/** Suspend the context if it is running; true when WE suspended it. */
export function suspendIfRunning() {
  try {
    if (ctx && ctx.state === 'running') {
      ctx.suspend();
      return true;
    }
  } catch {
    // Ignore: visibility hiccups never crash the game.
  }
  return false;
}

/** Resume the context after a hide/show cycle. */
export function resumeIfSuspended() {
  try {
    if (ctx && ctx.state === 'suspended') resumeCtx();
  } catch {
    // Ignore.
  }
}

/** Set the music bus level (0 when muted); smooth, never clicky. */
export function setBusLevel(value) {
  try {
    if (bus && ctx) {
      bus.gain.setTargetAtTime(value, ctx.currentTime, 0.02);
    }
  } catch {
    // Stay silent, stay alive.
  }
}

// --- the persistent send/duck buses (musicBuses.js, re-exported with the
// current context bound so the renderers never touch module state) ---------

/** @returns {?GainNode} the reverb send input (null w/o ConvolverNode) */
export function getReverbSend() {
  return buses.getReverbSend(ctx, bus);
}

/** @returns {?GainNode} the tempo-delay send input (null w/o DelayNode) */
export function getDelaySend() {
  return buses.getDelaySend(ctx, bus);
}

/** Tempo-sync the delay to the playing track (guarded; see musicBuses). */
export function syncTempoS(stepDur) {
  buses.syncTempoS(stepDur, ctx);
}

/** @returns {?GainNode} the pad duck bus (pads ride through it) */
export function getPadBus() {
  return buses.getPadBus(ctx);
}

/** Point the pad duck bus at the current track's mix gain (per flip). */
export function setPadBusDest(dest) {
  buses.setPadBusDest(dest);
}

/** Duck the pad bus at ctx time `t` (a kick just landed). */
export function duckPadsAt(t) {
  buses.duckPadsAt(t, ctx);
}

/** Duck the whole track for a sting of `durS` seconds (ramped, no click). */
export function duckMusicFor(durS) {
  buses.duckMusicFor(durS, ctx);
}

/** The pause/settings muffle: a low-pass on the track while `on`. */
export function setMuffle(on) {
  buses.setMuffle(Boolean(on), ctx);
}

// --- mix gains (the crossfade's per-track layer) --------------------------------

/**
 * A GainNode on the music bus — one per playing track, so a crossfade can
 * ramp a whole track (and everything scheduled into it) without touching
 * stings. v5-M6 Task 3: mix gains ride the persistent duck/muffle chain
 * (musicBuses.getDuckInput), so a sting can dip the track and a pause can
 * muffle it WITHOUT touching the sting bus.
 * @param {number} level the initial gain (0 for a fading-in track)
 * @returns {?GainNode}
 */
export function makeMixGain(level) {
  try {
    if (!ctx || !bus) return null;
    const g = ctx.createGain();
    g.gain.value = level;
    g.connect(buses.getDuckInput(ctx, bus) || bus);
    return g;
  } catch {
    return null;
  }
}

/**
 * Linearly ramp a mix gain to `to` between `tStart` and tStart + fadeS.
 * Scheduling exactly at a future bar-line time is what makes the crossfade
 * land ON the bar (never mid-note, never stacked).
 */
export function rampMixGain(gain, tStart, to, fadeS) {
  try {
    if (!gain || !ctx) return;
    gain.gain.cancelScheduledValues(tStart);
    gain.gain.setValueAtTime(gain.gain.value, tStart);
    gain.gain.linearRampToValueAtTime(to, tStart + fadeS);
  } catch {
    // A missed ramp beats a dead game.
  }
}

/** Disconnect a mix gain once its fade has had time to finish. */
export function disposeMixGain(gain, afterS) {
  try {
    if (!gain) return;
    const ms = Math.max(0, (afterS + 0.3) * 1000);
    setTimeout(() => {
      try {
        gain.disconnect();
      } catch {
        // Already gone.
      }
    }, ms);
  } catch {
    // Ignore.
  }
}

// --- voices ------------------------------------------------------------------------

/**
 * Track a live voice so a reset can ramp it out immediately, and so the
 * WHOLE chain a voice built (filter, sends, extra oscillators) is
 * disconnected when it ends — the node count stays bounded forever.
 * @param {{start: Function, stop: Function, onended: ?Function}} src
 * @param {?GainNode} gain the voice's envelope gain
 * @param {Array} extras nodes to disconnect on end
 */
function trackVoice(src, gain, extras) {
  const entry = { src, gain, extras: extras || [] };
  voices.add(entry);
  src.onended = () => {
    voices.delete(entry);
    try {
      gain.disconnect();
    } catch {
      // Already gone.
    }
    for (const n of entry.extras) {
      try {
        n.disconnect();
      } catch {
        // Already gone.
      }
    }
  };
}

/**
 * One melodic voice: oscillator(s) through an optional lowpass with a
 * filter envelope, under a gain envelope, scheduled `durS` from time `t`
 * into `dest` (a mix gain, the pad bus or the sting bus).
 *
 * v5-M6 additions, all optional (v4 descriptors behave exactly as before):
 * - `unison`: > 1 builds that many oscillators spread ±`detune` cents
 *   around pitch through ONE filter/gain (a detuned/unison voice);
 * - `cutoffEnd`: the lowpass glides from `cutoff` to this Hz over the
 *   note (a filter envelope; a pluck passes cutoffEnd ≈ cutoff * 0.3);
 * - `reverb` / `delay`: 0..1 send amounts into the persistent send buses
 *   (a per-voice send gain, disconnected when the voice ends).
 * @param {number} t ctx time
 * @param {number} freq Hz
 * @param {number} durS note length in seconds
 * @param {{osc: string, detune?: number, cutoff?: number, cutoffEnd?: number,
 *   attack?: number, decay?: number, unison?: number, reverb?: number,
 *   delay?: number, peak: number}} o timbre descriptor + peak gain
 * @param {?GainNode} dest destination (null → the bus directly)
 */
export function playNote(t, freq, durS, o, dest) {
  const c = ctx;
  const out = dest || bus;
  if (!c || !out || !o) return;
  try {
    const extras = [];
    const count = Math.max(1, Math.min(4, Math.floor(o.unison ?? 1)));
    const detune = Number.isFinite(o.detune) ? o.detune : 0;
    const oscs = [];
    for (let i = 0; i < count; i++) {
      const osc = c.createOscillator();
      osc.type = o.osc || 'triangle';
      osc.frequency.value = freq;
      // Spread the unison voices evenly across ±detune (a single voice
      // keeps its exact v4 detune).
      const spread = count > 1 ? (-1 + (2 * i) / (count - 1)) : 0;
      if (Number.isFinite(o.detune)) osc.detune.value = detune * spread;
      oscs.push(osc);
    }
    const gain = c.createGain();
    const attack = Math.max(0.005, o.attack ?? 0.01);
    const end = t + Math.max(durS, attack + 0.03);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(o.peak, t + attack);
    // The timbre's decay shapes the tail: an exponential glide from the
    // peak towards the note's end (a long decay stays loud longer).
    const decay = Math.max(0.02, o.decay ?? 0.2);
    gain.gain.setTargetAtTime(0.0001,
      Math.min(t + attack + decay * 0.5, end - 0.02), decay * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    if (Number.isFinite(o.cutoff) && o.cutoff > 0) {
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = o.cutoff;
      if (Number.isFinite(o.cutoffEnd) && o.cutoffEnd > 0) {
        // Filter envelope: the cutoff glides down (or up) across the note.
        filter.frequency.setValueAtTime(o.cutoff, t);
        filter.frequency.exponentialRampToValueAtTime(
          Math.max(20, o.cutoffEnd), end);
      }
      for (const osc of oscs) osc.connect(filter);
      filter.connect(gain);
      extras.push(filter);
    } else {
      for (const osc of oscs) osc.connect(gain);
    }
    gain.connect(out);
    // Send buses (persistent): one small per-voice send gain each.
    if (Number.isFinite(o.reverb) && o.reverb > 0) {
      const rs = getReverbSend();
      if (rs) {
        const send = c.createGain();
        send.gain.value = Math.min(o.reverb, 1);
        gain.connect(send);
        send.connect(rs);
        extras.push(send);
      }
    }
    if (Number.isFinite(o.delay) && o.delay > 0) {
      const ds = getDelaySend();
      if (ds) {
        const send = c.createGain();
        send.gain.value = Math.min(o.delay, 1);
        gain.connect(send);
        send.connect(ds);
        extras.push(send);
      }
    }
    for (const osc of oscs) {
      osc.start(t);
      osc.stop(end + 0.05);
    }
    // The FIRST oscillator's onended drives cleanup of the whole voice
    // (all oscillators stop together, so one callback is enough).
    trackVoice(oscs[0], gain, extras);
  } catch {
    // A dropped voice beats a dead game.
  }
}

/**
 * One drum hit at time `t` into `dest`: kick (pitch-dropping sine), snare
 * (noise + body tone), tom or noise hat.
 * @param {'kick'|'snare'|'tom'|'hat'} kind
 */
export function playDrum(kind, t, dest) {
  const c = ctx;
  const out = dest || bus;
  if (!c || !out) return;
  try {
    if (kind === 'hat' || kind === 'snare') {
      const buf = buses.getNoiseBuffer(c);
      if (!buf) return;
      const src = c.createBufferSource();
      src.buffer = buf;
      const filter = c.createBiquadFilter();
      if (kind === 'hat') {
        filter.type = 'highpass';
        filter.frequency.value = 6500;
      } else {
        filter.type = 'bandpass';
        filter.frequency.value = 1900;
      }
      const gain = c.createGain();
      const peak = kind === 'hat' ? PEAKS.hat : PEAKS.snare;
      const dur = kind === 'hat' ? 0.045 : 0.12;
      gain.gain.setValueAtTime(peak, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      src.start(t);
      src.stop(t + dur + 0.05);
      trackVoice(src, gain, [filter]);
      if (kind === 'snare') {
        // A short triangle body under the noise so snares read on phones.
        playNote(t, 190, 0.08,
          { osc: 'triangle', attack: 0.002, decay: 0.06, peak: PEAKS.snare * 0.7 },
          out);
      }
      return;
    }
    // Kick / tom: a sine whose pitch drops under a quick decay (the kicks
    // of the boss themes are the "tolling low hits" — longer decay).
    const kick = kind === 'kick';
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    const f0 = kick ? 130 : 210;
    const f1 = kick ? 42 : 80;
    const dur = kick ? 0.22 : 0.2;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    gain.gain.setValueAtTime(kick ? PEAKS.kick : PEAKS.tom, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.05);
    trackVoice(osc, gain, []);
  } catch {
    // Stay silent, stay alive.
  }
}

/**
 * The sting bus: stings ride OUTSIDE the per-track mix gains, so a track
 * crossfade can never fade a sting mid-blast. Created lazily.
 * @returns {?GainNode}
 */
export function getStingBus() {
  try {
    if (!ctx || !bus) return null;
    if (!stingBus) {
      stingBus = ctx.createGain();
      stingBus.gain.value = 1;
      stingBus.connect(bus);
    }
    return stingBus;
  } catch {
    return null;
  }
}

/**
 * Ramp every live voice out NOW (test reset only — the engine itself
 * fades whole tracks through their mix gains instead).
 */
export function stopAllVoices() {
  if (!ctx) {
    voices.clear();
    return;
  }
  const t = ctx.currentTime;
  for (const v of voices) {
    try {
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0, t, 0.01);
      v.src.stop(t + 0.05);
    } catch {
      // Already-stopped voices throw on stop(): harmless.
    }
  }
  voices.clear();
}

// --- context swaps (the offline renderer in musicOffline.js) -----------------------------

/**
 * Swap the engine's context/bus/sting bus for an offline one, building
 * the master graph on it. Returns the saved state for endContextSwap.
 * @param {OfflineAudioContext} oc
 */
export function beginContextSwap(oc) {
  const save = { ctx, bus, stingBus };
  ctx = oc;
  bus = null;
  stingBus = null;
  buildBusGraph(oc);
  return save;
}

/** Put the saved context/bus/sting bus back. */
export function endContextSwap(save) {
  ctx = save.ctx;
  bus = save.bus;
  stingBus = save.stingBus;
}

/** Detach the live voice set for an offline render; returns the old one. */
export function detachVoices() {
  const old = voices;
  voices = new Set();
  return old;
}

/** Put a (possibly grown) voice set back. */
export function restoreVoices(set) {
  voices = set;
}