// Sector backdrop motifs (v4-M12, DESIGN: "The place, too"): each sector
// gets ONE light background motif drawn in code BEHIND the gameplay, so the
// four palettes feel like four places and not just four tints:
// - AZURE DRIFT   (sector 1): slow drifting nebula wisps,
// - ROSE NEBULA   (sector 2): drifting petal dots,
// - EMERALD DEPTHS(sector 3): faint grid + slow rising bubbles,
// - AMBER WASTES  (sector 4): heat-shimmer bands + slow asteroid silhouettes.
//
// Pure data + math, no Phaser (Node-testable, mirrors src/logic/sectors.js).
// The scene wires this into real objects in src/scenes/game/backdropMotif.js.
//
// Budget: every motif is at most MOTIF_BUDGET live objects, and — because the
// boundary crossfade briefly keeps the OUTGOING motif on screen while the
// incoming one fades in — any two ADJACENT motifs together also stay within
// MOTIF_BUDGET (max pair: rose 12 + emerald 8 / rose 12 + amber 8 = 20).
// Motion is steady and slow everywhere: no strobe, safe under Reduced
// Flashing (there is nothing to flash).

import { SECTOR_PALETTE_CYCLE } from './sectors.js';

/** Hard ceiling on live motif objects (per motif AND across a crossfade). */
export const MOTIF_BUDGET = 20;

/**
 * The motif ids in palette order (index 0 = sector 1 AZURE DRIFT, ...),
 * cycling with the sector palettes: sector 5 gets the sector-1 motif again.
 */
export const MOTIF_IDS = [
  'azure-wisps',
  'rose-petals',
  'emerald-depths',
  'amber-shimmer',
];

/**
 * Live object count per motif id — the per-sector budget the scene module
 * must honor (see src/scenes/game/backdropMotif.js). Each entry is <=
 * MOTIF_BUDGET, and adjacent pairs also sum to <= MOTIF_BUDGET so a 1s
 * crossfade never exceeds the ceiling.
 */
export const MOTIF_COUNTS = {
  'azure-wisps': 6, // 6 nebula wisps
  'rose-petals': 12, // 12 drifting petal dots
  'emerald-depths': 8, // 1 grid tilesprite + 7 rising bubbles
  'amber-shimmer': 8, // 3 shimmer bands + 5 asteroid silhouettes
};

/**
 * The motif id for a sector: the same 4-cycle as the sector palettes, so the
 * motif always matches the palette name (sector 5 -> 'azure-wisps' again).
 * @param {number} sector 1-based sector number
 * @returns {string} one of MOTIF_IDS
 */
export function motifIdForSector(sector) {
  const s = Math.max(1, Math.floor(Number.isFinite(sector) ? sector : 1));
  return MOTIF_IDS[(s - 1) % MOTIF_IDS.length];
}

/**
 * The live object budget for a sector's motif (see MOTIF_COUNTS).
 * @param {number} sector 1-based sector number
 * @returns {number}
 */
export function motifCountForSector(sector) {
  return MOTIF_COUNTS[motifIdForSector(sector)];
}