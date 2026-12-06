// Pause-menu data (v2 M10) — pure. The Game's pause overlay is a small menu
// (RESUME / SETTINGS / QUIT TO HANGAR); this module owns its items, the
// wrap-around cursor math and the direct-key shortcuts, so the rules can be
// unit-tested in Node and the scene stays a thin renderer.
//
// Documented decision: QUIT TO HANGAR still BANKS the run — the shards
// earned so far and the score (as a possible high score) go through the same
// recordRunResult path GameOver uses, then the scene leaves. The Game guards
// with a per-run flag so the bank can never happen twice.

/** The pause menu items, top to bottom. */
export const PAUSE_ITEMS = [
  { id: 'resume', label: 'RESUME' },
  { id: 'settings', label: 'SETTINGS' },
  { id: 'quit', label: 'QUIT TO HANGAR' },
];

/** How many pause-menu items exist. */
export const PAUSE_ITEM_COUNT = PAUSE_ITEMS.length;

/**
 * Move the pause cursor by delta with wrap-around (up past the top lands on
 * the bottom item and vice versa). Hostile inputs degrade to the current
 * index; a custom count keeps the helper testable.
 * @param {number} index current cursor position
 * @param {number} delta -1 or +1 (any finite number works)
 * @param {number} [count=PAUSE_ITEM_COUNT] menu size
 * @returns {number} the new index, always within 0..count-1
 */
export function cyclePauseIndex(index, delta, count = PAUSE_ITEM_COUNT) {
  const n = Math.max(1, Math.floor(count));
  const from = Number.isFinite(index) ? Math.floor(index) : 0;
  const step = Number.isFinite(delta) ? Math.floor(delta) : 0;
  return ((from + step) % n + n) % n;
}

/**
 * Direct-key shortcuts while the pause menu is up (documented in README):
 * R resumes, Q quits to the Hangar. The cursor + Space/Enter path does the
 * same jobs; these are the fast lane.
 */
export const PAUSE_QUICK_KEYS = { r: 'resume', q: 'quit' };

/**
 * Map a pressed letter to the pause action it triggers, or null.
 * @param {string} letter a single character (case-insensitive)
 * @returns {'resume'|'quit'|null}
 */
export function quickPauseAction(letter) {
  if (typeof letter !== 'string' || letter.length === 0) return null;
  return PAUSE_QUICK_KEYS[letter.toLowerCase()] ?? null;
}

/**
 * The index of a pause item by id.
 * @param {string} id one of the PAUSE_ITEMS ids
 * @returns {number} the index, or -1 when unknown
 */
export function pauseItemIndex(id) {
  return PAUSE_ITEMS.findIndex((item) => item.id === id);
}