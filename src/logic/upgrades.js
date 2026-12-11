// Run upgrade pool and card drafting (v3 M3). Pure data + seeded draft so
// the "3 cards after every wave" flow is deterministic in tests. The Game
// scene applies effects; this module owns WHAT exists and HOW a draft is
// drawn.
//
// v3 redesign (DESIGN.md "v3-M3"):
// - 33 base upgrades (the 15 v2 ids are KEPT — saves/tests/?upgrade= ids
//   keep working — plus 18 new ones) and 4 EVOLVED upgrades gated behind
//   pair completion.
// - LEVELS replace v2's maxStacks: every base upgrade has maxLevel 3 and an
//   explicit per-level stat table `levels: [v1, v2, v3]` (a number, or a
//   small object for compound effects). Evolved upgrades have maxLevel 1.
//   `stacks` (the run state shape from freshStacks/takeUpgrade) now holds
//   LEVELS, not stack counts.
// - Rarity odds improve per wave: rarityWeightsFor(wave). draftUpgrades
//   takes an optional `wave`; WITHOUT it (v2 call shape) the weights are
//   the fixed 60/30/10 of wave 0, so the seeded v2 draft sequences (and
//   the e2e pins) keep working unchanged.
// - Evolutions: when both halves of a pair are at level 3 and the evolved
//   card is not yet taken, evolutionOffer() returns it and draftUpgrades
//   guarantees it as the first offered card. Never offered otherwise.
// - Cursed cards (bloodOath, midasTouch, feverDream) carry `cursed: true`
//   and a `downside` text.

// v5-M4 (DESIGN.md "v5-M4"): phaseRounds is retired — chromaticMark takes
// its slot (same rarity) and six flip-reward upgrades are added; `thrust`
// is speedOnly and draftFilter drops speed-only cards on touch runs.

/** Rarity tiers with the v2 fixed draft weights (wave-0 baseline). */
export const RARITIES = {
  common: { weight: 60 },
  rare: { weight: 30 },
  epic: { weight: 10 },
};

/** Base upgrades all max at level 3 (evolved ones override to 1). */
export const MAX_LEVEL = 3;

/**
 * Rarity draft weights for a wave (DESIGN v3-M3): common shrinks and epic
 * grows as the run deepens; wave 20+ settles at 40/30/25. wave 0 (or an
 * omitted wave — the v2 call shape) gives exactly the fixed 60/30/10.
 * @param {number} [wave=0] 1-based wave number
 * @returns {{common: number, rare: number, epic: number}}
 */
export function rarityWeightsFor(wave = 0) {
  const w = Math.max(0, Math.min(999, Math.floor(Number(wave)) || 0));
  return {
    common: 60 - Math.min(20, w),
    rare: 30,
    epic: 10 + Math.min(15, w),
  };
}

/**
 * The upgrade pool: 39 base upgrades + 4 evolutions (gated, maxLevel 1).
 * v5-M4: phaseRounds is REMOVED (wrong-hue shots never damage — the core
 * rule) and its slot now holds chromaticMark (same rarity); six new
 * flip-reward upgrades join the pool (rhythm, flipCharge, parry, overflow,
 * chainArc, secondWind) and `thrust` carries speedOnly: true (draftFilter
 * drops it on touch runs).
 *
 * Field contract:
 * - `levels`: per-level stat table, length === maxLevel. A number for
 *   simple upgrades; a small object for compound ones (keys documented per
 *   upgrade; src/logic/runEffects.js derives every one of them).
 * - `levelDescs`: one human string per level (what the CARD shows for each
 *   level being offered); `desc` stays the level-1 line for v2 callers.
 * - `evolvesWith` (base cards of a pair): the partner id.
 * - `evolvesFrom` (evolved cards): the pair ids.
 *
 * ORDER MATTERS: the pool order and rarities (with the v2 60/30/10 weights
 * at wave 0) pin the seeded ?seed=1 drafts — tests/e2e/upgrades.json and
 * tests/runEffects.test.js check the wave-1 and wave-2 sequences. Don't
 * reshuffle without re-checking those pins.
 */
export const UPGRADE_POOL = [
  // Base pool: 39 upgrades. ORDER AND RARITIES PIN the seeded drafts
  // (tests/e2e/upgrades.json + tests/runEffects.test.js pin ?seed=1);
  // reshuffle only together with those pins.

  {
    id: 'bulletSpeed', name: 'Bullet Speed', rarity: 'common', maxLevel: 3,
    desc: '+15% bullet speed',
    levelDescs: ['+15% bullet speed', '+32% bullet speed', '+50% bullet speed'],
    levels: [0.15, 0.32, 0.50],
  },

  {
    id: 'extraLife', name: 'Extra Life', rarity: 'epic', maxLevel: 3,
    desc: '+1 life',
    levelDescs: ['+1 life', '+2 lives', '+3 lives'],
    levels: [1, 2, 3],
  },

  {
    id: 'greedy', name: 'Greed', rarity: 'epic', maxLevel: 3,
    desc: '+1 bonus shard every wave cleared',
    levelDescs: [
      '+1 bonus shard every wave cleared',
      '+2 bonus shards every wave cleared',
      '+3 bonus shards every wave cleared',
    ],
    levels: [1, 2, 3],
  },

  {
    id: 'heavyCaliber', name: 'Heavy Caliber', rarity: 'rare', maxLevel: 3,
    desc: '+1 damage, fire rate 15% slower',
    levelDescs: [
      '+1 damage, fire rate 15% slower',
      '+2 damage, fire rate 10% slower',
      '+2 damage, no fire-rate penalty',
    ],
    levels: [
      { damage: 1, cooldownMul: 1.15 },
      { damage: 2, cooldownMul: 1.10 },
      { damage: 2, cooldownMul: 1.0 },
    ],
  },

  {
    id: 'berserk', name: 'Berserk', rarity: 'common', maxLevel: 3,
    desc: '+8% fire rate per life lost',
    levelDescs: [
      '+8% fire rate per life lost',
      '+14% fire rate per life lost',
      '+20% fire rate per life lost',
    ],
    levels: [0.08, 0.14, 0.20],
  },

  {
    id: 'aegis', name: 'Aegis', rarity: 'rare', maxLevel: 3,
    desc: 'One-hit shield, recharges each wave',
    levelDescs: [
      'One-hit shield, recharges each wave',
      'Two-hit shields, recharge each wave',
      'Three-hit shields, recharge each wave',
    ],
    levels: [1, 2, 3],
  },

  {
    id: 'wingDrone', name: 'Wing Drone', rarity: 'epic', maxLevel: 3,
    desc: 'A drone fires matching-hue shots',
    levelDescs: [
      'A drone fires matching-hue shots',
      'Two drones fire matching-hue shots',
      'Three drones fire matching-hue shots',
    ],
    levels: [
      { drones: 1, droneDamage: 1 },
      { drones: 2, droneDamage: 1 },
      { drones: 3, droneDamage: 1 },
    ],
    evolvesWith: 'overcharge',
  },

  {
    id: 'bloodOath', name: 'Blood Oath', rarity: 'epic', maxLevel: 3,
    desc: '+70% fire rate for the run',
    levelDescs: [
      '+70% fire rate for the run',
      '+90% fire rate for the run',
      '+120% fire rate for the run',
    ],
    levels: [0.70, 0.90, 1.20],
    cursed: true,
    downside: 'Maximum lives are 1 for the rest of the run',
  },

  {
    id: 'ricochet', name: 'Ricochet', rarity: 'epic', maxLevel: 3,
    desc: 'Bullets bounce off the side walls once',
    levelDescs: [
      'Bullets bounce off the side walls once',
      'Bullets bounce off the side walls twice',
      'Bullets bounce off the side walls three times',
    ],
    levels: [1, 2, 3],
  },

  {
    id: 'luckyCharm', name: 'Lucky Charm', rarity: 'rare', maxLevel: 3,
    desc: '10% of shots critically strike for double damage',
    levelDescs: [
      '10% of shots critically strike for double damage',
      '15% of shots critically strike',
      '20% of shots critically strike',
    ],
    levels: [0.10, 0.15, 0.20],
  },

  {
    id: 'overcharge', name: 'Overcharge', rarity: 'epic', maxLevel: 3,
    desc: 'All hits deal +1 damage',
    levelDescs: ['All hits deal +1 damage', 'All hits deal +2 damage', 'All hits deal +3 damage'],
    levels: [1, 2, 3],
    evolvesWith: 'wingDrone',
  },

  {
    id: 'thrust', name: 'Thrust', rarity: 'common', maxLevel: 3,
    desc: '+12% move speed',
    levelDescs: ['+12% move speed', '+26% move speed', '+40% move speed'],
    levels: [0.12, 0.26, 0.40],
    // v5-M4: its ONLY effect is move speed — excluded from touch-run drafts
    // (draftFilter / draftUpgrades({ touch: true })).
    speedOnly: true,
    icon: 'speed',
  },

  {
    id: 'stormBarrel', name: 'Storm Barrel', rarity: 'common', maxLevel: 3,
    desc: 'Kills have an 8% chance to burst for 1 damage nearby',
    levelDescs: [
      'Kills have an 8% chance to burst for 1 damage nearby',
      'Kills have a 12% chance to burst',
      'Kills have an 18% chance to burst',
    ],
    levels: [0.08, 0.12, 0.18],
  },

  {
    id: 'novaFlip', name: 'Nova Flip', rarity: 'epic', maxLevel: 3,
    desc: 'Flipping hue emits a shockwave',
    levelDescs: [
      'Flipping hue emits a shockwave (radius 140)',
      'Flipping hue emits a shockwave (radius 180)',
      'Flipping hue emits a shockwave (radius 230)',
    ],
    levels: [140, 180, 230], // px
    evolvesWith: 'chromaticMark',
  },

  {
    id: 'scavengerRun', name: 'Scavenger', rarity: 'rare', maxLevel: 3,
    desc: '+10% shard drop chance',
    levelDescs: ['+10% shard drop chance', '+20% shard drop chance', '+30% shard drop chance'],
    levels: [0.10, 0.20, 0.30],
    evolvesWith: 'magnet',
  },

  {
    id: 'frostRounds', name: 'Frost Rounds', rarity: 'rare', maxLevel: 3,
    desc: 'Hits chill enemies: 25% slower for 0.8s',
    levelDescs: [
      'Hits chill enemies: 25% slower for 0.8s',
      'Hits chill enemies: 25% slower for 1.2s',
      'Hits chill enemies: 25% slower for 1.8s',
    ],
    levels: [0.8, 1.2, 1.8], // seconds
  },

  {
    id: 'twinCannon', name: 'Twin Cannon', rarity: 'rare', maxLevel: 3,
    desc: 'Every 4th volley fires a twin shot',
    levelDescs: [
      'Every 4th volley fires a twin shot',
      'Every 3rd volley fires a twin shot',
      'Every 2nd volley fires a twin shot',
    ],
    levels: [4, 3, 2],
  },

  {
    id: 'spread', name: 'Spread Shot', rarity: 'rare', maxLevel: 3,
    desc: '+1 bullet per volley',
    levelDescs: ['+1 bullet per volley', '+2 bullets per volley', '+3 bullets per volley'],
    levels: [1, 2, 3],
    evolvesWith: 'piercing',
  },

  {
    id: 'magnet', name: 'Magnet', rarity: 'common', maxLevel: 3,
    desc: '+60% shard pickup radius',
    levelDescs: ['+60% shard pickup radius', '+120% shard pickup radius', '+180% shard pickup radius'],
    levels: [0.6, 1.2, 1.8],
    evolvesWith: 'scavengerRun',
  },

  {
    id: 'quickDraw', name: 'Quick Draw', rarity: 'common', maxLevel: 3,
    desc: 'Your hitbox is 10% smaller',
    levelDescs: [
      'Your hitbox is 10% smaller',
      'Your hitbox is 16% smaller',
      'Your hitbox is 22% smaller',
    ],
    levels: [0.90, 0.84, 0.78],
  },

  // v5-M4: Phase Rounds is REMOVED (wrong-hue shots never damage again —
  // the core rule). This slot keeps its position and rarity so the seeded
  // drafts move as little as possible; Chromatic Mark takes it over.
  {
    id: 'chromaticMark', name: 'Chromatic Mark', rarity: 'rare', maxLevel: 3,
    desc: 'Wrong-hue hits mark a foe — your next matching hit hits +1 per mark',
    levelDescs: [
      'Wrong-hue hits mark a foe (up to 1 mark): next matching hit +1 per mark',
      'Wrong-hue hits mark a foe (up to 2 marks): next matching hit +1 per mark',
      'Wrong-hue hits mark a foe (up to 3 marks): next matching hit +1 per mark',
    ],
    levels: [1, 2, 3], // maxMarks per level
    evolvesWith: 'novaFlip',
    icon: 'mark',
  },

  {
    id: 'midasTouch', name: 'Midas Touch', rarity: 'epic', maxLevel: 3,
    desc: 'Shards are worth x2, but score is halved',
    levelDescs: [
      'Shards are worth x2, but score is halved',
      'Shards are worth x2.5, but score is halved',
      'Shards are worth x3, but score is halved',
    ],
    levels: [2, 2.5, 3],
    cursed: true,
    downside: 'Score is x0.5 for the rest of the run',
  },

  {
    id: 'wealth', name: 'Wealth', rarity: 'rare', maxLevel: 3,
    desc: '+1 shard per drop',
    levelDescs: ['+1 shard per drop', '+2 shards per drop', '+3 shards per drop'],
    levels: [1, 2, 3],
  },

  {
    id: 'executor', name: 'Executor', rarity: 'epic', maxLevel: 3,
    desc: 'Kills grant +10% fire rate for 2s (stacks x3)',
    levelDescs: [
      'Kills grant +10% fire rate for 2s (stacks x3)',
      'Kills grant +15% fire rate for 2s (stacks x3)',
      'Kills grant +20% fire rate for 2s (stacks x3)',
    ],
    levels: [0.10, 0.15, 0.20],
  },

  {
    id: 'kineticLeap', name: 'Kinetic Leap', rarity: 'rare', maxLevel: 3,
    desc: 'Ramming an enemy deals 1 damage',
    levelDescs: ['Ramming an enemy deals 1 damage', 'Ram damage 2', 'Ram damage 3'],
    levels: [1, 2, 3],
  },

  {
    id: 'shieldBattery', name: 'Shield Battery', rarity: 'epic', maxLevel: 3,
    desc: 'Regain an Aegis charge every 30s',
    levelDescs: [
      'Regain an Aegis charge every 30s',
      'Regain an Aegis charge every 24s',
      'Regain an Aegis charge every 18s',
    ],
    levels: [30, 24, 18], // seconds
  },

  {
    id: 'rapidFire', name: 'Rapid Fire', rarity: 'common', maxLevel: 3,
    desc: '+18% fire rate',
    levelDescs: ['+18% fire rate', '+40% fire rate', '+70% fire rate'],
    levels: [0.18, 0.40, 0.70],
  },

  {
    id: 'feverDream', name: 'Fever Dream', rarity: 'epic', maxLevel: 3,
    desc: 'Enemy bullets 30% slower, but enemies fire 40% faster',
    levelDescs: [
      'Enemy bullets 30% slower, but enemies fire 40% faster',
      'Enemy bullets 40% slower, but enemies fire 50% faster',
      'Enemy bullets 50% slower, but enemies fire 60% faster',
    ],
    levels: [
      { bulletSlow: 0.30, enemyFireUp: 0.40 },
      { bulletSlow: 0.40, enemyFireUp: 0.50 },
      { bulletSlow: 0.50, enemyFireUp: 0.60 },
    ],
    cursed: true,
    downside: 'Enemies open fire 40-60% more often',
  },

  {
    id: 'piercing', name: 'Piercing', rarity: 'epic', maxLevel: 3,
    desc: 'Bullets pass through +1 enemy',
    levelDescs: [
      'Bullets pass through +1 enemy',
      'Bullets pass through +2 enemies',
      'Bullets pass through +3 enemies',
    ],
    levels: [1, 2, 3],
    evolvesWith: 'spread',
  },

  {
    id: 'homing', name: 'Homing Rounds', rarity: 'rare', maxLevel: 3,
    desc: 'Bullets curve toward matching hue',
    levelDescs: [
      'Bullets curve toward matching hue (gentle)',
      'Bullets curve harder toward matching hue',
      'Bullets curve sharply toward matching hue',
    ],
    levels: [2.6, 3.6, 5.0], // turn rate, rad/s
  },

  {
    id: 'slowField', name: 'Slow Field', rarity: 'common', maxLevel: 3,
    desc: 'All enemies move 8% slower',
    levelDescs: [
      'All enemies move 8% slower',
      'All enemies move 14% slower',
      'All enemies move 20% slower',
    ],
    levels: [0.08, 0.14, 0.20],
  },

  {
    id: 'warpDrive', name: 'Warp Drive', rarity: 'common', maxLevel: 3,
    desc: '12% chance enemy shots pass harmlessly through you',
    levelDescs: [
      '12% chance enemy shots pass harmlessly through you',
      '18% chance enemy shots pass harmlessly through you',
      '25% chance enemy shots pass harmlessly through you',
    ],
    levels: [0.12, 0.18, 0.25],
  },

  {
    id: 'thornBurst', name: 'Thorn Burst', rarity: 'rare', maxLevel: 3,
    desc: 'Being hit bursts a shockwave (radius 110)',
    levelDescs: [
      'Being hit bursts a shockwave (radius 110)',
      'Being hit bursts a shockwave (radius 150)',
      'Being hit bursts a shockwave (radius 190)',
    ],
    levels: [110, 150, 190], // px
    icon: 'thorn',
  },

  // --- v5-M4: upgrades that reward flipping (DESIGN "v5-M4") ---------------

  {
    id: 'rhythm', name: 'Rhythm', rarity: 'common', maxLevel: 3,
    desc: 'Alternating kill hues adds +4% fire rate per alternation',
    levelDescs: [
      'Alternating kill hues: +4% fire rate each (cap +12%)',
      'Alternating kill hues: +4% fire rate each (cap +20%)',
      'Alternating kill hues: +4% fire rate each (cap +28%)',
    ],
    levels: [
      { step: 0.04, cap: 0.12 },
      { step: 0.04, cap: 0.20 },
      { step: 0.04, cap: 0.28 },
    ],
    icon: 'rhythm',
  },

  {
    id: 'flipCharge', name: 'Flip Charge', rarity: 'rare', maxLevel: 3,
    desc: 'Flip within 1s of a kill: next volley hits harder',
    levelDescs: [
      'Flip within 1s of a kill: next volley +1 damage',
      'Flip within 1s of a kill: next volley +2 damage',
      'Flip within 1s of a kill: next volley +3 damage',
    ],
    levels: [1, 2, 3], // bonus damage for ONE volley
    icon: 'charge',
  },

  {
    id: 'parry', name: 'Parry', rarity: 'rare', maxLevel: 3,
    desc: 'Flip right before a bullet hits to absorb it',
    levelDescs: [
      'Flip within 120ms before a hit: absorb the bullet',
      'Flip within 160ms before a hit: absorb the bullet',
      'Flip within 200ms before a hit: absorb the bullet',
    ],
    levels: [120, 160, 200], // ms window before impact
    icon: 'parry',
  },

  {
    id: 'overflow', name: 'Overflow', rarity: 'rare', maxLevel: 3,
    desc: 'Overkill damage carries to the nearest same-hue enemy',
    levelDescs: [
      'Overkill damage carries 25% to the nearest same-hue enemy',
      'Overkill damage carries 50% to the nearest same-hue enemy',
      'Overkill damage carries 75% to the nearest same-hue enemy',
    ],
    levels: [0.25, 0.50, 0.75], // fraction of the overkill carried
    icon: 'overflow',
  },

  {
    id: 'chainArc', name: 'Chain Arc', rarity: 'epic', maxLevel: 3,
    desc: 'At chain 10+, kills arc 1 damage to same-hue enemies',
    levelDescs: [
      'At chain 10+, kills arc 1 damage to 1 nearest same-hue enemy',
      'At chain 10+, kills arc 1 damage to 2 nearest same-hue enemies',
      'At chain 10+, kills arc 1 damage to 3 nearest same-hue enemies',
    ],
    levels: [1, 2, 3], // number of arc targets
    icon: 'arc',
  },

  {
    id: 'secondWind', name: 'Second Wind', rarity: 'epic', maxLevel: 1,
    desc: 'Once per run: a lethal hit clears every bullet, 2s invulnerable',
    levelDescs: ['Once per run: a lethal hit clears every bullet, 2s invulnerable'],
    levels: [1],
    icon: 'wind',
  },

  // --- evolutions (gated; maxLevel 1; enter a draft only when their pair
  // is BOTH at level 3 — see evolutionOffer / draftUpgrades) --------------

  {
    id: 'prismLance', name: 'Prism Lance', rarity: 'epic', maxLevel: 1,
    desc: '3-bullet volley, pierces 3 enemies, +1 damage per pierce',
    levelDescs: ['3-bullet volley, pierces 3 enemies, +1 damage per pierce'],
    levels: [{ bullets: 3, pierce: 3, pierceDamage: 1 }],
    evolvesFrom: ['spread', 'piercing'],
  },

  {
    id: 'hueStorm', name: 'Hue Storm', rarity: 'epic', maxLevel: 1,
    desc: 'Flipping detonates every mark (1 dmg each); nova radius doubled',
    levelDescs: ['Flipping detonates every mark (1 dmg each); nova radius doubled'],
    levels: [{ markDamage: 1, novaRadiusMul: 2 }],
    evolvesFrom: ['chromaticMark', 'novaFlip'],
  },

  {
    id: 'swarmCore', name: 'Swarm Core', rarity: 'epic', maxLevel: 1,
    desc: '2 drones, drone shots +1 damage',
    levelDescs: ['2 drones, drone shots +1 damage'],
    levels: [{ drones: 2, droneDamageBonus: 1 }],
    evolvesFrom: ['wingDrone', 'overcharge'],
  },

  {
    id: 'singularity', name: 'Singularity', rarity: 'epic', maxLevel: 1,
    desc: 'Pickup radius x3; every enemy drops a shard',
    levelDescs: ['Pickup radius x3; every enemy drops a shard'],
    levels: [{ pickupMul: 3, dropAll: true }],
    evolvesFrom: ['magnet', 'scavengerRun'],
  },

];

/** Evolution table: pair -> evolved id (DESIGN v3-M3). */
export const EVOLUTIONS = [
  { id: 'prismLance', pair: ['spread', 'piercing'] },
  { id: 'hueStorm', pair: ['chromaticMark', 'novaFlip'] },
  { id: 'swarmCore', pair: ['wingDrone', 'overcharge'] },
  { id: 'singularity', pair: ['magnet', 'scavengerRun'] },
];

/** Evolved ids (never offered unless their pair qualifies). */
const EVOLVED_IDS = new Set(EVOLUTIONS.map((e) => e.id));

/** Lookup by id (or undefined). */
export function upgradeById(id) {
  return UPGRADE_POOL.find((u) => u.id === id);
}

/** True for the 4 evolved cards (gated behind pair completion). */
export function isEvolved(id) {
  return EVOLVED_IDS.has(id);
}

/** The evolution whose pair contains `id`, or undefined (base upgrades). */
export function evolutionFor(id) {
  return EVOLUTIONS.find((e) => e.pair.includes(id));
}

/**
 * The stat value an upgrade grants at `level` (0 for level 0 / unknown).
 * Levels that are objects return the object; use levelStat for one key.
 * Out-of-range levels clamp to the upgrade's maxLevel.
 */
export function levelValue(id, level) {
  const def = upgradeById(id);
  if (!def) return 0;
  const lvl = Math.floor(Number(level)) || 0;
  if (lvl < 1) return 0;
  return def.levels[Math.min(lvl, def.maxLevel) - 1] ?? 0;
}

/**
 * One key of an object-valued level (or the number itself when `key` is
 * omitted): levelStat('heavyCaliber', 2, 'damage') -> 2. 0 when the
 * upgrade/level/key is missing.
 */
export function levelStat(id, level, key) {
  const v = levelValue(id, level);
  if (key === undefined) return typeof v === 'number' ? v : 0;
  if (typeof v === 'number') return key === 'value' ? v : 0;
  return v && Number.isFinite(v[key]) ? v[key] : 0;
}

/**
 * The card/label text for an upgrade at `level` (1-based). Falls back to
 * the level-1 `desc` so v2 callers that read `def.desc` keep working.
 */
export function descFor(id, level = 1) {
  const def = upgradeById(id);
  if (!def) return '';
  const lvl = Math.min(Math.max(1, Math.floor(Number(level)) || 1), def.maxLevel);
  return def.levelDescs?.[lvl - 1] ?? def.desc;
}

/**
 * The card object a draft offers for `id` at the level the player would
 * get by taking it (current level + 1). Carries the v2 fields (id, name,
 * rarity, desc) plus level/maxLevel and the evolution hints.
 */
export function cardFor(id, stacks = {}) {
  const def = upgradeById(id);
  if (!def) return null;
  const level = Math.min((stacks?.[id] ?? 0) + 1, def.maxLevel);
  const card = {
    id: def.id,
    name: def.name,
    rarity: def.rarity,
    desc: descFor(def.id, level),
    level,
    maxLevel: def.maxLevel,
  };
  if (def.icon) card.icon = def.icon;
  if (def.speedOnly) card.speedOnly = true;
  if (def.cursed) {
    card.cursed = true;
    card.downside = def.downside;
  }
  if (def.evolvesWith) card.evolvesWith = def.evolvesWith;
  if (def.evolvesFrom) card.evolvesFrom = def.evolvesFrom;
  return card;
}

/**
 * Draft `count` distinct upgrade cards, respecting rarity weights (which
 * improve with `wave`), level caps, and evolution gating. Fully
 * rng-injected: with the same seed and state the draft is identical
 * (used by ?seed= and by tests).
 *
 * An owned upgrade below maxLevel stays eligible — that is the LEVEL-UP
 * path. Evolved cards never appear unless their whole pair is at level 3
 * and the evolution is untaken; when one qualifies it is guaranteed as
 * the FIRST offered card.
 *
 * Without `wave` the fixed v2 weights (60/30/10, = rarityWeightsFor(0))
 * apply, so v2 seeded sequences are unchanged.
 * @param {object} [opts]
 * @param {number} [opts.count=3] cards to offer
 * @param {Object<string, number>} [opts.stacks] upgrade id -> level this run
 * @param {number} [opts.wave=0] current wave (rarity curve; 0 = v2 weights)
 * @param {() => number} [opts.rng=Math.random] uniform [0,1)
 * @param {boolean} [opts.touch=false] touch run: speedOnly upgrades are
 *        excluded from the draft for the whole run (v5-M4 draftFilter)
 * @returns {Array<object>} card objects (cardFor shape)
 */
export function draftUpgrades({ count = 3, stacks = {}, wave = 0, rng = Math.random, touch = false } = {}) {
  const weights = rarityWeightsFor(wave);
  const offer = [];
  // Evolution gate: a qualified evolution takes the first slot (and only
  // then). evolutionOffer consumes rng only when several qualify.
  const evoId = evolutionOffer(stacks, rng);
  if (evoId) {
    const card = cardFor(evoId, stacks);
    if (card) offer.push(card);
  }
  const remaining = draftFilter(UPGRADE_POOL, { touch }).filter((u) =>
    !EVOLVED_IDS.has(u.id) && (stacks[u.id] ?? 0) < u.maxLevel);
  for (let i = offer.length; i < count && remaining.length > 0; i++) {
    const totalWeight = remaining.reduce((s, u) => s + weights[u.rarity], 0);
    let roll = rng() * totalWeight;
    let idx = remaining.length - 1;
    for (let j = 0; j < remaining.length; j++) {
      roll -= weights[remaining[j].rarity];
      if (roll < 0) {
        idx = j;
        break;
      }
    }
    const [pick] = remaining.splice(idx, 1);
    offer.push(cardFor(pick.id, stacks));
  }
  return offer;
}

/**
 * The draft-eligible filter (v5-M4, DESIGN "No speed upgrades on touch
 * runs"): on a TOUCH run every `speedOnly` upgrade (move-speed-only cards
 * like Thrust) is dropped from the pool for the whole run; keyboard/demo
 * runs keep them. Pure — takes any list of pool-shaped defs.
 * @param {Array<object>} list upgrade defs (or any objects with speedOnly)
 * @param {{touch?: boolean}} [opts] touch = the run uses touch controls
 * @returns {Array<object>} a NEW filtered array
 */
export function draftFilter(list, opts = {}) {
  const items = Array.isArray(list) ? list : [];
  return opts.touch ? items.filter((u) => !u.speedOnly) : items.slice();
}

/**
 * A fresh run's level state: every id (base AND evolved) at 0.
 * @returns {Object<string, number>}
 */
export function freshStacks() {
  const stacks = {};
  for (const u of UPGRADE_POOL) stacks[u.id] = 0;
  return stacks;
}

/**
 * Apply a picked card to the level state (clamped at maxLevel — evolutions
 * at 1). Returns a NEW object.
 * @param {Object<string, number>} stacks
 * @param {string} id
 * @returns {Object<string, number>}
 */
export function takeUpgrade(stacks, id) {
  const def = upgradeById(id);
  if (!def) return { ...stacks };
  const next = { ...stacks };
  next[id] = Math.min(def.maxLevel, (stacks[id] ?? 0) + 1);
  return next;
}

/**
 * The TOTAL upgrade LEVELS a run holds (v5-M3 build pressure): the sum of
 * every stack's level in the freshStacks/takeUpgrade state. This counts the
 * RUN's cards only — permanent save tracks live elsewhere (permStats) and
 * are deliberately NOT part of "the levels the run holds".
 * @param {Object<string, number>} [stacks] run levels (freshStacks shape)
 * @returns {number}
 */
export function totalStackLevels(stacks = {}) {
  let total = 0;
  for (const id of Object.keys(stacks)) {
    const l = stacks[id];
    if (Number.isInteger(l) && l > 0) total += l;
  }
  return total;
}

/**
 * The evolution to offer right now: the evolved id when BOTH halves of a
 * pair are at level 3 (MAX_LEVEL) and the evolved card is not yet taken.
 * Only ONE offer at a time; if several pairs qualify, `rng` picks.
 * @param {Object<string, number>} stacks run levels
 * @param {() => number} [rng=Math.random]
 * @returns {string|null} the evolved id, or null
 */
export function evolutionOffer(stacks = {}, rng = Math.random) {
  const ready = EVOLUTIONS.filter((e) =>
    (stacks[e.pair[0]] ?? 0) >= MAX_LEVEL &&
    (stacks[e.pair[1]] ?? 0) >= MAX_LEVEL &&
    (stacks[e.id] ?? 0) < upgradeById(e.id).maxLevel);
  if (ready.length === 0) return null;
  if (ready.length === 1) return ready[0].id;
  const idx = Math.min(ready.length - 1, Math.max(0, Math.floor(rng() * ready.length)));
  return ready[idx].id;
}
