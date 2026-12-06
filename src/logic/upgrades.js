// Run upgrade pool and card drafting (v2). Pure data + seeded draft so the
// "3 cards after every wave" flow is deterministic in tests. The Game scene
// applies effects; this module owns WHAT exists and HOW a draft is drawn.

/** Rarity tiers with draft weights. */
export const RARITIES = {
  common: { weight: 60 },
  rare: { weight: 30 },
  epic: { weight: 10 },
};

/**
 * The upgrade pool. `maxStacks` caps how many times it can appear in one run
 * (1 = can't stack at all). `id` is stable and saved nowhere (run-only), but
 * tests and the scene reference these ids.
 */
export const UPGRADE_POOL = [
  { id: 'rapidFire', name: 'Rapid Fire', rarity: 'common', maxStacks: 5, desc: '+18% fire rate' },
  { id: 'bulletSpeed', name: 'Bullet Speed', rarity: 'common', maxStacks: 4, desc: '+15% bullet speed' },
  { id: 'thrust', name: 'Thrust', rarity: 'common', maxStacks: 3, desc: '+12% move speed' },
  { id: 'magnet', name: 'Magnet', rarity: 'common', maxStacks: 3, desc: '+60% shard pickup radius' },
  { id: 'spread', name: 'Spread Shot', rarity: 'rare', maxStacks: 2, desc: '+1 bullet per volley' },
  { id: 'phaseRounds', name: 'Phase Rounds', rarity: 'rare', maxStacks: 1, desc: 'Wrong-hue shots chip 1 damage' },
  { id: 'scavengerRun', name: 'Scavenger', rarity: 'rare', maxStacks: 3, desc: '+10% shard drop chance' },
  { id: 'wealth', name: 'Wealth', rarity: 'rare', maxStacks: 2, desc: '+1 shard per drop' },
  { id: 'aegis', name: 'Aegis', rarity: 'rare', maxStacks: 2, desc: 'One-hit shield, recharges each wave' },
  { id: 'homing', name: 'Homing Rounds', rarity: 'rare', maxStacks: 1, desc: 'Bullets curve toward matching hue' },
  { id: 'piercing', name: 'Piercing', rarity: 'epic', maxStacks: 2, desc: 'Bullets pass through +1 enemy' },
  { id: 'extraLife', name: 'Extra Life', rarity: 'epic', maxStacks: 2, desc: '+1 life' },
  { id: 'novaFlip', name: 'Nova Flip', rarity: 'epic', maxStacks: 1, desc: 'Flipping hue emits a shockwave' },
  { id: 'wingDrone', name: 'Wing Drone', rarity: 'epic', maxStacks: 1, desc: 'A drone fires matching-hue shots' },
  { id: 'overcharge', name: 'Overcharge', rarity: 'epic', maxStacks: 1, desc: 'All hits deal +1 damage' },
];

/** Lookup by id (or undefined). */
export function upgradeById(id) {
  return UPGRADE_POOL.find((u) => u.id === id);
}

/**
 * Draft `count` distinct upgrade cards, respecting rarity weights and stack
 * caps given the current run stacks. Fully rng-injected: with the same seed
 * and state the draft is identical (used by ?seed= and by tests).
 * @param {object} [opts]
 * @param {number} [opts.count=3] cards to offer
 * @param {Object<string, number>} [opts.stacks] upgrade id -> times taken this run
 * @param {() => number} [opts.rng=Math.random] uniform [0,1)
 * @returns {Array<{id: string, name: string, rarity: string, desc: string}>}
 */
export function draftUpgrades({ count = 3, stacks = {}, rng = Math.random } = {}) {
  const eligible = UPGRADE_POOL.filter((u) => (stacks[u.id] ?? 0) < u.maxStacks);
  const offer = [];
  const remaining = [...eligible];
  for (let i = 0; i < count && remaining.length > 0; i++) {
    const totalWeight = remaining.reduce((s, u) => s + RARITIES[u.rarity].weight, 0);
    let roll = rng() * totalWeight;
    let idx = remaining.length - 1;
    for (let j = 0; j < remaining.length; j++) {
      roll -= RARITIES[remaining[j].rarity].weight;
      if (roll < 0) {
        idx = j;
        break;
      }
    }
    const [pick] = remaining.splice(idx, 1);
    offer.push({ id: pick.id, name: pick.name, rarity: pick.rarity, desc: pick.desc });
  }
  return offer;
}

/**
 * A fresh run's stack state: every id at 0.
 * @returns {Object<string, number>}
 */
export function freshStacks() {
  const stacks = {};
  for (const u of UPGRADE_POOL) stacks[u.id] = 0;
  return stacks;
}

/**
 * Apply a picked card to the stack state (clamped at maxStacks). Returns a
 * NEW object.
 * @param {Object<string, number>} stacks
 * @param {string} id
 * @returns {Object<string, number>}
 */
export function takeUpgrade(stacks, id) {
  const def = upgradeById(id);
  if (!def) return { ...stacks };
  const next = { ...stacks };
  next[id] = Math.min(def.maxStacks, (stacks[id] ?? 0) + 1);
  return next;
}
