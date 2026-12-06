// Ship roster data (v2). Pure data: the scene draws and flies these; tests
// pin the balance contract from DESIGN.md. The starter is always unlocked.

/**
 * Per-ship stats.
 * - speed: horizontal move speed (px/s at base scale).
 * - lives: starting lives.
 * - fireCooldownMs: base time between shots.
 * - damage: base damage per matching hit.
 * - hitboxScale: multiplier on the base hitbox radius (Wasp is slippery).
 * - price: shards to unlock (0 = starter).
 * - special: behavior key the scene switches on ('none' | 'altHue' | 'shieldStart').
 */
export const SHIPS = [
  {
    id: 'whisper', name: 'Whisper', price: 0,
    speed: 260, lives: 3, fireCooldownMs: 200, damage: 1,
    hitboxScale: 1, special: 'none',
    desc: 'Balanced all-rounder.',
  },
  {
    id: 'wasp', name: 'Wasp', price: 100,
    speed: 350, lives: 2, fireCooldownMs: 160, damage: 1,
    hitboxScale: 0.6, special: 'none',
    desc: 'Fast and fragile. Tiny hitbox.',
  },
  {
    id: 'bulwark', name: 'Bulwark', price: 250,
    speed: 190, lives: 4, fireCooldownMs: 260, damage: 1,
    hitboxScale: 1.2, special: 'shieldStart',
    desc: 'Slow armored hull. Starts with a shield.',
  },
  {
    id: 'prism', name: 'Prism', price: 400,
    speed: 270, lives: 3, fireCooldownMs: 180, damage: 1,
    hitboxScale: 1, special: 'altHue',
    desc: 'Shots alternate magenta and cyan.',
  },
];

/** The ship every account starts with. */
export const STARTER_SHIP_ID = 'whisper';

/**
 * Starting lives for a run (v2 M8): the ship's own lives plus one per tier
 * of the permanent Hull upgrade (src/logic/shop.js). Hostile tier values
 * degrade to 0, never below the ship's base.
 * @param {{lives: number}} ship a src/logic/ships.js entry
 * @param {number} [hullTier=0] save.perm.hull
 * @returns {number}
 */
export function startLives(ship, hullTier = 0) {
  const tier = Number.isFinite(hullTier) && hullTier > 0
    ? Math.floor(hullTier) : 0;
  return ship.lives + tier;
}

/** Lookup by id; unknown ids fall back to the starter (defensive). */
export function shipById(id) {
  return SHIPS.find((s) => s.id === id) ?? SHIPS.find((s) => s.id === STARTER_SHIP_ID);
}

/** True when `id` names a real ship (used to validate ?ship= before letting it win over the equipped ship). */
export function isShipId(id) {
  return SHIPS.some((s) => s.id === id);
}

/**
 * Is `id` unlocked for a save's unlockedShips list? Defensive like
 * normalizeUnlocked: unknown ids are never unlocked, the starter always is.
 * @param {string[]} unlockedShips
 * @param {string} id
 * @returns {boolean}
 */
export function isUnlocked(unlockedShips, id) {
  return normalizeUnlocked(unlockedShips).includes(id);
}

/**
 * Which ships are unlocked for a save's unlockedShips list. Unknown ids in
 * the list are ignored; the starter is always present.
 * @param {string[]} unlockedShips
 * @returns {string[]} valid unlocked ids including the starter
 */
export function normalizeUnlocked(unlockedShips) {
  const valid = new Set(SHIPS.map((s) => s.id));
  const out = new Set([STARTER_SHIP_ID]);
  if (Array.isArray(unlockedShips)) {
    for (const id of unlockedShips) {
      if (valid.has(id)) out.add(id);
    }
  }
  return [...out];
}
