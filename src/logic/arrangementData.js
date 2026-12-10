// The v5-M6 Task 3 arrangement DATA: one arrangement per soundtrack theme
// plus the menu track, in the model src/logic/arrangements.js defines.
// PURE data + tiny deterministic composition helpers (sequence/transpose/
// alternate-bar derivations of each theme's v4 hook) — no Web Audio, no
// Phaser, no DOM; tests/arrangements.test.js pins the shape.
//
// Every theme arrangement is 8 phrases × 8 bars = 64 bars over 5 sections
// (intro → A → B → bridge → A′), a chord progression under EVERY phrase,
// 3 hook variants (h1 is the v4 hook you know; h2/h3 are derived), one
// countermelody, and 4 drum patterns (verse / chorus / halfTime / fill —
// the fill rides the last bar of every phrase). The per-wave seed
// (arrangements.waveVariation) rotates the progressions and picks between
// hookAlt variants, so a long run never hears the same 8 bars on repeat.

import { TRACKS } from './soundtrack.js';

/** A hook event. */
const ev = (s, deg, len) => [s, deg, len];

/** A triad on scale degree `d` (degrees resolve through the track's mode). */
const tri = (d) => [d, d + 2, d + 4];

/** Every event `deg` scale degrees higher. */
const shift = (events, deg) => events.map(([s, d, l]) => [s, d + deg, l]);

/** Every event `bars` bars later. */
const later = (events, bars) =>
  events.map(([s, d, l]) => [s + bars * 16, d, l]);

/** The first `bars` bars of a hook's events. */
const firstBars = (events, bars) => events.filter(([s]) => s < bars * 16);

/** A 1-2-bar riff sequenced `reps` times, each repeat `deg` higher. */
function sequenceUp(events, bars, deg, reps) {
  let out = [];
  for (let i = 0; i < reps; i += 1) {
    out = out.concat(shift(later(events, i * bars), deg * i));
  }
  // A note that would cross the 128-step hook boundary is dropped (the
  // validator pins events inside the phrase).
  return out.filter(([s, , l]) => s + l <= 128);
}

/** Odd bars of `events` dropped `deg` — a call-and-response variant. */
const alternateBars = (events, deg) => events.map(([s, d, l]) =>
  [s, d + (Math.floor(s / 16) % 2 === 1 ? deg : 0), l]);

/** A sparse countermelody from [bar, degree] pairs (long tones). */
const counterFrom = (pairs) => pairs.map(([bar, deg]) => [bar * 16, deg, 14]);

/** A silent drum pattern (the menu track stays drumless). */
const SILENT = { kick: [], snare: [], hat: [] };

/** Sixteenths of a bar. */
const SIXTEENTHS = Array.from({ length: 16 }, (_, i) => i);

/** 8th notes of a bar. */
const EIGHTHS = [0, 2, 4, 6, 8, 10, 12, 14];

/**
 * The four drum patterns of a theme track: the v4 pattern as VERSE, the
 * v4 fill as FILL (the phrase-end roll the v4 engine already had), plus
 * the two new ones — a busier CHORUS and a half-time BREAKDOWN kit.
 * Pure — tested.
 * @param {string} id a TRACKS id
 * @param {{chorus: object, halfTime: object}} extra the authored pair
 * @returns {{verse: object, chorus: object, halfTime: object,
 *   fill: object}}
 */
function drumKit(id, extra) {
  const t = TRACKS[id];
  return { verse: t.drums, chorus: extra.chorus,
    halfTime: extra.halfTime, fill: t.fill };
}

// --- shared phrase skeleton -------------------------------------------------
// The same 8-phrase shape every theme plays (the sections differ per
// theme only in chords/hooks/drums — the no-repeat test checks the
// RESOLVED content, and the per-wave seed rotates progressions per track).
function skeleton() {
  return [
    { section: 'intro', chords: 'intro', drums: 'verse', hook: null },
    { section: 'A', chords: 'A', drums: 'verse', hook: 'h1' },
    { section: 'A', chords: 'A2', drums: 'verse', hookAlt: ['h1', 'h2'] },
    { section: 'B', chords: 'B', drums: 'chorus', hook: 'h2', arpShift: 7 },
    { section: 'B', chords: 'B2', drums: 'chorus', hookAlt: ['h3', 'h2'],
      arpShift: 7 },
    { section: 'bridge', chords: 'bridge', drums: 'halfTime', hook: null,
      counter: true },
    { section: "A'", chords: 'A2', drums: 'chorus', hook: 'h1',
      hookLift: 1, arpShift: 7 },
    { section: "A'", chords: 'B2', drums: 'chorus', hookAlt: ['h2', 'h3'],
      hookLift: 1, counter: true, arpShift: 7 },
  ];
}

/** A theme's 6 progressions: two-bar-each verses, faster A′ motion, a
 * four-bar-per-chord intro/bridge. `p` is the theme's degree palette. */
function progSet(p) {
  return {
    intro: { barsPerChord: 4, prog: [tri(p.i), tri(p.vi)] },
    A: { barsPerChord: 2, prog: [tri(p.i), tri(p.iv), tri(p.vi), tri(p.v)] },
    A2: { barsPerChord: 1, prog: [tri(p.i), tri(p.v), tri(p.vi), tri(p.iv)] },
    B: { barsPerChord: 2, prog: [tri(p.vi), tri(p.i), tri(p.iv), tri(p.v)] },
    B2: { barsPerChord: 2, prog: [tri(p.iv), tri(p.vi), tri(p.i), tri(p.v)] },
    bridge: { barsPerChord: 4, prog: [tri(p.iv), tri(p.vi)] },
  };
}

// --- the seven soundtrack themes ----------------------------------------------

// AZURE: the aeolian palette (i, iv, VI, v).
const azureHooks = (() => {
  const h1 = TRACKS.azure.hook;
  return {
    h1,
    h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
    h3: alternateBars(h1, -2),
  };
})();

const ROSE = (() => {
  const h1 = TRACKS.rose.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 0], [2, 4], [4, 2], [6, 5]]),
    drumPatterns: drumKit('rose', {
      chorus: { kick: [0, 7, 8], snare: [4, 12], hat: SIXTEENTHS },
      halfTime: { kick: [0, 10], snare: [8], hat: [0, 4, 8, 12] },
    }),
  };
})();

const EMERALD = (() => {
  const h1 = TRACKS.emerald.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 1], [2, 0], [4, 4], [6, 3]]),
    drumPatterns: drumKit('emerald', {
      chorus: { kick: [0, 6, 10], snare: [6, 14], hat: EIGHTHS },
      halfTime: { kick: [0], snare: [8], hat: [0, 8] },
    }),
  };
})();

const AMBER = (() => {
  const h1 = TRACKS.amber.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 4], [2, 2], [4, 0], [6, 2]]),
    drumPatterns: drumKit('amber', {
      chorus: { kick: [0, 4, 8, 12, 14], snare: [4, 12], hat: SIXTEENTHS },
      halfTime: { kick: [0], snare: [8], hat: [0, 4, 8, 12] },
    }),
  };
})();

const GATE = (() => {
  const h1 = TRACKS.gate.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 0], [2, 3], [4, 4], [6, 7]]),
    drumPatterns: drumKit('gate', {
      chorus: { kick: [0, 3, 8, 11], snare: [0, 2, 4, 6, 8, 10, 12, 14],
        hat: EIGHTHS },
      halfTime: { kick: [0], snare: [8], hat: [0, 4, 8, 12] },
    }),
  };
})();

const WARDEN = (() => {
  const h1 = TRACKS.warden.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 0], [3, 0], [4, 5], [6, 3]]),
    drumPatterns: drumKit('warden', {
      chorus: { kick: [0, 8, 10], snare: [4, 12, 14], hat: EIGHTHS },
      halfTime: { kick: [0], snare: [8], hat: [] },
    }),
  };
})();

const HIVE = (() => {
  const h1 = TRACKS.hive.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 2], [2, 4], [4, 6], [6, 4]]),
    drumPatterns: drumKit('hive', {
      chorus: { kick: [0, 4, 6, 8, 12, 14], snare: [4, 12],
        hat: SIXTEENTHS },
      halfTime: { kick: [0], snare: [8], hat: EIGHTHS },
    }),
  };
})();

// v5-M8 task 2: the two new bosses' arrangements — same 8-phrase /
// 64-bar skeleton, their own hooks (derived the same way) and kits.
const ECLIPSE = (() => {
  const h1 = TRACKS.eclipse.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 1], [2, 0], [4, 3], [6, 1]]),
    drumPatterns: drumKit('eclipse', {
      chorus: { kick: [0, 6, 8, 14], snare: [4, 12], hat: EIGHTHS },
      halfTime: { kick: [0, 8], snare: [8], hat: [0, 4, 8, 12] },
    }),
  };
})();

const LOOM = (() => {
  const h1 = TRACKS.loom.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 4], [2, 2], [4, 0], [6, 2]]),
    drumPatterns: drumKit('loom', {
      chorus: { kick: [0, 3, 8, 11, 14], snare: [4, 12], hat: SIXTEENTHS },
      halfTime: { kick: [0], snare: [8, 11], hat: EIGHTHS },
    }),
  };
})();

// v5-M8 task 3: MIRROR SENTINEL's and COIL SERPENT's arrangements — the
// same 8-phrase / 64-bar skeleton, their own hooks (derived the same way)
// and kits. Mirror answers its own hook (h3 drops the odd bars into the
// low register — the reflection); coil sequences upward relentlessly (the
// speed ramp's shape).
const MIRROR = (() => {
  const h1 = TRACKS.mirror.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 1, 4),
      h3: alternateBars(h1, -3) },
    counter: counterFrom([[0, 0], [2, 4], [4, 7], [6, 4]]),
    drumPatterns: drumKit('mirror', {
      chorus: { kick: [0, 6, 8, 14], snare: [4, 12], hat: EIGHTHS },
      halfTime: { kick: [0, 10], snare: [8], hat: [0, 4, 8, 12] },
    }),
  };
})();

const COIL = (() => {
  const h1 = TRACKS.coil.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 2, 4),
      h3: alternateBars(h1, 2) },
    counter: counterFrom([[0, 7], [2, 5], [4, 3], [6, 0]]),
    drumPatterns: drumKit('coil', {
      chorus: { kick: [0, 3, 6, 8, 11, 14], snare: [4, 12], hat: SIXTEENTHS },
      halfTime: { kick: [0, 8], snare: [8, 12], hat: [0, 4, 8, 12] },
    }),
  };
})();

// v5-M8 task 4: THE CONDUCTOR's arrangement — the same 8-phrase / 64-bar
// skeleton; h2 sequences the downbeat stab upward (the theme CONDUCTS:
// every bar-one accent kept, pitch rising) and the kit's chorus leans on
// the downbeat.
const CONDUCTOR = (() => {
  const h1 = TRACKS.conductor.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: { h1, h2: sequenceUp(firstBars(h1, 2), 2, 2, 4),
      h3: alternateBars(h1, -2) },
    counter: counterFrom([[0, 0], [2, 4], [4, 7], [6, 4]]),
    drumPatterns: drumKit('conductor', {
      chorus: { kick: [0, 6, 8, 11, 14], snare: [4, 12], hat: EIGHTHS },
      halfTime: { kick: [0, 10], snare: [8], hat: [0, 4, 8, 12] },
    }),
  };
})();

const AZURE = (() => {
  const h1 = TRACKS.azure.hook;
  return {
    chords: progSet({ i: 0, iv: 3, vi: 5, v: 4 }),
    hooks: azureHooks,
    counter: counterFrom([[0, 4], [2, 2], [4, 0], [6, 4]]),
    drumPatterns: drumKit('azure', {
      chorus: { kick: [0, 8, 11], snare: [8], hat: EIGHTHS },
      halfTime: { kick: [0], snare: [8], hat: [0, 4, 8, 12] },
    }),
  };
})();

// --- the menu track ("the same care": sections, progressions, hooks; the
// ambient character — no drums — stays) ------------------------------------------

/** The menu's theme-like config (the renderer reads root/mode/timbre). */
export const MENU_THEME = {
  id: 'menu',
  scale: { root: 57, mode: 'aeolian' },
  timbre: { osc: 'triangle', detune: 8, cutoff: 3200, attack: 0.03,
    decay: 0.9 },
};

const menuHooks = (() => {
  // Sparse pentatonic bells across 8 bars — the v4 menu bells stretched
  // into a phrase, plus two derived variants.
  const h1 = [
    ev(4, 7, 2), ev(12, 10, 2), ev(28, 12, 3),
    ev(36, 10, 2), ev(52, 7, 2), ev(60, 9, 3),
    ev(68, 7, 2), ev(84, 12, 2), ev(100, 10, 2), ev(116, 7, 4),
  ];
  return {
    h1,
    h2: sequenceUp(firstBars(h1, 2), 2, 2, 4),
    h3: alternateBars(h1, -2),
  };
})();

const MENU = {
  chords: {
    intro: { barsPerChord: 4, prog: [tri(0), tri(5)] },
    A: { barsPerChord: 2, prog: [tri(0), tri(3), tri(5), tri(4)] },
    A2: { barsPerChord: 1, prog: [tri(0), tri(4), tri(5), tri(3)] },
    B: { barsPerChord: 2, prog: [tri(5), tri(0), tri(3), tri(4)] },
    B2: { barsPerChord: 2, prog: [tri(3), tri(5), tri(0), tri(4)] },
    bridge: { barsPerChord: 4, prog: [tri(3), tri(5)] },
  },
  hooks: menuHooks,
  counter: counterFrom([[0, 0], [2, 2], [4, 4], [6, 2]]),
  drumPatterns: { verse: SILENT, chorus: SILENT, halfTime: SILENT,
    fill: SILENT },
  phrases: skeleton(),
};

// --- the table ---------------------------------------------------------------------

/**
 * Every arrangement by track id: the seven soundtrack themes + 'menu'.
 * @type {Object<string, object>}
 */
export const ARRANGEMENT_DATA = {
  azure: { ...AZURE, phrases: skeleton() },
  rose: { ...ROSE, phrases: skeleton() },
  emerald: { ...EMERALD, phrases: skeleton() },
  amber: { ...AMBER, phrases: skeleton() },
  gate: { ...GATE, phrases: skeleton() },
  warden: { ...WARDEN, phrases: skeleton() },
  hive: { ...HIVE, phrases: skeleton() },
  eclipse: { ...ECLIPSE, phrases: skeleton() },
  loom: { ...LOOM, phrases: skeleton() },
  mirror: { ...MIRROR, phrases: skeleton() },
  coil: { ...COIL, phrases: skeleton() },
  conductor: { ...CONDUCTOR, phrases: skeleton() },
  menu: MENU,
};