// v4-M12 pure soundtrack data: the seven themes (4 sector + 3 boss), the
// scale helpers, sections, layer rules, the sector 5+ twist, per-wave track
// selection, stings and the scale-discipline validator. Everything under
// test lives in src/logic/soundtrack.js (no Web Audio, no Phaser).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MODES, scaleSemisFor, degreeToMidi, SECTIONS, SECTIONS_TOTAL_BARS,
  HOOK_STEPS, STEPS_PER_BAR, LAYER_ORDER, layersForWaveInSector,
  twistForSector, TWIST_BPM_DELTA, TWIST_EXTRA_LAYER, SECTOR_THEMES,
  BOSS_THEMES, BOSS_THEME_FOR_BOSS, TRACKS,
  themeForSector, sectionOrder,
  trackForRunWave, STING_IDS, STINGS, transposeSting, allNotesInScale,
} from '../src/logic/soundtrack.js';

const TRACK_IDS = Object.keys(TRACKS);

// --- the DESIGN v4-M12 table ------------------------------------------------

test('sector themes match the DESIGN table: id, name, bpm, mode', () => {
  assert.deepEqual(
    SECTOR_THEMES.map((t) => [t.id, t.name, t.bpm, t.scale.mode]),
    [
      ['azure', 'Azure Drift', 112, 'aeolian'],
      ['rose', 'Rose Pulse', 124, 'dorian'],
      ['emerald', 'Emerald Deep', 96, 'phrygian'],
      ['amber', 'Amber Grind', 138, 'aeolian'],
    ],
  );
  // Roots: A (aeolian), F# (dorian), C (phrygian), D (minor).
  assert.deepEqual(SECTOR_THEMES.map((t) => t.scale.root), [57, 54, 48, 50]);
  // Each theme has a full voice set the engine can schedule.
  for (const t of SECTOR_THEMES) {
    for (const key of ['timbre', 'bass', 'arp', 'pad', 'drums', 'fill', 'hook']) {
      assert.ok(t[key], `${t.id}.${key} missing`);
    }
    assert.equal(t.kind, 'sector');
  }
  // The four hooks are clearly distinct (different note counts).
  const hookLens = SECTOR_THEMES.map((t) => t.hook.length);
  assert.equal(new Set(hookLens).size, 4, `hooks too similar: ${hookLens}`);
});

test('boss themes: Gatekeeper 148, Iron Choir 152, Queen\'s Swarm 156, Twin Umbra 144, Warp Bound 150, Silver Answer 128, Copper Coil 158', () => {
  assert.deepEqual(
    ['twinGate', 'warden', 'hiveQueen', 'eclipse', 'loom',
      'mirror', 'coil'].map((b) =>
      [BOSS_THEMES[b].id, BOSS_THEMES[b].name, BOSS_THEMES[b].bpm]),
    [
      ['gate', 'Gatekeeper', 148],
      ['warden', 'Iron Choir', 152],
      ['hive', "Queen's Swarm", 156],
      ['eclipse', 'Twin Umbra', 144], // v5-M8 task 2
      ['loom', 'Warp Bound', 150], // v5-M8 task 2
      ['mirror', 'Silver Answer', 128], // v5-M8 task 3
      ['coil', 'Copper Coil', 158], // v5-M8 task 3
    ],
  );
  assert.deepEqual(BOSS_THEME_FOR_BOSS, {
    twinGate: 'gate', warden: 'warden', hiveQueen: 'hive',
    eclipse: 'eclipse', loom: 'loom', mirror: 'mirror', coil: 'coil',
    conductor: 'conductor',
  });
  for (const t of Object.values(BOSS_THEMES)) {
    assert.equal(t.kind, 'boss');
    assert.ok(t.hook.length > 0);
  }
  // The boss rotation order (all EIGHT themes, v5-M8 task 4) matches
  // src/logic/bosses.js — every boss carries its OWN theme now (the
  // fallback table is gone: the conductor landed last).
  assert.deepEqual(
    Object.keys(BOSS_THEMES),
    ['twinGate', 'warden', 'hiveQueen', 'eclipse', 'loom', 'mirror',
      'coil', 'conductor'],
  );
});

test('modes are the standard semitone sets', () => {
  assert.deepEqual(MODES.aeolian, [0, 2, 3, 5, 7, 8, 10]);
  assert.deepEqual(MODES.dorian, [0, 2, 3, 5, 7, 9, 10]);
  assert.deepEqual(MODES.phrygian, [0, 1, 3, 5, 7, 8, 10]);
});

// --- scale helpers ----------------------------------------------------------

test('scaleSemisFor: degrees wrap across octaves, negatives too', () => {
  assert.equal(scaleSemisFor('aeolian', 0), 0);
  assert.equal(scaleSemisFor('aeolian', 4), 7); // the fifth
  assert.equal(scaleSemisFor('aeolian', 7), 12); // the octave
  assert.equal(scaleSemisFor('aeolian', 8), 14); // octave + major 2nd
  assert.equal(scaleSemisFor('aeolian', 9), 15); // octave + minor 3rd
  assert.equal(scaleSemisFor('aeolian', -1), -2); // minor 7th below the root
  assert.equal(scaleSemisFor('phrygian', 1), 1); // the minor second
  assert.equal(scaleSemisFor('dorian', 5), 9); // the natural 6th
  assert.equal(scaleSemisFor('dorian', 6), 10); // the natural 7th
  // Hostile mode/degree degrades to 0, never NaN.
  assert.equal(scaleSemisFor('lydian', 3), 0);
  assert.equal(scaleSemisFor('aeolian', 'x'), 0);
  assert.equal(scaleSemisFor('aeolian', 2.9), 3); // floors
});

test('degreeToMidi adds the degree semitones to the root', () => {
  assert.equal(degreeToMidi(57, 'aeolian', 0), 57);
  assert.equal(degreeToMidi(57, 'aeolian', 7), 69);
  assert.equal(degreeToMidi(54, 'dorian', 4), 61); // F# + fifth = C#? 54+7=61
  assert.equal(degreeToMidi('x', 'aeolian', 0), 57); // hostile root → A3
});

// --- sections -----------------------------------------------------------------

test('sections: A → B → A′, 8 bars each, A′ carries a variation flag', () => {
  assert.deepEqual(SECTIONS.map((s) => s.id), ['A', 'B', "A'"]);
  assert.deepEqual(SECTIONS.map((s) => s.bars), [8, 8, 8]);
  assert.equal(SECTIONS_TOTAL_BARS, 24);
  assert.ok(SECTIONS[2].variant, "A' must carry a variation");
  assert.equal(HOOK_STEPS, 128); // the 8-bar hook grid
  assert.equal(STEPS_PER_BAR, 16);
});

test('sectionOrder returns A, B, A′ for every track; [] for junk', () => {
  for (const id of TRACK_IDS) {
    assert.deepEqual(sectionOrder(id), ['A', 'B', "A'"], id);
  }
  assert.deepEqual(sectionOrder('nope'), []);
  assert.deepEqual(sectionOrder(null), []);
  assert.deepEqual(sectionOrder(undefined), []);
  assert.deepEqual(sectionOrder(42), []);
});

// --- layers and the twist ------------------------------------------------------

test('layers build within a sector: 2, 3, 4, then 5 layers', () => {
  assert.deepEqual(layersForWaveInSector(1), ['drums', 'bass']);
  assert.deepEqual(layersForWaveInSector(2), ['drums', 'bass', 'arp']);
  assert.deepEqual(layersForWaveInSector(3),
    ['drums', 'bass', 'arp', 'hook']);
  assert.deepEqual(layersForWaveInSector(4),
    ['drums', 'bass', 'arp', 'hook', 'pad']);
  // Wave 5 (and beyond, defensively) keeps the full stack.
  assert.deepEqual(layersForWaveInSector(5), LAYER_ORDER);
  assert.deepEqual(layersForWaveInSector(9), LAYER_ORDER);
  // Hostile → wave 1's two layers.
  assert.deepEqual(layersForWaveInSector(0), ['drums', 'bass']);
  assert.deepEqual(layersForWaveInSector(-3), ['drums', 'bass']);
  assert.deepEqual(layersForWaveInSector(NaN), ['drums', 'bass']);
  assert.deepEqual(layersForWaveInSector('x'), ['drums', 'bass']);
});

test('twist: sectors 1–4 plain, sector 5+ is +8 BPM with an extra layer', () => {
  for (const s of [1, 2, 3, 4]) {
    assert.deepEqual(twistForSector(s), { bpmDelta: 0, extraLayer: null },
      `sector ${s} must not twist`);
  }
  for (const s of [5, 6, 9, 12]) {
    assert.deepEqual(twistForSector(s),
      { bpmDelta: TWIST_BPM_DELTA, extraLayer: TWIST_EXTRA_LAYER },
      `sector ${s} must twist`);
    assert.equal(twistForSector(s).bpmDelta, 8);
  }
  // Hostile sector → sector 1 (no twist), never a crash.
  assert.deepEqual(twistForSector(NaN), { bpmDelta: 0, extraLayer: null });
  assert.deepEqual(twistForSector('x'), { bpmDelta: 0, extraLayer: null });
});

// --- theme selection ------------------------------------------------------------

test('themeForSector cycles the four themes with the palettes', () => {
  assert.equal(themeForSector(1), 'azure');
  assert.equal(themeForSector(2), 'rose');
  assert.equal(themeForSector(3), 'emerald');
  assert.equal(themeForSector(4), 'amber');
  assert.equal(themeForSector(5), 'azure'); // the loop restarts
  assert.equal(themeForSector(8), 'amber');
  assert.equal(themeForSector(NaN), 'azure');
  assert.equal(themeForSector(0), 'azure');
});

test('trackForRunWave: the full plan for waves 1..25 (DESIGN + rotation)', () => {
  // (wave, trackId, kind, waveInSector, layerCount, bpm)
  const expected = [
    [1, 'azure', 'sector', 1, 2, 112],
    [2, 'azure', 'sector', 2, 3, 112],
    [3, 'azure', 'sector', 3, 4, 112],
    [4, 'azure', 'sector', 4, 5, 112],
    [5, 'gate', 'boss', 5, 5, 148],
    [6, 'rose', 'sector', 1, 2, 124],
    [7, 'rose', 'sector', 2, 3, 124],
    [8, 'rose', 'sector', 3, 4, 124],
    [9, 'rose', 'sector', 4, 5, 124],
    [10, 'warden', 'boss', 5, 5, 152],
    [11, 'emerald', 'sector', 1, 2, 96],
    [12, 'emerald', 'sector', 2, 3, 96],
    [13, 'emerald', 'sector', 3, 4, 96],
    [14, 'emerald', 'sector', 4, 5, 96],
    [15, 'hive', 'boss', 5, 5, 156],
    [16, 'amber', 'sector', 1, 2, 138],
    [17, 'amber', 'sector', 2, 3, 138],
    [18, 'amber', 'sector', 3, 4, 138],
    [19, 'amber', 'sector', 4, 5, 138],
    [20, 'eclipse', 'boss', 5, 5, 144], // wave 20: ECLIPSE (v5-M8 task 2)
    [21, 'azure', 'sector', 1, 2, 120], // sector 5: the twist (+8 BPM)
    [22, 'azure', 'sector', 2, 3, 120],
    [23, 'azure', 'sector', 3, 4, 120],
    [24, 'azure', 'sector', 4, 5, 120],
    [25, 'loom', 'boss', 5, 5, 150], // wave 25: THE LOOM (v5-M8 task 2)
  ];
  for (const [wave, trackId, kind, vis, layerCount, bpm] of expected) {
    const plan = trackForRunWave(wave, kind === 'boss');
    assert.equal(plan.trackId, trackId, `wave ${wave} track`);
    assert.equal(plan.themeId, trackId, `wave ${wave} themeId`);
    assert.equal(plan.kind, kind, `wave ${wave} kind`);
    assert.equal(plan.waveInSector, vis, `wave ${wave} waveInSector`);
    assert.equal(plan.layers.length, layerCount, `wave ${wave} layers`);
    assert.equal(plan.bpm, bpm, `wave ${wave} bpm`);
    assert.ok(TRACKS[plan.trackId], `wave ${wave}: unknown track ${plan.trackId}`);
  }
  // The twist rides along on sector waves 5+ and never on bosses.
  assert.deepEqual(trackForRunWave(21, false).twist,
    { bpmDelta: 8, extraLayer: 'shimmer' });
  assert.deepEqual(trackForRunWave(20, true).twist,
    { bpmDelta: 0, extraLayer: null });
  // v5-M8 task 4: wave 40 carries the conductor's OWN theme (Grand
  // Fermata — the last fallback user is gone).
  assert.equal(trackForRunWave(30, true).trackId, 'mirror');
  assert.equal(trackForRunWave(35, true).trackId, 'coil');
  assert.equal(trackForRunWave(40, true).trackId, 'conductor');
  assert.equal(trackForRunWave(40, true).bpm, 132);
});

test('trackForRunWave: hostile waves degrade to wave 1, never crash', () => {
  const plan = trackForRunWave(NaN, false);
  assert.equal(plan.trackId, 'azure');
  assert.equal(plan.waveInSector, 1);
  assert.equal(plan.bpm, 112);
  assert.deepEqual(trackForRunWave(-7, false), trackForRunWave(1, false));
  // Boss flag with a non-boss wave still resolves through the rotation.
  const bossPlan = trackForRunWave(7, true);
  assert.ok(bossPlan.kind === 'boss');
  assert.ok(Object.values(BOSS_THEME_FOR_BOSS)
    .includes(bossPlan.trackId));
  assert.deepEqual(bossPlan.layers, LAYER_ORDER);
});

// --- stings ---------------------------------------------------------------------

test('stings: the five ids with DESIGN durations, keyed by root', () => {
  assert.deepEqual(STING_IDS,
    ['warning', 'victory', 'waveClear', 'newBest', 'gameOver']);
  assert.equal(STINGS.warning.durMs, 1200);
  assert.equal(STINGS.victory.durMs, 1800);
  assert.ok(STINGS.waveClear.durMs < STINGS.warning.durMs); // the shorts are short
  assert.ok(STINGS.newBest.durMs < STINGS.warning.durMs);
  assert.ok(STINGS.gameOver.durMs < STINGS.victory.durMs); // the shorts stay short
  for (const id of STING_IDS) {
    assert.ok(Array.isArray(STINGS[id].offsets) && STINGS[id].offsets.length > 0);
    assert.ok(STINGS[id].stepLen >= 1);
  }
});

test('transposeSting: adds the current key root; junk id → null', () => {
  const st = transposeSting('warning', 60);
  assert.equal(st.root, 60);
  assert.deepEqual(st.offsets, STINGS.warning.offsets); // offsets untouched
  assert.equal(transposeSting('victory', 55).root, 55);
  // Hostile root → A3 default, never NaN.
  assert.equal(transposeSting('victory', NaN).root, 57);
  assert.equal(transposeSting('victory', 'x').root, 57);
  // Unknown id → null (the scene skips the sting).
  assert.equal(transposeSting('nope', 57), null);
  assert.equal(transposeSting(null, 57), null);
});

// v5-M6 Task 1: the wave-end rebuild — the pure pad spec src/audio/Music.js
// renders (two-chord swell + soft low-passed pluck, nothing bright).
test('waveClear carries the warm two-chord pad spec, pinned', () => {
  const pad = STINGS.waveClear.pad;
  assert.ok(pad, 'waveClear has a pad spec');
  // Two chords, low and diatonic-safe: integer offsets within a warm range
  // (an octave below the root up to a fifth above), later chord swells over
  // the first, both inside durMs.
  assert.equal(pad.chords.length, 2);
  for (const chord of pad.chords) {
    assert.ok(Number.isFinite(chord.atS) && chord.atS >= 0 && chord.atS < STINGS.waveClear.durMs / 1000);
    assert.ok(chord.offsets.length >= 3, 'a chord is at least a triad');
    for (const off of chord.offsets) {
      assert.ok(Number.isInteger(off) && off >= -12 && off <= 7,
        `offset ${off} stays in the low warm register`);
    }
  }
  assert.ok(pad.chords[1].atS > pad.chords[0].atS, 'the swell moves');
  // Warmth contract (DESIGN v5-M6): low-passed well under 2.5 kHz, attack
  // ≥ 30 ms, quieter than an enemy kill (the sting bus peak is 0.3).
  assert.equal(pad.osc, 'triangle');
  assert.ok(pad.cutoffHz > 0 && pad.cutoffHz <= 2500, 'cutoff under 2.5 kHz');
  assert.ok(pad.attackS >= 0.03, 'attack ≥ 30 ms — never a percussive ping');
  assert.ok(pad.peak > 0 && pad.peak <= 0.15, 'quieter than an enemy kill');
  // The pluck: soft, harder-low-passed, lands with the second chord.
  const pl = pad.pluck;
  assert.ok(pl, 'there is a pluck');
  assert.ok(pl.cutoffHz > 0 && pl.cutoffHz <= pad.cutoffHz, 'pluck is low-passed under the pad');
  assert.ok(pl.peak > 0 && pl.peak <= 0.15);
  assert.ok(pl.decayS > 0 && pl.decayS <= 0.3, 'a pluck, not a note');
  assert.ok(Number.isFinite(pl.atS) && pl.atS >= 0);
  // Only waveClear rides the pad path today (the others keep the sequencer).
  for (const id of STING_IDS) {
    if (id !== 'waveClear') assert.equal(STINGS[id].pad, undefined, `${id} keeps the generic renderer`);
  }
});

// --- scale discipline -------------------------------------------------------------

test('every track\'s every note resolves inside its scale', () => {
  assert.equal(TRACK_IDS.length, 12); // 4 sector + 8 boss (v5-M8 task 4)
  for (const id of TRACK_IDS) {
    assert.equal(allNotesInScale(id), true, `${id} failed the scale check`);
  }
  // Unknown / hostile ids never validate.
  assert.equal(allNotesInScale('nope'), false);
  assert.equal(allNotesInScale(null), false);
  assert.equal(allNotesInScale(undefined), false);
});

test('the scale check actually rejects broken data (shape, not luck)', () => {
  // A hook event that runs past the 8-bar grid, or with a hostile degree,
  // or overlapping the next event, must fail the validator.
  const broken = (mutate) => {
    const t = { ...TRACKS.azure };
    mutate(t);
    // Re-register under a scratch id so TRACKS itself stays clean.
    TRACKS.__scratch = t;
    const ok = allNotesInScale('__scratch');
    delete TRACKS.__scratch;
    return ok;
  };
  assert.equal(broken((t) => { t.hook = [[126, 0, 8]]; }), false); // overruns 128
  assert.equal(broken((t) => { t.hook = [[0, 'x', 4]]; }), false); // junk degree
  assert.equal(broken((t) => { t.hook = [[0, 0, 4], [2, 2, 4]]; }), false); // overlap
  assert.equal(broken((t) => { t.scale = { root: 57, mode: 'lydian' }; }), false);
  assert.equal(broken((t) => { t.drums = { kick: [0, 99], snare: [], hat: [] }; }), false);
  assert.equal(broken((t) => { t.bass = new Array(15).fill(null); }), false);
  assert.equal(broken((t) => { t.arp = { degrees: [], step: 1 }; }), false);
  assert.equal(broken((t) => { t.pad = []; }), false);
  assert.equal(broken((t) => { t.timbre = { ...t.timbre, cutoff: 0 }; }), false);
  // ...while a clean copy still passes.
  assert.equal(broken(() => {}), true);
});

test('bass patterns are one 16-step bar; drums are 0..15 steps', () => {
  for (const id of TRACK_IDS) {
    const t = TRACKS[id];
    assert.equal(t.bass.length, 16, `${id} bass bar length`);
    for (const voice of [t.drums, t.fill]) {
      for (const hits of [voice.kick, voice.snare, voice.hat]) {
        for (const s of hits) {
          assert.ok(Number.isInteger(s) && s >= 0 && s < 16,
            `${id} drum step ${s} out of bar`);
        }
      }
    }
    // Every track actually has bass motion (not an empty bar).
    assert.ok(t.bass.some(Boolean), `${id} bass is empty`);
  }
});