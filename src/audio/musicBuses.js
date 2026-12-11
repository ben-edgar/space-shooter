// The music engine's persistent bus graph (v5-M6 Task 2): the shared
// buffers and the SEND buses every voice can tap — the generated-impulse
// convolver reverb, the tempo-synced delay, and the pad DUCK bus the kicks
// dip sidechain-style. Split out of musicSynth.js so the voice builders
// and the bus graph each stay in their own file (the ~500-line rule).
//
// Everything here is PERSISTENT and REUSED: one convolver, one delay, one
// duck gain for the whole session — per-voice only the tiny send gains are
// created (and disconnected when the voice ends, in musicSynth's
// trackVoice). Contexts without ConvolverNode/DelayNode (the fake
// AudioContext in tests/musicPending.test.js) simply skip those nodes:
// every touch is feature-checked and wrapped, so a missing bus beats a
// dead game.
//
// The offline test renderer (musicOffline.js) swaps the engine's context;
// this module's nodes belong to one context, so it snapshots/restores (or
// resets) its state around a swap.

// The generated reverb IR: length and decay (higher = shorter tail).
const IR_SECONDS = 1.8;
const IR_DECAY = 3.2;

// The sidechain dip: how far the pads duck on a kick and how fast they
// breathe back up (seconds).
const DUCK_FLOOR = 0.45;
const DUCK_RECOVER_S = 0.3;

// v5-M6 Task 3 — the STING duck (every sting dips the whole track for its
// length) and the PAUSE/SETTINGS muffle (a low-pass while paused), both
// ramped so nothing clicks (v4 left the duck rough):
const STING_DUCK_FLOOR = 0.3; // how far the music dips under a sting
const STING_DUCK_ATTACK_S = 0.06; // dip down (smooth, never a cut)
const STING_DUCK_RELEASE_S = 0.45; // come back up after the sting ends
const MUFFLE_HZ = 650; // the muffled low-pass cutoff
const OPEN_HZ = 18000; // transparent when unmuffled
const MUFFLE_TAU_S = 0.07; // ramp time constant (setTargetAtTime)

let noiseBuffer = null; // the drum voices' shared white noise
let irBuffer = null; // the convolver's generated impulse response
let bufferCtx = null; // which context the shared buffers were made for
let reverbSend = null; // persistent send input gain (lazy)
let delaySend = null; // persistent tempo-delay send input gain (lazy)
let delayNode = null;
let delayTimeS = -1; // the delay time currently scheduled (sync guard)
let padDuck = null; // persistent gain the pad layer rides through
let padDuckDest = null; // the mix gain padDuck currently feeds
let duckInput = null; // v5-M6: the per-track duck/muffle chain input
let muffleFilter = null; // v5-M6: the pause/settings low-pass

/**
 * Fill one channel of an impulse response: decaying white noise (the
 * classic generated-IR trick — every Web Audio "real" room is this).
 * Exported for unit tests (tests/chords.test.js); `decay` higher =
 * shorter tail.
 */
export function fillImpulseChannel(data, rand, decay) {
  const n = data.length;
  for (let i = 0; i < n; i++) {
    const env = Math.pow(1 - i / n, decay);
    data[i] = (rand() * 2 - 1) * env;
  }
}

/**
 * One second of white noise for the drum voices, per context (a buffer
 * made on one context must not leak into another — the offline renderer
 * swaps the engine's context).
 * @param {?AudioContext} c
 * @returns {?AudioBuffer}
 */
export function getNoiseBuffer(c) {
  if (!c) return null;
  if (noiseBuffer && bufferCtx === c) return noiseBuffer;
  try {
    const buf = c.createBuffer(1, Math.floor(c.sampleRate), c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buf;
    bufferCtx = c;
    return buf;
  } catch {
    return null;
  }
}

/**
 * The convolver's impulse response: a generated stereo decaying-noise
 * buffer, made once per context. Contexts without ConvolverNode never ask.
 * @param {AudioContext} c
 * @returns {?AudioBuffer}
 */
function getImpulseResponse(c) {
  if (!c || typeof c.createConvolver !== 'function') return null;
  if (irBuffer && bufferCtx === c) return irBuffer;
  try {
    const len = Math.max(1, Math.floor(c.sampleRate * IR_SECONDS));
    const buf = c.createBuffer(2, len, c.sampleRate);
    // Two independent noise streams so the tail is stereo-wide; Math.random
    // here is fine — the IR is inaudible detail, not deterministic output.
    fillImpulseChannel(buf.getChannelData(0), Math.random, IR_DECAY);
    fillImpulseChannel(buf.getChannelData(1), Math.random, IR_DECAY);
    irBuffer = buf;
    bufferCtx = c;
    return buf;
  } catch {
    return null;
  }
}

/**
 * The reverb send input: voices connect small per-voice gain nodes INTO
 * this persistent bus, which feeds the convolver (generated IR) into the
 * main bus. Returns null when the context has no ConvolverNode.
 * @param {AudioContext} c
 * @param {GainNode} bus the music bus the wet signal returns to
 * @returns {?GainNode}
 */
export function getReverbSend(c, bus) {
  try {
    if (!c || !bus) return null;
    if (reverbSend) return reverbSend;
    if (typeof c.createConvolver !== 'function') return null;
    const ir = getImpulseResponse(c);
    if (!ir) return null;
    reverbSend = c.createGain();
    reverbSend.gain.value = 0.9;
    const conv = c.createConvolver();
    conv.buffer = ir;
    reverbSend.connect(conv);
    conv.connect(bus);
    return reverbSend;
  } catch {
    return null;
  }
}

/**
 * The tempo-synced delay send input: delaySend -> delay -> (damped) ->
 * bus, with a fraction of the wet signal fed back. The delay TIME is set
 * from the track's step length via syncTempoS() (dotted-eighth feel).
 * Returns null when the context has no DelayNode.
 * @param {AudioContext} c
 * @param {GainNode} bus
 * @returns {?GainNode}
 */
export function getDelaySend(c, bus) {
  try {
    if (!c || !bus) return null;
    if (delaySend) return delaySend;
    if (typeof c.createDelay !== 'function') return null;
    delaySend = c.createGain();
    delaySend.gain.value = 1;
    delayNode = c.createDelay(2);
    delayNode.delayTime.value = 0.25; // until the first syncTempoS
    const damp = c.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 3200; // repeated echoes lose top, stay soft
    const feedback = c.createGain();
    feedback.gain.value = 0.32;
    delaySend.connect(delayNode);
    delayNode.connect(damp);
    damp.connect(bus);
    damp.connect(feedback);
    feedback.connect(delayNode);
    return delaySend;
  } catch {
    return null;
  }
}

/**
 * Tempo-sync the delay to the playing track: a dotted eighth (3 sixteenths
 * of the current bpm), ramped so tempo changes never click. Called from
 * the scheduler every tick; guarded so unchanged tempos touch nothing.
 * @param {number} stepDur seconds per 16th step at the current bpm
 * @param {AudioContext} c
 */
export function syncTempoS(stepDur, c) {
  try {
    if (!delayNode || !c) return;
    const d = Number.isFinite(stepDur) && stepDur > 0
      ? Math.min(Math.max(stepDur * 3, 0.02), 1.2) : 0.25;
    if (Math.abs(d - delayTimeS) < 0.002) return;
    delayTimeS = d;
    delayNode.delayTime.setTargetAtTime(d, c.currentTime, 0.08);
  } catch {
    // A stale delay time beats a dead game.
  }
}

/**
 * The pad bus: a persistent gain the pad (and chord) voices ride
 * THROUGH, so the kicks can duck them sidechain-style without touching
 * anything else. `setPadBusDest` re-aims it at the current track's mix
 * gain (once per bar-line flip); pad voices pass this as their `dest`.
 * @param {AudioContext} c
 * @returns {?GainNode}
 */
export function getPadBus(c) {
  try {
    if (!c) return null;
    if (padDuck) return padDuck;
    padDuck = c.createGain();
    padDuck.gain.value = 1;
    if (padDuckDest) padDuck.connect(padDuckDest);
    return padDuck;
  } catch {
    return null;
  }
}

/** Point the pad duck bus at the current track's mix gain (per flip). */
export function setPadBusDest(dest) {
  try {
    if (!padDuck || dest === padDuckDest) return;
    padDuck.disconnect();
    padDuckDest = dest || null;
    if (padDuckDest) padDuck.connect(padDuckDest);
  } catch {
    // Ignore.
  }
}

/**
 * Sidechain dip: duck the pad bus at ctx time `t` (a kick just landed)
 * and breathe back up over the next ~300 ms — synced to the beat grid by
 * construction, because the scheduler schedules the kick AT `t`.
 * @param {number} t ctx time of the kick
 * @param {AudioContext} c
 */
export function duckPadsAt(t, c) {
  try {
    if (!padDuck || !c) return;
    const g = padDuck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(DUCK_FLOOR, t);
    g.linearRampToValueAtTime(1, t + DUCK_RECOVER_S);
  } catch {
    // Ignore.
  }
}

// --- the sting duck + the pause muffle (v5-M6 Task 3) ------------------------------

/**
 * The persistent chain every per-track MIX GAIN rides through:
 * duckInput -> [muffle low-pass] -> bus. Stings connect straight to the
 * bus (musicSynth.getStingBus), so a duck or a muffle dips the TRACK but
 * never the sting on top of it. Returns null without a context/bus.
 * @param {AudioContext} c
 * @param {GainNode} bus the music bus
 * @returns {?GainNode} the duck chain's input
 */
export function getDuckInput(c, bus) {
  try {
    if (!c || !bus) return null;
    if (duckInput) return duckInput;
    duckInput = c.createGain();
    duckInput.gain.value = 1;
    muffleFilter = c.createBiquadFilter();
    muffleFilter.type = 'lowpass';
    muffleFilter.frequency.value = OPEN_HZ;
    duckInput.connect(muffleFilter);
    muffleFilter.connect(bus);
    return duckInput;
  } catch {
    duckInput = null;
    muffleFilter = null;
    return null;
  }
}

/**
 * Duck the whole track for a sting: ramp down over 60 ms, hold for
 * `durS`, ramp back over 450 ms — all linear ramps from the CURRENT
 * value, so overlapping stings and crossfades never click (v4's duck was
 * a step; this is the smooth one). No-op without a context.
 * @param {number} durS the sting's length in seconds
 * @param {AudioContext} c
 */
export function duckMusicFor(durS, c) {
  try {
    if (!duckInput || !c) return;
    const hold = Number.isFinite(durS) && durS > 0
      ? Math.min(durS, 6) : 0.75;
    const t = c.currentTime;
    const g = duckInput.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(STING_DUCK_FLOOR, t + STING_DUCK_ATTACK_S);
    g.setValueAtTime(STING_DUCK_FLOOR, t + hold);
    g.linearRampToValueAtTime(1, t + hold + STING_DUCK_RELEASE_S);
  } catch {
    // A missed duck beats a dead game.
  }
}

/**
 * The pause/settings muffle: a short low-pass on the whole track (stings
 * ride above it), lifted with the same ramp when the pause lifts. Pure
 * ramp — setTargetAtTime, no clicks.
 * @param {boolean} on muffle while the run is paused / Settings is up
 * @param {AudioContext} c
 */
export function setMuffle(on, c) {
  try {
    if (!muffleFilter || !c) return;
    muffleFilter.frequency.setTargetAtTime(
      on ? MUFFLE_HZ : OPEN_HZ, c.currentTime, MUFFLE_TAU_S);
  } catch {
    // Ignore.
  }
}

// --- context swaps (the offline renderer) --------------------------------------------

/**
 * Everything this module owns, so the offline renderer can put it back.
 * @returns {object}
 */
export function snapshot() {
  return {
    noiseBuffer, irBuffer, bufferCtx, reverbSend, delaySend, delayNode,
    delayTimeS, padDuck, padDuckDest, duckInput, muffleFilter,
  };
}

/** Put a snapshot back (after an offline render finished recording). */
export function restore(s) {
  noiseBuffer = s.noiseBuffer;
  irBuffer = s.irBuffer;
  bufferCtx = s.bufferCtx;
  reverbSend = s.reverbSend;
  delaySend = s.delaySend;
  delayNode = s.delayNode;
  delayTimeS = s.delayTimeS;
  padDuck = s.padDuck;
  padDuckDest = s.padDuckDest;
  duckInput = s.duckInput;
  muffleFilter = s.muffleFilter;
}

/** Forget every node/buffer (the offline world starts clean). */
export function resetForNewContext() {
  noiseBuffer = null;
  irBuffer = null;
  bufferCtx = null;
  reverbSend = null;
  delaySend = null;
  delayNode = null;
  delayTimeS = -1;
  padDuck = null;
  padDuckDest = null;
  duckInput = null;
  muffleFilter = null;
}