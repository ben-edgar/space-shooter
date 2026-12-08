// v3-M8 sectors: sector = ceil(wave / 5), four palettes cycling forever,
// boundaries announced on the WAVE card. Pure data — no Phaser.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SECTOR_WAVES, SECTOR_PALETTE_CYCLE, SECTOR_PALETTE,
  sectorFor, paletteForSector, isSectorBoundary,
} from '../src/logic/sectors.js';

test('sectorFor: ceil(wave / 5), never below 1', () => {
  assert.equal(sectorFor(1), 1);
  assert.equal(sectorFor(5), 1);
  assert.equal(sectorFor(6), 2);
  assert.equal(sectorFor(10), 2);
  assert.equal(sectorFor(11), 3);
  assert.equal(sectorFor(15), 3);
  assert.equal(sectorFor(16), 4);
  assert.equal(sectorFor(21), 5); // cycles palettes, keeps counting
  assert.equal(sectorFor(999), 200);
  assert.equal(sectorFor(0), 1); // defensive clamp
  assert.equal(sectorFor(-3), 1);
  assert.equal(SECTOR_WAVES, 5);
});

test('paletteForSector: the four palettes cycle forever', () => {
  assert.equal(SECTOR_PALETTE.length, SECTOR_PALETTE_CYCLE);
  assert.equal(SECTOR_PALETTE_CYCLE, 4);
  assert.equal(paletteForSector(1), SECTOR_PALETTE[0]);
  assert.equal(paletteForSector(2), SECTOR_PALETTE[1]);
  assert.equal(paletteForSector(3), SECTOR_PALETTE[2]);
  assert.equal(paletteForSector(4), SECTOR_PALETTE[3]);
  assert.equal(paletteForSector(5), SECTOR_PALETTE[0]); // wraps
  assert.equal(paletteForSector(9), SECTOR_PALETTE[0]); // ...and again at 9
  assert.equal(paletteForSector(0), SECTOR_PALETTE[0]); // defensive clamp
});

test('every palette entry is well-formed (card + camera + tints can read it)', () => {
  for (const p of SECTOR_PALETTE) {
    assert.match(p.name, /^[A-Z ]+$/);
    assert.match(p.bg, /^#[0-9a-f]{6}$/i); // CSS color for the camera
    for (const key of ['star', 'accent']) {
      assert.ok(Number.isInteger(p[key]) && p[key] >= 0 && p[key] <= 0xffffff,
        `${p.name}.${key} not a hex number`);
    }
  }
  // The palettes are distinct from each other (four real looks, not one).
  const bgs = new Set(SECTOR_PALETTE.map((p) => p.bg));
  assert.equal(bgs.size, SECTOR_PALETTE.length);
});

test('isSectorBoundary: true exactly when a wave opens a new sector', () => {
  assert.equal(isSectorBoundary(1), true); // wave 1 opens sector 1
  assert.equal(isSectorBoundary(2), false);
  assert.equal(isSectorBoundary(5), false); // still sector 1
  assert.equal(isSectorBoundary(6), true); // sector 2 opens
  assert.equal(isSectorBoundary(10), false);
  assert.equal(isSectorBoundary(11), true); // sector 3 opens
  assert.equal(isSectorBoundary(16), true);
  assert.equal(isSectorBoundary(21), true); // sector 5 (palette wraps)
  // Boundaries are exactly the waves 1, 6, 11, 16, ... (every 5th from 1).
  for (let w = 1; w <= 60; w++) {
    assert.equal(isSectorBoundary(w), (w - 1) % 5 === 0, `wave ${w}`);
  }
});