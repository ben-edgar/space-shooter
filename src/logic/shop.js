// Hangar shop data (v2): permanent upgrade tracks and cosmetics catalog.
// Pure data + price helpers; the Hangar scene buys, save.js persists.

/**
 * Permanent upgrade tracks. `maxTier` caps purchases; `prices[tier]` is the
 * shard cost to go FROM tier `tier` to `tier+1`. Effect per tier:
 * - hull: +1 starting life per tier
 * - precision: +8% fire rate at run start
 * - magnetism: +20% shard pickup radius
 * - scavenger: +5% shard drop chance
 * - coolant (v3 M4): -15% ship-ability cooldown per tier (-30% at II)
 */
export const PERM_TRACKS = [
  { id: 'hull', name: 'Hull', desc: '+1 starting life', maxTier: 2, prices: [150, 400] },
  { id: 'precision', name: 'Precision', desc: '+8% fire rate', maxTier: 3, prices: [100, 225, 450] },
  { id: 'magnetism', name: 'Magnetism', desc: '+20% pickup radius', maxTier: 3, prices: [75, 175, 350] },
  { id: 'scavenger', name: 'Scavenger', desc: '+5% shard drop chance', maxTier: 3, prices: [120, 275, 500] },
  { id: 'coolant', name: 'Coolant', desc: '-15% ability cooldown', maxTier: 2, prices: [125, 300] },
];

/** Track lookup by id. */
export function trackById(id) {
  return PERM_TRACKS.find((t) => t.id === id);
}

/**
 * Price of the next tier of a track, or null when maxed/unknown.
 * @param {string} trackId
 * @param {number} currentTier
 * @returns {number|null} shard price
 */
export function nextTierPrice(trackId, currentTier) {
  const track = trackById(trackId);
  if (!track || currentTier < 0 || currentTier >= track.maxTier) return null;
  return track.prices[currentTier];
}

/**
 * Cosmetics catalog. Categories are looks only; `ownedByDefault` ids are in
 * every account from the start. Color entries carry `hex` — the accent tint
 * M8 paints on the ship hull (null = the default look, no accent); the hue
 * readability rule means the accent is a small stripe, never the body.
 */
export const COSMETICS = [
  { id: 'color.neon', category: 'color', name: 'Neon', price: 0, hex: null },
  { id: 'color.amber', category: 'color', name: 'Amber', price: 50, hex: 0xffb347 },
  { id: 'color.lime', category: 'color', name: 'Lime', price: 50, hex: 0xa8ff3e },
  { id: 'color.ice', category: 'color', name: 'Ice', price: 75, hex: 0xcfe8ff },
  { id: 'color.coral', category: 'color', name: 'Coral', price: 75, hex: 0xff7f66 },
  { id: 'color.void', category: 'color', name: 'Void-white', price: 150, hex: 0xf2f4ff },
  { id: 'trail.dot', category: 'trail', name: 'Dot', price: 0 },
  { id: 'trail.ribbon', category: 'trail', name: 'Ribbon', price: 60 },
  { id: 'trail.sparks', category: 'trail', name: 'Sparks', price: 120 },
  { id: 'trail.plasma', category: 'trail', name: 'Plasma', price: 200 },
  { id: 'boom.burst', category: 'boom', name: 'Burst', price: 0 },
  { id: 'boom.ring', category: 'boom', name: 'Ring', price: 80 },
  { id: 'boom.shatter', category: 'boom', name: 'Shatter', price: 150 },
  { id: 'boom.supernova', category: 'boom', name: 'Supernova', price: 250 },
];

/** The ids every account owns from the start (price 0 items). */
export const DEFAULT_COSMETICS = COSMETICS.filter((c) => c.price === 0).map((c) => c.id);

/** Cosmetic lookup by id. */
export function cosmeticById(id) {
  return COSMETICS.find((c) => c.id === id);
}

/**
 * Total shards needed to buy everything still unowned — the completionist
 * goal, handy for tests and progress UIs.
 * @returns {number}
 */
export function totalCosmeticCost() {
  return COSMETICS.reduce((sum, c) => sum + c.price, 0);
}
