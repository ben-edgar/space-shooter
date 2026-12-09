// Web Audio synthesis primitives for the music engine (v4-M12). The LOW
// layer of src/audio/Music.js: the AudioContext, the music bus, the noise
// buffer and the voice builders (notes with a timbre descriptor, drums).
// Everything is wrapped — no AudioContext (headless, odd browsers) leaves
// every function a SILENT no-op while the engine's state seam still
// reports the intended track. The scheduler, track state and crossfade
// logic live in Music.js; the pure section/flip rules in
// src/logic/musicflow.js.
//
// Hard rules (mirroring src/audio/Sfx.js):
// - the AudioContext is created only AFTER a real user gesture (Music.js
//   calls ensureSynth() from its scheduler start, which is gesture-gated);
// - every Web Audio touch is wrapped — a dropped voice beats a dead game.

let ctx = null;
let ctxFailed = false; // context creation threw once: never retry
let bus = null; // persistent GainNode -> destination
let stingBus = null; // stings bypass the per-track mix gains
let noiseBuffer = null;
let voices = new Set(); // live {src, gain} pairs (reset ramps them out)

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

/** @returns {number} how many voices are live right now (bounded) */
export function voiceCount() {
  return voices.size;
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
    bus = ctx.createGain();
    bus.gain.value = 0.6;
    bus.connect(ctx.destination);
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

/** One second of white noise, rendered lazily for the drum voices. */
function getNoiseBuffer() {
  if (noiseBuffer) return noiseBuffer;
  try {
    const c = ctx;
    if (!c) return null;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate), c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buf;
    return buf;
  } catch {
    return null;
  }
}

// --- mix gains (the crossfade's per-track layer) --------------------------------

/**
 * A GainNode on the bus — one per playing track, so a crossfade can ramp a
 * whole track (and everything scheduled into it) without touching stings.
 * @param {number} level the initial gain (0 for a fading-in track)
 * @returns {?GainNode}
 */
export function makeMixGain(level) {
  try {
    if (!ctx || !bus) return null;
    const g = ctx.createGain();
    g.gain.value = level;
    g.connect(bus);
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

/** Track a live voice so a reset can ramp it out immediately. */
function trackVoice(src, gain) {
  const entry = { src, gain };
  voices.add(entry);
  src.onended = () => { voices.delete(entry); };
}

/**
 * One melodic voice: oscillator (+ optional lowpass from the timbre's
 * cutoff) through a gain envelope, scheduled `durS` from time `t` into
 * `dest` (a mix gain or the sting bus).
 * @param {number} t ctx time
 * @param {number} freq Hz
 * @param {number} durS note length in seconds
 * @param {{osc: string, detune?: number, cutoff?: number, attack?: number,
 *   decay?: number, peak: number}} o the timbre descriptor + peak gain
 * @param {?GainNode} dest destination (null → the bus directly)
 */
export function playNote(t, freq, durS, o, dest) {
  const c = ctx;
  const out = dest || bus;
  if (!c || !out || !o) return;
  try {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = o.osc || 'triangle';
    osc.frequency.value = freq;
    if (Number.isFinite(o.detune)) osc.detune.value = o.detune;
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
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(out);
    osc.start(t);
    osc.stop(end + 0.05);
    trackVoice(osc, gain);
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
      const buf = getNoiseBuffer();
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
      trackVoice(src, gain);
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
    trackVoice(osc, gain);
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

/** Ramp every live voice out NOW (test reset only — the engine itself
 * fades whole tracks through their mix gains instead). */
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