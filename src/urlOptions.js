// URL option helpers shared by the entry point and the scenes.
// ?demo=1        attract-mode autopilot
// ?scene=<Key>   start directly in that scene (case-insensitive)
// ?pauseat=<ms>  debug seam: auto-pause the Game once at that scene time
// ?wave=N        debug seam: the Game starts at wave N (clamped to >= 1)
// ?seed=N        debug seam: deterministic seeded RNG for gameplay randomness
import { makeRng } from './logic/rng.js';

function getParams() {
  const search = (window.location?.search ?? '').replace(/^[?#]+/, '');
  return new URLSearchParams(search);
}

/** True when ?demo=1 (or demo=true) is present. */
export function isDemoMode() {
  const demo = getParams().get('demo');
  return demo === '1' || demo === 'true';
}

/** The raw ?scene= value, or null when absent. */
export function requestedScene() {
  return getParams().get('scene');
}

/**
 * The ?pauseat=<ms> value as a number, or null when absent/invalid. Used to
 * auto-pause a running Game at a known moment (pause screenshotting); the
 * Game consumes it once and never pauses again.
 * @returns {number|null} scene time in ms, or null
 */
export function pauseAtMs() {
  const raw = getParams().get('pauseat');
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * The ?wave=N value: the wave the Game should start at. Defaults to 1;
 * invalid values fall back to 1 and everything clamps up to >= 1.
 * @returns {number} 1-based wave number
 */
export function requestedWave() {
  const raw = getParams().get('wave');
  if (raw === null) return 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.floor(n));
}

/**
 * The ?seed=N value as a seeded PRNG, or null when absent/invalid. Gameplay
 * randomness (hue assignment, dive swings/durations/gaps/picks) flows through
 * this, so the same seed replays the same run.
 * @returns {(() => number)|null} uniform [0,1) generator, or null
 */
export function seededRng() {
  const raw = getParams().get('seed');
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return makeRng(Math.floor(n));
}