// Missions (v3-M10): the pool contract, the two progress modes, the
// once-only reward + seeded replacement and the sanitisation rules. Pure
// module — everything here is pinned exactly (deterministic draws included,
// because the e2e specs assert the replacement ids).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MISSIONS, MISSION_IDS, ACTIVE_COUNT, missionById, drawMissions,
  freshMissions, sanitizeMissions, advanceMissions, progressOf,
} from '../src/logic/missions.js';

/** A run stats object that completes every mission at once. */
function perfectRun() {
  return {
    shipId: 'whisper',
    bestWave: 99, bestSector: 99, bestChain: 99,
    shardsEarned: 999, shotsFired: 999, abilityUses: 99,
    cleanWaves: 99, bossesClean: 99,
    killsByType: { tank: 99 },
    picksByRarity: { rare: 99 },
    bossesKilled: {},
    runs: 99,
  };
}

// --- the pool ------------------------------------------------------------------

test('the pool is exactly 12 well-formed missions with 15-40 shard rewards', () => {
  assert.equal(MISSIONS.length, 12);
  const ids = new Set();
  for (const m of MISSIONS) {
    assert.match(m.id, /^[a-zA-Z0-9]+$/, m.id);
    assert.equal(ids.has(m.id), false, `duplicate id ${m.id}`);
    ids.add(m.id);
    assert.ok(m.text.length > 0 && m.text.length <= 34, m.text);
    assert.ok(m.reward >= 15 && m.reward <= 40, `${m.id} reward ${m.reward}`);
    assert.ok(['accumulate', 'best'].includes(m.mode), m.id);
    assert.equal(typeof m.check, 'function', m.id);
  }
  assert.equal(MISSION_IDS.length, 12);
  assert.equal(missionById('tanks10')?.text, 'DESTROY 10 TANKS');
  assert.equal(missionById('nope'), null);
});

test('checks are pure 0..1 functions that tolerate hostile run stats', () => {
  for (const m of MISSIONS) {
    for (const rs of [undefined, null, {}, { bestWave: NaN, runs: -5 },
      { killsByType: null, picksByRarity: 'x' }]) {
      const v = m.check(rs);
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 1,
        `${m.id} check(${JSON.stringify(rs)}) = ${v}`);
    }
  }
  // A few exact values pin the arithmetic the e2e specs assert.
  assert.equal(missionById('runs3').check({ runs: 1 }), 1 / 3);
  assert.equal(missionById('wave5').check({ bestWave: 5 }), 1);
  assert.equal(missionById('tanks10').check({ killsByType: { tank: 4 } }), 0.4);
  assert.equal(missionById('wave8whisper').check(
    { shipId: 'wasp', bestWave: 99 }), 0);
});

// --- draws ----------------------------------------------------------------------

test('drawMissions is deterministic and never draws an excluded id', () => {
  const a = drawMissions([], ACTIVE_COUNT);
  const b = drawMissions([], ACTIVE_COUNT);
  assert.deepEqual(a, b);
  assert.equal(a.length, ACTIVE_COUNT);
  assert.equal(new Set(a).size, ACTIVE_COUNT);
  const c = drawMissions(['wave5', 'chain10', 'runs3'], ACTIVE_COUNT);
  assert.deepEqual(c, drawMissions(['wave5', 'chain10', 'runs3'], ACTIVE_COUNT));
  for (const id of c) {
    assert.equal(['wave5', 'chain10', 'runs3'].includes(id), false);
  }
});

test('freshMissions: 3 active, zero progress, nothing completed', () => {
  const fresh = freshMissions();
  assert.equal(fresh.active.length, ACTIVE_COUNT);
  assert.deepEqual(fresh.completed, []);
  for (const id of fresh.active) assert.equal(fresh.progress[id], 0);
  assert.deepEqual(fresh, freshMissions()); // same draw every time
});

// --- sanitisation -----------------------------------------------------------------

test('sanitizeMissions filters hostile ids, dedupes, un-overlaps and tops up', () => {
  const s = sanitizeMissions({
    active: ['wave5', 'wave5', 'nope', 42, 'chain10'],
    progress: { wave5: 0.5, chain10: 9, nope: 1, wave5x: 1 },
    completed: ['runs3', 'runs3', 'ghost', null],
  });
  assert.deepEqual(s.active.slice(0, 2), ['wave5', 'chain10']);
  assert.equal(s.active.length, ACTIVE_COUNT); // topped up by the draw
  assert.equal(s.completed.join(','), 'runs3');
  assert.equal(s.progress.wave5, 0.5);
  assert.equal(s.progress.chain10, 1); // clamped
  assert.equal(s.active.includes('runs3'), false); // completed stays out
  // Garbage in → the fresh default out.
  assert.deepEqual(sanitizeMissions(undefined), freshMissions());
  assert.deepEqual(sanitizeMissions([1, 2]), freshMissions());
  assert.deepEqual(sanitizeMissions({ active: 'x', progress: 5 }),
    freshMissions());
});

test('sanitizeMissions trims a hostile 5-active save to 3 (most progress, ties by pool order)', () => {
  // A hand-edited save with FIVE valid active ids: keep the 3 highest
  // progress; the two weakest drop even though they were valid.
  const s = sanitizeMissions({
    active: ['runs3', 'tanks10', 'wave5', 'chain10', 'shards25'],
    progress: {
      runs3: 0.9, tanks10: 0.1, wave5: 0.5, chain10: 0.8, shards25: 0.2,
    },
    completed: [],
  });
  assert.equal(s.active.length, ACTIVE_COUNT);
  // Top three by progress: runs3 (.9), chain10 (.8), wave5 (.5).
  assert.deepEqual(s.active, ['runs3', 'chain10', 'wave5']);
  assert.equal(s.progress.tanks10, undefined);
  assert.equal(s.progress.shards25, undefined);
  // Ties break by POOL order (MISSION_IDS), deterministically: wave5 (.5)
  // and runs3 (.5) tie at the cut boundary; wave5 is earlier in the pool and
  // wins the last slot, tanks10/shards25 (.2) drop.
  const t = sanitizeMissions({
    active: ['chain10', 'tanks10', 'shards25', 'wave5', 'runs3'],
    progress: {
      chain10: 0.9, wave5: 0.5, runs3: 0.5, tanks10: 0.2, shards25: 0.2,
    },
    completed: [],
  });
  assert.deepEqual(t.active, ['chain10', 'wave5', 'runs3']);
  // Exactly 3 valid ids is untouched (no trim, no re-draw).
  assert.deepEqual(
    sanitizeMissions({
      active: ['shards25', 'wave5', 'runs3'],
      progress: { shards25: 0.2, wave5: 0.3, runs3: 0.1 },
      completed: [],
    }).active,
    ['shards25', 'wave5', 'runs3']);
  // "Always 3 active" now holds for ANY valid active list length (1..12):
  // fewer gets topped up, more gets trimmed.
  for (let n = 1; n <= 12; n++) {
    const s2 = sanitizeMissions({
      active: MISSION_IDS.slice(0, n),
      progress: {},
      completed: [],
    });
    assert.equal(s2.active.length, ACTIVE_COUNT, `n=${n}`);
    assert.equal(new Set(s2.active).size, ACTIVE_COUNT, `n=${n}`);
  }
});

// --- the fold ------------------------------------------------------------------------

test('accumulate missions add up across runs; best missions keep the max', () => {
  const start = {
    active: ['tanks10', 'wave5'],
    progress: { tanks10: 0.3, wave5: 0.6 },
    completed: [],
  };
  const r1 = advanceMissions(start, {
    killsByType: { tank: 4 }, bestWave: 3,
  });
  assert.equal(r1.missions.progress.tanks10.toFixed(4), '0.7000'); // 0.3+0.4
  assert.equal(r1.missions.progress.wave5, 0.6); // best: 3/5 < 0.6 stays
  assert.deepEqual(r1.completed, []);
  const r2 = advanceMissions(r1.missions, {
    killsByType: { tank: 6 }, bestWave: 3,
  });
  // tanks crossed 1: paid once, replaced by a seeded draw of an unowned one.
  assert.deepEqual(r2.completed.map((c) => c.id), ['tanks10']);
  assert.equal(r2.bonusShards, 20);
  assert.equal(r2.missions.progress.tanks10, undefined);
  assert.equal(r2.missions.completed.join(','), 'tanks10');
  assert.equal(r2.missions.active.length, ACTIVE_COUNT);
  assert.equal(r2.missions.progress.wave5, 0.6); // best: 3/5 < 0.6 stays
  const r3 = advanceMissions(r2.missions, { bestWave: 9 });
  // wave5 crossed too (9/5 caps at 1): paid in the same rules, once.
  assert.deepEqual(r3.completed.map((c) => c.id), ['wave5']);
  assert.equal(r3.bonusShards, 15);
  assert.equal(r3.missions.completed.join(','), 'tanks10,wave5');
});

test('a completed mission never pays twice, even if stats stay maxed', () => {
  const start = {
    active: ['runs3'], progress: { runs3: 1 / 3 }, completed: [],
  };
  const done = advanceMissions(start, { runs: 3 });
  assert.deepEqual(done.completed.map((c) => c.id), ['runs3']);
  assert.equal(done.bonusShards, 20);
  const again = advanceMissions(done.missions, { runs: 9 });
  assert.deepEqual(again.completed, []);
  assert.equal(again.bonusShards, 0);
  assert.equal(again.missions.active.includes('runs3'), false);
});

test('runs3 completes at exactly the third run with exact fractions', () => {
  let st = sanitizeMissions({
    active: ['runs3'], progress: { runs3: 0 }, completed: [],
  });
  const r1 = advanceMissions(st, { runs: 1 });
  st = r1.missions;
  assert.ok(Math.abs(st.progress.runs3 - 1 / 3) < 1e-12);
  assert.deepEqual(r1.completed, []);
  const r2 = advanceMissions(st, { runs: 2 });
  st = r2.missions;
  assert.ok(Math.abs(st.progress.runs3 - 2 / 3) < 1e-12);
  assert.deepEqual(r2.completed, []);
  const r3 = advanceMissions(st, { runs: 3 });
  assert.deepEqual(r3.completed.map((c) => [c.id, c.reward]),
    [['runs3', 20]]);
  assert.equal(r3.bonusShards, 20);
});

test('replacements never repeat an owned or active mission', () => {
  let st = freshMissions();
  let owned = new Set();
  for (let round = 0; round < 12 && st.active.length > 0; round++) {
    const out = advanceMissions(st, perfectRun());
    for (const id of out.missions.active) {
      assert.equal(owned.has(id), false,
        `${id} was re-offered after completion`);
      owned.add(id);
    }
    for (const c of out.completed) owned.add(c.id);
    st = out.missions;
  }
  // The perfect run completes ALL THREE each fold, so every offered mission
  // is unique; after enough folds the pool runs dry and slots stay empty.
  assert.ok(st.completed.length + st.active.length >= 12
    || st.active.length > 0);
});

test('the pool exhausting leaves the slots empty (no repeats)', () => {
  let st = freshMissions();
  for (let i = 0; i < 12; i++) {
    st = advanceMissions(st, perfectRun()).missions;
  }
  // 12 perfect runs complete 3 missions each fold: pool of 12 exhausted.
  assert.equal(st.completed.length, 12);
  assert.deepEqual(st.active, []);
  const dry = advanceMissions(st, perfectRun());
  assert.deepEqual(dry.completed, []);
  assert.deepEqual(dry.missions.active, []);
  assert.equal(dry.bonusShards, 0);
});

test('hostile fold inputs never crash and never invent progress', () => {
  const st = freshMissions();
  for (const rs of [undefined, null, 'x', 42, { runs: 'lots' }]) {
    const out = advanceMissions(st, rs);
    assert.deepEqual(out.completed, []);
    assert.equal(out.bonusShards, 0);
    for (const id of out.missions.active) {
      assert.equal(out.missions.progress[id], 0);
    }
  }
  // Hostile missions input sanitises first.
  const out = advanceMissions('garbage', perfectRun());
  assert.equal(out.missions.active.length, ACTIVE_COUNT);
});

test('progressOf reads the stored fraction defensively', () => {
  assert.equal(progressOf({ progress: { a: 0.25 } }, 'a'), 0.25);
  assert.equal(progressOf({ progress: { a: 9 } }, 'a'), 1);
  assert.equal(progressOf(undefined, 'a'), 0);
  assert.equal(progressOf({ progress: {} }, 'a'), 0);
});