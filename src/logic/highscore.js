// High-score persistence — pure and storage-injectable so Node tests never
// need localStorage. Scenes pass window.localStorage (or a mock); every read
// and write is wrapped, and corrupt or missing values degrade to 0 instead of
// breaking the screen.

/** localStorage key for the persisted high score. */
export const HIGH_SCORE_KEY = 'huebreaker.highscore';

/** Anything larger is treated as corrupt and clamped to this. */
export const MAX_HIGH_SCORE = Number.MAX_SAFE_INTEGER;

/**
 * Parse a raw stored value into a sane high score.
 * Missing, blank, non-numeric, NaN/Infinity, zero or negative values all
 * become 0; fractions floor; huge finite values clamp to MAX_HIGH_SCORE.
 * @param {*} raw whatever storage.getItem returned (or null/undefined)
 * @returns {number} a non-negative integer score
 */
export function parseHighScore(raw) {
  if (raw === null || raw === undefined) return 0;
  const text = String(raw).trim();
  if (text === '') return 0;
  const n = Number(text);
  if (!Number.isFinite(n)) return 0; // NaN, ±Infinity, garbage strings
  const whole = Math.floor(n);
  if (whole <= 0) return 0;
  return Math.min(whole, MAX_HIGH_SCORE);
}

/**
 * Read the stored high score. 0 when missing, corrupt or the storage throws
 * (private mode, quota errors, mocks in tests).
 * @param {{getItem: Function}} [storage] anything with getItem(key)
 * @returns {number}
 */
export function loadHighScore(storage) {
  if (!storage || typeof storage.getItem !== 'function') return 0;
  try {
    return parseHighScore(storage.getItem(HIGH_SCORE_KEY));
  } catch {
    return 0;
  }
}

/**
 * Record a finished run: sanitises the score, compares it with the stored
 * high score, persists a new record and returns everything the GameOver
 * screen needs to render.
 * @param {number} score the run's final score (sanitised here too)
 * @param {{getItem?: Function, setItem?: Function}} [storage] persistence seam
 * @returns {{score: number, highScore: number, isNewHighScore: boolean}}
 */
export function commitRun(score, storage) {
  const clean = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const previous = loadHighScore(storage);
  if (clean > previous) {
    if (storage && typeof storage.setItem === 'function') {
      try {
        storage.setItem(HIGH_SCORE_KEY, String(clean));
      } catch {
        // Storage full or locked: still show the score, skip persisting.
      }
    }
    return { score: clean, highScore: clean, isNewHighScore: true };
  }
  return { score: clean, highScore: previous, isNewHighScore: false };
}