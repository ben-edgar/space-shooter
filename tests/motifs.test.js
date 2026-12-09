// v4-M12 sector backdrop motifs ("The place, too"): the pure motif-per-sector
// mapping and its budget. Pure data — no Phaser.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MOTIF_IDS, MOTIF_BUDGET, MOTIF_COUNTS,
  motifIdForSector, motifCountForSector,
} from '../src/logic/motifs.js';
import {
  SECTOR_PALETTE, SECTOR_PALETTE_CYCLE, sectorFor,
} from '../src/logic/sectors.js';

test('motifIdForSector: the four motifs follow the palette cycle', () => {
  assert.deepEqual(MOTIF_IDS, [
    'azure-wisps', 'rose-petals', 'emerald-depths', 'amber-shimmer',
  ]);
  assert.equal(MOTIF_IDS.length, SECTOR_PALETTE_CYCLE);
  assert.equal(motifIdForSector(1), 'azure-wisps');
  assert.equal(motifIdForSector(2), 'rose-petals');
  assert.equal(motifIdForSector(3), 'emerald-depths');
  assert.equal(motifIdForSector(4), 'amber-shimmer');
  assert.equal(motifIdForSector(5), 'azure-wisps'); // wraps like the palette
  assert.equal(motifIdForSector(9), 'azure-wisps'); // ...and again at 9
  assert.equal(motifIdForSector(10), 'rose-petals');
  assert.equal(motifIdForSector(200), MOTIF_IDS[(199) % 4]);
  assert.equal(motifIdForSector(0), 'azure-wisps'); // defensive clamp
  assert.equal(motifIdForSector(-3), 'azure-wisps');
});

test('the motif matches the palette NAME it belongs to (same cycle)', () => {
  // Sector s and its palette entry are chosen by the same (s-1) % 4 index,
  // so the motif index must line up with SECTOR_PALETTE — a drift here would
  // put amber shimmer under a rose nebula.
  for (let s = 1; s <= 40; s++) {
    const idx = (s - 1) % SECTOR_PALETTE_CYCLE;
    assert.equal(motifIdForSector(s), MOTIF_IDS[idx], `sector ${s}`);
    assert.equal(motifIdForSector(s), MOTIF_IDS[idx]);
  }
  // And through the sector helper the wave mapping stays consistent:
  // wave 6 opens sector 2 -> rose, wave 16 -> amber, wave 21 -> azure again.
  assert.equal(motifIdForSector(sectorFor(1)), 'azure-wisps');
  assert.equal(motifIdForSector(sectorFor(6)), 'rose-petals');
  assert.equal(motifIdForSector(sectorFor(11)), 'emerald-depths');
  assert.equal(motifIdForSector(sectorFor(16)), 'amber-shimmer');
  assert.equal(motifIdForSector(sectorFor(21)), 'azure-wisps');
  // The palette names are the DESIGN's four places (sanity, spelled out).
  assert.deepEqual(SECTOR_PALETTE.map((p) => p.name), [
    'AZURE DRIFT', 'ROSE NEBULA', 'EMERALD DEPTHS', 'AMBER WASTES',
  ]);
});

test('every motif has a count within the global budget (and across a fade)', () => {
  assert.equal(MOTIF_BUDGET, 20);
  for (const id of MOTIF_IDS) {
    const n = MOTIF_COUNTS[id];
    assert.ok(Number.isInteger(n) && n > 0, `${id} count`);
    assert.ok(n <= MOTIF_BUDGET,
      `${id} exceeds MOTIF_BUDGET (${n} > ${MOTIF_BUDGET})`);
  }
  // The 1s boundary crossfade keeps the OUTGOING motif alive next to the
  // incoming one: any ADJACENT pair (including the wrap 4 -> 1) must also
  // fit the budget, or the ceiling leaks during every sector change.
  for (let i = 0; i < MOTIF_IDS.length; i++) {
    const pair = MOTIF_COUNTS[MOTIF_IDS[i]]
      + MOTIF_COUNTS[MOTIF_IDS[(i + 1) % MOTIF_IDS.length]];
    assert.ok(pair <= MOTIF_BUDGET,
      `crossfade ${MOTIF_IDS[i]} + next exceeds budget (${pair})`);
  }
});

test('motifCountForSector mirrors motifIdForSector', () => {
  for (let s = 1; s <= 12; s++) {
    assert.equal(motifCountForSector(s), MOTIF_COUNTS[motifIdForSector(s)]);
  }
  assert.equal(motifCountForSector(0), MOTIF_COUNTS['azure-wisps']);
});