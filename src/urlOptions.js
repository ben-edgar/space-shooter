// URL option helpers shared by the entry point and the scenes.
// ?demo=1        attract-mode autopilot
// ?scene=<Key>   start directly in that scene (case-insensitive)
// ?pauseat=<ms>  debug seam: auto-pause the Game once at that scene time
// ?wave=N        debug seam: the Game starts at wave N (clamped to 1..999)
// ?seed=N        debug seam: deterministic seeded RNG for gameplay randomness
// ?god=1         debug seam: the player is invulnerable (for testing tough
//                waves and the debug damage helpers in tests/e2e)
// ?touch=1        force touch mode (touch UI + drag controls) on any device
// ?upgrade=<id>    debug seam: the next upgrade screen's FIRST card is that
//                  upgrade (must be a pool id; unknown ids are ignored)
// ?shards=N        debug seam: spawn N shard pickups mid-screen at Game
//                  start (for shard screenshots; clamped to 1..40)
// ?ship=<id>       debug seam: boot the Game with that ship (src/logic/
//                  ships.js id; unknown ids fall back to the equipped ship)
import { makeRng, makeRngChannels } from './logic/rng.js';

function getParams() {
  const search = (window.location?.search ?? '').replace(/^[?#]+/, '');
  return new URLSearchParams(search);
}

/** True when ?demo=1 (or demo=true) is present. */
export function isDemoMode() {
  const demo = getParams().get('demo');
  return demo === '1' || demo === 'true';
}

/** True when ?touch=1 (or touch=true) forces touch mode on. */
export function forceTouch() {
  const touch = getParams().get('touch');
  return touch === '1' || touch === 'true';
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
 * invalid values fall back to 1 and everything clamps into [1, 999] so a
 * typo'd ?wave=999999 can't build a 6-figure formation.
 * @returns {number} 1-based wave number
 */
export function requestedWave() {
  const raw = getParams().get('wave');
  if (raw === null) return 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.min(999, Math.max(1, Math.floor(n)));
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

/**
 * The ?seed=N value as `count` independent seeded PRNG channels, or null when
 * absent/invalid. Domains with separate determinism needs (hue assignment,
 * the dive scheduler, the dive visuals, the enemy type picks) each take their
 * own channel, so consumption in one domain never shifts another's sequence —
 * which is what keeps dives reproducible across different frame rates.
 * @param {number} [count=2] how many channels to derive
 * @returns {Array<() => number>|null} one uniform [0,1) generator per channel
 */
export function seededRngChannels(count = 2) {
  const raw = getParams().get('seed');
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return makeRngChannels(Math.floor(n), count);
}

/**
 * The raw ?upgrade=<id> value, or null when absent. Debug seam for the M5
 * upgrade flow: when it names a pool id, the next upgrade screen offers that
 * upgrade as its first card (the rest are a normal draft), so tests can pick
 * a known effect. Unknown ids are ignored by the Game.
 * @returns {string|null}
 */
export function forcedUpgrade() {
  return getParams().get('upgrade');
}

/**
 * The ?shards=N value as a positive integer, or 0 when absent/invalid: the
 * debug seam that scatters N shard pickups across the mid-screen at Game
 * start, so shard visuals can be screenshotted without killing anything.
 * @returns {number} 0 when absent, else clamped to 1..40
 */
export function shardSpawnCount() {
  const raw = getParams().get('shards');
  if (raw === null) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.min(40, Math.max(1, Math.floor(n)));
}

/**
 * True when ?god=1 (or god=true): the debug invulnerability seam used by the
 * e2e roster tests (survive snipers/kamikazes while checking their behavior).
 * @returns {boolean}
 */
export function godMode() {
  const god = getParams().get('god');
  return god === '1' || god === 'true';
}

/**
 * The raw ?ship=<id> value, or null when absent. Debug seam for the M7 ship
 * flow: the Game boots with that ship instead of the save's equipped one
 * (only when it names a real ship — unknown ids fall back to the equipped
 * ship), so specs and screenshots can fly
 * any ship with ?scene=Game&ship=<id>.
 * @returns {string|null}
 */
export function requestedShipId() {
  return getParams().get('ship');
}
