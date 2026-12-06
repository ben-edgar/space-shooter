// Seeded pseudo-random number generator for deterministic gameplay (?seed=N).
// mulberry32: small, fast, good enough distribution for game jitter, and
// purely a function of the seed — the same seed always produces the same
// sequence, so two runs with ?seed=123 diverge nowhere. No Phaser, Node-safe.

/**
 * Create a seeded PRNG returning uniform [0, 1) values (mulberry32).
 * @param {number} seed any finite number; non-finite seeds fall back to 0
 * @returns {() => number} the generator
 */
export function makeRng(seed) {
  let a = Number.isFinite(seed) ? Math.floor(seed) : 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draw one item from an array using `rng` (uniform, index only).
 * @param {Array} items
 * @param {() => number} rng uniform [0,1) source
 * @returns {*} the chosen item (undefined for an empty array)
 */
export function pick(items, rng) {
  if (items.length === 0) return undefined;
  return items[Math.floor(rng() * items.length)];
}