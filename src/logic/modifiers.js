// Wave modifiers (v3-M8 "endless variety"): from wave 8, a wave has a 30%
// chance (seeded channel, one roll per wave) to run with ONE twist that is
// announced on the WAVE card. Pure data + math, no Phaser, Node-testable.
// Boss waves never get a modifier (the scene checks bossForWave first and
// skips the roll entirely, so the channel never draws on a boss wave).

/** The four modifier ids, in a stable order. */
export const MODIFIER_IDS = ['swiftWinds', 'mirrorHue', 'shardRush', 'ironRain'];

/** First wave a modifier can roll (waves 1–7 never see one). */
export const MODIFIER_FIRST_WAVE = 8;

/** Chance per wave (once past MODIFIER_FIRST_WAVE) that a modifier rolls. */
export const MODIFIER_CHANCE = 0.3;

/**
 * The modifier table. `name` is what the WAVE card shows; the numeric keys
 * are what the wiring reads:
 * - `diveDurationMul` Swift Winds: dives run 40% faster (duration ×0.6),
 * - `hueMirror`        Mirror Hue: the wave's cyan ratio is INVERTED (the
 *                      hue roles swap — enemies come in on the opposite mix
 *                      of the previous wave, per DESIGN v3-M8),
 * - `dropMul`          Shard Rush / Iron Rain: shard drops ×this,
 * - `fireRateMul`      Iron Rain: enemy fire intervals shrink by this.
 */
export const MODIFIERS = {
  swiftWinds: { id: 'swiftWinds', name: 'SWIFT WINDS', diveDurationMul: 0.6 },
  mirrorHue: { id: 'mirrorHue', name: 'MIRROR HUE', hueMirror: true },
  shardRush: { id: 'shardRush', name: 'SHARD RUSH', dropMul: 2 },
  ironRain: { id: 'ironRain', name: 'IRON RAIN', fireRateMul: 1.5, dropMul: 1.5 },
};

/**
 * Roll this wave's modifier: null before MODIFIER_FIRST_WAVE (WITHOUT
 * drawing — the seeded channel stays untouched for early waves, the same
 * short-circuit contract rollElite uses), then one draw decides "rolled or
 * not" and a second draw picks WHICH one when it does. Event-fixed counts:
 * the same seed always rolls the same modifier sequence.
 * @param {number} wave 1-based wave number
 * @param {() => number} [rng=Math.random] uniform [0,1) source
 * @returns {string|null} a MODIFIER_IDS entry, or null
 */
export function rollModifier(wave, rng = Math.random) {
  if (!Number.isFinite(wave) || Math.floor(wave) < MODIFIER_FIRST_WAVE) {
    return null; // no draw before the first modifier wave
  }
  if (rng() >= MODIFIER_CHANCE) return null; // one draw: no modifier
  const i = Math.floor(rng() * MODIFIER_IDS.length);
  return MODIFIER_IDS[Math.min(MODIFIER_IDS.length - 1, Math.max(0, i))];
}

/**
 * The effects table entry for a modifier id (the wiring reads this; the
 * card reads `.name`). Unknown/null ids give null.
 * @param {string|null} id
 * @returns {?{id: string, name: string, diveDurationMul?: number,
 *             hueMirror?: boolean, dropMul?: number, fireRateMul?: number}}
 */
export function modifierEffects(id) {
  return MODIFIERS[id] ?? null;
}