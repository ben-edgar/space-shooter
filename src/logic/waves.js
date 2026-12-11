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

// Formation grids. Waves 1-7 grow 2x4 -> 4x8 (the classic shape ramp);
// from wave 7 the DIFFICULTY knobs stop easing in (WAVE_PLATEAU_WAVE below
// only anchors the lerp of the early-wave knobs) and v5-M3 keeps growing:
// narrow playfields stay 4x8 forever and get their extra enemies from
// reinforcement squads, wide playfields (>= 620 px) may grow the grid past
// 4x8 (4x9 / 5x9 / 5x10).
const MAX_ROWS = 4;
const MAX_COLS = 8;
const WIDE_MAX_ROWS = 5;
const WIDE_MAX_COLS = 10;
const WIDE_GROW_FROM_WAVE = 12; // first wave the wide grid may grow past 4x8
const WAVE_PLATEAU_WAVE = 7;

// v3-M8 continued growth: past the plateau the dive gaps, the fire interval
// and the enemy bullet speed keep tightening so an endless run never fully
// plateaus. Waves 1-7 keep their exact pre-M8 numbers (g = 0 there).
const GROWTH_FROM_WAVE = 8; // first wave the growth multipliers kick in
const DIVE_GAP_DECAY = 0.97; // dive gaps ×0.97 per growth wave
const DIVE_GAP_FLOOR_MS = 600;
const FIRE_INTERVAL_DECAY = 0.98; // fire interval ×0.98 per growth wave
const FIRE_INTERVAL_FLOOR_MS = 200; // v5-M3: 260 -> 200 ms
const BULLET_SPEED_STEP = 0.01; // enemy bullet speed +1% per growth wave
const BULLET_SPEED_CAP = 0.7; // v5-M3: ...capped at +70% (was +40%)

// v5-M3 dive pressure: the dive DURATION floor keeps dropping past the
// plateau — 1600 ms at wave 7, lerping to 1100 ms at wave 25, holding after.
const DIVE_DURATION_FLOOR_FROM_WAVE = 7;
const DIVE_DURATION_START_MS = 1600;
const DIVE_DURATION_END_MS = 1100;
const DIVE_DURATION_RAMP_WAVES = 18; // 7 -> 25

// v5-M3 formation sway: amplitude and frequency +1.5% per wave past 7,
// capped at +45% (lands at wave 37; wave 30 sits at +34.5%).
const SWAY_STEP = 0.015;
const SWAY_CAP_MUL = 1.45;

// v5-M3 reinforcement squads (DESIGN "Reinforcement squads"): extra
// enemies fly in on the existing fly-in paths when the standing formation
// drops to a squad's trigger share of the wave's BASE grid count; a squad
// only flies once the previous one has arrived. Squad slots beyond the
// trigger list reuse the last trigger (the 4th squad flies at the 8% share
// after the 3rd has landed).
export const SQUAD_TRIGGERS = [0.4, 0.22, 0.08];

/**
 * Formation grid for a wave: starts small (2x4) and grows. Narrow
 * (default) tops out at 4x8 from wave 7 on — narrow phones get their extra
 * enemies from squads, never a wider grid. On WIDE playfields the grid
 * keeps growing from wave 12: 4x8 (7-11), 4x9 (12-15), 5x9 (16-19),
 * 5x10 (20+). Waves 1-6 are identical either way.
 * @param {number} wave 1-based wave number
 * @param {boolean} [wide] playfield is at least 620 px wide?
 * @returns {{rows: number, cols: number}}
 */
function gridFor(wave, wide) {
  if (wave <= 1) return { rows: 2, cols: 4 };
  if (wave === 2) return { rows: 3, cols: 4 };
  if (wave <= 3) return { rows: 3, cols: 5 };
  if (wave <= 4) return { rows: 3, cols: 6 };
  if (wave <= 5) return { rows: 4, cols: 6 };
  if (wave === 6) return { rows: 4, cols: 7 };
  if (!wide || wave < WIDE_GROW_FROM_WAVE) {
    return { rows: MAX_ROWS, cols: MAX_COLS };
  }
  if (wave <= 15) return { rows: MAX_ROWS, cols: 9 };
  if (wave <= 19) return { rows: 5, cols: 9 };
  return { rows: WIDE_MAX_ROWS, cols: WIDE_MAX_COLS };
}

/**
 * v5-M3 reinforcement squads for a wave: how many extra groups fly in and
 * how big each is. Squad `i` (0-based) flies when the standing formation is
 * down to `triggers[min(i, triggers.length - 1)]` of the wave's BASE grid
 * count AND the previous squad has already arrived. Squads follow the same
 * HP curve as the grid and never roll as splitters' parents (the scene
 * enforces the parent rule; it is documented here so tests pin it).
 *
 * DESIGN reconciliation note: DESIGN's caps (1@6, 2@12, 3@20, 4@28) and
 * sizes (4@6-15, 5@16-27, 6@28+) yield w10 = 36, but its expected-total
 * table says w10 = 40 — the totals are the contract, so the second squad
 * step moved to wave 10 and the size step 4 -> 5 moved to wave 12. Every
 * DESIGN expected total (w5 24, w10 40, w15 42 narrow, w20 47/65, w30
 * 56/74) lands exactly with these breakpoints.
 * @param {number} wave 1-based wave number
 * @returns {{squadCount: number, squadSize: number,
 *            triggers: number[]}} shares of the base count, descending
 */
export function squadPlan(wave) {
  const w = Math.max(1, Math.floor(wave) || 1);
  const squadCount = w >= 28 ? 4 : w >= 20 ? 3 : w >= 10 ? 2 : w >= 6 ? 1 : 0;
  const squadSize = w < 6 ? 0 : w >= 28 ? 6 : w >= 12 ? 5 : 4;
  return { squadCount, squadSize, triggers: SQUAD_TRIGGERS };
}

/**
 * The expected per-wave enemy total (base grid + a FULL squad spend) —
 * the DESIGN table numbers the tests pin: w5 24, w10 40, w15 42 narrow /
 * 46 wide, w20 47/65, w30 56/74.
 * @param {number} wave 1-based wave number
 * @param {{wide?: boolean}} [opts]
 * @returns {number}
 */
export function expectedTotalFor(wave, opts = {}) {
  const cfg = waveConfig(wave, opts);
  const plan = squadPlan(wave);
  return cfg.count + plan.squadCount * plan.squadSize;
}

/**
 * v5-M3 simultaneous-diver cap: 1 below wave 8, 2 from 8, 3 from 16,
 * 4 from 25.
 * @param {number} wave 1-based wave number
 * @returns {number}
 */
export function maxDiversFor(wave) {
  const w = Math.max(1, Math.floor(wave) || 1);
  if (w >= 25) return 4;
  if (w >= 16) return 3;
  if (w >= 8) return 2;
  return 1;
}

/**
 * v5-M3 formation sway multiplier: amplitude and frequency +1.5% per wave
 * past 7, capped at 1.45 (wave 7 and below: 1).
 * @param {number} wave 1-based wave number
 * @returns {number}
 */
export function swayMulFor(wave) {
  const w = Math.max(1, Math.floor(wave) || 1);
  if (w <= 7) return 1;
  return Math.min(SWAY_CAP_MUL, 1 + SWAY_STEP * (w - 7));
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
 * rises with each wave and eases in to its knobs by wave 7 — v3-M8 then keeps
 * growing past the plateau (dive gaps ×0.97/wave floor 600 ms, fire interval
 * ×0.98/wave, bullet speed +1%/wave) and v5-M3 steepens it further: the fire
 * floor drops to 200 ms, the bullet cap rises to +70%, the dive DURATION
 * floor lerps 1600 -> 1100 ms across waves 7-25, `swayMul` and `maxDivers`
 * grow, and on WIDE playfields (`opts.wide`) the grid itself grows past 4x8.
 * Waves 1-7 are byte-identical to the pre-M8 numbers. All numbers are ms
 * except cyanRatio, bulletSpeedMul, swayMul and maxDivers.
 * @param {number} n 1-based wave number (clamped to >= 1)
 * @param {{wide?: boolean}} [opts] wide: playfield >= 620 px, so the grid
 *   may grow past 4x8 from wave 12 (default false = narrow, 4x8 cap)
 * @returns {{wave: number, rows: number, cols: number, count: number,
 *            cyanRatio: number, bulletSpeedMul: number, swayMul: number,
 *            maxDivers: number,
 *            dive: {firstDelayMs: number, minGapMs: number, maxGapMs: number,
 *                   durationMinMs: number, durationJitterMs: number},
 *            fire: {firstShotMs: number, intervalMs: number, maxShots: number}}
 */
export function waveConfig(n, opts = {}) {
  const wave = Math.max(1, Math.floor(n) || 1);
  const { rows, cols } = gridFor(wave, opts.wide === true);
  // 0 at wave 1, 1 at the plateau wave; stays 1 afterwards.
  const p = Math.min(1, (wave - 1) / (WAVE_PLATEAU_WAVE - 1));
  const lerp = (a, b) => Math.round(a + (b - a) * p);
  // v3-M8 growth steps since the plateau: 0 through wave 7 (so those waves
  // keep their exact numbers), then one step per wave.
  const g = Math.max(0, wave - (GROWTH_FROM_WAVE - 1));
  const gapDecay = Math.pow(DIVE_GAP_DECAY, g);
  const fireDecay = Math.pow(FIRE_INTERVAL_DECAY, g);
  // v5-M3: the dive duration floor keeps dropping past the plateau —
  // 1600 ms at wave 7 lerping to 1100 ms at wave 25, holding after. Waves
  // 1-7 keep the original lerp(2300, 1600) shape (ends at 1600 at wave 7).
  const durationMinMs = wave <= DIVE_DURATION_FLOOR_FROM_WAVE
    ? lerp(2300, 1600)
    : Math.max(DIVE_DURATION_END_MS, Math.round(DIVE_DURATION_START_MS
      - (DIVE_DURATION_START_MS - DIVE_DURATION_END_MS)
        * Math.min(1, (wave - DIVE_DURATION_FLOOR_FROM_WAVE)
          / DIVE_DURATION_RAMP_WAVES)));
  return {
    wave,
    rows,
    cols,
    count: rows * cols,
    cyanRatio: cyanRatioFor(wave),
    /** Enemy bullet speed multiplier from the growth curve (v3-M8, cap v5-M3). */
    bulletSpeedMul: Math.min(1 + BULLET_SPEED_CAP,
      Math.round((1 + BULLET_SPEED_STEP * g) * 1000) / 1000),
    /** v5-M3 formation sway amplitude/frequency multiplier (1 through wave 7). */
    swayMul: swayMulFor(wave),
    /** v5-M3 simultaneous divers: 1 / 2 / 3 / 4 at waves <8 / 8 / 16 / 25. */
    maxDivers: maxDiversFor(wave),
    dive: {
      firstDelayMs: lerp(2400, 1200),
      minGapMs: Math.max(DIVE_GAP_FLOOR_MS,
        Math.round(lerp(1500, 900) * gapDecay)),
      maxGapMs: Math.max(DIVE_GAP_FLOOR_MS,
        Math.round(lerp(2800, 1600) * gapDecay)),
      durationMinMs,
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
