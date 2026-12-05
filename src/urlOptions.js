// URL option helpers shared by the entry point and the scenes.
// ?demo=1        attract-mode autopilot
// ?scene=<Key>   start directly in that scene (case-insensitive)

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