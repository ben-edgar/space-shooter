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
};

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
