// v3-M9 pure music data + rules: timing math, pitch helpers, sector→key
// rotation, track switching rules, chain-layer thresholds and the pattern
// shapes. Everything under test lives in src/logic/music.js (no Web Audio).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  TRACK_TEMPO, STEPS_PER_BAR, STEPS_PER_BEAT, CHAIN_LAYER_A_AT,
  CHAIN_LAYER_B_AT, FIXED_KEY_ROOT, PENTATONIC, SECTOR_ROOTS, TRACKS,
  stepToTime, noteToFreq, scaleSemis, rootForSector, trackForWave,
  trackForScene, layersForChain, TRACK_PATTERNS, LAYER_PATTERNS, patternAt,
} from '../src/logic/music.js';

test('tempos: Menu 92, Game 128, Boss 140 (the DESIGN contract)', () => {
  assert.equal(TRACK_TEMPO.menu, 92);
  assert.equal(TRACK_TEMPO.game, 128);
  assert.equal(TRACK_TEMPO.boss, 140);
  assert.deepEqual(TRACKS, ['menu', 'game', 'boss']);
});

test('stepToTime: a step is a 16th note (60/bpm/4), beats and bars add up', () => {
  // 128 bpm: one beat = 60/128 = 0.46875 s, one step = 0.1171875 s.
  assert.equal(stepToTime(0, 128), 0);
  assert.equal(stepToTime(STEPS_PER_BEAT, 128), 60 / 128);
  assert.equal(stepToTime(STEPS_PER_BAR, 128), 4 * 60 / 128);
  // 92 bpm menu: one bar is 4 * 60/92 s.
  assert.ok(Math.abs(stepToTime(STEPS_PER_BAR, 92) - 240 / 92) < 1e-12);
  // 140 bpm boss: 16 steps = 4 beats = 120/92... = 12/7 s.
  assert.ok(Math.abs(stepToTime(16, 140) - 12 / 7) < 1e-12);
  // Steps past one bar keep counting (the scheduler wraps its own index).
  assert.equal(stepToTime(32, 120), 4);
  // Hostile bpm → 0 (the engine stays silent rather than schedule garbage).
  assert.equal(stepToTime(4, 0), 0);
  assert.equal(stepToTime(4, -10), 0);
  assert.equal(stepToTime(4, NaN), 0);
  assert.equal(stepToTime(4, 'x'), 0);
  // A hostile step counts as 0.
  assert.equal(stepToTime(NaN, 120), 0);
});

test('noteToFreq: A4 = 440, octaves double/halve, MIDI 57 = A3 = 220', () => {
  assert.equal(noteToFreq(69), 440);
  assert.equal(noteToFreq(81), 880);
  assert.equal(noteToFreq(57), 220);
  assert.ok(Math.abs(noteToFreq(60) - 261.6255653005986) < 1e-9);
  // Hostile input degrades to A4, never NaN.
  assert.equal(noteToFreq('x'), 440);
});

test('scaleSemis: minor pentatonic degrees wrap across octaves, negatives too', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(scaleSemis), PENTATONIC);
  assert.equal(scaleSemis(5), 12); // next octave
  assert.equal(scaleSemis(6), 15);
  assert.equal(scaleSemis(9), 22); // degree 9 = 10 semis + one octave
  assert.equal(scaleSemis(10), 24);
  assert.equal(scaleSemis(-1), -2); // wraps down an octave
  assert.equal(scaleSemis(-5), -12);
  assert.equal(scaleSemis(2.7), 5); // fractional degrees floor
  assert.equal(scaleSemis('x'), 0);
});

test('rootForSector: the key rotates A3 → G3 → C4 → D4 with the palette cycle', () => {
  assert.deepEqual(SECTOR_ROOTS, [57, 55, 60, 62]);
  assert.equal(rootForSector(1), 57);
  assert.equal(rootForSector(2), 55);
  assert.equal(rootForSector(3), 60);
  assert.equal(rootForSector(4), 62);
  assert.equal(rootForSector(5), 57); // the cycle repeats with the palettes
  assert.equal(rootForSector(7), 60);
  // Hostile sectors clamp to sector 1.
  assert.equal(rootForSector(0), 57);
  assert.equal(rootForSector(-4), 57);
  assert.equal(rootForSector(NaN), 57);
  // Every root stays in a playable register.
  for (let s = 1; s <= 12; s++) {
    const root = rootForSector(s);
    assert.ok(root >= 48 && root <= 64, `sector ${s} root ${root}`);
  }
});

test('trackForWave: boss waves drive the boss track, everything else the game track', () => {
  assert.equal(trackForWave(true), 'boss');
  assert.equal(trackForWave(false), 'game');
});

test('trackForScene: every non-Game scene is the menu track; Game decides itself', () => {
  for (const key of ['Title', 'ShipSelect', 'Hangar', 'HowTo', 'Settings',
    'GameOver', 'Stats']) {
    assert.equal(trackForScene(key), 'menu', key);
  }
  // The Game scene owns its track choice (it follows the wave).
  assert.equal(trackForScene('Game'), null);
  // Unknown scenes: no switch.
  assert.equal(trackForScene('Nope'), null);
  assert.equal(trackForScene(undefined), null);
});

test('layersForChain: A joins at 5, B at 10, B never without A, hostility is safe', () => {
  assert.equal(CHAIN_LAYER_A_AT, 5);
  assert.equal(CHAIN_LAYER_B_AT, 10);
  assert.deepEqual(layersForChain(0), { layerA: false, layerB: false });
  assert.deepEqual(layersForChain(4), { layerA: false, layerB: false });
  assert.deepEqual(layersForChain(5), { layerA: true, layerB: false });
  assert.deepEqual(layersForChain(9), { layerA: true, layerB: false });
  assert.deepEqual(layersForChain(10), { layerA: true, layerB: true });
  assert.deepEqual(layersForChain(50), { layerA: true, layerB: true });
  assert.deepEqual(layersForChain(NaN), { layerA: false, layerB: false });
  assert.deepEqual(layersForChain('x'), { layerA: false, layerB: false });
  assert.deepEqual(layersForChain(-3), { layerA: false, layerB: false });
});

test('patterns: every voice is exactly 16 slots of valid entries', () => {
  const validWave = new Set(
    ['sine', 'triangle', 'sawtooth', 'square']);
  const validDrum = new Set(['kick', 'tom', 'hat']);
  const check = (voice, where) => {
    assert.ok(Array.isArray(voice), `${where}: not an array`);
    assert.equal(voice.length, STEPS_PER_BAR, `${where}: not 16 steps`);
    for (const slot of voice) {
      if (slot === null) continue;
      if (slot.drum !== undefined) {
        assert.ok(validDrum.has(slot.drum), `${where}: bad drum ${slot.drum}`);
        continue;
      }
      assert.equal(typeof slot.n, 'number', `${where}: melodic slot needs n`);
      assert.ok(slot.d >= 1 && Number.isFinite(slot.d),
        `${where}: slot duration ${slot.d}`);
      assert.ok(validWave.has(slot.wave), `${where}: bad wave ${slot.wave}`);
    }
  };
  for (const name of TRACKS) {
    const spec = TRACK_PATTERNS[name];
    assert.ok(spec, `${name}: no track spec`);
    check(spec.bass, `${name}.bass`);
    check(spec.arp, `${name}.arp`);
    check(spec.drums, `${name}.drums`);
  }
  check(LAYER_PATTERNS.a, 'layer.a');
  check(LAYER_PATTERNS.b, 'layer.b');
});

test('patterns carry the designed content (nothing is silently empty)', () => {
  const count = (voice) => voice.filter(Boolean).length;
  // Menu: a breathing pad (2 long tones) + sparse bell (2 tones), no drums.
  assert.equal(count(TRACK_PATTERNS.menu.bass), 2);
  assert.equal(count(TRACK_PATTERNS.menu.arp), 2);
  assert.equal(count(TRACK_PATTERNS.menu.drums), 0);
  // Game: bass figure + 8th-note arp + 8th-note hats.
  assert.equal(count(TRACK_PATTERNS.game.bass), 6);
  assert.equal(count(TRACK_PATTERNS.game.arp), 8);
  assert.equal(count(TRACK_PATTERNS.game.drums), 8);
  // Boss: driving 8th-note bass + kick/tom pattern.
  assert.equal(count(TRACK_PATTERNS.boss.bass), 8);
  assert.ok(count(TRACK_PATTERNS.boss.drums) >= 6);
  // Layers join real notes.
  assert.equal(count(LAYER_PATTERNS.a), 8);
  assert.equal(count(LAYER_PATTERNS.b), 2);
  // The game bass sits LOW around the root; the layer-A arp sits an octave
  // above the main arp's register.
  const bassNotes = TRACK_PATTERNS.game.bass.filter(Boolean).map((s) => s.n);
  assert.ok(Math.max(...bassNotes) <= 12);
  const layerANotes = LAYER_PATTERNS.a.filter(Boolean).map((s) => s.n);
  assert.ok(Math.min(...layerANotes) >= 24);
});

test('patternAt: wraps across bars, negative and hostile steps are safe', () => {
  const pattern = [1, null, 3, null];
  assert.equal(patternAt(pattern, 0), 1);
  assert.equal(patternAt(pattern, 2), 3);
  assert.equal(patternAt(pattern, 1), null);
  assert.equal(patternAt(pattern, 4), 1); // wraps
  assert.equal(patternAt(pattern, -1), null); // wraps backwards to slot 3
  assert.equal(patternAt(pattern, -2), 3);
  assert.equal(patternAt(pattern, 6), 3);
  assert.equal(patternAt(null, 0), null);
  assert.equal(patternAt([], 0), null);
  assert.equal(patternAt(pattern, NaN), 1); // hostile step = step 0
  // The real patterns index cleanly for a full bar.
  for (const name of TRACKS) {
    for (const voice of Object.values(TRACK_PATTERNS[name])) {
      for (let s = 0; s < STEPS_PER_BAR; s++) patternAt(voice, s);
    }
  }
});