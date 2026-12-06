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
  upgradePick: { algorithm: 'blipSelect', vol: 0.35 }, // upgrade card chosen
  // M6: shard collected — a bright coin chime, deliberately distinct from
  // the enemy-hit explosion (currency feedback never reads as combat).
  shardPickup: { algorithm: 'pickupCoin', vol: 0.3 },
  // M8 hangar: a purchase lands (a richer coin chime than a pickup) and a
  // refused buy (unaffordable/maxed) gets a short dull thud.
  purchase: { algorithm: 'pickupCoin', vol: 0.45 },
  denied: { algorithm: 'hitHurt', vol: 0.18 },
};

// name -> jsfxr audio object (from sfxr.toWave(...).getAudio()), or null.
const sounds = new Map();
let initialized = false; // gesture listeners installed
let generated = false; // sound bank rendered
let muted = false;
let unlocked = false; // a user gesture has happened (see initSfx)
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

/** Render the cached sounds once. Only reached after a user gesture. */
function generateSounds() {
  if (generated) return;
  generated = true;
  try {
    if (typeof sfxr === 'undefined' || typeof sfxr.generate !== 'function') return;
    for (const [name, spec] of Object.entries(SFX)) {
      try {
        // toWave renders the sample buffer once; getAudio() returns a small
        // object whose play() starts a fresh source node from the cached
        // buffer, so one render serves every playback. The M10 master volume
        // scales each preset's baked sound_vol, keeping the built-in mix.
        const wave = sfxr.toWave(sfxr.generate(
          spec.algorithm, { sound_vol: spec.vol * volume }));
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
 * Play a named sound (see SFX). No-op when muted, before the first user
 * gesture, or when anything in the audio stack fails.
 * @param {string} name one of the SFX keys
 */
export function playSfx(name) {
  if (muted || !unlocked) return;
  generateSounds();
  const sound = sounds.get(name);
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
 */
export function playSfxInScene(scene, name) {
  if (scene && scene.attract) return;
  playSfx(name);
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
  initialized = false;
  generated = false;
  muted = false;
  unlocked = false;
  volume = 1;
  cachedContexts.clear();
}
