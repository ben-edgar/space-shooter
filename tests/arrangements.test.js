// v5-M6 Task 3: the arrangement DATA contract (DESIGN "Soundtrack") and
// the play-following tension rule. Pure data + pure rules — no audio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, SECTOR_THEMES, BOSS_THEMES } from '../src/logic/soundtrack.js';
import {
  arrangementFor, arrangedTrackIds, arrangementValid, arrangementTotalBars,
  phraseAt, sectionIdAtBar, waveVariation, chordsForPhrase, hookForPhrase,
  drumPatternForBar, PHRASE_BARS, PHRASE_STEPS,
} from '../src/logic/arrangements.js';
import { MENU_THEME } from '../src/logic/arrangementData.js';
import { intensityFor, PLAY_TENSIONS } from '../src/logic/musicflow.js';

const THEME_IDS = [...SECTOR_THEMES, ...Object.values(BOSS_THEMES)]
  .map((t) => t.id);

// --- shape of every theme arrangement -----------------------------------------

test('every soundtrack theme carries an arrangement, and it validates', () => {
  for (const id of THEME_IDS) {
    const arr = arrangementFor(id);
    assert.ok(arr, `${id}: no arrangement`);
    assert.equal(arrangementValid(arr), true, `${id}: arrangement invalid`);
  }
  // The table only holds real tracks + the menu.
  for (const id of arrangedTrackIds()) {
    assert.ok(id === 'menu' || Object.prototype.hasOwnProperty.call(TRACKS, id),
      `${id}: arranged id is not a track`);
  }
});

test('every arrangement runs ≥ 64 bars over ≥ 4 distinct sections', () => {
  for (const id of [...THEME_IDS, 'menu']) {
    const arr = arrangementFor(id);
    assert.ok(arrangementTotalBars(arr) >= 64,
      `${id}: only ${arrangementTotalBars(arr)} bars`);
    const sections = new Set(arr.phrases.map((p) => p.section));
    assert.ok(sections.size >= 4, `${id}: ${sections.size} sections`);
    // The named story beats the milestone asks for.
    assert.ok(sections.has('intro'), `${id}: no intro`);
    assert.ok(sections.has('bridge'), `${id}: no breakdown/bridge`);
    assert.ok(sections.has("A'"), `${id}: no A′ variation`);
  }
});

test('every phrase (so every section) sits on a chord progression of ≥ 2 chords', () => {
  for (const id of arrangedTrackIds()) {
    const arr = arrangementFor(id);
    for (const [i, p] of arr.phrases.entries()) {
      const chords = arr.chords[p.chords];
      assert.ok(chords, `${id} phrase ${i}: dangling chords key`);
      assert.ok(chords.prog.length >= 2,
        `${id} phrase ${i}: fewer than 2 chords`);
      for (const v of chords.prog) {
        assert.ok(v.length >= 2, `${id} phrase ${i}: chord under a triad`);
      }
    }
  }
});

test('NO exact 8-bar repeat within 64 bars — at every wave seed', () => {
  // The no-repeat unit is the 8-bar phrase; the fingerprint is the RESOLVED
  // content (rotated progression + drums + hook variant + lift + counter),
  // so it must hold for every per-wave variation a run can draw.
  for (const id of arrangedTrackIds()) {
    const arr = arrangementFor(id);
    for (let wave = 0; wave <= 9; wave++) {
      const v = waveVariation(id, wave);
      const seen = new Set();
      for (const [i, p] of arr.phrases.entries()) {
        const hook = hookForPhrase(arr, p, v);
        const fp = JSON.stringify([
          chordsForPhrase(arr, p, v), p.drums,
          hook ? hook.name : null, hook ? hook.degreeShift : 0,
          Boolean(p.counter),
        ]);
        assert.ok(!seen.has(fp),
          `${id} wave ${wave}: phrases repeat exactly at phrase ${i}`);
        seen.add(fp);
      }
    }
  }
});

test('every theme track carries ≥ 3 distinct drum patterns (verse/chorus/half-time + fills)', () => {
  for (const id of THEME_IDS) {
    const pats = arrangementFor(id).drumPatterns;
    for (const key of ['verse', 'chorus', 'halfTime', 'fill']) {
      assert.ok(pats[key], `${id}: no ${key} pattern`);
    }
    const distinct = new Set(
      ['verse', 'chorus', 'halfTime', 'fill'].map((k) => JSON.stringify(pats[k])));
    assert.ok(distinct.size >= 3, `${id}: only ${distinct.size} patterns`);
  }
});

test('every theme track has 2-3 hook variants plus a countermelody', () => {
  for (const id of THEME_IDS) {
    const arr = arrangementFor(id);
    const names = Object.keys(arr.hooks);
    assert.ok(names.length >= 2 && names.length <= 3,
      `${id}: ${names.length} hook variants`);
    for (const events of Object.values(arr.hooks)) {
      assert.ok(events.every((e) => e[0] >= 0 && e[0] + e[2] <= PHRASE_STEPS),
        `${id}: hook events outside the 8-bar phrase`);
    }
    assert.ok(arr.counter.length > 0, `${id}: no countermelody`);
    // The phrases actually USE the variants (and some rest).
    const used = new Set(arr.phrases.map((p) => p.hook)
      .concat(...arr.phrases.map((p) => p.hookAlt ?? []))
      .filter((h) => typeof h === 'string'));
    for (const h of used) assert.ok(arr.hooks[h], `${id}: dangling ${h}`);
    assert.ok(arr.phrases.some((p) => p.counter), `${id}: counter unused`);
  }
});

test("A′ lifts its hook (the key-lift variation) and the intro rests from it", () => {
  for (const id of THEME_IDS) {
    const arr = arrangementFor(id);
    const lift = arr.phrases.filter((p) => p.section === "A'");
    assert.ok(lift.length > 0 && lift.every((p) => p.hookLift === 1),
      `${id}: A′ phrases must lift`);
    const intro = arr.phrases.filter((p) => p.section === 'intro');
    assert.ok(intro.every((p) => !p.hook && !p.hookAlt),
      `${id}: intro must not carry a hook`);
  }
});

// --- the menu track gets the same care (drumless by design) -------------------

test('the menu arrangement: sections, progressions and hook variants (no drums)', () => {
  const arr = arrangementFor('menu');
  assert.ok(arr, 'menu: no arrangement');
  assert.equal(arrangementValid(arr), true);
  assert.ok(arrangementTotalBars(arr) >= 64);
  assert.ok(new Set(arr.phrases.map((p) => p.section)).size >= 4);
  assert.ok(Object.keys(arr.hooks).length >= 2);
  for (const key of ['verse', 'chorus', 'halfTime', 'fill']) {
    const p = arr.drumPatterns[key];
    assert.equal(p.kick.length + p.snare.length + p.hat.length, 0,
      `menu: ${key} must stay silent (the ambient character)`);
  }
  assert.equal(MENU_THEME.scale.root, 57); // the fixed key stings transpose into
});

// --- the pure selectors ----------------------------------------------------------

test('phraseAt wraps over the whole arrangement; sectionIdAtBar follows it', () => {
  const arr = arrangementFor('azure');
  const total = arrangementTotalBars(arr);
  for (let bar = 0; bar < total; bar++) {
    const { phrase, barInPhrase } = phraseAt(arr, bar);
    assert.ok(phrase, `bar ${bar}: no phrase`);
    assert.equal(barInPhrase, bar % PHRASE_BARS);
    assert.equal(sectionIdAtBar(arr, bar), phrase.section);
  }
  // Wraps: bar `total` is bar 0 again; hostile bars wrap safely.
  assert.equal(sectionIdAtBar(arr, total), sectionIdAtBar(arr, 0));
  assert.equal(sectionIdAtBar(arr, -1), sectionIdAtBar(arr, total - 1));
  assert.equal(sectionIdAtBar(null, 3), null);
});

test('chordsForPhrase ROTATES the progression (never merges two phrases)', () => {
  const arr = arrangementFor('azure');
  const p = arr.phrases[1];
  const base = arr.chords[p.chords];
  const rot = chordsForPhrase(arr, p, { rot: 2 });
  assert.equal(rot.prog.length, base.prog.length);
  assert.deepEqual([...rot.prog].sort(), [...base.prog].sort(),
    'rotation must preserve the chords');
  assert.deepEqual(rot.prog,
    [...base.prog.slice(2), ...base.prog.slice(0, 2)]);
  assert.equal(chordsForPhrase(arr, { chords: 'nope' }, { rot: 0 }), null);
});

test('hookForPhrase resolves hookAlt by the seeded draw and applies the lift', () => {
  const arr = arrangementFor('azure');
  const p = arr.phrases[4]; // hookAlt ['h3', 'h2']
  const a = hookForPhrase(arr, p, { alt: 0 });
  const b = hookForPhrase(arr, p, { alt: 1 });
  assert.equal(a.name, 'h3');
  assert.equal(b.name, 'h2');
  const lifted = hookForPhrase(arr, arr.phrases[6], { alt: 0 });
  assert.equal(lifted.degreeShift, 7); // one octave in every mode's degrees
  assert.equal(hookForPhrase(arr, arr.phrases[0], { alt: 0 }), null,
    'the intro has no hook');
});

test('drumPatternForBar: the fill rides the last bar, the verse the rest', () => {
  const arr = arrangementFor('azure');
  const p = arr.phrases[1]; // verse
  assert.deepEqual(drumPatternForBar(arr, p, 7), arr.drumPatterns.fill);
  assert.deepEqual(drumPatternForBar(arr, p, 0), arr.drumPatterns.verse);
  const bridge = arr.phrases[5];
  assert.deepEqual(drumPatternForBar(arr, bridge, 3),
    arr.drumPatterns.halfTime);
});

test('waveVariation is deterministic in (track, wave) and bounded', () => {
  const a = waveVariation('azure', 3);
  assert.deepEqual(a, waveVariation('azure', 3));
  assert.notDeepEqual(a, waveVariation('azure', 4) ,
    'consecutive waves usually differ (the point of the seed)');
  for (let w = 0; w < 12; w++) {
    const v = waveVariation('hive', w);
    assert.ok(v.alt >= 0 && v.alt < 4);
    assert.ok(v.rot >= 0 && v.rot < 6);
  }
});

// --- the play-following tension rule (musicflow.intensityFor) --------------------

test('intensityFor: boss WARNING builds, a clear breaks down', () => {
  assert.equal(intensityFor({ bossWarning: true }), 'build');
  assert.equal(intensityFor({ waveClearing: true }), 'breakdown');
  // Build wins over a stale clear flag; both beat the counts.
  assert.equal(intensityFor({ bossWarning: true, waveClearing: true }),
    'build');
});

test('intensityFor: several divers or only a few left turn it tense', () => {
  assert.equal(intensityFor({ divers: 2 }), 'tense');
  assert.equal(intensityFor({ divers: 3, alive: 20, waveTotal: 30 }),
    'tense');
  assert.equal(intensityFor({ divers: 1, alive: 3, waveTotal: 30 }),
    'tense', 'the last few of the formation');
  assert.equal(intensityFor({ alive: 2, waveTotal: 40 }), 'tense');
  assert.equal(intensityFor({ alive: 12, waveTotal: 40 }), 'normal');
  assert.equal(intensityFor({ divers: 1, alive: 20, waveTotal: 30 }),
    'normal', 'one diver is the groove, not tension');
  // Boss waves (no formation): alive 0 of a count is NOT "few remain".
  assert.equal(intensityFor({ alive: 0, waveTotal: 1 }), 'normal');
  assert.equal(intensityFor({}), 'normal');
  assert.equal(intensityFor(null), 'normal');
});

test('PLAY_TENSIONS lists exactly the levels the engine reads', () => {
  assert.deepEqual(PLAY_TENSIONS, ['normal', 'tense', 'breakdown', 'build']);
});