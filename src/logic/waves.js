// Pure wave/score rules, shared by the Game scene. No Phaser here so it can
// be tested in Node. M4: wave definitions with rising (and eventually
// plateauing) difficulty, hue mixes per wave, and the WAVE card timing.

/** Points awarded per enemy destroyed. */
export const SCORE_PER_KILL = 10;

/**
 * Respawn gate for the endless-formation loop: true once the delay has
 * elapsed since the formation was cleared. `respawnSince` is null while a
 * formation is still alive (nothing to wait for). `delayMs` is the gap the
 * scene wants before the next wave's card (Game.js passes its own
 * PRE_CARD_DELAY_MS; there is deliberately no default here so the scene's
 * timing constant is the single source of truth).
 * @param {number} now scene time in ms (same clock as `respawnSince`)
 * @param {number|null} respawnSince scene time the formation was cleared, or null
 * @param {number} delayMs gap to wait before the next wave's card
 * @returns {boolean}
 */
export function shouldRespawn(now, respawnSince, delayMs) {
  if (respawnSince === null) return false;
  return now - respawnSince >= delayMs;
}

/** How long the "WAVE N" intro card stays up (ms). */
export const WAVE_CARD_MS = 1400;

// Formation caps: on the 540px-wide base area 4 rows x 8 cols is the maximum
// that still fits with margins; difficulty plateaus at WAVE_PLATEAU_WAVE.
const MAX_ROWS = 4;
const MAX_COLS = 8;
const WAVE_PLATEAU_WAVE = 7;

// v3-M8 continued growth: past the plateau the dive gaps, the fire interval
// and the enemy bullet speed keep tightening so an endless run never fully
// plateaus. Waves 1-7 keep their exact pre-M8 numbers (g = 0 there).
const GROWTH_FROM_WAVE = 8; // first wave the growth multipliers kick in
const DIVE_GAP_DECAY = 0.97; // dive gaps ×0.97 per growth wave
const DIVE_GAP_FLOOR_MS = 600;
const FIRE_INTERVAL_DECAY = 0.98; // fire interval ×0.98 per growth wave
const FIRE_INTERVAL_FLOOR_MS = 260;
const BULLET_SPEED_STEP = 0.01; // enemy bullet speed +1% per growth wave
const BULLET_SPEED_CAP = 0.4; // ...capped at +40%

/**
 * Formation grid for a wave: starts small (2x4) and grows to the cap.
 * @param {number} wave 1-based wave number
 * @returns {{rows: number, cols: number}}
 */
function gridFor(wave) {
  if (wave <= 1) return { rows: 2, cols: 4 };
  if (wave === 2) return { rows: 3, cols: 4 };
  if (wave <= 3) return { rows: 3, cols: 5 };
  if (wave <= 4) return { rows: 3, cols: 6 };
  if (wave <= 5) return { rows: 4, cols: 6 };
  if (wave === 6) return { rows: 4, cols: 7 };
  return { rows: MAX_ROWS, cols: MAX_COLS };
}

/**
 * Share of cyan enemies in a wave. Wave 1 is pure magenta (the twist is
 * introduced gently); later waves mix, reaching a ~55% cyan plateau.
 * @param {number} wave 1-based wave number
 * @returns {number} cyanRatio in [0, 1]
 */
export function cyanRatioFor(wave) {
  if (wave <= 1) return 0;
  return Math.min(0.55, 0.35 + 0.05 * (wave - 2));
}

/**
 * Full difficulty definition for wave `n`: formation size, hue mix, dive
 * scheduling and enemy fire schedule. Everything flows from here into the
 * dive scheduler (src/logic/dive.js opts) and the Enemies entity. Difficulty
 * rises with each wave and plateaus at wave 7 — then v3-M8 keeps it growing
 * past the plateau: from wave 8 the dive gaps shrink ×0.97/wave (floor
 * 600 ms), the fire interval ×0.98/wave (floor 260 ms) and the enemy bullet
 * speed rises +1%/wave (cap +40%, exposed as `bulletSpeedMul`). Waves 1-7
 * are byte-identical to the pre-M8 numbers. All numbers are ms except
 * cyanRatio and bulletSpeedMul.
 * @param {number} n 1-based wave number (clamped to >= 1)
 * @returns {{wave: number, rows: number, cols: number, count: number,
 *            cyanRatio: number, bulletSpeedMul: number,
 *            dive: {firstDelayMs: number, minGapMs: number, maxGapMs: number,
 *                   durationMinMs: number, durationJitterMs: number},
 *            fire: {firstShotMs: number, intervalMs: number, maxShots: number}}
 */
export function waveConfig(n) {
  const wave = Math.max(1, Math.floor(n) || 1);
  const { rows, cols } = gridFor(wave);
  // 0 at wave 1, 1 at the plateau wave; stays 1 afterwards.
  const p = Math.min(1, (wave - 1) / (WAVE_PLATEAU_WAVE - 1));
  const lerp = (a, b) => Math.round(a + (b - a) * p);
  // v3-M8 growth steps since the plateau: 0 through wave 7 (so those waves
  // keep their exact numbers), then one step per wave.
  const g = Math.max(0, wave - (GROWTH_FROM_WAVE - 1));
  const gapDecay = Math.pow(DIVE_GAP_DECAY, g);
  const fireDecay = Math.pow(FIRE_INTERVAL_DECAY, g);
  return {
    wave,
    rows,
    cols,
    count: rows * cols,
    cyanRatio: cyanRatioFor(wave),
    /** Enemy bullet speed multiplier from the growth curve (v3-M8). */
    bulletSpeedMul: Math.min(1 + BULLET_SPEED_CAP,
      Math.round((1 + BULLET_SPEED_STEP * g) * 1000) / 1000),
    dive: {
      firstDelayMs: lerp(2400, 1200),
      minGapMs: Math.max(DIVE_GAP_FLOOR_MS,
        Math.round(lerp(1500, 900) * gapDecay)),
      maxGapMs: Math.max(DIVE_GAP_FLOOR_MS,
        Math.round(lerp(2800, 1600) * gapDecay)),
      durationMinMs: lerp(2300, 1600),
      durationJitterMs: lerp(600, 350),
    },
    fire: {
      firstShotMs: lerp(450, 300),
      intervalMs: Math.max(FIRE_INTERVAL_FLOOR_MS,
        Math.round(lerp(650, 380) * fireDecay)),
      maxShots: 3 + Math.round(2 * p),
    },
  };
}

/**
 * Phase of the "WAVE N" intro card, so the scene can drive it from a pure
 * function. 'idle' before the card starts, 'showing' while it is up (the
 * world is frozen), 'done' once its duration has elapsed.
 * @param {number} now scene time in ms
 * @param {number|null} cardStartAt scene time the card appeared, or null
 * @param {number} [durationMs=WAVE_CARD_MS]
 * @returns {'idle'|'showing'|'done'}
 */
export function cardPhase(now, cardStartAt, durationMs = WAVE_CARD_MS) {
  if (cardStartAt === null || cardStartAt === undefined) return 'idle';
  const elapsed = now - cardStartAt;
  if (elapsed < 0) return 'idle';
  return elapsed < durationMs ? 'showing' : 'done';
}
