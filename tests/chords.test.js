// v5-M6 Task 2: the pure half of the richer music engine — chord
// progressions (src/logic/chords.js + the soundtrack validator's new
// chords/swing fields), swing timing, deterministic humanization and the
// generated reverb IR fill. No Web Audio, no DOM.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  chordForBar, chordStartStepInBar, chordLengthSteps,
  swingDelayS, humanJitter, TIMING_SPAN_S, VELOCITY_SPAN,
} from '../src/logic/chords.js';
import { TRACKS, allNotesInScale, STEPS_PER_BAR }
  from '../src/logic/soundtrack.js';
import { fillImpulseChannel } from '../src/audio/musicBuses.js';

// --- chordForBar ---------------------------------------------------------------

const PROG = { barsPerChord: 1, prog: [[0, 2, 4], [5, 3, 0], [4, 1, 5], [3, 1, 4]] };

test('chordForBar: one chord per bar, cycling the progression', () => {
  assert.deepEqual(chordForBar(PROG, 0), [0, 2, 4]);
  assert.deepEqual(chordForBar(PROG, 1), [5, 3, 0]);
  assert.deepEqual(chordForBar(PROG, 3), [3, 1, 4]);
  assert.deepEqual(chordForBar(PROG, 4), [0, 2, 4], 'wraps the progression');
  assert.deepEqual(chordForBar(PROG, 100), chordForBar(PROG, 0), 'and stays in phase');
});

test('chordForBar: barsPerChord holds a chord across bars', () => {
  const two = { barsPerChord: 2, prog: [[0, 2, 4], [5, 0, 2]] };
  assert.deepEqual(chordForBar(two, 0), [0, 2, 4]);
  assert.deepEqual(chordForBar(two, 1), [0, 2, 4]);
  assert.deepEqual(chordForBar(two, 2), [5, 0, 2]);
});

test('chordForBar: hostile data yields null (the v4 pad/bass lines stand)', () => {
  assert.equal(chordForBar(null, 0), null);
  assert.equal(chordForBar(undefined, 3), null);
  assert.equal(chordForBar({ barsPerChord: 1, prog: [] }, 0), null);
  assert.equal(chordForBar({ barsPerChord: 0, prog: [[0]] }, 0).length, 1,
    'barsPerChord 0 clamps to 1, the chord still resolves');
  assert.equal(chordForBar({ prog: [[0, 1]] }, 2).length, 2,
    'missing barsPerChord defaults to 1');
});

test('chordStartStepInBar: 0 when a NEW chord starts, else -1', () => {
  assert.equal(chordStartStepInBar(PROG, 0), 0);
  assert.equal(chordStartStepInBar(PROG, 5), 0);
  const two = { barsPerChord: 2, prog: [[0], [4]] };
  assert.equal(chordStartStepInBar(two, 0), 0);
  assert.equal(chordStartStepInBar(two, 1), -1, 'bar 2 of a 2-bar chord');
  assert.equal(chordStartStepInBar(two, 2), 0);
  assert.equal(chordStartStepInBar(null, 0), -1);
});

test('chordLengthSteps: the chord lasts its bars in sixteenths', () => {
  assert.equal(chordLengthSteps(PROG), STEPS_PER_BAR);
  assert.equal(chordLengthSteps({ barsPerChord: 2, prog: [[0]] }), 2 * STEPS_PER_BAR);
  assert.equal(chordLengthSteps(null), STEPS_PER_BAR, 'hostile → one bar');
});

// --- swing ------------------------------------------------------------------------

test('swingDelayS: straight (missing or 0.5) never moves anything', () => {
  for (let s = 0; s < STEPS_PER_BAR; s++) {
    assert.equal(swingDelayS(s, 0.1, undefined), 0);
    assert.equal(swingDelayS(s, 0.1, 0.5), 0);
    assert.equal(swingDelayS(s, 0.1, null), 0);
  }
});

test('swingDelayS: odd 16ths land late, even steps never move', () => {
  const d3 = swingDelayS(3, 0.1, 0.58); // (0.58-0.5)*2 = 0.16 of a step
  assert.ok(Math.abs(d3 - 0.016) < 1e-9, `got ${d3}`);
  assert.equal(swingDelayS(2, 0.1, 0.58), 0);
  assert.equal(swingDelayS(4, 0.1, 0.66), 0);
  const d15 = swingDelayS(15, 0.2, 2 / 3);
  assert.ok(Math.abs(d15 - 0.2 * (1 / 3)) < 1e-9, 'triplet feel = 1/3 of a step');
});

test('swingDelayS: hostile input is clamped sane', () => {
  assert.equal(swingDelayS(1, 0.1, 5), 0.1, 'a huge ratio caps at one full step');
  assert.equal(swingDelayS(1, -1, 0.6), 0, 'hostile stepDur → no shift');
  assert.equal(swingDelayS(1.7, 0.1, 0.6), swingDelayS(1, 0.1, 0.6),
    'fractional steps floor');
});

// --- deterministic humanization -------------------------------------------------------

test('humanJitter: pure function of (track, wave, step, salt) — same in, same out', () => {
  const a = humanJitter('azure', 2, 37);
  const b = humanJitter('azure', 2, 37);
  assert.deepEqual(a, b, 'deterministic: no playback history, no wall time');
  // It must not depend on having been called before (no shared stream).
  humanJitter('azure', 2, 1);
  assert.deepEqual(humanJitter('azure', 2, 37), a);
});

test('humanJitter: both values stay in [-1, 1] (the spans bound the feel)', () => {
  for (const id of Object.keys(TRACKS).concat(['menu'])) {
    for (let s = 0; s < 40; s++) {
      const j = humanJitter(id, (s % 4) + 1, s, s % 3);
      assert.ok(j.t >= -1 && j.t <= 1 && j.v >= -1 && j.v <= 1,
        `${id} step ${s}: ${JSON.stringify(j)}`);
      // The engine scales these by the spans — sanity-check the spans.
      assert.ok(TIMING_SPAN_S <= 0.02 && TIMING_SPAN_S >= 0.002);
      assert.ok(VELOCITY_SPAN <= 0.25 && VELOCITY_SPAN >= 0.02);
    }
  }
});

test('humanJitter: different tracks/waves/steps/salts get DIFFERENT grooves', () => {
  const base = humanJitter('azure', 1, 0);
  assert.notDeepEqual(humanJitter('rose', 1, 0), base, 'track matters');
  assert.notDeepEqual(humanJitter('azure', 2, 0), base, 'wave matters');
  assert.notDeepEqual(humanJitter('azure', 1, 1), base, 'step matters');
  assert.notDeepEqual(humanJitter('azure', 1, 0, 1), base, 'salt matters');
});

// --- the generated reverb IR (pure fill) ------------------------------------------------

test('fillImpulseChannel: decaying noise, bounded, tail quieter than head', () => {
  const rand = () => Math.random();
  const data = new Float32Array(4096);
  fillImpulseChannel(data, rand, 3.2);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < data.length; i++) {
    assert.ok(Math.abs(data[i]) <= 1, 'samples never exceed ±1');
    if (i < 64) head = Math.max(head, Math.abs(data[i]));
    if (i > data.length - 64) tail = Math.max(tail, Math.abs(data[i]));
  }
  assert.ok(head > 0.5, 'the IR starts bright');
  assert.ok(tail < head / 4, 'and decays away (no infinite tail)');
  fillImpulseChannel(new Float32Array(1), rand, 3.2); // empty-safe
});

// --- the validator's new fields ----------------------------------------------------------

test('every shipped track passes the validator (rose carries the swing)', () => {
  for (const id of Object.keys(TRACKS)) {
    assert.ok(allNotesInScale(id), `${id} must validate`);
  }
  assert.equal(TRACKS.azure.swing, undefined, 'v4 tracks keep their timing');
  assert.ok(TRACKS.rose.swing > 0.5 && TRACKS.rose.swing <= 2 / 3,
    'rose: the swung hats it was designed with');
});

test('allNotesInScale accepts well-formed chords + swing, rejects the rest', () => {
  // Reuse a shipped track's shape with the new fields bolted on.
  const base = { ...TRACKS.azure, id: 'probe',
    chords: { barsPerChord: 2, prog: [[0, 2, 4], [5, 0, 2]] }, swing: 0.58 };
  // The validator is per-TRACKS-id, so probe through the live lookup.
  TRACKS.probe = base;
  try {
    assert.ok(allNotesInScale('probe'), 'chords + swing validate');
    TRACKS.bad1 = { ...base, chords: { barsPerChord: 0, prog: [[0]] } };
    assert.ok(!allNotesInScale('bad1'), 'barsPerChord must be a positive int');
    TRACKS.bad2 = { ...base, chords: { barsPerChord: 1, prog: [[0, 'x']] } };
    assert.ok(!allNotesInScale('bad2'), 'chord tones must be integers');
    TRACKS.bad3 = { ...base, chords: { barsPerChord: 1, prog: [] } };
    assert.ok(!allNotesInScale('bad3'), 'an empty progression is not a progression');
    TRACKS.bad4 = { ...base, swing: 0.5 };
    assert.ok(!allNotesInScale('bad4'), 'swing must be > 0.5 (0.5 = straight)');
    TRACKS.bad5 = { ...base, swing: 0.9 };
    assert.ok(!allNotesInScale('bad5'), 'swing caps at a triplet 2/3');
  } finally {
    delete TRACKS.probe; delete TRACKS.bad1; delete TRACKS.bad2;
    delete TRACKS.bad3; delete TRACKS.bad4; delete TRACKS.bad5;
  }
});