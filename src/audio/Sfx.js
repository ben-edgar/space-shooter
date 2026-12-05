// Tiny sound-effect wrapper around jsfxr (vendor/sfxr.js, loaded globally by
// index.html). Sounds are generated ONCE from presets and cached as reusable
// audio objects; play(name) just fires a fresh playback of the cached sound.
//
// Hard rules (headless Chrome and odd browsers must never crash the game):
// - every jsfxr touch is wrapped in try/catch and existence-checked;
// - if sfxr is missing or generation fails, play() silently no-ops;
// - a module-level mute flag (toggled by `M`) makes play() a no-op.
//
// The preset/volume table below is the single place that maps game events to
// jsfxr presets. `algorithm` is a jsfxr preset name; `vol` is baked into the
// generated sound (jsfxr sound_vol, default 0.25) to set relative loudness.
/* global sfxr */

export const SFX = {
  shoot: { algorithm: 'laserShoot', vol: 0.08 }, // quiet: fired every 220 ms
  explosion: { algorithm: 'explosion', vol: 0.3 }, // enemy kill
  playerDeath: { algorithm: 'hitHurt', vol: 0.5 }, // ship lost
  waveStart: { algorithm: 'blipSelect', vol: 0.4 }, // WAVE N card
  hueFlip: { algorithm: 'tone', vol: 0.25 }, // short distinct blip
};

// name -> jsfxr audio object (from sfxr.toWave(...).getAudio()), or null.
const sounds = new Map();
let initialized = false;
let muted = false;

/**
 * Generate (once) the cached sounds. Safe to call from a scene's create();
 * any failure (no sfxr, no WebAudio, odd browser) leaves play() a no-op.
 */
export function initSfx() {
  if (initialized) return;
  initialized = true;
  try {
    if (typeof sfxr === 'undefined' || typeof sfxr.generate !== 'function') return;
    for (const [name, spec] of Object.entries(SFX)) {
      try {
        // toWave renders the sample buffer once; getAudio() returns a small
        // object whose play() starts a fresh source node from the cached
        // buffer, so one render serves every playback.
        const wave = sfxr.toWave(sfxr.generate(spec.algorithm, { sound_vol: spec.vol }));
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
 * Play a named sound (see SFX). No-op when muted, not initialized, or when
 * anything in the audio stack fails.
 * @param {string} name one of the SFX keys
 */
export function playSfx(name) {
  if (muted) return;
  const sound = sounds.get(name);
  if (!sound) return;
  try {
    sound.play();
  } catch {
    // Headless/odd audio environments: stay silent, stay alive.
  }
}

/** @returns {boolean} whether sound effects are muted */
export function isMuted() {
  return muted;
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

/** Test seam: forget cached sounds and the init guard. */
export function resetSfxForTests() {
  sounds.clear();
  initialized = false;
  muted = false;
}