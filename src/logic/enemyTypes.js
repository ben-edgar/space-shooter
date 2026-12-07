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
};

/**
 * Guardian shield: hp absorbed BEFORE the core takes any damage (M5).
 * ANY damage instance lands here first — a wrong-hue Phase Rounds chip
 * chips the SHIELD, it never bypasses it to reach the core (documented
 * decision: the shield is a pure hp buffer, so "the chip must not bypass
 * the shield" holds in the strictest sense — the chip can't skip past it).
 */
export const GUARDIAN_SHIELD_HP = 2;

// --- Elites (v3 M5, DESIGN.md: "Elites from wave 10") ------------------------
/** Elites can only exist from this wave on (eligibility gate). */
export const ELITE_FIRST_WAVE = 10;
/** Share of spawns that roll elite (on its own seeded rng channel). */
export const ELITE_CHANCE = 0.12;
/** Elite hp multiplier (hp × 2). */
export const ELITE_HP_MUL = 2;
/** Elite points multiplier (points × 2). */
export const ELITE_POINTS_MUL = 2;
/** Elite dropChance multiplier (× 1.5, capped at 1 at read time). */
export const ELITE_DROP_MUL = 1.5;
/** Flat elite shardValue bonus (+2). */
export const ELITE_SHARD_BONUS = 2;

/**
 * One seeded elite roll for a spawn: 12% of spawns from wave 10 on. The
 * draw is event-fixed (exactly one per formation slot, elite or not), so
 * ?seed=N stays reproducible. Splitlings are never elite: the caller skips
 * the flag for them (they only ever come from splitter deaths).
 * @param {number} wave 1-based wave number
 * @param {() => number} rng uniform [0,1) (the dedicated elite channel)
 * @returns {boolean} whether this spawn is an elite
 */
export function rollElite(wave, rng = Math.random) {
  const w = Math.max(1, Math.floor(wave) || 1);
  if (w < ELITE_FIRST_WAVE) return false;
  return rng() < ELITE_CHANCE;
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
