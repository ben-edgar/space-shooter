// Hangar shop rules (v2 M8): the PURE state transitions behind every Hangar
// purchase and equip. Each function takes the current save and returns a NEW
// save object (the input is never mutated) or null when the action is
// impossible — unknown id, already owned/unlocked/maxed, or unaffordable.
// Persistence is the scene's job (save.js saveGame); this module never
// touches storage, so every rule is unit-testable in Node.

import { trySpend } from './economy.js';
import { isShipId, isUnlocked, normalizeUnlocked, shipById } from './ships.js';
import { trackById, nextTierPrice, cosmeticById } from './shop.js';

/**
 * Buy and equip a locked ship: deducts its price, unlocks it and equips it.
 * @param {object} save the current save
 * @param {string} id ship id
 * @returns {object|null} the new save, or null (unknown/already unlocked/
 *          unaffordable)
 */
export function buyShip(save, id) {
  if (!isShipId(id)) return null;
  if (isUnlocked(save.unlockedShips, id)) return null;
  const ship = shipById(id);
  const spent = trySpend(save.shards, ship.price);
  if (spent === null) return null;
  return {
    ...save,
    shards: spent,
    unlockedShips: [...normalizeUnlocked(save.unlockedShips), id],
    equippedShip: id,
  };
}

/**
 * Equip an unlocked ship (no purchase).
 * @param {object} save the current save
 * @param {string} id ship id
 * @returns {object|null} the new save, or null (unknown/locked)
 */
export function equipShip(save, id) {
  if (!isShipId(id)) return null;
  if (!isUnlocked(save.unlockedShips, id)) return null;
  return { ...save, equippedShip: id };
}

/**
 * Buy the next tier of a permanent upgrade track.
 * @param {object} save the current save
 * @param {string} trackId one of PERM_TRACKS ids
 * @returns {object|null} the new save, or null (unknown/maxed/unaffordable)
 */
export function buyPerm(save, trackId) {
  const track = trackById(trackId);
  if (!track) return null;
  const current = save.perm?.[trackId] ?? 0;
  const price = nextTierPrice(trackId, current);
  if (price === null) return null;
  const spent = trySpend(save.shards, price);
  if (spent === null) return null;
  return {
    ...save,
    shards: spent,
    perm: { ...save.perm, [trackId]: current + 1 },
  };
}

/**
 * Buy a cosmetic and equip it in its category.
 * @param {object} save the current save
 * @param {string} id cosmetic catalog id
 * @returns {object|null} the new save, or null (unknown/owned/unaffordable)
 */
export function buyCosmetic(save, id) {
  const cosmetic = cosmeticById(id);
  if (!cosmetic) return null;
  if (save.ownedCosmetics.includes(id)) return null;
  const spent = trySpend(save.shards, cosmetic.price);
  if (spent === null) return null;
  return {
    ...save,
    shards: spent,
    ownedCosmetics: [...save.ownedCosmetics, id],
    equippedCosmetics: {
      ...save.equippedCosmetics,
      [cosmetic.category]: id,
    },
  };
}

/**
 * Equip an OWNED cosmetic in its category (looks only; no purchase).
 * @param {object} save the current save
 * @param {string} category 'color' | 'trail' | 'boom'
 * @param {string} id cosmetic catalog id
 * @returns {object|null} the new save, or null (unknown/wrong category/
 *          not owned)
 */
export function equipCosmetic(save, category, id) {
  const cosmetic = cosmeticById(id);
  if (!cosmetic || cosmetic.category !== category) return null;
  if (!save.ownedCosmetics.includes(id)) return null;
  return {
    ...save,
    equippedCosmetics: { ...save.equippedCosmetics, [category]: id },
  };
}
