// Enemy roster data (v2). Pure data + tiny selectors so it can be tuned and
// tested in Node. Every enemy spawns magenta or cyan; the hue is assigned by
// the wave's cyan ratio (see hues.js), the TYPE decides shape and behavior.
// Numbers here are the balance contract from DESIGN.md ("v2" section).

/** Known enemy type ids. */
export const ENEMY_TYPES = [
  'diver',
  'splitling',
  'sniper',
  'kamikaze',
  'tank',
  'splitter',
  'flinker', // v3 M5: hue-flipping diamond (wave 6+)
  'guardian', // v3 M5: shielded hex whose ally is unkillable (wave 7+)
  'miner', // v3 M5: hovers high and drops mines (wave 8+)
  'binary', // v5-M7: linked M+C pair, rebuilds unless both die in 1.5 s (7+)
  'bastion', // v5-M7: hex shell over a core, flip hue mid-kill (9+)
  'lancer', // v5-M7: stops, telegraphs a line, charges at 3x (12+)
  'weaver', // v5-M7: slow moth firing sine curtains with a gap (14+)
];

/**
 * Stats per type.
 * - hp: hits needed (before upgrades).
 * - points: score awarded on kill.
 * - dropChance: probability a shard drops on death (0..1).
 * - shardValue: shards dropped when it does (before Wealth upgrades).
 * - firstWave: the wave this type starts appearing in (1 = always).
 * - behavior: string key the scene switches on ('formation' | 'sniper' |
 *   'tank' | 'splitter' | 'kamikaze').
 */
export const ENEMY_STATS = {
  diver: {
    hp: 1, points: 10, dropChance: 0.3, shardValue: 1,
    firstWave: 1, behavior: 'formation',
  },
  splitling: {
    hp: 1, points: 5, dropChance: 0.1, shardValue: 1,
    firstWave: 4, behavior: 'formation',
  },
  sniper: {
    hp: 2, points: 25, dropChance: 0.4, shardValue: 2,
    firstWave: 2, behavior: 'sniper',
  },
  kamikaze: {
    hp: 1, points: 20, dropChance: 0.35, shardValue: 2,
    firstWave: 5, behavior: 'kamikaze',
  },
  tank: {
    hp: 4, points: 40, dropChance: 0.6, shardValue: 3,
    firstWave: 3, behavior: 'tank',
  },
  splitter: {
    hp: 1, points: 15, dropChance: 0.3, shardValue: 1,
    firstWave: 4, behavior: 'splitter',
  },
  // --- v3 M5 (DESIGN.md "v3-M5") -------------------------------------------
  flinker: {
    hp: 2, points: 30, dropChance: 0.35, shardValue: 2,
    firstWave: 6, behavior: 'flinker',
  },
  guardian: {
    // Core hp 3 BEHIND a 2 hp shield (GUARDIAN_SHIELD_HP below) — the
    // effective soak is 5 hits, so its drop economy stays modest.
    hp: 3, points: 45, dropChance: 0.45, shardValue: 2,
    firstWave: 7, behavior: 'guardian',
  },
  miner: {
    hp: 2, points: 35, dropChance: 0.35, shardValue: 2,
    firstWave: 8, behavior: 'miner',
  },
  // --- v5 M7 (DESIGN.md "v5-M7") ---------------------------------------------
  binary: {
    // ONE orb of the linked pair: 2 hp each. Killing one opens the 1.5 s
    // rebuild window (src/logic/v5enemies.js) — kill the partner inside it
    // or the downed orb comes back at 1 hp.
    hp: 2, points: 30, dropChance: 0.3, shardValue: 2,
    firstWave: 7, behavior: 'binary',
  },
  bastion: {
    // CORE hp 3 BEHIND a 3 hp shell (BASTION_SHELL_HP, wave-curve scaled
    // like every hp) — 6 hits total, and the hue FLIPS between the phases.
    hp: 3, points: 50, dropChance: 0.35, shardValue: 2,
    firstWave: 9, behavior: 'bastion',
  },
  lancer: {
    hp: 1, points: 20, dropChance: 0.3, shardValue: 2,
    firstWave: 12, behavior: 'lancer',
  },
  weaver: {
    hp: 2, points: 35, dropChance: 0.35, shardValue: 2,
    firstWave: 14, behavior: 'weaver',
  },
};

/**
 * Guardian shield: hp absorbed BEFORE the core takes any damage (M5).
 * ANY damage instance lands here first — the shield is a pure hp buffer,
 * so nothing can bypass it to reach the core. (v5-M4: wrong-hue shots no
 * longer deal damage at all, so the old "Phase Rounds chip chips the
 * shield" case is gone; the rule is unchanged for everything else.)
 */
export const GUARDIAN_SHIELD_HP = 2;

// --- Elites (v3 M5; v5-M3: from wave 8, chance ramps 12% -> 30%) -------------
/** Elites can only exist from this wave on (eligibility gate; was 10, v5-M3). */
export const ELITE_FIRST_WAVE = 8;
/** Elite chance AT the first wave (the ramp's starting share). */
export const ELITE_CHANCE = 0.12;
/** The wave the chance ramp reaches its cap (DESIGN: 30% by wave 30). */
export const ELITE_CHANCE_LAST_WAVE = 30;
/** Elite chance cap (reached at wave 30, held after). */
export const ELITE_CHANCE_MAX = 0.3;
/** Elite hp multiplier (hp × 2). */
export const ELITE_HP_MUL = 2;
/** Elite points multiplier (points × 2). */
export const ELITE_POINTS_MUL = 2;
/** Elite dropChance multiplier (× 1.5, capped at 1 at read time). */
export const ELITE_DROP_MUL = 1.5;
/** Flat elite shardValue bonus (+2). */
export const ELITE_SHARD_BONUS = 2;

/**
 * The elite chance for a wave (v5-M3): 0 below wave 8, 12% AT wave 8,
 * lerping to 30% by wave 30 and holding the cap after.
 * @param {number} wave 1-based wave number
 * @returns {number} chance in [0, 0.3]
 */
export function eliteChanceFor(wave) {
  const w = Math.max(1, Math.floor(wave) || 1);
  if (w < ELITE_FIRST_WAVE) return 0;
  const t = Math.min(1,
    (w - ELITE_FIRST_WAVE) / (ELITE_CHANCE_LAST_WAVE - ELITE_FIRST_WAVE));
  return ELITE_CHANCE + (ELITE_CHANCE_MAX - ELITE_CHANCE) * t;
}

/**
 * One seeded elite roll for a spawn (v5-M3: from wave 8 on, at the wave's
 * eliteChanceFor share). The draw is event-fixed (exactly one per formation
 * slot, elite or not), so ?seed=N stays reproducible — below the first
 * elite wave it short-circuits WITHOUT touching the rng. Splitlings are
 * never elite: the caller skips the flag for them (they only ever come
 * from splitter deaths).
 * @param {number} wave 1-based wave number
 * @param {() => number} rng uniform [0,1) (the dedicated elite channel)
 * @returns {boolean} whether this spawn is an elite
 */
export function rollElite(wave, rng = Math.random) {
  const w = Math.max(1, Math.floor(wave) || 1);
  if (w < ELITE_FIRST_WAVE) return false;
  return rng() < eliteChanceFor(w);
}

// --- v5-M3 HP curve (DESIGN "Tougher enemies") ---------------------------------
/** The wave the hp curve starts (wave 8; waves below are untouched). */
export const HP_CURVE_FROM_WAVE = 8;
/** +0.08 per wave past the anchor wave 7. */
export const HP_CURVE_STEP = 0.08;
/** The multiplier cap (×3). */
export const HP_CURVE_CAP = 3;

/**
 * The RAW hp curve multiplier for a wave: 1 through wave 7, then
 * min(3, 1 + 0.08 × (wave − 7)). Applying it is a PER-ENEMY round:
 * scaled hp = max(1, round(base hp × mul)) — which lands DESIGN's
 * checkpoints on 1 hp enemies (a diver: 1.64 → 2 at wave 15; round(mul)
 * and round(1 × mul) agree for 1 hp types). NOTE: DESIGN's "3 HP by wave
 * 22 (2.64 → 3)" is arithmetically unreachable with its own 0.08/wave
 * formula (2.64 would need wave ≈ 30.5); the landed curve gives 1 hp
 * enemies 2 hp from wave 14 and 3 hp from wave 27, cap ×3 from wave 32 —
 * inside OVERNIGHT-v5's looser "3 by about wave 30".
 * @param {number} wave 1-based wave number
 * @returns {number} raw multiplier in [1, 3]
 */
export function hpMulForWave(wave) {
  const w = Math.max(1, Math.floor(wave) || 1);
  if (w < HP_CURVE_FROM_WAVE) return 1;
  return Math.min(HP_CURVE_CAP,
    1 + HP_CURVE_STEP * (w - (HP_CURVE_FROM_WAVE - 1)));
}

/**
 * The effective hp of a type when it spawns at `wave`: elite modifiers
 * first (hp ×2 etc), then the wave curve, rounded per enemy and never
 * below 1. The scene multiplies the result by buildPressureMul(levelsHeld)
 * (kept separate so this helper stays a pure function of type/wave/elite).
 * @param {string} type enemy type id
 * @param {number} wave 1-based wave number
 * @param {boolean} [elite=false]
 * @returns {number}
 */
export function scaledHp(type, wave, elite = false) {
  const base = effectiveStats(type, elite).hp;
  return Math.max(1, Math.round(base * hpMulForWave(wave)));
}

/** Build-pressure growth per upgrade LEVEL held (DESIGN: +3%). */
export const BUILD_PRESSURE_STEP = 0.03;
/** Build-pressure cap (+45%). */
export const BUILD_PRESSURE_CAP = 1.45;

/**
 * Build pressure (v5-M3 DESIGN): enemy hp ALSO scales with the run's power,
 * min(1.45, 1 + 0.03 × levelsHeld) — the total upgrade LEVELS the run holds
 * at spawn time. The scene multiplies spawn hp by this on top of scaledHp.
 * @param {number} levelsHeld total upgrade levels the run holds
 * @returns {number} multiplier in [1, 1.45]
 */
export function buildPressureMul(levelsHeld = 0) {
  const l = Math.max(0, Math.floor(levelsHeld) || 0);
  return Math.min(BUILD_PRESSURE_CAP, 1 + BUILD_PRESSURE_STEP * l);
}

/**
 * The MODIFIED stats of one type when it spawns as an elite: hp ×2, points
 * ×2, dropChance ×1.5 (capped at 1), shardValue +2. Pure modifier helper —
 * the base table above is never mutated.
 * @param {string} type enemy type id
 * @param {boolean} [elite=false] apply the elite modifiers?
 * @returns {{hp: number, points: number, dropChance: number,
 *            shardValue: number}}
 */
export function effectiveStats(type, elite = false) {
  const s = statsFor(type);
  if (!elite) {
    return { hp: s.hp, points: s.points, dropChance: s.dropChance,
      shardValue: s.shardValue };
  }
  return {
    hp: s.hp * ELITE_HP_MUL,
    points: s.points * ELITE_POINTS_MUL,
    dropChance: Math.min(1, s.dropChance * ELITE_DROP_MUL),
    shardValue: s.shardValue + ELITE_SHARD_BONUS,
  };
}

/** What a splitter leaves behind when destroyed. */
export const SPLITTER_CHILD = 'splitling';
export const SPLITTER_CHILD_COUNT = 2;

/**
 * Hard cap on snipers fielded in one formation (M9 balance): the 4x8 grid's
 * aimed-shot pressure must stay dodgeable, so pickWaveTypes never fields
 * more than this many snipers no matter what the mix rolls.
 */
export const MAX_SNIPERS_PER_FORMATION = 8;

/**
 * Stats for a type id; unknown ids fall back to the basic diver so a data
 * typo degrades to "easy basic enemy" instead of crashing a wave.
 * @param {string} type
 */
export function statsFor(type) {
  return ENEMY_STATS[type] ?? ENEMY_STATS.diver;
}

/**
 * The wave-makeup mix for a wave: relative weights of each eligible type.
 * Weight 0 means "not in this wave yet". Tougher types replace basic divers
 * gradually (diver weight shrinks as tank/kamikaze share grows) so late
 * waves stay playable in the 4x8 grid. Each new type enters at a visible
 * weight (its first wave already fields a handful, not one-in-60 stragglers)
 * and ramps up over a few waves. Weights are relative; the scene normalizes
 * them with the injected rng.
 * @param {number} wave 1-based wave number (clamped to >= 1)
 * @returns {Object<string, number>} weight per type id
 */
export function typeMixFor(wave) {
  const w = Math.max(1, Math.floor(wave) || 1);
  // A type's weight ramps in 5-point steps from its first wave up to a cap.
  const ramp = (start, max) => (w < start ? 0 : Math.min(max, (w - start + 1) * 5));
  // Divers thin out from wave 3 (1 step per wave, capped) as tanks arrive.
  const thinning = w >= 3 ? Math.min(5, w - 2) : 0;
  return {
    diver: Math.max(20, 60 - 8 * thinning),
    // M9 balance pass (tests/balance.test.js): the caps are tuned so the
    // expected shard haul per wave lands on the DESIGN.md targets and the
    // 4x8 plateau stays dodgeable — snipers especially (aimed shots every
    // ~2.5s each; MAX_SNIPERS_PER_FORMATION caps the fielded count on top).
    sniper: ramp(2, 10),
    tank: ramp(3, 5),
    splitter: ramp(4, 8),
    kamikaze: ramp(5, 8),
    // v3 M5: the three late types ramp in at their DESIGN first waves and
    // cap out two waves later, so the mix (and the economy plateau) is
    // stable again from wave 9 on.
    flinker: ramp(6, 6),
    guardian: ramp(7, 6),
    miner: ramp(8, 7),
    // v5-M7: the four harder types ramp in at their DESIGN first waves and
    // cap a couple of waves later (same ramp pattern — the mix, and the
    // economy plateau, is stable again from wave 16 on).
    binary: ramp(7, 6),
    bastion: ramp(9, 6),
    lancer: ramp(12, 6),
    weaver: ramp(14, 7),
    splitling: 0, // only spawned by a splitter's death, never in a wave
  };
}

/**
 * Pick a type id for one enemy of a wave, using the type mix.
 * @param {number} wave
 * @param {() => number} rng uniform [0,1)
 * @returns {string} a type id from ENEMY_STATS (never 'splitling')
 */
export function pickTypeFor(wave, rng = Math.random) {
  const mix = typeMixFor(wave);
  const ids = ENEMY_TYPES.filter((id) => id !== 'splitling');
  const total = ids.reduce((sum, id) => sum + mix[id], 0);
  let roll = rng() * total;
  for (const id of ids) {
    roll -= mix[id];
    if (roll < 0) return id;
  }
  return ids[ids.length - 1];
}
