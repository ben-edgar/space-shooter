// Save data shape (v2). This file owns the FORMAT: the localStorage key,
// the version number, and a defensive default save. Loading/saving with all
// the missing/corrupt/old-version handling is added by milestone 3 on top
// of `defaultSave()`; keeping the shape here means the Hangar, GameOver and
// economy code all agree on one object.

import { STARTER_SHIP_ID } from './ships.js';
import { DEFAULT_COSMETICS } from './shop.js';

/** localStorage key for the v2 save. */
export const SAVE_KEY = 'huebreaker.save.v2';

/** v1's high-score key (folded in once by milestone 3, then left alone). */
export const V1_HIGH_SCORE_KEY = 'huebreaker.highscore';

/** Current save format version. */
export const SAVE_VERSION = 2;

/**
 * A brand-new save: starter ship unlocked and equipped, nothing else.
 * @returns {object} the save object
 */
export function defaultSave() {
  return {
    version: SAVE_VERSION,
    shards: 0,
    highScore: 0,
    equippedShip: STARTER_SHIP_ID,
    unlockedShips: [STARTER_SHIP_ID],
    perm: { hull: 0, precision: 0, magnetism: 0, scavenger: 0 },
    ownedCosmetics: [...DEFAULT_COSMETICS],
    equippedCosmetics: { color: 'color.neon', trail: 'trail.dot', boom: 'boom.burst' },
    settings: { volume: 0.8, screenShake: true },
  };
}
