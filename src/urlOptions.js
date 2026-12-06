// URL option helpers shared by the entry point and the scenes.
// ?demo=1        attract-mode autopilot
// ?scene=<Key>   start directly in that scene (case-insensitive)
// ?pauseat=<ms>  debug seam: auto-pause the Game once at that scene time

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