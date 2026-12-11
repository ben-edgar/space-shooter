// v5-M13: the pure recap math — line building/order, the count-up text
// scaling, time formatting, and the next-Hangar-unlock computation.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatTime, upgradesText, buildRecap, recapTextAt, nextUnlock,
  nextUnlockLine,
} from '../src/logic/recap.js';

test('formatTime: mm:ss, zero-padded, hostile input degrades to 00:00', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(5), '00:05');
  assert.equal(formatTime(65), '01:05');
  assert.equal(formatTime(92), '01:32');
  assert.equal(formatTime(599), '09:59');
  assert.equal(formatTime(600), '10:00');
  assert.equal(formatTime(3725), '62:05'); // over an hour keeps counting
  assert.equal(formatTime(12.9), '00:12'); // floors, never rounds up
  assert.equal(formatTime(-4), '00:00');
  assert.equal(formatTime(NaN), '00:00');
  assert.equal(formatTime(Infinity), '00:00');
  assert.equal(formatTime('92'), '00:00');
  assert.equal(formatTime(undefined), '00:00');
});

test('upgradesText: one glyph per pick, repeats, unknown ids, cap overflow', () => {
  const glyphs = { speed: '\u00BB', thorn: '\u2733' };
  const iconFor = (id) => glyphs[id] ?? null;
  assert.equal(upgradesText({}, iconFor), 'UPGRADES  NONE');
  assert.equal(upgradesText(null, iconFor), 'UPGRADES  NONE');
  assert.equal(upgradesText(undefined, iconFor), 'UPGRADES  NONE');
  assert.equal(
    upgradesText({ speed: 2, thorn: 1 }, iconFor),
    'UPGRADES  \u00BB \u00BB \u2733',
  );
  // unknown card id -> bullet, and no iconFor at all never throws
  assert.equal(
    upgradesText({ mystery: 1 }, iconFor),
    'UPGRADES  \u2022',
  );
  assert.equal(upgradesText({ speed: 1 }, null), 'UPGRADES  \u2022');
  // the cap: 14 picks of one card show 12 glyphs + '+2'
  assert.equal(
    upgradesText({ speed: 14 }, iconFor),
    `UPGRADES  ${Array(12).fill('\u00BB').join(' ')} +2`,
  );
  assert.equal(
    upgradesText({ speed: 12 }, iconFor),
    `UPGRADES  ${Array(12).fill('\u00BB').join(' ')}`,
  );
  // hostile counts drop out
  assert.equal(upgradesText({ speed: -3, thorn: 'x' }, iconFor), 'UPGRADES  NONE');
});

test('buildRecap: the contract order, exact texts, and count-up numbers', () => {
  const rows = buildRecap({
    wave: 7,
    bestChain: 9,
    killsByHue: { magenta: 41, cyan: 23 },
    livesLost: 2,
    picks: { speed: 1 },
    shardsEarned: 25,
    totalShards: 130,
    runSeconds: 92,
  }, { iconFor: (id) => (id === 'speed' ? '\u00BB' : null) });
  assert.deepEqual(rows.map((r) => r.key),
    ['wave', 'kills', 'chain', 'damage', 'upgrades', 'shards', 'total', 'time']);
  assert.deepEqual(rows.map((r) => r.text), [
    'WAVE REACHED 7',
    'KILLS  MAGENTA 41 / CYAN 23',
    'RUN BEST CHAIN \u00D79',
    'DAMAGE TAKEN \u00D72',
    'UPGRADES  \u00BB',
    'SHARDS EARNED +25',
    'TOTAL: 130',
    'TIME 01:32',
  ]);
  // the animated rows carry their numbers in text order
  assert.deepEqual(rows[0].numbers, [7]);
  assert.deepEqual(rows[1].numbers, [41, 23]);
  assert.deepEqual(rows[2].numbers, [9]);
  assert.deepEqual(rows[3].numbers, [2]);
  assert.deepEqual(rows[7].numbers, [92]);
  // the shards rows are static: the shards/missions e2e specs read them
  // the instant GameOver appears.
  assert.equal(rows[5].static, true);
  assert.equal(rows[6].static, true);
});

test('buildRecap: a zero run, a flawless run, and hostile input', () => {
  const rows = buildRecap({});
  assert.deepEqual(rows.map((r) => r.text), [
    'WAVE REACHED 0',
    'KILLS  MAGENTA 0 / CYAN 0',
    'RUN BEST CHAIN \u00D70',
    'FLAWLESS \u2014 NO DAMAGE',
    'UPGRADES  NONE',
    'SHARDS EARNED +0',
    'TOTAL: 0',
    'TIME 00:00',
  ]);
  const hostile = buildRecap(null, null);
  assert.equal(hostile.length, 8);
  const junk = buildRecap({
    wave: -5, bestChain: NaN, killsByHue: 'nope', livesLost: 1.9,
    shardsEarned: Infinity, runSeconds: -1,
  });
  assert.deepEqual(junk.map((r) => r.text), [
    'WAVE REACHED 0',
    'KILLS  MAGENTA 0 / CYAN 0',
    'RUN BEST CHAIN \u00D70',
    'DAMAGE TAKEN \u00D71',
    'UPGRADES  NONE',
    'SHARDS EARNED +0',
    'TOTAL: 0',
    'TIME 00:00',
  ]);
});

test('recapTextAt: scales every number, lands exactly on the final text', () => {
  const row = { text: 'KILLS  MAGENTA 41 / CYAN 23', numbers: [41, 23] };
  assert.equal(recapTextAt(row, 0), 'KILLS  MAGENTA 0 / CYAN 0');
  assert.equal(recapTextAt(row, 0.5), 'KILLS  MAGENTA 21 / CYAN 12');
  assert.equal(recapTextAt(row, 1), row.text);
  assert.equal(recapTextAt(row, 4), row.text); // past the end is final
  // the TIME row scales the TOTAL seconds and re-formats mm:ss
  const t = { key: 'time', text: 'TIME 01:32', numbers: [92] };
  assert.equal(recapTextAt(t, 0.5), 'TIME 00:46');
  assert.equal(recapTextAt(t, 1), 'TIME 01:32');
  // static rows are final from frame zero; hostile rows never throw
  assert.equal(recapTextAt({ text: 'SHARDS EARNED +25', static: true }, 0),
    'SHARDS EARNED +25');
  assert.equal(recapTextAt(null, 0.5), '');
  assert.equal(recapTextAt({}, NaN), '');
});

test('nextUnlock: cheapest locked ship or perm tier, tie goes to ships', () => {
  // A fresh save: the starter is unlocked; the cheapest thing overall is
  // Magnetism I at 75 (MAGNETISM) — cheaper than WASP at 100.
  const fresh = nextUnlock({ shards: 0, unlockedShips: ['whisper'], perm: {} });
  assert.equal(fresh.kind, 'perm');
  assert.equal(fresh.id, 'magnetism');
  assert.equal(fresh.name, 'Magnetism');
  assert.equal(fresh.price, 75);
  assert.equal(fresh.remaining, 75);

  // With 40 shards the remainder is exact; with 200 it is affordable.
  assert.equal(nextUnlock({ shards: 40 }).remaining, 35);
  const afford = nextUnlock({ shards: 200 });
  assert.equal(afford.remaining, 0);

  // Once Magnetism is at tier 1 the next cheapest perm is Precision I (100)
  // — tied with WASP (100), and the tie goes to the SHIP.
  const tied = nextUnlock({
    shards: 0,
    unlockedShips: ['whisper'],
    perm: { magnetism: 1 },
  });
  assert.equal(tied.kind, 'ship');
  assert.equal(tied.id, 'wasp');

  // A late save with the cheap ships bought points at the next perm tier.
  const mid = nextUnlock({
    shards: 0,
    unlockedShips: ['whisper', 'wasp', 'bulwark', 'prism'],
    perm: { magnetism: 3, precision: 3, scavenger: 3, coolant: 2 },
  });
  assert.equal(mid.kind, 'perm');
  assert.equal(mid.id, 'hull'); // Hull I at 150 beats Lancet at 600
  assert.equal(mid.price, 150);

  // Everything unlocked -> null.
  const all = nextUnlock({
    shards: 9999,
    unlockedShips: [
      'whisper', 'wasp', 'bulwark', 'prism', 'lancet',
      'moth', 'anvil', 'echo', 'halo',
    ],
    perm: { hull: 2, precision: 3, magnetism: 3, scavenger: 3, coolant: 2 },
  });
  assert.equal(all, null);

  // Hostile saves never throw and behave like a fresh one.
  assert.equal(nextUnlock(null).id, 'magnetism');
  assert.equal(nextUnlock({ shards: 'x', unlockedShips: 'nope' }).id, 'magnetism');
});

test('nextUnlockLine: the exact GameOver strings', () => {
  assert.equal(nextUnlockLine({ shards: 30, perm: {} }), '45 SHARDS TO MAGNETISM');
  assert.equal(nextUnlockLine({ shards: 75, perm: {} }), 'READY TO UNLOCK MAGNETISM');
  assert.equal(nextUnlockLine({ shards: 5000, perm: {} }), 'READY TO UNLOCK MAGNETISM');
  assert.equal(nextUnlockLine({
    shards: 9999,
    unlockedShips: [
      'whisper', 'wasp', 'bulwark', 'prism', 'lancet',
      'moth', 'anvil', 'echo', 'halo',
    ],
    perm: { hull: 2, precision: 3, magnetism: 3, scavenger: 3, coolant: 2 },
  }), 'ALL UNLOCKED');
  assert.equal(nextUnlockLine(null), '75 SHARDS TO MAGNETISM');
});