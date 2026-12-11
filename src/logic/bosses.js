// Pure boss definitions and rotation rules for v3-M6 (DESIGN.md
// "v3-M6: bosses"), extended by v5-M8: EIGHT bosses rotate (wave 5
// TWIN GATE ... wave 40 THE CONDUCTOR) and the loop starts at wave 45
// ("TWIN GATE II"). Every 5th wave (5, 10, 15, ...) is a BOSS wave that
// replaces the formation; each completed loop adds +60% hp (v5-M3), and
// every boss declares its PHASE thresholds for the v5-M8 progress bar
// and the phase-change beat. No Phaser here so it can be tested in Node.

/**
 * The "⚠ WARNING" intro card duration before a boss flies in (ms).
 * v4-M6: 1.5 s → 2.6 s — the card now carries the boss NAME and hint,
 * which need a beat longer to read. The boss still does not attack (and
 * does not even exist) until the card ends (launchWave → spawnBossWave).
 */
export const BOSS_WARNING_MS = 2600;
/** Every boss attack is telegraphed with a flash this long (ms). */
export const BOSS_TELEGRAPH_MS = 400;
/** Boss fly-in duration after the WARNING card (ms). */
export const BOSS_FLYIN_MS = 1200;
/** Each rotation loop adds this share of hp to every boss part (v5-M3: 0.3 → 0.6). */
export const BOSS_LOOP_HP_STEP = 0.60;
/** v5-M3: every boss starts at ×1.6 of the def's base hp. */
export const BOSS_BASE_HP_MUL = 1.6;
/** v5-M3: +35% per boss the run has ALREADY passed. */
export const BOSS_PASSED_HP_STEP = 0.35;
/** The staged core-death explosion window (ms, DESIGN: ~800). */
export const BOSS_DEATH_MS = 800;
/** The slow-mo beat after the core dies (ms). */
export const BOSS_SLOWMO_MS = 500;
/** Physics time scale during the slow-mo beat. */
export const BOSS_SLOWMO_SCALE = 0.35;
/** The Warden's shield recolors this often while it is up (ms, DESIGN). */
export const BOSS_SHIELD_CYCLE_MS = 2000;
/** The core-exposure window after a shield break (ms, DESIGN: a 2 s gap). */
export const BOSS_SHIELD_EXPOSURE_MS = 2000;
/** The Hive Queen core swaps hue this often once fighting (ms, DESIGN). */
export const BOSS_SWAP_INTERVAL_MS = 3000;
/** The colour-warning flash before a Hive Queen hue swap (ms, DESIGN). */
export const BOSS_SWAP_WARNING_MS = 700;
/**
 * v5-M8: the PHASE-CHANGE beat length (ms). Crossing a phase boundary
 * stops every attack for this long while the boss glows, roars, clears
 * its own bullets and the bar's next section lights up. No enemy bullet
 * spawns during the beat (the attack deadlines defer past its end).
 */
export const BOSS_PHASE_BEAT_MS = 600;
/** v5-M8: attack deadlines hold until this much AFTER the beat ends. */
export const BOSS_PHASE_RESUME_MS = 500;

import { HUE_MAGENTA, HUE_CYAN } from './hues.js';
import {
  eclipsePhaseThresholds,
  LOOM_THREAD_COUNT, LOOM_EXPOSE_CUTS, LOOM_REGROW_MS,
  LOOM_FRAME_DAMAGE_PER_CUT,
  mirrorPhaseThresholds,
  COIL_SEGMENT_COUNT, COIL_SEGMENT_HP, COIL_HEAD_HP,
  coilPhaseThresholds,
  CONDUCTOR_HUE_CYCLE_BARS, CONDUCTOR_FALLBACK_BPM,
  CONDUCTOR_MIN_TELL_MS, conductorPhaseThresholds,
} from './v5bosses.js';

/**
 * The boss table (DESIGN v3-M6): TWIN GATE (two pylons + locked core),
 * THE WARDEN (cycling shield, exposed core, sweep walls and falling
 * columns) and the HIVE QUEEN (four alternating-hue armour segments
 * around a hue-swapping core that spawns splitlings). Every attack is
 * preceded by the 400 ms telegraph and obeys the fair-fire constants.
 */
export const BOSS_DEFS = {
  twinGate: {
    id: 'twinGate',
    name: 'TWIN GATE',
    // Part hp BEFORE loop scaling (DESIGN: pylons 12/12, core 20).
    pylons: { hp: 12 },
    core: { hp: 20 },
    // Positions are offsets from the boss anchor (upper third of the field);
    // the anchor itself sways side-to-side (see Boss.anchorPositions).
    layout: {
      pylonOffsetX: 118, // pylons flank the core this far either side
      pylonOffsetY: 34, // ...and sit this far below the core
      topRatio: 0.17, // core anchor y = field.y + height * topRatio
      swayRatio: 0.16, // sway amplitude as a share of field width...
      swayMax: 96, // ...capped at this many px
      swayPeriodMs: 7000, // one slow side-to-side sweep
      bobAmp: 6, // subtle vertical idle bob (px)
      bobPeriodMs: 2600,
    },
    attacks: {
      pylonVolley: {
        firstDelayMs: 1500, // after the fly-in ends
        intervalMs: 3000, // one 3-shot volley per pylon per 3 s...
        staggerMs: 1500, // ...the two pylons alternate (half interval)
        shots: 3,
        shotGapMs: 170,
        spreadDeg: 9, // the volley fans this far each side of the aim
        speed: 235,
      },
      coreRadial: {
        firstDelayMs: 2800,
        intervalMs: 4000, // DESIGN: a 12-ring every 4 s
        count: 12,
        speed: 205,
      },
    },
    payout: { shards: 25, score: 500 },
    // v5-M8 phases (DESIGN M8): 3 phases per boss — phase 0 is the outer
    // armour, phase 1 opens when the armour is down (the core phase),
    // phase 2 at half the core. Thresholds are fractions of the TOTAL
    // remaining part hp (see phaseThresholds).
    phases: { thresholds: phaseThresholds(24, 20) }, // pylons 12+12, core 20
  },
  warden: {
    id: 'warden',
    name: 'THE WARDEN',
    // The shield CYCLES magenta/cyan every 2 s — only a bullet matching the
    // shield's CURRENT colour damages it. Breaking it exposes the hue-less
    // core for a 2 s window (any hue hurts); then the shield recolors and
    // resumes at full hp, and the cycle repeats.
    shield: {
      hp: 16,
      cycleMs: BOSS_SHIELD_CYCLE_MS,
      exposureMs: BOSS_SHIELD_EXPOSURE_MS,
      radius: 84, // the drawn arc's radius (px, around the core)
    },
    core: { hp: 30 },
    layout: {
      topRatio: 0.17,
      swayRatio: 0.16,
      swayMax: 96,
      swayPeriodMs: 8000, // a slower, heavier sweep than the Twin Gate's
      bobAmp: 5,
      bobPeriodMs: 3200,
    },
    attacks: {
      // A horizontal WALL of bullets sweeps down with one moving gap the
      // player must stand in; the gap centre ping-pongs across the field.
      sweep: {
        firstDelayMs: 1800,
        intervalMs: 4200, // ~2.2 s of calm between walls: the dodge window
        bulletSpeed: 185,
        spacing: 52, // bullets this far apart across the field
        gapHalfWidth: 34, // no bullet fires within this of the gap centre
        volleysPerSweep: 6, // the gap crosses the field in this many walls
      },
      // Falling columns from FIXED x positions, telegraphed by faint
      // warning strips for the full 400 ms before they fire.
      columns: {
        firstDelayMs: 3200,
        intervalMs: 3400, // offset from the sweep cadence, never stacked
        bulletSpeed: 265,
        fractions: [0.18, 0.34, 0.5, 0.66, 0.82], // fixed column x ratios
        pairsPerEvent: 2, // two columns per event, rotated by the index
      },
    },
    // DESIGN v3-M6 payout: 35 shards + score 750.
    payout: { shards: 35, score: 750 },
    // v5-M8: phase 1 = the shield's FIRST break (the core phase opens —
    // the phase never regresses even though the shield returns at full
    // hp), phase 2 = the core at half hp.
    phases: { thresholds: phaseThresholds(16, 30) },
  },
  hiveQueen: {
    id: 'hiveQueen',
    name: 'HIVE QUEEN',
    // Four armour segments orbit the core in ALTERNATING hues (M, C, M, C
    // around the core); the core is locked until every segment dies, then
    // it swaps hue every 3 s with a 700 ms colour-warning flash.
    segments: { count: 4, hp: 5 },
    core: { hp: 25 },
    layout: {
      topRatio: 0.16,
      swayRatio: 0.14,
      swayMax: 84,
      swayPeriodMs: 9000,
      bobAmp: 7,
      bobPeriodMs: 2400,
      orbitRadius: 88, // segments orbit the core this far out (px)
      orbitSquash: 0.62, // ...on a squashed ellipse (depth feel)
      orbitPeriodMs: 9000, // one slow orbit
    },
    attacks: {
      splitlings: {
        firstDelayMs: 2600,
        intervalMs: 6000, // DESIGN: a brood every 6 s, from the ports
        count: 2,
      },
      spread: {
        firstDelayMs: 2000,
        intervalMs: 3300,
        shots: 5,
        spreadDeg: 18,
        speed: 220,
      },
      hueSwap: {
        intervalMs: BOSS_SWAP_INTERVAL_MS,
        warningMs: BOSS_SWAP_WARNING_MS,
      },
    },
    // DESIGN v3-M6 payout: 45 shards + score 1000.
    payout: { shards: 45, score: 1000 },
    // v5-M8: phase 1 = the LAST armour segment down (the core phase
    // opens, the hue-swap clock keeps turning), phase 2 at half the core.
    phases: { thresholds: phaseThresholds(20, 25) }, // 4 segments x5, core 25
  },
};

/**
 * The boss rotation (DESIGN v5-M8), indexed by (wave/5 - 1) % 8: wave 5
 * Twin Gate, 10 the Warden, 15 the Hive Queen, 20 ECLIPSE, 25 THE LOOM,
 * 30 MIRROR SENTINEL, 35 COIL SERPENT, 40 THE CONDUCTOR — and the LOOP
 * starts at wave 45 ("TWIN GATE II"), one full turn past wave 40.
 */
export const BOSS_ROTATION = [
  'twinGate', 'warden', 'hiveQueen',
  'eclipse', 'loom', 'mirror', 'coil', 'conductor',
];

/**
 * The one-line hue-rule hint under the boss NAME on the WARNING card
 * (DESIGN v4-M6), keyed by boss id and phrased in the game's hue language.
 * Pure data so tests (and the scene) never hardcode it.
 */
export const BOSS_HINTS = {
  twinGate: 'BREAK BOTH PYLONS — EACH HAS ITS OWN HUE',
  warden: 'WAIT FOR THE SHIELD TO DROP — THEN MATCH AND FIRE',
  hiveQueen: 'MATCH THE GLOW — EACH SEGMENT FLIPS ITS OWN HUE',
  eclipse: 'ONLY THE FRONT ORB TAKES DAMAGE — IT TURNS EVERY FEW SECONDS',
  loom: 'CUT THREADS WITH MATCHING SHOTS — THREE CUTS EXPOSE THE CORE',
  mirror: 'THE SHIELD EATS WRONG HUES — MATCH ITS GLOW TO CRACK IT',
  coil: 'BREAK THE SEGMENT BEHIND THE HEAD — THEN STRIKE THE HEAD',
  conductor: 'ITS VOLLEYS LAND ON THE BAR LINES — WATCH THE GLOW',
};

/**
 * The phase thresholds for a boss (v5-M8): two fractions of the TOTAL
 * part hp, descending — [core, core/2] for an outer group of `outerHp`
 * against a `coreHp` core. Phase 0 runs while the outer armour lives;
 * phase 1 opens when the armour is down (remaining = the full core);
 * phase 2 opens at half the core. Pure data for the progress bar and
 * the phase-change beat (phaseIndexForFrac reads it).
 * @param {number} outerHp summed hp of the boss's outer parts
 * @param {number} coreHp the core's unscaled hp
 * @returns {[number, number]} descending thresholds in (0, 1)
 */
export function phaseThresholds(outerHp, coreHp) {
  const outer = Math.max(0, Number(outerHp) || 0);
  const core = Math.max(0, Number(coreHp) || 0);
  const total = outer + core;
  if (total <= 0) return [0, 0];
  const t1 = core / total;
  return [t1, t1 / 2];
}

/**
 * The phase thresholds RESCALED to a fight's ACTUAL (rounded) part hp:
 * the def's fractions are ratios of the UNSCALED part hp, but the beat
 * must fire exactly when the outer armour is gone — remaining hp equal
 * to the scaled core max — which per-part rounding can shift by a hair
 * (19+19 pylons + 32 core: 32/70 = 0.457 vs the def's 20/44 = 0.455).
 * Same structural rule as phaseThresholds (phase 1 at the full core,
 * phase 2 at half of it), just on the numbers the fight really runs.
 * @param {object} def a BOSS_DEFS entry (must declare `phases`)
 * @param {number} coreMaxHp the core part's scaled max hp
 * @param {number} totalMaxHp every part's scaled max hp, summed
 * @returns {number[]} descending thresholds, empty without phases/core
 */
export function phaseThresholdsRescaled(def, coreMaxHp, totalMaxHp) {
  if (!def || !def.phases) return [];
  const core = Number(coreMaxHp) || 0;
  const total = Number(totalMaxHp) || 0;
  if (core <= 0 || total <= 0 || core > total) return [];
  const t1 = core / total;
  return [t1, t1 / 2];
}

/**
 * The phase index a remaining-hp FRACTION falls in, given the def's
 * descending thresholds: 0 while frac is above every threshold, 1 once
 * it drops to the first, 2 once it reaches the second. Callers keep the
 * index MONOTONIC (a Warden shield restore can push the fraction back
 * up; the phase never goes backwards).
 * @param {number} frac remaining hp / total max hp (0..1)
 * @param {number[]} thresholds descending, from def.phases.thresholds
 * @returns {number} 0-based phase index (0 when no thresholds)
 */
export function phaseIndexForFrac(frac, thresholds) {
  const list = Array.isArray(thresholds)
    ? [...thresholds].filter((t) => Number.isFinite(t)).sort((a, b) => b - a)
    : [];
  const f = Number.isFinite(frac) ? frac : 0;
  let idx = 0;
  for (const t of list) {
    if (f <= t) idx += 1;
    else break;
  }
  return idx;
}

/**
 * The v5-M8 progress-bar PIP fractions for a def: where each phase
 * boundary sits along the bar (0 = left end, 1 = right end), in ASCENDING
 * order. The bar draws its segments phase-grouped (outer armour first,
 * the core last), so the first pip lands on the armour→core boundary
 * (outerHp / total) and the second on the core's halfway mark — exactly
 * where the fill edge sits when each phase opens.
 * @param {object} def a BOSS_DEFS entry with a `phases` declaration
 * @returns {number[]} ascending bar fractions, empty without phases
 */
export function phasePipFractions(def) {
  if (!def || !def.phases) return [];
  const core = Math.max(0, def.core?.hp ?? 0);
  const outer = def.pylons
    ? 2 * Math.max(0, def.pylons.hp ?? 0)
    : def.segments
      ? Math.max(0, def.segments.count ?? 0) * Math.max(0, def.segments.hp ?? 0)
      : def.orbs // v5-M8 t2: ECLIPSE's orb pair
        ? 2 * Math.max(0, def.orbs.hp ?? 0)
        : def.frame // v5-M8 t2: THE LOOM's frame
          ? Math.max(0, def.frame.hp ?? 0)
          : Math.max(0, def.shield?.hp ?? 0);
  const total = outer + core;
  if (total <= 0) return [];
  const b1 = outer / total;
  return [b1, b1 + core / total / 2];
}

// ECLIPSE (v5-M8 task 2, DESIGN): two orbiting orbs (M and C) around a
// shared center; ONLY the front orb takes damage — any-hue shots pass
// through the back one — and they swap on a telegraphed clock. Phase 1
// is the slow single-orb duel, phase 2 the fast swaps + radial bursts,
// phase 3 the MERGE into one flickering core (hp = sum of the remaining
// part hp) firing alternating-hue pulses. `phases.rule: 'eclipse'` marks
// the count-gated thresholds (eclipsePhaseThresholds) the Boss entity
// rescales to the fight's real part hp.
BOSS_DEFS.eclipse = {
  id: 'eclipse',
  name: 'ECLIPSE',
  // Part hp BEFORE loop scaling (DESIGN: orbs 14/14, core 22).
  orbs: {
    hp: 14,
    radiusX: 84, // the orbs orbit the shared center this far out (px)
    squash: 0.3, // ...on an ellipse squashed this much vertically
    orbitPeriodMs: 5200, // one slow orbit
  },
  core: { hp: 22 },
  layout: {
    topRatio: 0.18,
    swayRatio: 0.13,
    swayMax: 60,
    swayPeriodMs: 7600,
    bobAmp: 6,
    bobPeriodMs: 2800,
  },
  attacks: {
    // The duel: the FRONT orb fires a short aimed volley (fair-aim cone).
    duel: {
      firstDelayMs: 1800,
      intervalMs: 1900,
      shots: 2,
      shotGapMs: 0, // both shots of a volley land together (a tight pair)
      spreadDeg: 8,
      speed: 230,
    },
    // Phase 2+: a slow radial burst off the shared center, 8 bullets with
    // a rotating offset — the gaps are wide and the speed is half the
    // Twin Gate's ring, so a 390-wide field always has a reachable spot.
    burst: {
      firstDelayMs: 4200,
      intervalMs: 4600,
      count: 8,
      speed: 108,
    },
    // Phase 3 (merged): alternating-hue aimed pulses from the core.
    pulse: {
      firstDelayMs: 2200,
      intervalMs: 2400,
      shots: 3,
      spreadDeg: 16,
      speed: 200,
    },
  },
  // DESIGN v5-M8 payout curve.
  payout: { shards: 45, score: 1000 },
  // Phase 2 opens at a quarter of the orb pair spent; phase 3 (the merge)
  // is gated on the first orb falling (eclipsePhaseForFrac reads the
  // threshold + the orb count; the second entry is the fraction the merge
  // lands on — the surviving orb + the core over the total).
  phases: {
    rule: 'eclipse',
    thresholds: eclipsePhaseThresholds(14, 22),
  },
};
// THE LOOM (v5-M8 task 2, DESIGN): threads of slow bullets stretch across
// the field in both hues; a MATCHING shot cuts a thread and opens a gap;
// the core is exposed while ≥ 3 threads are cut and cut threads re-grow
// 6 s later. The frame (10 hp) is ONLY hurt by cuts (1 hp each); the
// phases follow the frame → exposed-core cycle: phase 1 = the frame down,
// phase 2 = the core at half hp.
BOSS_DEFS.loom = {
  id: 'loom',
  name: 'THE LOOM',
  // Part hp BEFORE loop scaling (DESIGN: frame 10, core 26).
  frame: { hp: 10 },
  core: { hp: 26 },
  // The woven curtains: slow bullets drifting across the field.
  threads: {
    count: LOOM_THREAD_COUNT,
    bullets: 13, // bullet slots per thread at phone width
    rowFracs: [0.3, 0.42, 0.54, 0.66], // anchor heights (field ratios)
    descendPxPerSec: 10, // the slow drift down the field
    driftAmpPx: 15, // ...plus a gentle horizontal sway
    driftPeriodMs: 9000,
    reweaveMs: 1400, // a drained row re-weaves this long later
  },
  cut: {
    exposeAt: LOOM_EXPOSE_CUTS, // ≥ 3 cut threads expose the core
    regrowMs: LOOM_REGROW_MS, // cut threads re-grow 6 s after the cut
    frameDamagePerCut: LOOM_FRAME_DAMAGE_PER_CUT,
  },
  layout: {
    topRatio: 0.16,
    swayRatio: 0.11,
    swayMax: 56,
    swayPeriodMs: 8200,
    bobAmp: 5,
    bobPeriodMs: 3000,
  },
  attacks: {
    // Aimed pulses off the core (fair-aim cone).
    pulse: {
      firstDelayMs: 2400,
      intervalMs: 3400,
      shots: 3,
      spreadDeg: 14,
      speed: 210,
    },
    // Shuttle runs: paired aimed shots from the frame's shoulders, each
    // origin marked by a pulsing loom-knot for the full 400 ms.
    shuttles: {
      firstDelayMs: 3200,
      intervalMs: 4200,
      offsetPx: 88, // the shoulders sit this far either side of the core
      speed: 225,
    },
    // Phase 1+: a slow 8-way radial off the core (frame down = enraged).
    radial: {
      firstDelayMs: 5200,
      intervalMs: 5600,
      count: 8,
      speed: 105,
    },
  },
  payout: { shards: 50, score: 1100 },
  // Phase 1 = the frame's fall, phase 2 = half the core (the standard
  // armour/core rule — the exposed-core cycles are the fight's rhythm).
  phases: { thresholds: phaseThresholds(10, 26) },
};
// MIRROR SENTINEL (v5-M8 task 3, DESIGN): a crystal shield in front
// REFLECTS wrong-hue shots back down at the player as SLOW bullets (the
// hue rule's one honest exception); matching hits crack it (12 hp) and its
// hue changes on a 700 ms telegraph. The core (24 hp) is locked gray while
// the shield lives and exposed when it falls. Phases: 0 shielded →
// 1 CRACKED (the hue cycle speeds up) → 2 core (the count/frac-gated
// mirrorPhaseThresholds the Boss entity rescales to the real part hp).
BOSS_DEFS.mirror = {
  id: 'mirror',
  name: 'MIRROR SENTINEL',
  // Part hp BEFORE loop scaling (DESIGN: shield 12, core 24).
  shield: { hp: 12 },
  core: { hp: 24 },
  layout: {
    topRatio: 0.17,
    swayRatio: 0.14,
    swayMax: 84,
    swayPeriodMs: 7800,
    bobAmp: 6,
    bobPeriodMs: 3000,
    shieldOffsetY: 52, // the shield plate rides this far in FRONT of the core
  },
  attacks: {
    // The sentinel's fan: an aimed 3-shot from the front (fair-aim cone
    // keeps it dodgeable at 390 wide).
    fan: {
      firstDelayMs: 2000,
      intervalMs: 3000,
      shots: 3,
      spreadDeg: 14,
      speed: 215,
    },
    // Phase 2 (the core is exposed): a slow 8-way ring off the core —
    // wide gaps, half the Twin Gate's speed.
    radial: {
      firstDelayMs: 5000,
      intervalMs: 5400,
      count: 8,
      speed: 105,
    },
  },
  payout: { shards: 55, score: 1200 },
  // Phase 1 = the shield's first crack (the fraction one spent hp lands
  // on — mirrorPhaseThresholds), phase 2 = the shield's fall (the full
  // core over the total). The core is locked while the shield lives, so
  // the plain monotone frac rule reads it (Boss.checkPhase).
  phases: {
    rule: 'mirror',
    thresholds: mirrorPhaseThresholds(12, 24),
  },
};
// COIL SERPENT (v5-M8 task 3, DESIGN): a segmented body (7 segments,
// alternating hues, 4 hp each) winds across the field on a sine coil; the
// HEAD (16 hp, the core part) is the weak point and only takes damage
// once the segment directly BEHIND it is broken. The serpent speeds up as
// it shortens (coilSpeedMul). Phases from the segments remaining:
// 0 fresh body → 1 ≤ 4 segments → 2 the head exposed (the count-gated
// rule the Boss entity runs, eclipse precedent).
BOSS_DEFS.coil = {
  id: 'coil',
  name: 'COIL SERPENT',
  segments: { count: COIL_SEGMENT_COUNT, hp: COIL_SEGMENT_HP },
  core: { hp: COIL_HEAD_HP }, // the head
  // The winding path: a slow sway across the upper field, the links
  // lagging the head by trailGapMs each. The bob never dips the body
  // below maxYRatio of the field — the path cannot camp the ship row.
  path: {
    topRatio: 0.16, // the head's baseline height (field ratio)
    swayRatio: 0.3, // sway amplitude as a field-width fraction...
    swayMax: 118, // ...capped in px
    swayPeriodMs: 6400,
    bobAmp: 26,
    maxYRatio: 0.5, // no part of the body sinks below this field ratio
    trailGapMs: 430, // each link lags the one ahead by this long
  },
  attacks: {
    // The head's aimed pair (fair-aim cone).
    fan: {
      firstDelayMs: 2200,
      intervalMs: 2600,
      shots: 2,
      spreadDeg: 10,
      speed: 230,
    },
    // Phase 1+: the tail SPITS slow bullets straight down (telegraphed).
    spit: {
      firstDelayMs: 4000,
      intervalMs: 4600,
      speed: 150,
    },
  },
  payout: { shards: 60, score: 1300 },
  // The declared thresholds (docs + bar-pip contract); the fight gates on
  // the segment count (coilPhaseIndex).
  phases: {
    rule: 'coil',
    thresholds: coilPhaseThresholds(COIL_SEGMENT_HP, COIL_HEAD_HP),
  },
};
// THE CONDUCTOR (v5-M8 task 4, DESIGN): its volleys LAND ON THE
// SOUNDTRACK'S BAR LINES — the scheduler's clock (getBarBeat) drives the
// whole fight, shown by a visible metronome glow that carries the timing
// with the music MUTED (an internal musical clock at def.grid.bpm takes
// over only when no scheduler runs at all). The shield (14 hp) changes
// hue every 2 bars ON THE GRID, telegraphed; the core (24 hp) is locked
// while the shield lives. Phases: 0 shielded (a fan every 2 bars) →
// 1 ENRAGED, the first crack (a volley EVERY bar) → 2 the core (every
// bar + a slow radial every 4th). Attacks have no intervals — the bar
// grid IS the clock (conductorVolleyPattern maps bar → pattern).
BOSS_DEFS.conductor = {
  id: 'conductor',
  name: 'THE CONDUCTOR',
  // Part hp BEFORE loop scaling (DESIGN: shield 14 cycling, core 24).
  shield: { hp: 14, hueCycleBars: CONDUCTOR_HUE_CYCLE_BARS },
  core: { hp: 24 },
  // The internal clock's tempo — ONLY the fallback for when the music
  // scheduler is not running; the scheduler's own bar grid is primary.
  grid: { bpm: CONDUCTOR_FALLBACK_BPM },
  layout: {
    topRatio: 0.17,
    swayRatio: 0.14,
    swayMax: 84,
    swayPeriodMs: 7800,
    bobAmp: 6,
    bobPeriodMs: 3000,
    shieldOffsetY: 52, // the score shield rides in FRONT of the baton core
  },
  attacks: {
    // Every pattern fires ON a bar line (no intervals: the grid is the
    // clock). All obey the fair-fire rules (aimed shots ride the
    // chokepoint; the curtain's gap is 76 wide and SLOWER than the
    // Warden's sweep; the radial is half the Twin Gate's speed).
    fan: { shots: 3, spreadDeg: 14, speed: 215 },
    curtain: { spacing: 54, gapHalfWidth: 38, speed: 165 },
    radial: { count: 8, speed: 100 },
    // The telegraph floor (DESIGN ≥ 400 ms); the entity widens it to a
    // full beat when the tempo allows (conductorTellMs).
    tellMs: CONDUCTOR_MIN_TELL_MS,
  },
  // DESIGN v5-M8 payout curve (the last of the five).
  payout: { shards: 65, score: 1400 },
  // Phase 1 = the shield's FIRST crack (ENRAGED), phase 2 = the shield's
  // fall (the core exposed) — the mirror rule's shape; the core is locked
  // while the shield lives, so the monotone frac rule reads it.
  phases: {
    rule: 'conductor',
    thresholds: conductorPhaseThresholds(14, 24),
  },
};

/**
 * v5-M8: the ?boss=<key> debug keys → boss ids (src/urlOptions.js reads
 * the param; this table keeps the key names pure and unit-testable).
 */
export const BOSS_KEY_TO_ID = Object.freeze({
  twin: 'twinGate',
  warden: 'warden',
  queen: 'hiveQueen',
  eclipse: 'eclipse',
  loom: 'loom',
  mirror: 'mirror',
  coil: 'coil',
  conductor: 'conductor',
});

/**
 * The wave whose rotation slot a boss id owns (waveForBossId('eclipse')
 * = 20), or null for an unknown id — the ?boss= seam starts a run AT
 * that wave.
 * @param {string} id a BOSS_ROTATION id
 * @returns {?number}
 */
export function waveForBossId(id) {
  const i = BOSS_ROTATION.indexOf(id);
  return i < 0 ? null : (i + 1) * 5;
}

/** Standard Roman numerals (1–3999), greedy over the classic table. */
const ROMAN_TABLE = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
  [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

/**
 * The Roman numeral for n (1–3999; clamped, 0 or junk → null).
 * @param {number} n
 * @returns {?string}
 */
export function romanNumeral(n) {
  const v = Math.floor(n);
  if (!Number.isFinite(v) || v < 1 || v > 3999) return null;
  let rest = v;
  let out = '';
  for (const [value, numeral] of ROMAN_TABLE) {
    while (rest >= value) {
      out += numeral;
      rest -= value;
    }
  }
  return out;
}

/**
 * The hint line for a boss wave, or null for a non-boss wave (and
 * defensively for a rotation id with no hint). Pure so the WARNING card
 * and the tests read the same table.
 * @param {number} wave
 * @returns {?string}
 */
export function bossHintForWave(wave) {
  const id = bossIdForWave(wave);
  return id == null ? null : (BOSS_HINTS[id] ?? null);
}

/**
 * The loop suffix for a boss wave, or null while the first rotation runs.
 * Uses the SAME loop rule as the hp scaling (bossLoopForWave — 0 for
 * waves 5..40, 1 for 45..80, ...), so the card name and the hp always
 * agree: from wave 45 on the suffix is the loop number + 1 in Roman
 * numerals ("TWIN GATE II", "HIVE QUEEN II", ...).
 * @param {number} wave
 * @returns {?string} null, 'II', 'III', ...
 */
export function bossLoopSuffix(wave) {
  const loop = bossLoopForWave(wave);
  return loop < 1 ? null : romanNumeral(loop + 1);
}

/**
 * The card name for a boss wave: the def's name plus the loop suffix from
 * the second rotation on ("TWIN GATE", then "TWIN GATE II" at wave 45),
 * or null for a non-boss wave.
 * @param {number} wave
 * @returns {?string}
 */
export function bossNameForWave(wave) {
  const def = bossForWave(wave);
  if (!def) return null;
  const suffix = bossLoopSuffix(wave);
  return suffix == null ? def.name : `${def.name} ${suffix}`;
}

/**
 * Is this wave a boss wave? Boss waves are the multiples of 5 from wave 5
 * on (DESIGN: every 5th wave).
 * @param {number} wave 1-based wave number
 * @returns {boolean}
 */
export function isBossWave(wave) {
  const n = Math.floor(wave);
  return Number.isFinite(n) && n >= 5 && n % 5 === 0;
}

/**
 * The 0-based boss appearance index for a wave (wave/5 - 1), or -1 for a
 * non-boss wave.
 * @param {number} wave
 * @returns {number}
 */
export function bossIndexForWave(wave) {
  if (!isBossWave(wave)) return -1;
  return Math.floor(wave) / 5 - 1;
}

/**
 * The full-rotation loop a boss wave belongs to: 0 for waves 5..40 (the
 * eight-boss rotation of v5-M8), 1 for 45..80, ... (DESIGN: each loop
 * adds +60% hp since v5-M3).
 * @param {number} wave
 * @returns {number} 0 for non-boss waves and the first rotation
 */
export function bossLoopForWave(wave) {
  const i = bossIndexForWave(wave);
  return i < 0 ? 0 : Math.floor(i / BOSS_ROTATION.length);
}

/**
 * The boss id for a wave, or null for a non-boss wave.
 * @param {number} wave
 * @returns {?string}
 */
export function bossIdForWave(wave) {
  const i = bossIndexForWave(wave);
  return i < 0 ? null : BOSS_ROTATION[i % BOSS_ROTATION.length];
}

/**
 * The boss definition for a wave, or null for a non-boss wave (and for an
 * unknown rotation id — defensive: the scene must never crash on a typo).
 * @param {number} wave
 * @returns {?object}
 */
export function bossForWave(wave) {
  const id = bossIdForWave(wave);
  return id == null ? null : (BOSS_DEFS[id] ?? null);
}

/**
 * The full hp multiplier for a boss fight (v5-M3 DESIGN "Bosses get much
 * more HP, every time"):
 * `1.6 × 1.35^bossesPassed × (1 + 0.60 × (loop − 1))`, loop 1-based (the
 * first rotation is loop 1; loop < 1 clamps to 1, giving the ×1 loop term).
 * The scene tracks bossesPassed (bosses the run has already passed) and
 * passes the 1-based loop (bossLoopForWave(wave) + 1).
 * @param {number} [bossesPassed=0] bosses the run already beat
 * @param {number} [loop=1] 1-based rotation loop (1 = first rotation)
 * @returns {number}
 */
export function bossHpMul(bossesPassed = 0, loop = 1) {
  const passed = Math.max(0, Math.floor(bossesPassed) || 0);
  const l = Math.max(1, Math.floor(loop) || 1);
  return BOSS_BASE_HP_MUL
    * Math.pow(1 + BOSS_PASSED_HP_STEP, passed)
    * (1 + BOSS_LOOP_HP_STEP * (l - 1));
}

/**
 * The hp multiplier for a boss wave. DESIGN v3-M6: loop scaling only (the
 * v5-M3 bossesPassed term rides bossHpMul, which the scene composes). +60%
 * per completed rotation loop (v5-M3, was +30%): wave 45 is the first Twin
 * Gate of loop 2 and lands at ×1.6, wave 85 starts loop 3 at ×2.2.
 * @param {number} wave
 * @returns {number} 1 for non-boss waves and the first rotation
 */
export function bossLoopScale(wave) {
  const i = bossIndexForWave(wave);
  if (i < 0) return 1;
  const loops = Math.floor(i / BOSS_ROTATION.length);
  return 1 + BOSS_LOOP_HP_STEP * loops;
}

/**
 * A part's hp after loop scaling (rounded, never below 1): 12 pylons at
 * ×1.6 land on 19, the 20 hp core on 32.
 * @param {number} baseHp the def's unscaled hp
 * @param {number} loopScale from bossLoopScale (or bossHpMul once the scene
 *   composes the bossesPassed term into it)
 * @returns {number}
 */
export function partHpFor(baseHp, loopScale) {
  return Math.max(1, Math.round(baseHp * loopScale));
}

/**
 * A radial pattern's angles in DEGREES, 0 = straight down, growing toward
 * +x (screen right): `count` evenly spaced angles covering the full circle,
 * rotated by `offsetDeg`. Pure so tests pin the geometry.
 * @param {number} count bullets in the ring (>= 1)
 * @param {number} [offsetDeg=0] ring rotation in degrees
 * @returns {number[]} angles in degrees, length `count`
 */
export function radialAngles(count, offsetDeg = 0) {
  const n = Math.max(1, Math.floor(count));
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(offsetDeg + (i * 360) / n);
  }
  return out;
}

/**
 * The ring rotation for radial ring `ringIndex` of a `count`-bullet ring:
 * each ring turns half a step, so consecutive 12-rings interleave instead
 * of re-firing the same gaps.
 * @param {number} ringIndex 0-based ring counter
 * @param {number} count bullets per ring
 * @returns {number} offset in degrees
 */
export function radialOffsetDeg(ringIndex, count) {
  const n = Math.max(1, Math.floor(count));
  return (((Math.floor(ringIndex) % 2) + 2) % 2) * (180 / n);
}

/**
 * The aim offset in degrees for ONE shot of a volley: a fan centred on the
 * aim, `spreadDeg` to each side (shot 1 of 3 at 9° gives -9, shot 2 gives
 * 0, shot 3 gives +9).
 * @param {number} shotIndex 0-based shot within the volley
 * @param {number} shotCount shots in the volley (>= 1)
 * @param {number} spreadDeg half-width of the fan in degrees
 * @returns {number} the offset in degrees for `shotIndex`
 */
export function volleyOffsetDeg(shotIndex, shotCount, spreadDeg) {
  const n = Math.max(1, Math.floor(shotCount));
  if (n === 1) return 0;
  const i = Math.min(Math.max(0, Math.floor(shotIndex)), n - 1);
  return (i / (n - 1) - 0.5) * 2 * spreadDeg;
}

/**
 * The hue for hue-alternating mechanics at step `index`: even steps are
 * MAGENTA, odd steps CYAN (negative indices count from magenta too).
 * @param {number} index step counter
 * @returns {number} HUE_MAGENTA or HUE_CYAN
 */
export function alternateHue(index) {
  const i = Math.floor(index);
  return (((i % 2) + 2) % 2) === 0 ? HUE_MAGENTA : HUE_CYAN;
}

/**
 * The Hive Queen's armour segment hues around the core: `count` steps of
 * the alternation (4 segments = M, C, M, C — DESIGN v3-M6).
 * @param {number} count segment count (>= 0)
 * @returns {number[]} hues, one per segment
 */
export function segmentHuesFor(count) {
  const n = Math.max(0, Math.floor(count));
  const out = [];
  for (let i = 0; i < n; i++) out.push(alternateHue(i));
  return out;
}

/**
 * The Warden shield's hue for shield cycle `cycleIndex` (DESIGN: the
 * shield cycles magenta/cyan every 2 s while it is up).
 * @param {number} cycleIndex 0-based recolor counter
 * @returns {number} HUE_MAGENTA or HUE_CYAN
 */
export function shieldCycleHue(cycleIndex) {
  return alternateHue(cycleIndex);
}

/**
 * The hue-swap state of the Hive Queen core `elapsedMs` into its swap
 * schedule: `swaps` swaps have landed, the CURRENT hue is alternateHue
 * (swaps), and once the last `warningMs` of the interval is reached the
 * colour-warning flash runs until the swap lands at `msToSwap` ms.
 * @param {number} elapsedMs ms since the swap schedule started
 * @param {number} intervalMs full swap interval (DESIGN: 3000)
 * @param {number} warningMs flash length before each swap (DESIGN: 700)
 * @returns {{swaps: number, hueIndex: number, nextHueIndex: number,
 *   warning: boolean, msToSwap: number}}
 */
export function hueSwapState(elapsedMs, intervalMs, warningMs) {
  const interval = Math.max(1, Math.floor(intervalMs));
  const e = Math.max(0, Math.floor(elapsedMs));
  const swaps = Math.floor(e / interval);
  const inCycle = e - swaps * interval;
  const warnStart = interval - Math.max(0, Math.floor(warningMs));
  return {
    swaps,
    hueIndex: swaps % 2,
    nextHueIndex: (swaps + 1) % 2,
    warning: inCycle >= warnStart,
    msToSwap: interval - inCycle,
  };
}

/**
 * The Warden sweep wall's gap centre for volley `volleyIndex`: a triangle
 * wave ping-ponging between x0 and x1 so the gap crosses the field and
 * comes back every `volleysPerSweep` walls (pure — tests pin the walk).
 * @param {number} volleyIndex 0-based volley counter
 * @param {number} x0 left bound of the gap centre
 * @param {number} x1 right bound of the gap centre
 * @param {number} volleysPerSweep walls for one full crossing
 * @returns {number} the gap centre x in [x0, x1]
 */
export function sweepGapCenter(volleyIndex, x0, x1, volleysPerSweep) {
  const lo = Math.min(x0, x1);
  const hi = Math.max(x0, x1);
  const span = Math.max(1, hi - lo);
  const legs = Math.max(1, Math.floor(volleysPerSweep / 2));
  const k = Math.floor(volleyIndex);
  const pos = ((k % (2 * legs)) + 2 * legs) % (2 * legs);
  const t = pos < legs ? pos / legs : 1 - (pos - legs) / legs;
  return lo + t * span;
}

/**
 * The bullet x positions of one Warden sweep wall: `spacing` apart across
 * [x0, x1] with every position within `gapHalfWidth` of the gap centre
 * left open (the moving gap the player stands in).
 * @param {number} x0 wall start x
 * @param {number} x1 wall end x
 * @param {number} spacing px between bullets
 * @param {number} gapCenter the gap centre for this volley
 * @param {number} gapHalfWidth half the open span around the centre
 * @returns {number[]} bullet x positions, ascending
 */
export function sweepWallXs(x0, x1, spacing, gapCenter, gapHalfWidth) {
  const step = Math.max(8, Math.floor(spacing));
  const out = [];
  for (let x = x0; x <= x1 + 0.001; x += step) {
    if (Math.abs(x - gapCenter) < gapHalfWidth) continue;
    out.push(x);
  }
  return out;
}

/**
 * The ACTUAL open span of a sweep wall around its gap centre: the interval
 * between the nearest bullet left of the centre and the nearest one right
 * of it (clamped to the wall bounds when a side has no bullet). This is the
 * gap the player really stands in — the exclusion zone is
 * `gapHalfWidth`, but the bullets sit on a `spacing` grid, so the real
 * opening varies from 2*gapHalfWidth up to 2*gapHalfWidth+spacing
 * (averaging ~96 px on the def's 52/34 numbers). v4-M11: the telegraph
 * LANE and NOTCH are drawn at exactly this width, so the marker always
 * matches the bullets. Pure so tests pin the geometry.
 * @param {number} x0 wall start x
 * @param {number} x1 wall end x
 * @param {number} spacing px between bullets
 * @param {number} gapCenter the gap centre for this volley
 * @param {number} gapHalfWidth half the open span around the centre
 * @returns {{left: number, right: number, width: number}}
 */
export function sweepGapSpan(x0, x1, spacing, gapCenter, gapHalfWidth) {
  const xs = sweepWallXs(x0, x1, spacing, gapCenter, gapHalfWidth);
  let left = x0;
  let right = x1;
  for (const x of xs) {
    if (x <= gapCenter) left = x;
    else { right = x; break; }
  }
  return { left, right, width: right - left };
}

/**
 * The x positions of the TWO columns a falling-column event rains on:
 * ADJACENT pairs rotating through the fixed fractions (0+1, 2+3, 4+0, ...)
 * so every column gets hit within three events (DESIGN: fixed positions).
 * @param {number} eventIndex 0-based column-event counter
 * @param {number} fieldX playfield left edge
 * @param {number} fieldWidth playfield width
 * @param {number[]} [fractions] the fixed column x ratios (def default)
 * @returns {number[]} two absolute x positions
 */
export function columnXsForEvent(eventIndex, fieldX, fieldWidth,
  fractions = [0.18, 0.34, 0.5, 0.66, 0.82]) {
  const n = fractions.length;
  const start = ((Math.floor(eventIndex) * 2) % n + n) % n;
  return [start, (start + 1) % n]
    .map((i) => fieldX + fractions[i] * fieldWidth);
}

/**
 * Velocities aimed from (fromX, fromY) at (toX, toY) at `speed`, each
 * rotated by the matching entry of `offsetDegs`. Speed is preserved (the
 * EnemyBullets fair-shot chokepoint still clamps aimed shots into the cone
 * and the fire line — this is direction math only).
 * @param {number} fromX
 * @param {number} fromY
 * @param {number} toX
 * @param {number} toY
 * @param {number[]} offsetDegs one rotation per velocity
 * @param {number} speed px/s
 * @returns {Array<{vx: number, vy: number}>}
 */
export function offsetAimVelocities(fromX, fromY, toX, toY, offsetDegs, speed) {
  const base = Math.atan2(toX - fromX, toY - fromY); // 0 = straight down
  return offsetDegs.map((deg) => {
    const a = base + (deg * Math.PI) / 180;
    return { vx: Math.sin(a) * speed, vy: Math.cos(a) * speed };
  });
}
