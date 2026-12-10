// v5-M8 Task 2: the PURE mechanics of ECLIPSE and THE LOOM (DESIGN
// "v5-M8" bosses 1-2). No Phaser, no DOM — every formula the two boss
// entities run lives here so Node can pin it (tests/v5bosses.test.js).
//
// ECLIPSE — two orbs (M and C) orbit a shared center; only the FRONT orb
// takes damage (wrong-hue AND any-hue shots pass through the back orb);
// they swap front/back on a telegraphed clock. Phase 1 is a slow single-
// orb duel, phase 2 speeds the swaps and adds radial bursts, phase 3
// MERGES the orbs into one flickering core (hp = the sum of the remaining
// part hp) firing alternating-hue pulses.
//
// THE LOOM — threads of slow bullets stretch across the field in both
// hues; a MATCHING shot cuts a thread and opens a gap; the core is exposed
// while ≥ 3 threads are cut; cut threads re-grow 6 s after their cut. The
// frame's hp is spent by cuts (1 hp per cut), and the phase thresholds
// follow the frame → core cycle (phaseThresholds in bosses.js).

import { HUE_MAGENTA, HUE_CYAN } from './hues.js';

// --- ECLIPSE ----------------------------------------------------------------

/**
 * The swap TELEGRAPH length (ms). The wind-up shimmer + the incoming
 * orb's brightening run for this long before every front/back swap —
 * ≥ 400 ms so the dodge/retarget window is fair on a phone (DESIGN v5-M8:
 * every attack telegraphs ≥ 400 ms).
 */
export const ECLIPSE_SWAP_TELEGRAPH_MS = 600;
/** The swap cadence per phase (ms): phase 1 duels slowly, phase 2 rushes. */
export const ECLIPSE_SWAP_INTERVAL_MS = [6000, 2500];
/** How long the orbs take to slide through each other at a swap (ms). */
export const ECLIPSE_SWAP_CROSS_MS = 450;

/**
 * The eclipse swap telegraph state for an instant: is a swap being
 * telegraphed right now, and how far through the wind-up are we. Pure —
 * deadline-based like every boss clock (pause-shifted loop timestamps).
 * @param {number} nowMs scene time in ms
 * @param {?number} swapAtMs the deadline of the coming swap (null = none)
 * @param {number} [telegraphMs=ECLIPSE_SWAP_TELEGRAPH_MS]
 * @returns {{active: boolean, progress: number}} progress 0..1 over the
 *   telegraph window (0 before it opens, 1 once the swap has landed)
 */
export function eclipseSwapTelegraph(nowMs, swapAtMs,
    telegraphMs = ECLIPSE_SWAP_TELEGRAPH_MS) {
  if (swapAtMs === null || swapAtMs === undefined
      || !Number.isFinite(nowMs)) {
    return { active: false, progress: 0 };
  }
  const tel = Math.max(1, telegraphMs);
  const start = swapAtMs - tel;
  if (nowMs < start) return { active: false, progress: 0 };
  if (nowMs >= swapAtMs) return { active: false, progress: 1 };
  return { active: true, progress: (nowMs - start) / tel };
}

/**
 * The eclipse PHASE thresholds (v5-M8): two descending fractions of the
 * TOTAL part hp. Phase 2 (faster swaps + radial bursts) opens once the
 * orb pair has taken a quarter of its combined hp; phase 3 (the MERGE)
 * opens when the first orb falls — the second entry is the fraction that
 * fall lands on with the standing orb untouched (the surviving orb + the
 * core over the total; a chipped survivor lands lower still). The merge
 * itself is gated on the orb COUNT, not the fraction
 * (eclipsePhaseForFrac), so a spread-out chip at both orbs can never
 * trigger it early.
 * @param {number} orbEachHp one orb's (unscaled or scaled) hp
 * @param {number} coreHp the core's hp
 * @returns {[number, number]} descending thresholds in (0, 1)
 */
export function eclipsePhaseThresholds(orbEachHp, coreHp) {
  const o = Math.max(0, Number(orbEachHp) || 0);
  const c = Math.max(0, Number(coreHp) || 0);
  const total = 2 * o + c;
  if (total <= 0) return [0, 0];
  const t1 = (1.5 * o + c) / total; // the orb pair a quarter spent
  const t2 = (o + c) / total; // the first orb's fall (standing orb fresh)
  return [t1, t2];
}

/**
 * The eclipse phase index for an instant: 0 while both orbs fight and the
 * pair is fresh, 1 once the pair has taken its quarter (faster swaps +
 * radial bursts), 2 the moment ANY orb falls — the merge phase. Pure.
 * @param {number} frac remaining part hp / total max hp (0..1)
 * @param {number} orbsAlive how many orbs are still standing (0..2)
 * @param {number} t1 the phase-2 threshold (eclipsePhaseThresholds[0])
 * @returns {number} 0-based phase index
 */
export function eclipsePhaseForFrac(frac, orbsAlive, t1) {
  if ((Number(orbsAlive) || 0) <= 1) return 2; // an orb fell: the merge
  const f = Number.isFinite(frac) ? frac : 0;
  return f <= (Number(t1) || 0) ? 1 : 0;
}

/**
 * The merged core's hp once the orbs collapse into it (phase 3): the SUM
 * of the remaining part hp — the fallen orb contributes what it had left
 * (0), the standing orb and the core contribute theirs. Pure.
 * @param {number} orbHp the standing orb's remaining hp
 * @param {number} otherOrbHp the fallen orb's remaining hp
 * @param {number} coreHp the core's remaining hp
 * @returns {number} the merged core's hp (never negative)
 */
export function eclipseMergeHp(orbHp, otherOrbHp, coreHp) {
  const pos = (x) => Math.max(0, Number(x) || 0);
  return pos(orbHp) + pos(otherOrbHp) + pos(coreHp);
}

// --- THE LOOM ----------------------------------------------------------------

/** Threads stretched across the field (DESIGN: both hues, ≥ 3 cuttable). */
export const LOOM_THREAD_COUNT = 4;
/** The core is exposed while at least this many threads are cut. */
export const LOOM_EXPOSE_CUTS = 3;
/** A cut thread re-grows this long after its cut (ms, DESIGN). */
export const LOOM_REGROW_MS = 6000;
/** Frame hp spent by each cut (the frame is ONLY hurt by cuts). */
export const LOOM_FRAME_DAMAGE_PER_CUT = 1;

/**
 * The thread hues around the loom: alternating MAGENTA and CYAN starting
 * with magenta — the same read as every alternating-hue part in the game.
 * @param {number} [count=LOOM_THREAD_COUNT]
 * @returns {number[]} hue values
 */
export function loomThreadHues(count = LOOM_THREAD_COUNT) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const out = [];
  for (let i = 0; i < n; i += 1) {
    out.push(i % 2 === 0 ? HUE_MAGENTA : HUE_CYAN);
  }
  return out;
}

/**
 * The exposure predicate (DESIGN): the loom's core is exposed while at
 * least `required` threads are cut. Pure.
 * @param {number} cutCount threads currently cut
 * @param {number} [required=LOOM_EXPOSE_CUTS]
 * @returns {boolean}
 */
export function loomCoreExposed(cutCount, required = LOOM_EXPOSE_CUTS) {
  const need = Math.max(1, Math.floor(Number(required) || LOOM_EXPOSE_CUTS));
  return (Number(cutCount) || 0) >= need;
}

/**
 * The thread CUT COUNT: how many of a loom's threads are cut right now.
 * Threads are plain state records ({ cut: boolean, ... }); a regrown or
 * re-woven thread simply carries cut false. Pure.
 * @param {Array<{cut: boolean}>} threads
 * @returns {number}
 */
export function loomCutCount(threads) {
  if (!Array.isArray(threads)) return 0;
  return threads.filter((t) => t && t.cut).length;
}

/**
 * When a thread cut at `cutAtMs` re-grows (ms, loop clock). Pure.
 * @param {number} cutAtMs the scene time of the cut
 * @param {number} [regrowMs=LOOM_REGROW_MS]
 * @returns {number}
 */
export function loomNextRegrowAt(cutAtMs, regrowMs = LOOM_REGROW_MS) {
  const at = Number(cutAtMs) || 0;
  const r = Number(regrowMs);
  return at + (Number.isFinite(r) ? Math.max(0, r) : LOOM_REGROW_MS);
}
// --- MIRROR SENTINEL (v5-M8 Task 3) -----------------------------------------
//
// A crystal shield in front REFLECTS WRONG-HUE shots back down at the
// player as slow, dodgeable bullets — the hue rule's one honest exception
// (wrong-hue normally just passes through). MATCHING hits crack the
// shield (12 hp); its hue changes on a 700 ms telegraph. The core (24 hp)
// sits behind the shield, locked (gray) while it lives and exposed the
// moment it falls. Phases: 0 shielded → 1 CRACKED (the shield's first
// crack: the hue cycle speeds up) → 2 core.

/**
 * The shield hue-change TELEGRAPH (ms, DESIGN): the shield's rim glows
 * the NEXT hue for this long before every recolor — ≥ 400 ms so the
 * re-flip is fair on a phone.
 */
export const MIRROR_HUE_TELEGRAPH_MS = 700;
/**
 * The shield hue cycle per phase (ms): phase 0 cycles slowly, phase 1
 * (CRACKED) cycles FASTER — the chosen "cracked" escalation (DESIGN
 * allows regen or faster shifts; faster shifts keep the phase monotone).
 */
export const MIRROR_SHIELD_CYCLE_MS = [3400, 2100];
/**
 * The REFLECTED bullet's speed (px/s). Slow by contract: a wrong-hue shot
 * turned into a threat the player can still read and step around at
 * 390 wide (enemy shots run 185–265; this is less than half).
 */
export const MIRROR_REFLECT_SPEED = 120;

/** v5-M8 review fix: at most this many live reflected bullets at once. */
export const MIRROR_MAX_REFLECTS = 8;
/** The fairness ceiling: a reflected bullet may never outrun this. */
export const MIRROR_MAX_REFLECT_SPEED = 150;

/**
 * The shield's hue for hue-cycle `cycle` (0 = magenta, alternating M/C —
 * the same read as every alternating-hue part in the game). Pure.
 * @param {number} cycle
 * @returns {number} hue
 */
export function mirrorShieldHue(cycle) {
  const c = Math.abs(Math.floor(Number(cycle) || 0));
  return c % 2 === 0 ? HUE_MAGENTA : HUE_CYAN;
}

/**
 * The shield's hue-cycle length for a phase (ms): the cracked phase
 * (1) cycles faster than the shielded phase (0). Pure.
 * @param {number} phase 0-based boss phase index
 * @returns {number} cycle ms
 */
export function mirrorShieldCycleMs(phase) {
  const p = Math.min(Math.max(Math.floor(Number(phase) || 0), 0),
    MIRROR_SHIELD_CYCLE_MS.length - 1);
  return MIRROR_SHIELD_CYCLE_MS[p];
}

/**
 * The MIRROR's phase thresholds (v5-M8): fractions of the TOTAL part hp,
 * descending. The phases are 0 shielded → 1 CRACKED → 2 core: the crack
 * opens phase 1 the first hp of the shield is spent — the fraction the
 * fight lands on is (total − 1) / total (one point of any size, which is
 * why the thresholds are RESCALED to the fight's rounded part hp like
 * phaseThresholdsRescaled does) — and the shield's fall opens phase 2 at
 * the full core over the total. Because the core is locked while the
 * shield lives, the remaining-hp fraction can only pass t2 with the
 * shield actually down, so the plain monotone frac rule reads it. Pure.
 * @param {number} shieldHp the shield's (scaled) max hp
 * @param {number} coreHp the core's (scaled) max hp
 * @returns {[number, number]} descending thresholds in (0, 1)
 */
export function mirrorPhaseThresholds(shieldHp, coreHp) {
  const s = Math.max(0, Number(shieldHp) || 0);
  const c = Math.max(0, Number(coreHp) || 0);
  const total = s + c;
  if (total <= 0) return [0, 0];
  return [(total - 1) / total, c / total];
}

/**
 * A wrong-hue shot's REFLECTED velocity: aimed from the shield at the
 * player, but only MIRROR_REFLECT_SPEED fast (the slow, readable threat
 * the DESIGN asks for — never faster than MIRROR_MAX_REFLECT_SPEED). A
 * degenerate/hostile geometry degrades to straight down. Pure.
 * @param {number} bx shield x
 * @param {number} by shield y
 * @param {number} px player x
 * @param {number} py player y
 * @param {number} [speed=MIRROR_REFLECT_SPEED]
 * @returns {{vx: number, vy: number}}
 */
export function mirrorReflectVelocity(bx, by, px, py,
    speed = MIRROR_REFLECT_SPEED) {
  const sp = Math.min(Math.max(Number(speed) || MIRROR_REFLECT_SPEED, 1),
    MIRROR_MAX_REFLECT_SPEED);
  const dx = Number(px) - Number(bx);
  const dy = Number(py) - Number(by);
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy <= 0)) {
    return { vx: 0, vy: sp }; // straight down (also the fair-aim default)
  }
  const len = Math.hypot(dx, dy);
  return { vx: (dx / len) * sp, vy: (dy / len) * sp };
}

/**
 * The shield hue-change telegraph for an instant (same shape as the
 * eclipse swap telegraph): active while the 700 ms window before the
 * recolor is running. Pure (deadline-based, pause-shifted clocks).
 * @param {number} nowMs scene time
 * @param {?number} changeAtMs the recolor deadline (null = none)
 * @param {number} [telegraphMs=MIRROR_HUE_TELEGRAPH_MS]
 * @returns {{active: boolean, progress: number}}
 */
export function mirrorHueTelegraph(nowMs, changeAtMs,
    telegraphMs = MIRROR_HUE_TELEGRAPH_MS) {
  return eclipseSwapTelegraph(nowMs, changeAtMs, telegraphMs);
}

// --- COIL SERPENT (v5-M8 Task 3) ---------------------------------------------
//
// A long segmented body (7 segments, alternating hues, 4 hp each) winding
// across the field on a sine coil; the HEAD (16 hp) is the weak point and
// only takes damage once the segment directly BEHIND it is broken. The
// serpent speeds up as it shortens (pure ramp below). Phases come from
// the segments remaining: 0 fresh body → 1 the body down to ≤ 4 → 2 the
// head exposed.

/** The body length (DESIGN: 7 segments). */
export const COIL_SEGMENT_COUNT = 7;
/** One segment's hp (DESIGN: 4). */
export const COIL_SEGMENT_HP = 4;
/** The head's hp (DESIGN: 16). */
export const COIL_HEAD_HP = 16;
/**
 * The speed ramp's reach: the coil's path phase advances this much FASTER
 * (a fraction) with the whole body gone — full length 1×, one segment
 * left 1 + 0.6·(6/7) ≈ 1.51×, the head alone at 1.6×.
 */
export const COIL_SPEED_RAMP = 0.6;
/** Phase 1 opens once this many segments (or fewer) remain. */
export const COIL_PHASE1_ALIVE = 4;

/**
 * The segment hues along the body: alternating MAGENTA and CYAN starting
 * with magenta (index 0 = the segment directly BEHIND the head). Pure.
 * @param {number} [count=COIL_SEGMENT_COUNT]
 * @returns {number[]} hue values
 */
export function coilSegmentHues(count = COIL_SEGMENT_COUNT) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const out = [];
  for (let i = 0; i < n; i += 1) {
    out.push(i % 2 === 0 ? HUE_MAGENTA : HUE_CYAN);
  }
  return out;
}

/**
 * The serpentine SPEED ramp (pure, DESIGN): the path-phase multiplier
 * from the segments remaining — 1× at full length, rising to
 * 1 + COIL_SPEED_RAMP with the body gone. The serpent speeds up as it
 * shortens; hostile counts clamp into [0, total].
 * @param {number} segmentsAlive segments still on the body
 * @param {number} [total=COIL_SEGMENT_COUNT]
 * @returns {number} multiplier ≥ 1
 */
export function coilSpeedMul(segmentsAlive, total = COIL_SEGMENT_COUNT) {
  const t = Math.max(0, Math.floor(Number(total) || 0));
  if (t <= 0) return 1;
  const alive = Math.min(Math.max(Math.floor(Number(segmentsAlive) || 0), 0), t);
  return 1 + COIL_SPEED_RAMP * ((t - alive) / t);
}

/**
 * The head's immunity rule (DESIGN): the head only takes damage once the
 * segment DIRECTLY BEHIND it is broken. `behindHp` is that segment's hp
 * (segments are ordered from the head back); a hostile/non-finite hp
 * stays LOCKED (safe default — never opens the head by accident). Pure.
 * @param {number} behindHp the behind segment's hp
 * @returns {boolean} true = the head is vulnerable
 */
export function coilHeadVulnerable(behindHp) {
  const hp = Number.isFinite(Number(behindHp)) ? Number(behindHp) : 1;
  return hp <= 0;
}

/**
 * The coil PHASE index from the fight state (DESIGN: phases from the
 * segments remaining): 2 once the head is exposed, 1 once ≤
 * COIL_PHASE1_ALIVE segments remain, 0 while the full body winds. Pure;
 * callers keep it monotone (both inputs only ever advance).
 * @param {number} segmentsAlive segments still standing
 * @param {boolean} headVulnerable the behind segment is broken
 * @returns {number} 0-based phase index
 */
export function coilPhaseIndex(segmentsAlive, headVulnerable) {
  if (headVulnerable === true) return 2;
  const alive = Math.floor(Number(segmentsAlive) || 0);
  return alive <= COIL_PHASE1_ALIVE ? 1 : 0;
}

/**
 * The coil def's DECLARED phase thresholds (documentation + the bar's
 * pip contract; the fight gates on the segment COUNT via coilPhaseIndex,
 * the eclipse precedent): t1 = the fraction the phase-1 cut lands on
 * (the `at`-th segment's fall: `at` segments + the head remain), t2 =
 * the full core over the total. Pure.
 * @param {number} segmentHp one segment's (unscaled) hp
 * @param {number} headHp the head's hp
 * @param {number} [count=COIL_SEGMENT_COUNT]
 * @param {number} [at=COIL_PHASE1_ALIVE]
 * @returns {[number, number]} descending thresholds in (0, 1)
 */
export function coilPhaseThresholds(segmentHp, headHp,
    count = COIL_SEGMENT_COUNT, at = COIL_PHASE1_ALIVE) {
  const s = Math.max(0, Number(segmentHp) || 0);
  const h = Math.max(0, Number(headHp) || 0);
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const total = n * s + h;
  if (total <= 0) return [0, 0];
  const atN = Math.min(Math.max(Math.floor(Number(at) || 0), 0), n);
  return [(atN * s + h) / total, h / total];
}

/**
 * One point on the serpent's coil path (pure): the winding curve every
 * body link rides — a slow sway across the field with a lissajous bob,
 * the whole link set lagging the head by `lag` radians each. Bounded by
 * construction: |x − cx| ≤ ampX and |y − baseY| ≤ bobAmp, so the path
 * can never camp the ship row (the anchors clamp baseY/bobAmp into the
 * upper field). Deterministic — no rng anywhere.
 * @param {number} phase the head's path phase (radians)
 * @param {number} lag this link's lag behind the head (radians)
 * @param {number} cx field centre x
 * @param {number} ampX sway amplitude (px)
 * @param {number} baseY the path's baseline y
 * @param {number} bobAmp bob amplitude (px)
 * @returns {{x: number, y: number}}
 */
export function coilPathPoint(phase, lag, cx, ampX, baseY, bobAmp) {
  const p = (Number(phase) || 0) - (Number(lag) || 0);
  return {
    x: cx + Math.sin(p) * (Number(ampX) || 0),
    y: baseY + Math.sin(p * 1.7 + 1.3) * (Number(bobAmp) || 0),
  };
}

// --- THE CONDUCTOR (v5-M8 Task 4) ---------------------------------------------
//
// Its volleys LAND ON THE SOUNDTRACK'S BAR LINES, shown by a visible
// metronome glow that carries the timing even with the music MUTED: the
// grid is read from the scheduler's clock (window seam getBarBeat in
// src/audio/Music.js), never from audible output, and falls back to an
// internal musical clock at the def's bpm when the scheduler is not
// running. The shield changes hue every 2 bars ON THE GRID, telegraphed
// by a rim ring in the incoming hue. Phases (pure thresholds below):
// 0 shielded → 1 ENRAGED (the first shield crack: denser on-beat
// volleys) → 2 the core (volleys every bar, a slow radial every 4th).
// No rng anywhere — the grid is musical time, ?seed=-deterministic.

/**
 * Steps (16th notes) per bar — the same grid the music engine schedules on
 * (src/logic/music.js STEPS_PER_BAR), restated so the boss math stays in
 * this file's vocabulary.
 */
export const CONDUCTOR_STEPS_PER_BAR = 16;
/** DESIGN: the shield changes hue every this many bars, on the grid. */
export const CONDUCTOR_HUE_CYCLE_BARS = 2;
/**
 * The hue-change telegraph (ms): the shield's rim glows the NEXT hue for
 * this long before every 2-bar recolor — ≥ 400 ms so the re-flip is fair
 * on a phone (DESIGN v5-M8).
 */
export const CONDUCTOR_HUE_TELL_MS = 600;
/** The fair-fire floor for any telegraph (DESIGN: every attack ≥ 400 ms). */
export const CONDUCTOR_MIN_TELL_MS = 400;
/**
 * The internal clock's bpm, used ONLY when the music scheduler is not
 * running at all (no gesture / no audio) — the def mirrors the theme's
 * tempo (src/logic/soundtrack.js conductor) so the two grids agree.
 */
export const CONDUCTOR_FALLBACK_BPM = 132;

/**
 * The shield's hue for hue STEP `step` (one step per 2 bars): alternating
 * MAGENTA and CYAN — the same read as every alternating-hue part. Pure.
 * @param {number} step 0-based hue step (floor of bar / 2)
 * @returns {number} hue
 */
export function conductorShieldHue(step) {
  const s = Math.abs(Math.floor(Number(step) || 0));
  return s % 2 === 0 ? HUE_MAGENTA : HUE_CYAN;
}

/**
 * The shield's hue step for an absolute bar of the grid: the hue changes
 * every CONDUCTOR_HUE_CYCLE_BARS bars, ON the grid (DESIGN). Pure.
 * @param {number} bar absolute 0-based bar
 * @returns {number} 0-based hue step
 */
export function conductorHueStepForBar(bar) {
  const b = Math.floor(Number(bar) || 0);
  return Math.floor(b / CONDUCTOR_HUE_CYCLE_BARS);
}

/**
 * The CONDUCTOR's phase thresholds: same structural rule as MIRROR's —
 * phase 1 (ENRAGED) opens on the shield's FIRST spent hp, phase 2 (the
 * core) opens on the shield's fall (the full core over the total). The
 * core is locked while the shield lives, so the plain monotone frac rule
 * (phaseIndexForFrac) reads it. Pure.
 * @param {number} shieldHp the shield's (scaled) max hp
 * @param {number} coreHp the core's (scaled) max hp
 * @returns {[number, number]} descending thresholds in (0, 1)
 */
export function conductorPhaseThresholds(shieldHp, coreHp) {
  return mirrorPhaseThresholds(shieldHp, coreHp);
}

/**
 * The musical grid position for a (fractional) step count since the
 * track's step 0: the absolute BAR and the step within it. Works for
 * both grid sources — the scheduler's clock (getBarBeat) and the
 * internal fallback clock — so the boss runs one code path either way.
 * Pure.
 * @param {number} posSteps steps since step 0 (fractional; 16th notes)
 * @param {number} [stepsPerBar=CONDUCTOR_STEPS_PER_BAR]
 * @returns {{bar: number, stepInBar: number}}
 */
export function conductorGridFromSteps(posSteps,
    stepsPerBar = CONDUCTOR_STEPS_PER_BAR) {
  const spb = Math.max(1, Math.floor(Number(stepsPerBar)
    || CONDUCTOR_STEPS_PER_BAR));
  const p = Math.max(0, Number(posSteps) || 0);
  const bar = Math.floor(p / spb);
  return { bar, stepInBar: p - bar * spb };
}

/**
 * Milliseconds from a grid position to the NEXT bar line (the downbeat
 * the next volley would land on). Pure.
 * @param {{bar: number, stepInBar: number}} grid a grid position
 * @param {number} barMs one bar's length in ms
 * @returns {number} ms to the next bar line (0..barMs)
 */
export function conductorMsToLine(grid, barMs) {
  const bm = Number(barMs);
  if (!Number.isFinite(bm) || bm <= 0 || !grid) return Infinity;
  const stepMs = bm / CONDUCTOR_STEPS_PER_BAR;
  const stepInBar = Math.min(Math.max(0, Number(grid.stepInBar) || 0),
    CONDUCTOR_STEPS_PER_BAR);
  return (CONDUCTOR_STEPS_PER_BAR - stepInBar) * stepMs;
}

/**
 * The volley telegraph length for a tempo: ONE BEAT, never under the
 * fair-fire floor (DESIGN: every attack telegraphs ≥ 400 ms — at the
 * boss tempos a beat is ~430–455 ms, so the tell is a whole beat on the
 * grid; slower tempos clamp up to the floor). Pure.
 * @param {number} barMs one bar's length in ms
 * @returns {number} tell length in ms (≥ CONDUCTOR_MIN_TELL_MS)
 */
export function conductorTellMs(barMs, minMs = CONDUCTOR_MIN_TELL_MS) {
  const bm = Number(barMs);
  const beat = Number.isFinite(bm) && bm > 0 ? bm / 4 : 0;
  const floorMs = Number.isFinite(Number(minMs)) && Number(minMs) > 0
    ? Number(minMs) : CONDUCTOR_MIN_TELL_MS;
  return Math.max(CONDUCTOR_MIN_TELL_MS, beat, floorMs);
}

/**
 * The volley PATTERN for an absolute bar of the grid and the fight's
 * phase — the bar→attack mapping the whole fight runs on:
 * - phase 0 (shielded): an aimed FAN every 2 bars (the calm waltz);
 * - phase 1 (ENRAGED, the first crack): a volley EVERY bar — the fan on
 *   even bars, a gapped CURTAIN of slow straight-down shots on odd ones;
 * - phase 2 (the core): every bar, plus a slow 8-way RADIAL every 4th
 *   bar (bar % 4 === 3) — the densest on-beat pattern.
 * Returns null for a bar with no volley. Deterministic — no rng. Pure.
 * @param {number} bar absolute 0-based bar
 * @param {number} phase 0-based boss phase index
 * @returns {?string} 'fan' | 'curtain' | 'radial' | null
 */
export function conductorVolleyPattern(bar, phase) {
  const b = Math.floor(Number(bar) || 0);
  const p = Math.min(Math.max(Math.floor(Number(phase) || 0), 0), 2);
  if (p <= 0) return b % 2 === 0 ? 'fan' : null;
  if (p === 1) return b % 2 === 0 ? 'fan' : 'curtain';
  if (b % 4 === 3) return 'radial';
  return b % 2 === 0 ? 'fan' : 'curtain';
}

/**
 * Milliseconds from a grid position to the next SHIELD-HUE change (the
 * next bar whose hue step differs — every CONDUCTOR_HUE_CYCLE_BARS
 * bars). Infinity once the shield is gone (callers pass grid null) or
 * the bar is hostile. Pure.
 * @param {{bar: number, stepInBar: number}} grid a grid position
 * @param {number} barMs one bar's length in ms
 * @returns {number} ms to the recolor downbeat
 */
export function conductorMsToHueChange(grid, barMs) {
  if (!grid) return Infinity;
  const bm = Number(barMs);
  if (!Number.isFinite(bm) || bm <= 0) return Infinity;
  const b = Math.floor(Number(grid.bar) || 0);
  const changeBar = (conductorHueStepForBar(b) + 1)
    * CONDUCTOR_HUE_CYCLE_BARS;
  const barsAway = changeBar - b; // 1..CONDUCTOR_HUE_CYCLE_BARS
  return conductorMsToLine(grid, bm) + (barsAway - 1) * bm;
}

/**
 * The metronome's bar pulse for a grid position: 1 exactly on the bar
 * line, decaying to 0 across the bar (one smooth sweep — the visible
 * metronome, never a strobe, Reduced-Flashing safe). Pure.
 * @param {{bar: number, stepInBar: number}} grid a grid position
 * @returns {number} 0..1
 */
export function conductorBarPulse(grid) {
  if (!grid) return 0;
  const stepInBar = Math.min(Math.max(0, Number(grid.stepInBar) || 0),
    CONDUCTOR_STEPS_PER_BAR);
  const frac = stepInBar / CONDUCTOR_STEPS_PER_BAR;
  return Math.pow(1 - frac, 2);
}
