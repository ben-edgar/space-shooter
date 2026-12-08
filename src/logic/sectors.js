// Sectors (v3-M8 "endless variety"): sector = ceil(wave / 5), cycling four
// palettes so an endless run keeps looking new. Pure data + math, no Phaser,
// Node-testable. The scene wires the palette into the camera background,
// the starfield tint and the formation accent glow (src/scenes/game/wave.js
// applySectorPalette); the WAVE card announces "SECTOR n" at every boundary.
//
// Boss waves keep their own look by design: the red "⚠ WARNING" card and the
// boss entity are untouched, while the sector palette (background + stars)
// keeps applying — a boss fight still happens INSIDE its sector.

/** How many waves a sector spans. */
export const SECTOR_WAVES = 5;

/** How many palettes the cycle has (sector 5 looks like sector 1, and so on). */
export const SECTOR_PALETTE_CYCLE = 4;

/**
 * The four cycling sector palettes. All colors are chosen to stay dim next
 * to the game hues (magenta/cyan are reserved for the hue-match rule, so the
 * accents never sit exactly on either game hue):
 * - `bg`     camera background (CSS string, replaces the base '#05010f'),
 * - `star`   starfield tint (multiplied over the white star dots),
 * - `accent` subtle formation under-glow + the card's sector label color.
 */
export const SECTOR_PALETTE = [
  { name: 'AZURE DRIFT', bg: '#05010f', star: 0x9fb8ff, accent: 0x4a6bff },
  { name: 'ROSE NEBULA', bg: '#12021a', star: 0xffa8d8, accent: 0xb84ae0 },
  { name: 'EMERALD DEPTHS', bg: '#02120d', star: 0x8fffd9, accent: 0x2fd68f },
  { name: 'AMBER WASTES', bg: '#140b02', star: 0xffd9a3, accent: 0xffa63f },
];

/**
 * The sector a wave belongs to: 1-based, `ceil(wave / 5)`. Waves 1–5 are
 * sector 1, 6–10 sector 2, 11–15 sector 3, ...
 * @param {number} wave 1-based wave number
 * @returns {number} sector number (>= 1)
 */
export function sectorFor(wave) {
  const w = Math.max(1, Math.floor(Number.isFinite(wave) ? wave : 1));
  return Math.ceil(w / SECTOR_WAVES);
}

/**
 * The palette for a sector: the four palettes cycle forever, so sector 5
 * returns palette 1 again.
 * @param {number} sector 1-based sector number
 * @returns {{name: string, bg: string, star: number, accent: number}}
 */
export function paletteForSector(sector) {
  const s = Math.max(1, Math.floor(Number.isFinite(sector) ? sector : 1));
  return SECTOR_PALETTE[(s - 1) % SECTOR_PALETTE_CYCLE];
}

/**
 * True when the wave OPENS a new sector (its sector differs from the
 * previous wave's) — the WAVE card announces the sector on these waves.
 * Wave 1 opens sector 1, so it counts as a boundary too.
 * @param {number} wave 1-based wave number
 * @returns {boolean}
 */
export function isSectorBoundary(wave) {
  const w = Math.max(1, Math.floor(Number.isFinite(wave) ? wave : 1));
  // Sector s opens on waves 5s-4: 1, 6, 11, 16, ... (wave 1 included: it
  // opens sector 1; sectorFor(0) would clamp, hence the direct test).
  return (w - 1) % SECTOR_WAVES === 0;
}