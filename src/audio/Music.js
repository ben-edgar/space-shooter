// Web Audio music engine (v3-M9). A hand-rolled lookahead scheduler — the
// classic pattern: a 25 ms setInterval checks a 100 ms horizon and schedules
// every step that falls inside it slightly AHEAD of time, so the audio clock
// (not frame timing) stays sample-accurate. All patterns, tempos and rules
// are pure data in src/logic/music.js; this file only turns them into
// oscillators and noise.
//
// Hard rules (mirroring src/audio/Sfx.js):
// - the AudioContext is created only AFTER a real user gesture (keydown /
//   pointerdown): a context made before activation stays 'suspended' in
//   Chrome and the music would never run;
// - every Web Audio touch is wrapped — no AudioContext (headless, odd
//   browsers) leaves the engine a SILENT no-op, while the state seam
//   (window.__musicState) still reports the intended track/layers;
// - exactly ONE track plays: setTrack stops the previous scheduler (and
//   ramps its scheduled voices out) before starting the new one;
// - document hidden → ctx.suspend(); visible → resume only if it was
//   running when we hid.

import {
  TRACK_TEMPO, TRACK_PATTERNS, LAYER_PATTERNS, STEPS_PER_BAR,
  stepToTime, noteToFreq, layersForChain, rootForSector,
  patternAt, FIXED_KEY_ROOT, TRACKS,
} from '../logic/music.js';
import { loadSave } from '../logic/save.js';
import { musicVolumeFor } from '../logic/settings.js';

// Lookahead scheduler tuning (the classic 25 ms tick / 100 ms horizon).
const TICK_MS = 25;
const HORIZON_S = 0.1;
// A touch past the horizon start, so the first step never lands in the past.
const START_LEAD_S = 0.06;

/** Default music bus level (DESIGN v3-M9); the settings slider overrides. */
export const DEFAULT_MUSIC_VOLUME = 0.6;

// Per-voice peak gains (the music bus multiplies these by musicVolume).
const PEAKS = {
  bass: 0.4, arp: 0.16, kick: 0.55, tom: 0.35, hat: 0.1,
  layerA: 0.11, layerB: 0.07,
};

let ctx = null;
let ctxFailed = false; // context creation threw once: never retry
let musicBus = null; // persistent GainNode -> destination
let noiseBuffer = null;
let initialized = false; // gesture + visibility listeners installed
let unlocked = false; // a user gesture has happened
let track = null; // the intended/current track name (or null)
let keyRoot = FIXED_KEY_ROOT; // the game track's root (sector rotation)
let chain = 0;
let musicVolume = DEFAULT_MUSIC_VOLUME;
let muted = false;
let timer = null; // the scheduler's setInterval handle (null = stopped)
let step = 0;
let nextTime = 0; // ctx time of the next step to schedule
let voices = new Set(); // live {src, gain} pairs (ramped out on stop)
let wasRunningWhenHidden = false;

// --- state seam ---------------------------------------------------------------

/**
 * The engine's observable state — the e2e seam (window.__musicState). The
 * intended track/layers/mute are tracked INDEPENDENTLY of whether audio can
 * actually play, so the headless checks never depend on sound.
 * @returns {{track: string|null, layerA: boolean, layerB: boolean,
 *            muted: boolean, musicVolume: number, activeTracks: string[]}}
 */
export function getState() {
  const layers = layersForChain(chain);
  return {
    track,
    layerA: layers.layerA,
    layerB: layers.layerB,
    muted,
    musicVolume,
    // Structurally 0 or 1 (one scheduler), which is exactly what the
    // "never stack two tracks" contract needs to prove.
    activeTracks: timer !== null && track ? [track] : [],
    // Honesty for the e2e seam: whether the scheduler is actually running
    // and how many voices exist right now (bounded: each voice is stopped
    // within ~0.1s of its step, so a leak would grow this monotonically).
    schedulerRunning: timer !== null,
    voices: voices ? voices.size : 0,
  };
}

// The seam exists as soon as this module loads in a browser (tests read it
// before any gesture, before any sound could exist).
if (typeof window !== 'undefined') {
  window.__musicState = () => getState();
}

// --- context / bus -------------------------------------------------------------

/** The AudioContext, created lazily; null when audio is unavailable. */
function ensureContext() {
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
    musicBus = ctx.createGain();
    musicBus.gain.value = muted ? 0 : musicVolume;
    musicBus.connect(ctx.destination);
    return ctx;
  } catch {
    ctxFailed = true;
    ctx = null;
    musicBus = null;
    return null;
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

/** Apply the mute/volume state to the bus (0 when muted). */
function applyBusGain() {
  try {
    if (musicBus && ctx) {
      musicBus.gain.setTargetAtTime(muted ? 0 : musicVolume, ctx.currentTime, 0.02);
    }
  } catch {
    // Never let audio problems reach the game loop.
  }
}

// --- voices ------------------------------------------------------------------------

/** Track a live voice so a track switch can ramp it out immediately. */
function trackVoice(src, gain) {
  const entry = { src, gain };
  voices.add(entry);
  // Drop the bookkeeping entry when the voice finishes on its own.
  src.onended = () => { voices.delete(entry); };
}

/**
 * One melodic voice: oscillator + gain envelope, scheduled `durS` seconds
 * from time `t`. Silent no-ops without a context.
 */
function playTone(t, freq, durS, wave, peak) {
  const c = ctx;
  if (!c || !musicBus) return;
  try {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = wave;
    osc.frequency.value = freq;
    const end = t + Math.max(durS, 0.05);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain);
    gain.connect(musicBus);
    osc.start(t);
    osc.stop(end + 0.05);
    trackVoice(osc, gain);
  } catch {
    // A dropped voice beats a dead game.
  }
}

/** A drum hit at time `t`: kick (pitch-dropping sine), tom, or noise hat. */
function playDrum(kind, t) {
  const c = ctx;
  if (!c || !musicBus) return;
  try {
    if (kind === 'hat') {
      const buf = getNoiseBuffer();
      if (!buf) return;
      const src = c.createBufferSource();
      src.buffer = buf;
      const filter = c.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 6500;
      const gain = c.createGain();
      gain.gain.setValueAtTime(PEAKS.hat, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(musicBus);
      src.start(t);
      src.stop(t + 0.08);
      trackVoice(src, gain);
      return;
    }
    // Kick / tom: a sine whose pitch drops under a quick decay.
    const kick = kind === 'kick';
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    const f0 = kick ? 130 : 210;
    const f1 = kick ? 42 : 80;
    const dur = kick ? 0.16 : 0.2;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    gain.gain.setValueAtTime(kick ? PEAKS.kick : PEAKS.tom, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(musicBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
    trackVoice(osc, gain);
  } catch {
    // Stay silent, stay alive.
  }
}

/** Fire one pattern slot (melodic note or drum) at time `t`. */
function fireSlot(slot, voice, t, root) {
  if (!slot) return;
  if (slot.drum) {
    playDrum(slot.drum, t);
    return;
  }
  const stepDur = 60 / TRACK_TEMPO[track] / 4;
  const durS = (Number.isFinite(slot.d) ? Math.max(1, slot.d) : 1) * stepDur;
  const peak = voice === 'bass' ? PEAKS.bass
    : voice === 'arp' ? PEAKS.arp
    : voice === 'layerA' ? PEAKS.layerA
    : PEAKS.layerB;
  playTone(t, noteToFreq(root + slot.n), durS, slot.wave, peak);
}

// --- the scheduler -------------------------------------------------------------------

/** Schedule everything inside the lookahead horizon (one tick). */
function tick() {
  const c = ctx;
  if (!c || !track) return;
  try {
    const spec = TRACK_PATTERNS[track];
    const bpm = TRACK_TEMPO[track];
    if (!spec || !bpm) return;
    // Menu/boss stay in the fixed key; the game track follows the sector.
    const root = track === 'game' ? keyRoot : FIXED_KEY_ROOT;
    const layers = track === 'game' ? layersForChain(chain) : null;
    while (nextTime < c.currentTime + HORIZON_S) {
      const s = step;
      fireSlot(patternAt(spec.bass, s), 'bass', nextTime, root);
      fireSlot(patternAt(spec.arp, s), 'arp', nextTime, root);
      fireSlot(patternAt(spec.drums, s), 'drums', nextTime, root);
      if (layers && layers.layerA) {
        fireSlot(patternAt(LAYER_PATTERNS.a, s), 'layerA', nextTime, root);
      }
      if (layers && layers.layerB) {
        fireSlot(patternAt(LAYER_PATTERNS.b, s), 'layerB', nextTime, root);
      }
      nextTime += stepToTime(1, bpm);
      step = (step + 1) % STEPS_PER_BAR;
    }
  } catch {
    // A dropped tick is fine: the next one re-syncs from nextTime.
  }
}

/** Ramp every scheduled voice out NOW (the switch must be immediate). */
function stopVoices() {
  if (!ctx) {
    voices.clear();
    return;
  }
  const now = ctx.currentTime;
  for (const v of voices) {
    try {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setTargetAtTime(0, now, 0.01);
      v.src.stop(now + 0.05);
    } catch {
      // Already-stopped voices throw on stop(): harmless.
    }
  }
  voices.clear();
}

/** Start the scheduler for the current track (no-op without audio). */
function startScheduler() {
  if (timer !== null) return;
  const c = ensureContext();
  if (!c) return;
  try {
    if (c.state === 'suspended' && typeof c.resume === 'function') {
      const p = c.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    step = 0;
    nextTime = c.currentTime + START_LEAD_S;
    timer = setInterval(tick, TICK_MS);
  } catch {
    timer = null;
  }
}

/** Stop the scheduler and every scheduled voice (never stacks). */
function stopScheduler() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  stopVoices();
}

// --- public API ------------------------------------------------------------------------

/**
 * Prepare the engine from a scene's create(): installs the one-time gesture
 * listeners (the AudioContext is only CREATED after a real gesture — see the
 * header) and the visibilitychange handler. Safe to call repeatedly and
 * safe in Node/headless (everything below is guarded).
 */
export function initMusic() {
  if (initialized) return;
  initialized = true;
  try {
    // Pick up the saved music level before any sound can play (the Settings
    // screen and the Game re-apply it live; this covers a cold boot).
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const save = loadSave(window.localStorage);
        setMusicVolume(musicVolumeFor(save));
      }
    } catch {
      // Hostile storage: the default level stands.
    }
    if (typeof document === 'undefined'
      || typeof document.addEventListener !== 'function') return;
    const onGesture = () => {
      unlocked = true;
      document.removeEventListener('keydown', onGesture);
      document.removeEventListener('pointerdown', onGesture);
      if (track) startScheduler();
    };
    document.addEventListener('keydown', onGesture);
    document.addEventListener('pointerdown', onGesture);
    document.addEventListener('visibilitychange', () => {
      try {
        if (!ctx) return;
        if (document.hidden) {
          if (ctx.state === 'running') {
            wasRunningWhenHidden = true;
            ctx.suspend();
          }
        } else if (wasRunningWhenHidden
          && ctx.state === 'suspended') {
          wasRunningWhenHidden = false;
          const p = ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch {
        // Visibility hiccups must never crash the game.
      }
    });
  } catch {
    // Never let audio problems reach the game loop.
  }
}

/**
 * Switch to a track (or silence with null). STOPS the previous scheduler
 * immediately — two tracks can never stack — and starts the new one when a
 * gesture has happened and audio exists; before the first gesture the switch
 * is recorded and the scheduler starts on unlock. No-op when the track is
 * already playing.
 * @param {string|null} name 'menu' | 'game' | 'boss' | null
 */
export function setTrack(name) {
  const next = TRACKS.includes(name) ? name : null;
  if (next === track) {
    // Already the target: make sure it is actually running (e.g. the first
    // call happened before the unlock gesture).
    if (next !== null && timer === null && unlocked) startScheduler();
    return;
  }
  stopScheduler();
  track = next;
  if (next !== null && unlocked) startScheduler();
}

/** @returns {string|null} the current track name (the seam's source) */
export function getTrack() {
  return track;
}

/**
 * The game track's key root from the sector (rootForSector rotates A/G/C/D
 * with the palette cycle). Menu/boss ignore the sector. Pure lookup here;
 * the engine reads it at schedule time, so a sector change at a wave
 * boundary lands within the lookahead horizon.
 * @param {number} sector 1-based sector number
 */
export function setSector(sector) {
  keyRoot = rootForSector(sector);
}

/**
 * Feed the run's chain (the scene polls chain.chain every frame). The layer
 * flags are read from src/logic/music.js at schedule time, so a chain change
 * lands within the lookahead horizon — no rescheduling.
 * @param {number} n the current hue chain
 */
export function setChain(n) {
  chain = typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

/**
 * Set the music bus level (0..1; hostile values fall back to the default).
 * Applies to the live bus immediately.
 * @param {number} value 0..1
 * @returns {number} the level now in effect
 */
export function setMusicVolume(value) {
  musicVolume = typeof value === 'number' && Number.isFinite(value)
    ? Math.min(Math.max(value, 0), 1) : DEFAULT_MUSIC_VOLUME;
  applyBusGain();
  return musicVolume;
}

/** @returns {number} the music bus level in effect (0..1) */
export function getMusicVolume() {
  return musicVolume;
}

/**
 * Mute/unmute the MUSIC bus (the shared M key drives this together with
 * Sfx's own mute — src/audio/muteKey.js). Scheduling continues; the bus
 * gain simply goes to 0, so unmuting resumes seamlessly.
 * @param {boolean} value
 */
export function setMuted(value) {
  muted = Boolean(value);
  applyBusGain();
}

/** @returns {boolean} whether music is muted */
export function isMuted() {
  return muted;
}

/** Test seam: reset every piece of engine state (browser-only use). */
export function resetMusicForTests() {
  stopScheduler();
  track = null;
  keyRoot = FIXED_KEY_ROOT;
  chain = 0;
  musicVolume = DEFAULT_MUSIC_VOLUME;
  muted = false;
  unlocked = false;
  wasRunningWhenHidden = false;
}