// v4-M12 pure music-flow rules: the section shape (A → B → A′), phrase-end
// fill bars, the A′ hook octave shift, the pending-track flip decision the
// engine runs on (bar-line crossfade, never stacked) and the hook onset
// map. Everything under test lives in src/logic/musicflow.js (no Web Audio).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  sectionAt, isFillBar, hookDegreeShift, requestDecision,
  stepsToNextBar, hookOnsets,
} from '../src/logic/musicflow.js';
import {
  TRACKS, SECTIONS, STEPS_PER_BAR, SECTIONS_TOTAL_BARS, allNotesInScale,
} from '../src/logic/soundtrack.js';

test('sectionAt: bars map to A (0-7), B (8-15) and A′ (16-23), wrapping', () => {
  assert.equal(sectionAt(0).id, 'A');
  assert.equal(sectionAt(7).id, 'A');
  assert.equal(sectionAt(8).id, 'B');
  assert.equal(sectionAt(15).id, 'B');
  assert.equal(sectionAt(16).id, "A'");
  assert.equal(sectionAt(23).id, "A'");
  // The cycle wraps: bar 24 is bar 0 again, and only A′ carries the variant.
  assert.equal(sectionAt(24).id, 'A');
  assert.equal(sectionAt(SECTIONS_TOTAL_BARS).id, 'A');
  assert.equal(sectionAt(SECTIONS_TOTAL_BARS + 16).id, "A'");
  assert.ok(sectionAt(16).variant, "A′ has the hook variant");
  assert.equal(sectionAt(0).variant, undefined);
  assert.equal(sectionAt(8).variant, undefined);
  // Hostile bars wrap safely into range.
  assert.equal(sectionAt(-8).id, "A'"); // bar -8 === bar 16
  assert.equal(sectionAt(NaN).id, 'A');
});

test('isFillBar: the LAST bar of every 8-bar phrase (7, 15, 23, ...)', () => {
  assert.equal(isFillBar(7), true);
  assert.equal(isFillBar(15), true);
  assert.equal(isFillBar(23), true);
  assert.equal(isFillBar(31), true);
  assert.equal(isFillBar(0), false);
  assert.equal(isFillBar(6), false);
  assert.equal(isFillBar(8), false);
  // Negative and hostile bars wrap safely.
  assert.equal(isFillBar(-1), true); // bar -1 === bar 7 mod 8
  assert.equal(isFillBar(NaN), false); // hostile = bar 0
});

test('hookDegreeShift: A and B play the hook as written, A′ rides +7 degrees', () => {
  assert.equal(hookDegreeShift(sectionAt(0)), 0); // A
  assert.equal(hookDegreeShift(sectionAt(8)), 0); // B
  assert.equal(hookDegreeShift(sectionAt(16)), 7); // A′ (hookOctave 1)
  // An unknown/missing section degrades to no shift.
  assert.equal(hookDegreeShift(null), 0);
  assert.equal(hookDegreeShift({}), 0);
  assert.equal(hookDegreeShift({ variant: {} }), 0);
  assert.equal(hookDegreeShift({ variant: { hookOctave: NaN } }), 0);
});

test('requestDecision: same → same, none → start, silence → stop, else pending', () => {
  // The one-track invariant's decision table (the engine's flip logic).
  assert.equal(requestDecision(null, null), 'same');
  assert.equal(requestDecision('azure', 'azure'), 'same');
  assert.equal(requestDecision(undefined, 'azure'), 'start');
  assert.equal(requestDecision(null, 'azure'), 'start');
  assert.equal(requestDecision('azure', null), 'stop');
  assert.equal(requestDecision('azure', 'gate'), 'pending');
  assert.equal(requestDecision('gate', 'azure'), 'pending');
  assert.equal(requestDecision('menu', 'azure'), 'pending');
  assert.equal(requestDecision('azure', undefined), 'stop');
});

test('stepsToNextBar: 0 AT a bar line, else steps until the boundary', () => {
  assert.equal(stepsToNextBar(0), 0);
  assert.equal(stepsToNextBar(STEPS_PER_BAR), 0);
  assert.equal(stepsToNextBar(16 * 3 + 5), 0 + (STEPS_PER_BAR - 5));
  assert.equal(stepsToNextBar(1), STEPS_PER_BAR - 1);
  assert.equal(stepsToNextBar(STEPS_PER_BAR - 1), 1);
  // Hostile steps behave like bar line 0.
  assert.equal(stepsToNextBar(NaN), 0);
});

test('hookOnsets: every hook event lands on its start step, once', () => {
  for (const id of Object.keys(TRACKS)) {
    const map = hookOnsets(TRACKS[id]);
    // The map covers exactly the hook's start steps and round-trips the data.
    const steps = TRACKS[id].hook.map((e) => e[0]);
    assert.deepEqual([...map.keys()].sort((a, b) => a - b),
      [...new Set(steps)].sort((a, b) => a - b), id);
    let total = 0;
    for (const [, evs] of map) {
      total += evs.length;
      for (const e of evs) assert.ok(map.get(e[0]).includes(e));
    }
    assert.equal(total, TRACKS[id].hook.length, id);
    // Every onset is inside the 8-bar hook (the engine indexes it mod 128).
    for (const s of map.keys()) {
      assert.ok(s >= 0 && s < 128, `${id}: onset ${s} out of range`);
    }
  }
  // Hostile tracks → an empty map.
  assert.equal(hookOnsets(null).size, 0);
  assert.equal(hookOnsets({}).size, 0);
  assert.equal(hookOnsets({ hook: [[0], 'x', null, [4, 2, 2]] }).size, 2);
});

test('the flow rules agree with the soundtrack data contract', () => {
  // Every theme is a full 24-bar section cycle with fills in range (the
  // engine's sectionAt/isFillBar math only ever sees these bars).
  assert.equal(SECTIONS_TOTAL_BARS, 24);
  assert.equal(STEPS_PER_BAR, 16);
  for (const id of Object.keys(TRACKS)) {
    assert.ok(allNotesInScale(id), `${id}: data contract broken`);
    for (let bar = 0; bar < SECTIONS_TOTAL_BARS; bar++) {
      const section = sectionAt(bar);
      assert.ok(['A', 'B', "A'"].includes(section.id));
      assert.equal(isFillBar(bar), bar % 8 === 7);
      assert.ok([0, 7].includes(hookDegreeShift(section)));
    }
  }
});