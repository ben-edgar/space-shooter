// Tiny sound-effect wrapper around jsfxr (vendor/sfxr.js, loaded globally by
// index.html). Sounds are generated ONCE from the FIXED, hand-tuned parameter
// literals in src/logic/sfxParams.js (v5-M6 Task 1 — v4 randomized them with
// sfxr.generate(preset), so every page load sounded different and some came
// out shrill) and cached as reusable audio objects; play(name) just fires a
// fresh playback of the cached sound.
//
// Hard rules (headless Chrome and odd browsers must never crash the game):
// - every jsfxr touch is wrapped in try/catch and existence-checked;
// - if sfxr is missing or generation fails, play() silently no-ops;
// - a module-level mute flag (toggled by `M`) makes play() a no-op.
//
// The preset/volume table below is the single place that maps game events to
// sounds. `algorithm` names the vendor preset the FIXED parameters in
// src/logic/sfxParams.js were tuned FROM (provenance only — nothing plays the
// randomized preset anymore); `vol` is the relative loudness, applied at
// render time as the jsfxr sound_vol (default 0.25 in the literals).
/* global sfxr */

import { SFX_PARAMS, sfxNoiseRandom } from '../logic/sfxParams.js';

export const SFX = {
  shoot: { algorithm: 'laserShoot', vol: 0.08 }, // quiet: fired every 220 ms
  explosion: { algorithm: 'explosion', vol: 0.3 }, // enemy kill
  playerDeath: { algorithm: 'hitHurt', vol: 0.5 }, // ship lost
  waveStart: { algorithm: 'blipSelect', vol: 0.4 }, // WAVE N card (v5-M6: warm low blip)
  // v5-M15: the soft UI click every menu button press plays (hover/press
  // states live in src/ui/menuButton.js). Deliberately QUIET — a tick under
  // the menu music, never over it — and it rides the same mute flag and the
  // SFX volume slider as everything else in this table.
  uiClick: { algorithm: 'blipSelect', vol: 0.14 },
  hueFlip: { algorithm: 'tone', vol: 0.25 }, // short distinct blip
  upgradePick: { algorithm: 'blipSelect', vol: 0.35 }, // upgrade card chosen (v5-M6: warm low blip)
  // M6: shard collected — a bright coin chime, deliberately distinct from
  // the enemy-hit explosion (currency feedback never reads as combat).
  shardPickup: { algorithm: 'pickupCoin', vol: 0.3 },
  // M8 hangar: a purchase lands (a richer coin chime than a pickup) and a
  // refused buy (unaffordable/maxed) gets a short dull thud.
  purchase: { algorithm: 'pickupCoin', vol: 0.45 },
  // v5-M13: the new-best fanfare's sting on GameOver — a warm rising
  // chime, richer than a purchase (fixed params in src/logic/sfxParams.js).
  newBestSting: { algorithm: 'pickupCoin', vol: 0.42 },
  denied: { algorithm: 'hitHurt', vol: 0.18 },
  // v4-M4: the ability came off cooldown mid-run — a soft rising chime,
  // deliberately softer than a purchase and distinct from every pickup.
  abilityReady: { algorithm: 'powerUp', vol: 0.28 },
  // v5-M10 shot feel: a wrong-hue shot glances off with a dull metallic
  // tink (rate-limited per bullet by the spark cooldown), and a matching
  // shot landing on armor gets a short dry tick (pitched up a few
  // semitones on the last hit before a kill — KILL_HIT_PITCH_SEMIS).
  glanceTink: { algorithm: 'hitHurt', vol: 0.16 },
  enemyHit: { algorithm: 'blipSelect', vol: 0.12 },
  // v5-M7: one fixed signature sound per new enemy type (the params live
  // in src/logic/sfxParams.js — never randomized). Binary plays on a pair
  // kill/rebuild, bastion when its shell breaks, lancer when a charge
  // launches, weaver when a curtain fires — plus layered on every kill of
  // the type (Enemies.kill).
  enemyBinary: { algorithm: 'tone', vol: 0.3 },
  enemyBastion: { algorithm: 'hitHurt', vol: 0.4 },
  enemyLancer: { algorithm: 'laserShoot', vol: 0.26 },
  enemyWeaver: { algorithm: 'powerUp', vol: 0.22 },
  // v5-M8: the boss PHASE-CHANGE beat's roar — a warm, low growl, fixed
  // params in src/logic/sfxParams.js (never randomized).
  bossRoar: { algorithm: 'tone', vol: 0.4 },
  // v5-M8 task 2: ECLIPSE and THE LOOM's own cues — fixed, warm, same
  // doctrine as bossRoar (params in src/logic/sfxParams.js).
  eclipseSwap: { algorithm: 'tone', vol: 0.2 }, // the swap wind-up shimmer
  bossEclipse: { algorithm: 'tone', vol: 0.42 }, // the merge / its death swell
  bossLoom: { algorithm: 'hitHurt', vol: 0.42 }, // the frame shatters / death
  loomThread: { algorithm: 'laserShoot', vol: 0.2 }, // a thread snaps
  loomRegrow: { algorithm: 'powerUp', vol: 0.16 }, // a thread re-weaves
  // v5-M8 task 3: MIRROR SENTINEL and COIL SERPENT's own cues — fixed,
  // warm, same doctrine (params in src/logic/sfxParams.js).
  mirrorReflect: { algorithm: 'tone', vol: 0.22 }, // a wrong-hue shot glances off
  mirrorShatter: { algorithm: 'hitHurt', vol: 0.42 }, // the shield falls
  bossMirror: { algorithm: 'tone', vol: 0.42 }, // the sentinel's death swell
  coilOpen: { algorithm: 'laserShoot', vol: 0.3 }, // the head's lock breaks
  bossCoil: { algorithm: 'hitHurt', vol: 0.44 }, // the serpent's death swell
  // v5-M8 task 4: THE CONDUCTOR's own cues — fixed, warm, same doctrine
  // (params in src/logic/sfxParams.js).
  conductorCue: { algorithm: 'blipSelect', vol: 0.2 }, // a volley's downbeat cue tick
  conductorCrack: { algorithm: 'hitHurt', vol: 0.42 }, // the baton shield falls
  bossConductor: { algorithm: 'tone', vol: 0.44 }, // the conductor's death swell
};

// name -> jsfxr audio object (from sfxr.toWave(...).getAudio()), or null.
const sounds = new Map();
// v5-M15 seam: name -> how many times playSfx actually scheduled it (past
// the mute + first-gesture gates). e2e checks the UI click plays AND respects
// mute by watching this counter; getPlayCount() is also published on
// window.__hbSfx for the specs.
const playCounts = new Map();
// name -> the jsfxr Params object the bank was generated from (M7 hue
// chain): the pitch-stepped kill variants are DERIVED from these, so every
// semitone step of one sound keeps its character.
const baseParams = new Map();
// "name#semis" -> pitch-shifted audio object, generated lazily per step.
const pitched = new Map();
let initialized = false; // gesture listeners installed
let generated = false; // sound bank rendered
let muted = false;
let unlocked = false; // a user gesture has happened (see initSfx)
// v5-M15: the uiClick de-dup window (see playSfx).
let lastUiClickAt = -1e9;

/** Monotonic-ish clock for the uiClick de-dup (never a crash source). */
function nowMs() {
  try {
    if (typeof performance !== 'undefined'
      && typeof performance.now === 'function') return performance.now();
  } catch {
    // fall through
  }
  return Date.now();
}
// M10 master volume (0..1, set from the save via setVolume). jsfxr bakes
// loudness into the generated sample buffer (sound_vol), so a volume change
// can't ride a playback property — instead it scales the per-spec sound_vol
// at GENERATION time and clears the cache, so the next play() re-renders the
// bank at the new level (one render per change is cheap; generation happens
// at most a handful of times per session). The pure clamp/percent math for
// the settings UI lives in src/logic/settings.js.
let volume = 1;

// WHY SOUND GENERATION IS DEFERRED UNTIL THE FIRST USER GESTURE:
// jsfxr's AudioContext is closure-private (vendor/sfxr.js `_actx`, created
// inside getAudio()) and the vendor never calls resume(). A context created
// before any user gesture starts 'suspended' in Chrome and the game would be
// permanently silent. The context is NOT reachable for a "resume it on the
// gesture" fix: before the first playback the only objects we hold are the
// vendor's play wrappers, which keep no context reference. (After a play(),
// the returned BufferSource node's standard `.context` property does point
// back at it — we exploit that below as insurance.) So instead we gate
// generation on a real user gesture: playSfx() no-ops until the first
// 'keydown'/'pointerdown', and the first playSfx() after it generates the
// bank — a context created after user activation starts 'running', so sound
// works. Every play()'s returned node context is cached and resume()'d on
// later gestures for browsers that still suspend/interrupt (e.g. Safari).
const cachedContexts = new Set();

function resumeCachedContexts() {
  for (const ctx of cachedContexts) {
    try {
      if (ctx.state !== 'suspended') continue;
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Best-effort only; never let audio problems reach input handling.
    }
  }
}

/**
 * Prepare audio from a scene's create(): installs one-time gesture listeners
 * that flip the `unlocked` flag. Does NOT render sounds — generation waits
 * for the first gesture so the AudioContext is created post-activation
 * (see the note above). Any failure (no DOM, odd browser) leaves play() a
 * safe no-op.
 */
export function initSfx() {
  if (initialized) return;
  initialized = true;
  try {
    if (typeof document === 'undefined'
      || typeof document.addEventListener !== 'function') return;
    const onGesture = () => {
      unlocked = true;
      resumeCachedContexts();
      document.removeEventListener('keydown', onGesture);
      document.removeEventListener('pointerdown', onGesture);
    };
    document.addEventListener('keydown', onGesture);
    document.addEventListener('pointerdown', onGesture);
  } catch {
    // Never let audio problems reach the game loop.
  }
}

/**
 * Render one sound through the vendor with a DETERMINISTIC noise seed
 * (v5-M6): jsfxr fills its noise buffer from Math.random() at render time,
 * so without this even fixed parameters would give the noise sounds a new
 * texture on every load/render. The swap is synchronous and scoped to the
 * render; Math.random is always restored (a dropped sound beats a broken
 * RNG). Pure math happens inside sfxr.toWave — nothing else can observe the
 * swap in this single-threaded tick.
 * @param {object} params a full jsfxr parameter object
 * @returns {object} the vendor's wave object (toWave's return)
 */
function renderWave(params) {
  const orig = Math.random;
  try {
    Math.random = sfxNoiseRandom();
    return sfxr.toWave(params);
  } finally {
    Math.random = orig;
  }
}

/** Render the cached sounds once. Only reached after a user gesture. */
function generateSounds() {
  if (generated) return;
  generated = true;
  try {
    if (typeof sfxr === 'undefined' || typeof sfxr.toWave !== 'function') {
      return;
    }
    for (const [name, spec] of Object.entries(SFX)) {
      try {
        // v5-M6: the FIXED parameter literal for this sound (identical every
        // load), with only sound_vol overridden — the M10 master volume
        // scales each sound's baked loudness, keeping the built-in mix. The
        // copy (never the frozen literal) is kept so the M7 pitched variants
        // can derive from it with a shifted p_base_freq.
        const fixed = SFX_PARAMS[name];
        if (!fixed) continue;
        const params = { ...fixed, sound_vol: spec.vol * volume };
        baseParams.set(name, params);
        const wave = renderWave(params);
        sounds.set(name, wave.getAudio());
      } catch {
        // One bad preset must not take the others down.
      }
    }
  } catch {
    // Never let audio problems reach the game loop.
  }
}

/**
 * The jsfxr base-frequency parameter for a sound pitched `semis` semitones
 * up from `baseFreq`. jsfxr's pitch is 1/(f*f + 0.001) (see vendor's
 * period math), so multiplying the frequency by 2^(semis/12) means
 * f1 = sqrt(2^(semis/12) * (f0^2 + 0.001) - 0.001). Pure — tested.
 * @param {number} baseFreq the preset's p_base_freq (0..1)
 * @param {number} semis semitones up (>= 0)
 * @returns {number} the shifted p_base_freq (clamped 0..2)
 */
export function freqForSemitones(baseFreq, semis) {
  const f0 = Number.isFinite(baseFreq) ? Math.min(Math.max(baseFreq, 0), 1) : 0;
  const steps = Number.isFinite(semis) ? Math.max(0, semis) : 0;
  const ratio = Math.pow(2, steps / 12);
  const f1 = Math.sqrt(ratio * (f0 * f0 + 0.001) - 0.001);
  return Math.min(Math.max(f1, 0), 2);
}

/**
 * The pitch-stepped variant of a bank sound (M7 hue chain: the kill sound
 * rises a semitone per chain step). jsfxr presets are fixed, so the
 * variant is regenerated LAZILY on first use from the cached Params with
 * a shifted p_base_freq — one render per (name, semis) pair, then cached.
 * Returns null when the base is missing or generation fails (play() then
 * falls back to the unshifted sound — silence beats a crash).
 * @param {string} name an SFX key
 * @param {number} semis semitones up (1..12)
 * @returns {object|null} the audio object, or null
 */
function pitchedSound(name, semis) {
  const key = `${name}#${semis}`;
  if (pitched.has(key)) return pitched.get(key);
  const base = baseParams.get(name);
  const spec = SFX[name];
  if (!base || !spec) return null;
  try {
    const copy = Object.assign({}, base);
    copy.p_base_freq = freqForSemitones(base.p_base_freq, semis);
    copy.sound_vol = spec.vol * volume; // match the current master volume
    const audio = renderWave(copy).getAudio();
    pitched.set(key, audio);
    return audio;
  } catch {
    return null;
  }
}

/**
 * Play a named sound (see SFX). No-op when muted, before the first user
 * gesture, or when anything in the audio stack fails.
 * @param {string} name one of the SFX keys
 * @param {number} [semis=0] pitch the sound UP this many semitones (M7:
 *        the kill sound steps up per chain). Clamped 0..12; generation or
 *        lookup failures fall back to the unshifted sound.
 */
export function playSfx(name, semis = 0) {
  if (muted || !unlocked) return;
  // v5-M15: the UI click is de-duplicated to ONE per 60 ms — a button is a
  // label AND a tap zone, so one tap fires pointerdown twice; two stacked
  // samples would read as one louder click instead of a soft tick.
  if (name === 'uiClick') {
    const t = nowMs();
    if (t - lastUiClickAt < 60) return;
    lastUiClickAt = t;
  }
  playCounts.set(name, (playCounts.get(name) ?? 0) + 1);
  generateSounds();
  let sound = sounds.get(name);
  const step = Number.isFinite(semis)
    ? Math.min(12, Math.max(0, Math.floor(semis))) : 0;
  if (step > 0) sound = pitchedSound(name, step) ?? sound;
  if (!sound) return;
  try {
    // HTMLAudio fallback (no WebAudio): a reused <audio> element stays parked
    // at the end after its first play, so rewind before replaying it.
    if (typeof sound.currentTime === 'number') {
      try {
        sound.currentTime = 0;
      } catch {
        // Not seekable yet (metadata unloaded): fine, stay silent, stay alive.
      }
    }
    const node = sound.play();
    if (node && node.context && typeof node.context.resume === 'function') {
      // WebAudio branch: the vendor's play() returns its BufferSource node,
      // whose standard .context is the only reachable handle on jsfxr's
      // private AudioContext. Cache it so later gestures can resume it.
      cachedContexts.add(node.context);
    } else if (node && typeof node.catch === 'function') {
      // HTMLAudio fallback: play() rejects when the browser blocks autoplay;
      // swallow it — silence beats an unhandled rejection.
      node.catch(() => {});
    }
    // Vendor leak fix: the vendor's play() pushes every BufferSource into
    // sound.channels and never prunes finished ones, so the array grows
    // without bound across a session. The node has already started, so drop
    // the reference (the source keeps playing; GC reclaims it when done).
    if (Array.isArray(sound.channels)) sound.channels.length = 0;
  } catch {
    // Headless/odd audio environments: stay silent, stay alive.
  }
}

/**
 * playSfx gated on a scene's attract flag: the Title's dimmed attract
 * backdrop must never make noise once audio unlocks; a real Game scene
 * (no `attract` on the scene data, or false) plays normally.
 * @param {Phaser.Scene} scene the scene owning the effect (Game sets
 *        `attract` in create())
 * @param {string} name one of the SFX keys
 * @param {number} [semis=0] pitch shift in semitones (see playSfx)
 */
export function playSfxInScene(scene, name, semis = 0) {
  if (scene && scene.attract) return;
  playSfx(name, semis);
}

/**
 * Set the master volume (M10). Clamped to 0..1; hostile values fall back to
 * 1 (never silent by accident). Clears the cached bank so the next play()
 * regenerates every sound at the new level — the audible change the settings
 * slider promises.
 * @param {number} value 0..1
 * @returns {number} the volume now in effect
 */
export function setVolume(value) {
  volume = typeof value === 'number' && Number.isFinite(value)
    ? Math.min(Math.max(value, 0), 1) : 1;
  sounds.clear();
  baseParams.clear(); // the pitched variants carry the old volume: re-render
  pitched.clear();
  generated = false;
  return volume;
}

/** @returns {number} the master volume currently in effect (0..1) */
export function getVolume() {
  return volume;
}

/** @returns {boolean} whether sound effects are muted */
export function isMuted() {
  return muted;
}

/**
 * v5-M15 seam: how many times a named sound was actually scheduled (muted
 * and pre-gesture calls never count). The specs read it via
 * window.__hbSfx.getPlayCount('uiClick').
 * @param {string} name an SFX key
 * @returns {number} the play count (0 when never played)
 */
export function getPlayCount(name) {
  return playCounts.get(name) ?? 0;
}

// Publish the seam for the e2e tools (testing convenience, never a crash).
try {
  if (typeof window !== 'undefined') {
    window.__hbSfx = { getPlayCount };
  }
} catch {
  // Headless shims without a window: the export above still works.
}

/** Set the mute flag explicitly. @param {boolean} value */
export function setMuted(value) {
  muted = Boolean(value);
  return muted;
}

/** Flip the mute flag. @returns {boolean} the new muted state */
export function toggleMuted() {
  muted = !muted;
  return muted;
}

/** Test seam: forget cached sounds, the init guard and the gesture flag. */
export function resetSfxForTests() {
  sounds.clear();
  baseParams.clear();
  pitched.clear();
  initialized = false;
  generated = false;
  muted = false;
  unlocked = false;
  volume = 1;
  cachedContexts.clear();
}
