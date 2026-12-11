// v5-M8 Task 2: the PURE mechanics of ECLIPSE and THE LOOM
// (src/logic/v5bosses.js) — swap timing, the merge hp, the count-gated
// phase rule, the thread cut counts, the exposure predicate and the
// re-grow clock. No Phaser, no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ECLIPSE_SWAP_TELEGRAPH_MS, ECLIPSE_SWAP_INTERVAL_MS, ECLIPSE_SWAP_CROSS_MS,
  eclipseSwapTelegraph, eclipsePhaseThresholds, eclipsePhaseForFrac,
  eclipseMergeHp,
  LOOM_THREAD_COUNT, LOOM_EXPOSE_CUTS, LOOM_REGROW_MS,
  loomThreadHues, loomCoreExposed, loomCutCount, loomNextRegrowAt,
  MIRROR_HUE_TELEGRAPH_MS, MIRROR_SHIELD_CYCLE_MS, MIRROR_REFLECT_SPEED,
  MIRROR_MAX_REFLECT_SPEED, mirrorShieldHue, mirrorShieldCycleMs,
  mirrorPhaseThresholds, mirrorReflectVelocity, mirrorHueTelegraph,
  COIL_SEGMENT_COUNT, COIL_SEGMENT_HP, COIL_HEAD_HP, COIL_SPEED_RAMP,
  COIL_PHASE1_ALIVE, coilSegmentHues, coilSpeedMul, coilHeadVulnerable,
  coilPhaseIndex, coilPhaseThresholds, coilPathPoint,
  CONDUCTOR_STEPS_PER_BAR, CONDUCTOR_HUE_CYCLE_BARS, CONDUCTOR_HUE_TELL_MS,
  CONDUCTOR_MIN_TELL_MS, conductorShieldHue, conductorHueStepForBar,
  conductorGridFromSteps, conductorMsToLine, conductorMsToHueChange,
  conductorTellMs, conductorVolleyPattern, conductorBarPulse,
  conductorPhaseThresholds,
} from '../src/logic/v5bosses.js';
import { BOSS_DEFS, phasePipFractions } from '../src/logic/bosses.js';
import { HUE_MAGENTA, HUE_CYAN } from '../src/logic/hues.js';

// --- ECLIPSE: the swap telegraph (≥ 400 ms, the fair-fire contract) --------

test('eclipse swap telegraph: quiet before, active during, done at the swap', () => {
  const tel = ECLIPSE_SWAP_TELEGRAPH_MS;
  assert.ok(tel >= 400, 'the swap telegraph must be ≥ 400 ms (DESIGN)');
  // Nothing before the window opens.
  assert.deepEqual(eclipseSwapTelegraph(1000, 5000), { active: false, progress: 0 });
  assert.equal(eclipseSwapTelegraph(5000 - tel - 1, 5000).active, false);
  // The window itself: progress ramps 0 → 1 across it.
  const mid = eclipseSwapTelegraph(5000 - tel / 2, 5000);
  assert.equal(mid.active, true);
  assert.ok(Math.abs(mid.progress - 0.5) < 1e-9);
  assert.equal(eclipseSwapTelegraph(5000 - tel, 5000).active, true); // opens exactly at the start
  assert.equal(eclipseSwapTelegraph(5000 - 1, 5000).active, true);
  // Once the swap lands: no longer telegraphing (progress 1 = landed).
  const done = eclipseSwapTelegraph(5000, 5000);
  assert.equal(done.active, false);
  assert.equal(done.progress, 1);
  // Hostile inputs never throw.
  assert.deepEqual(eclipseSwapTelegraph(NaN, null), { active: false, progress: 0 });
  assert.deepEqual(eclipseSwapTelegraph(100, undefined), { active: false, progress: 0 });
});

test('the swap cadence is slow in the duel and fast once phase 2 opens', () => {
  assert.equal(ECLIPSE_SWAP_INTERVAL_MS.length, 2);
  assert.ok(ECLIPSE_SWAP_INTERVAL_MS[1] < ECLIPSE_SWAP_INTERVAL_MS[0],
    'phase 2 swaps FASTER than the phase-1 duel');
  assert.ok(ECLIPSE_SWAP_TELEGRAPH_MS < ECLIPSE_SWAP_INTERVAL_MS[1],
    'even the fast cadence leaves a calm beat between swaps');
  assert.ok(ECLIPSE_SWAP_CROSS_MS >= 0);
});

// --- ECLIPSE: the count-gated phase rule ------------------------------------

test('eclipsePhaseThresholds: phase 2 at a quarter of the orb pair spent, merge at the first fall', () => {
  // Orbs 14+14, core 22 (DESIGN): total 50. A quarter of the pair = 7 hp
  // → remaining 43/50; the first orb's fall → remaining 36/50; the merge
  // fraction the def declares = (surviving orb + core) / total.
  const [t1, t2] = eclipsePhaseThresholds(14, 22);
  assert.ok(Math.abs(t1 - 43 / 50) < 1e-9);
  assert.ok(Math.abs(t2 - 36 / 50) < 1e-9);
  assert.ok(t1 > t2 && t2 > 0 && t1 < 1);
  // Hostile inputs degrade safely.
  assert.deepEqual(eclipsePhaseThresholds(0, 0), [0, 0]);
  assert.deepEqual(eclipsePhaseThresholds(NaN, -5), [0, 0]);
});

test('eclipsePhaseForFrac: 0 while fresh, 1 at the quarter, 2 the moment ANY orb falls', () => {
  const [t1] = eclipsePhaseThresholds(14, 22);
  // Both orbs up, above the threshold: the duel.
  assert.equal(eclipsePhaseForFrac(1, 2, t1), 0);
  // The pair spent its quarter: faster swaps + radial bursts.
  assert.equal(eclipsePhaseForFrac(t1, 2, t1), 1);
  assert.equal(eclipsePhaseForFrac(t1 - 0.01, 2, t1), 1);
  // ANY orb down → the merge, whatever the fraction says (a spread chip
  // that dropped the fraction past t1 WITHOUT killing an orb can never
  // fake the merge; a kill always opens it).
  assert.equal(eclipsePhaseForFrac(0.99, 1, t1), 2);
  assert.equal(eclipsePhaseForFrac(t1 - 0.001, 1, t1), 2);
  assert.equal(eclipsePhaseForFrac(0.4, 0, t1), 2);
  // Hostile fraction degrades like phaseIndexForFrac's (0 = depleted →
  // phase 1 while both orbs live; it never crashes).
  assert.equal(eclipsePhaseForFrac(NaN, 2, t1), 1);
});

test('the eclipse def declares the count-gated thresholds (phase 3 = the merge)', () => {
  const def = BOSS_DEFS.eclipse;
  assert.equal(def.phases.rule, 'eclipse');
  const [t1, t2] = def.phases.thresholds;
  assert.ok(Math.abs(t1 - eclipsePhaseThresholds(14, 22)[0]) < 1e-9);
  // t2 is the fraction the merge lands on (surviving orb + core over the
  // total) — the bar pip contract for the merge section.
  assert.ok(Math.abs(t2 - 36 / 50) < 1e-9);
  // The bar pips still mark the orb→core section boundary and the core's
  // halfway mark (the generic section rule).
  const pips = phasePipFractions(def);
  assert.equal(pips.length, 2);
  assert.ok(Math.abs(pips[0] - 28 / 50) < 1e-9);
  assert.ok(Math.abs(pips[1] - (28 + 11) / 50) < 1e-9);
  assert.ok(pips[0] < pips[1]);
});

test('eclipseMergeHp: the merged core is the SUM of the remaining part hp', () => {
  // The standing orb contributes its remaining hp, the fallen orb 0, the
  // core its own — the merge never loses or invents hp.
  assert.equal(eclipseMergeHp(9, 0, 22), 31);
  assert.equal(eclipseMergeHp(14, 0, 22), 36);
  // Hostile inputs clamp to the positive sum.
  assert.equal(eclipseMergeHp(-3, NaN, 22), 22);
  assert.equal(eclipseMergeHp(0, 0, 0), 0);
});

// --- THE LOOM: threads, cuts, exposure, re-grow ------------------------------

test('loomThreadHues alternate M, C starting with magenta', () => {
  assert.deepEqual(loomThreadHues(4),
    [HUE_MAGENTA, HUE_CYAN, HUE_MAGENTA, HUE_CYAN]);
  assert.deepEqual(loomThreadHues(0), []);
  assert.equal(BOSS_DEFS.loom.threads.count, LOOM_THREAD_COUNT);
});

test('loomCoreExposed: the core opens at ≥ 3 cut threads and closes below', () => {
  assert.equal(LOOM_EXPOSE_CUTS, 3); // DESIGN: three cuts expose the core
  assert.equal(loomCoreExposed(0), false);
  assert.equal(loomCoreExposed(2), false);
  assert.equal(loomCoreExposed(3), true);
  assert.equal(loomCoreExposed(4), true);
  // The re-grow closing threads back under the line re-locks the core —
  // the predicate is a pure function of the count, nothing else.
  assert.equal(loomCoreExposed(loomCutCount([{ cut: true }, { cut: true },
    { cut: true }, { cut: false }])), true);
  assert.equal(loomCoreExposed(loomCutCount([{ cut: true }, { cut: true },
    { cut: false }, { cut: false }])), false);
  // Hostile counts degrade.
  assert.equal(loomCoreExposed(NaN), false);
  assert.equal(loomCutCount(null), 0);
  assert.equal(loomCutCount([null, { cut: 'yes' }]), 1); // truthy cut counts
});

test('loomNextRegrowAt: a cut re-grows 6 s later (DESIGN), hostile-safe', () => {
  assert.equal(LOOM_REGROW_MS, 6000);
  assert.equal(loomNextRegrowAt(1000), 7000);
  assert.equal(loomNextRegrowAt(1000, 0), 1000);
  assert.equal(loomNextRegrowAt(NaN), 6000);
  assert.equal(BOSS_DEFS.loom.cut.regrowMs, LOOM_REGROW_MS);
});

test('the loom def pins the cut → exposure → re-grow contract', () => {
  const def = BOSS_DEFS.loom;
  assert.equal(def.cut.exposeAt, LOOM_EXPOSE_CUTS);
  assert.equal(def.cut.regrowMs, LOOM_REGROW_MS);
  assert.equal(def.cut.frameDamagePerCut, 1);
  // More threads than the exposure line: cutting all of them stays
  // exposed (the predicate counts, it never caps).
  assert.ok(def.threads.count > def.cut.exposeAt);
  // The phases follow the frame → core cycle: phase 1 at the frame's
  // fall (the full core over the total), phase 2 at half the core.
  const [t1, t2] = def.phases.thresholds;
  assert.ok(Math.abs(t1 - 26 / 36) < 1e-9);
  assert.ok(Math.abs(t2 - 13 / 36) < 1e-9);
  const pips = phasePipFractions(def);
  assert.equal(pips.length, 2);
  assert.ok(Math.abs(pips[0] - 10 / 36) < 1e-9); // the frame→core boundary
});
// --- MIRROR SENTINEL: the shield, the reflect and the crack gate -----------

test('mirror shield hue: M, C alternating by cycle; the cycle clock per phase', () => {
  assert.equal(mirrorShieldHue(0), HUE_MAGENTA);
  assert.equal(mirrorShieldHue(1), HUE_CYAN);
  assert.equal(mirrorShieldHue(2), HUE_MAGENTA);
  assert.equal(mirrorShieldHue(-1), HUE_CYAN); // hostile-safe alternation
  // The cracked phase (1) cycles FASTER than the shielded phase (0) —
  // the chosen "cracked" escalation, and a faster cycle never drops
  // below the 700 ms telegraph (the read stays fair).
  assert.ok(MIRROR_SHIELD_CYCLE_MS[1] < MIRROR_SHIELD_CYCLE_MS[0]);
  assert.equal(mirrorShieldCycleMs(0), MIRROR_SHIELD_CYCLE_MS[0]);
  assert.equal(mirrorShieldCycleMs(1), MIRROR_SHIELD_CYCLE_MS[1]);
  assert.equal(mirrorShieldCycleMs(2), MIRROR_SHIELD_CYCLE_MS[1]); // clamped
  assert.ok(mirrorShieldCycleMs(1) > MIRROR_HUE_TELEGRAPH_MS);
  assert.ok(MIRROR_HUE_TELEGRAPH_MS >= 400,
    'the hue telegraph must be ≥ 400 ms (DESIGN)');
});

test('mirrorPhaseThresholds: crack at the first spent hp, core phase at the shield fall', () => {
  // Shield 12 + core 24 (DESIGN, unscaled): the first crack lands at
  // 35/36 remaining; the shield's fall at 24/36. Descending, in (0, 1).
  const [t1, t2] = mirrorPhaseThresholds(12, 24);
  assert.ok(Math.abs(t1 - 35 / 36) < 1e-9);
  assert.ok(Math.abs(t2 - 24 / 36) < 1e-9);
  assert.ok(t1 > t2 && t2 > 0 && t1 < 1);
  // Rescaled to the fight's ROUNDED part hp (x1.6: shield 19, core 38):
  // the crack opens at 56/57 — the beat still fires on the FIRST point.
  const [r1, r2] = mirrorPhaseThresholds(19, 38);
  assert.ok(Math.abs(r1 - 56 / 57) < 1e-9);
  assert.ok(Math.abs(r2 - 38 / 57) < 1e-9);
  // Hostile inputs degrade safely.
  assert.deepEqual(mirrorPhaseThresholds(0, 0), [0, 0]);
  assert.deepEqual(mirrorPhaseThresholds(NaN, -5), [0, 0]);
});

test('the crack → core reading works through the plain frac rule (no count gate needed)', () => {
  // The core is LOCKED while the shield lives, so the fraction can only
  // pass t2 with the shield actually down: a monotone frac read is the
  // whole phase rule. Simulate the unscaled fight (12 + 24 = 36).
  const [t1, t2] = mirrorPhaseThresholds(12, 24);
  const idx = (remaining) => {
    let i = 0;
    if (remaining / 36 <= t1) i += 1;
    if (remaining / 36 <= t2) i += 1;
    return i;
  };
  assert.equal(idx(36), 0); // untouched: shielded
  assert.equal(idx(35), 1); // the first crack: CRACKED
  assert.equal(idx(25), 1); // one shield hp left, core untouched
  // The shield's fall (24 remaining = the full core) opens the core
  // phase — and the core can only be chipped below that once it is
  // down, so every fraction ≤ t2 is a core-phase fraction.
  assert.equal(idx(24), 2);
  assert.equal(idx(13), 2);
  assert.equal(idx(0), 2); // the core spent
});

test('mirror reflect velocity: slow, aimed at the player, fair-capped', () => {
  assert.ok(MIRROR_REFLECT_SPEED < MIRROR_MAX_REFLECT_SPEED);
  assert.ok(MIRROR_REFLECT_SPEED <= 140,
    'reflected bullets stay well under the 185+ enemy shots');
  // From straight above: straight down at the reflect speed.
  const v = mirrorReflectVelocity(200, 250, 200, 800);
  assert.ok(Math.abs(v.vx) < 1e-9);
  assert.ok(Math.abs(v.vy - MIRROR_REFLECT_SPEED) < 1e-9);
  // Angled at the player: the SAME slow speed, direction kept — the
  // magnitude never grows, so no reflection can outrun the contract.
  const a = mirrorReflectVelocity(100, 200, 350, 700);
  assert.ok(Math.abs(Math.hypot(a.vx, a.vy) - MIRROR_REFLECT_SPEED) < 1e-9);
  assert.ok(a.vx > 0 && a.vy > 0); // down and to the player's side
  // A hostile request can never exceed the fairness ceiling.
  const fast = mirrorReflectVelocity(0, 0, 10, 10, 9999);
  assert.ok(Math.hypot(fast.vx, fast.vy) <= MIRROR_MAX_REFLECT_SPEED + 1e-9);
  // Degenerate geometry (the player above / on the shield) → straight down.
  assert.deepEqual(mirrorReflectVelocity(100, 500, 100, 100),
    { vx: 0, vy: MIRROR_REFLECT_SPEED });
  assert.deepEqual(mirrorReflectVelocity(NaN, 0, 0, 0).vy !== undefined, true);
});

test('mirrorHueTelegraph: quiet before, active during, done at the recolor', () => {
  const tel = MIRROR_HUE_TELEGRAPH_MS;
  assert.equal(mirrorHueTelegraph(1000, 5000).active, false);
  const mid = mirrorHueTelegraph(5000 - tel / 2, 5000);
  assert.equal(mid.active, true);
  assert.ok(Math.abs(mid.progress - 0.5) < 1e-9);
  assert.equal(mirrorHueTelegraph(5000, 5000).progress, 1);
  assert.deepEqual(mirrorHueTelegraph(NaN, null), { active: false, progress: 0 });
});

test('the mirror def pins the DESIGN contract', () => {
  const def = BOSS_DEFS.mirror;
  assert.equal(def.shield.hp, 12); // DESIGN: the shield cracks at 12
  assert.equal(def.core.hp, 24); // DESIGN: the core is 24
  assert.equal(def.phases.rule, 'mirror');
  const [t1, t2] = def.phases.thresholds;
  assert.ok(Math.abs(t1 - 35 / 36) < 1e-9);
  assert.ok(Math.abs(t2 - 24 / 36) < 1e-9);
  assert.deepEqual(def.payout, { shards: 55, score: 1200 });
});

// --- COIL SERPENT: the body, the head gate and the speed ramp ---------------

test('coilSegmentHues alternate M, C from the segment behind the head', () => {
  assert.deepEqual(coilSegmentHues(7),
    [HUE_MAGENTA, HUE_CYAN, HUE_MAGENTA, HUE_CYAN,
      HUE_MAGENTA, HUE_CYAN, HUE_MAGENTA]);
  assert.deepEqual(coilSegmentHues(0), []);
  assert.equal(BOSS_DEFS.coil.segments.count, COIL_SEGMENT_COUNT);
  assert.equal(BOSS_DEFS.coil.segments.hp, COIL_SEGMENT_HP);
  assert.equal(BOSS_DEFS.coil.core.hp, COIL_HEAD_HP);
});

test('coilSpeedMul: 1x at full length, rising to 1+ramp as the body falls', () => {
  assert.equal(coilSpeedMul(7), 1); // the full body: no ramp yet
  assert.equal(coilSpeedMul(0), 1 + COIL_SPEED_RAMP); // the body gone
  // Monotone: fewer segments is never slower (DESIGN: it speeds up).
  let prev = -1;
  for (let alive = 7; alive >= 0; alive -= 1) {
    const m = coilSpeedMul(alive);
    assert.ok(m > prev);
    prev = m;
  }
  // The ramp stays in a readable band (never a teleport-speed coil).
  assert.ok(coilSpeedMul(1) < 1.7);
  // Hostile counts clamp into [0, total].
  assert.equal(coilSpeedMul(-3), 1 + COIL_SPEED_RAMP);
  assert.equal(coilSpeedMul(99), 1);
  assert.equal(coilSpeedMul(3, 0), 1);
});

test('coilHeadVulnerable: the head opens ONLY when the behind segment breaks', () => {
  assert.equal(coilHeadVulnerable(4), false); // the segment lives
  assert.equal(coilHeadVulnerable(1), false);
  assert.equal(coilHeadVulnerable(0), true); // broken: the head is open
  // A hostile/non-finite hp stays LOCKED — the head never opens by
  // accident (safe default).
  assert.equal(coilHeadVulnerable(NaN), false);
});

test('coilPhaseIndex: phases come from the segments remaining (and the head)', () => {
  assert.equal(coilPhaseIndex(7, false), 0); // the fresh body
  assert.equal(coilPhaseIndex(5, false), 0);
  assert.equal(coilPhaseIndex(4, false), 1); // the body down to four
  assert.equal(coilPhaseIndex(1, false), 1);
  assert.equal(coilPhaseIndex(7, true), 2); // the head exposed: the end
  assert.equal(coilPhaseIndex(0, true), 2);
  assert.equal(COIL_PHASE1_ALIVE, 4);
});

test('coilPathPoint: bounded by its amplitudes and deterministic', () => {
  // The path never leaves its box — the anchors clamp the box into the
  // upper field, so the body cannot camp the ship row.
  for (let i = 0; i < 50; i += 1) {
    const p = coilPathPoint(i * 0.7, 1.3, 195, 118, 180, 26);
    assert.ok(Math.abs(p.x - 195) <= 118 + 1e-9);
    assert.ok(Math.abs(p.y - 180) <= 26 + 1e-9);
  }
  // Deterministic: the same inputs give the same point (?seed= free).
  assert.deepEqual(coilPathPoint(2.5, 0.4, 195, 118, 180, 26),
    coilPathPoint(2.5, 0.4, 195, 118, 180, 26));
  // Hostile inputs never throw and never NaN.
  const junk = coilPathPoint(NaN, NaN, 0, 0, 0, 0);
  assert.ok(Number.isFinite(junk.x) && Number.isFinite(junk.y));
});

test('the coil def + thresholds pin the DESIGN contract', () => {
  const def = BOSS_DEFS.coil;
  const [t1, t2] = coilPhaseThresholds(4, 16, 7, 4);
  assert.equal(def.phases.rule, 'coil');
  assert.ok(Math.abs(t1 - 32 / 44) < 1e-9); // the ≤4-segment cut
  assert.ok(Math.abs(t2 - 16 / 44) < 1e-9); // the full head over the total
  assert.ok(def.phases.thresholds.every((t, i) =>
    Math.abs(t - [t1, t2][i]) < 1e-9));
  assert.deepEqual(def.payout, { shards: 60, score: 1300 });
  assert.ok(def.path.maxYRatio <= 0.6,
    'the coil body must stay out of the ship row');
});

// --- THE CONDUCTOR: the bar-grid mechanics (v5-M8 Task 4) -------------------

test('the shield hue changes every 2 bars, alternating M/C, on the grid', () => {
  assert.equal(CONDUCTOR_HUE_CYCLE_BARS, 2);
  assert.equal(conductorShieldHue(0), HUE_MAGENTA);
  assert.equal(conductorShieldHue(1), HUE_CYAN);
  assert.equal(conductorShieldHue(2), HUE_MAGENTA);
  // The bar→step mapping: bars 0-1 share step 0, bars 2-3 step 1, ...
  assert.equal(conductorHueStepForBar(0), 0);
  assert.equal(conductorHueStepForBar(1), 0);
  assert.equal(conductorHueStepForBar(2), 1);
  assert.equal(conductorHueStepForBar(3), 1);
  assert.equal(conductorHueStepForBar(4), 2);
  // The hue on even hue steps is always magenta (the recolor lands on
  // the 2-bar boundary itself — conductorHueStepForBar is a floor).
  for (let bar = 0; bar < 16; bar += 1) {
    const hue = conductorShieldHue(conductorHueStepForBar(bar));
    assert.equal(hue, (Math.floor(bar / 2) % 2 === 0) ? HUE_MAGENTA : HUE_CYAN);
  }
});

test('the grid position: bar + step within, from fractional steps', () => {
  const g0 = conductorGridFromSteps(0);
  assert.deepEqual(g0, { bar: 0, stepInBar: 0 });
  const g = conductorGridFromSteps(16 * 3 + 5.5);
  assert.equal(g.bar, 3);
  assert.ok(Math.abs(g.stepInBar - 5.5) < 1e-9);
  // Hostile inputs degrade safely (never negative, never NaN).
  assert.deepEqual(conductorGridFromSteps(NaN), { bar: 0, stepInBar: 0 });
  assert.deepEqual(conductorGridFromSteps(-40), { bar: 0, stepInBar: 0 });
});

test('ms to the next bar line: one bar exactly after a line, 0 across one', () => {
  const barMs = 1818.18; // 132 bpm
  assert.ok(Math.abs(conductorMsToLine({ bar: 0, stepInBar: 0 }, barMs)
    - barMs) < 1e-6, 'a fresh line still waits a full bar for the NEXT one');
  assert.equal(conductorMsToLine({ bar: 0, stepInBar: 16 }, barMs), 0);
  assert.ok(Math.abs(conductorMsToLine({ bar: 2, stepInBar: 8 }, barMs)
    - barMs / 2) < 1e-6);
  assert.equal(conductorMsToLine(null, barMs), Infinity);
});

test('the volley telegraph is a whole beat and never under 400 ms', () => {
  // The conductor theme's 132 bpm bar (1818 ms): a beat is ~455 ms.
  assert.ok(Math.abs(conductorTellMs(1818.18) - 454.5) < 1);
  // A fast tempo's shorter beat clamps UP to the fair-fire floor.
  assert.equal(conductorTellMs(1000), CONDUCTOR_MIN_TELL_MS);
  assert.ok(CONDUCTOR_MIN_TELL_MS >= 400, 'DESIGN: every attack ≥ 400 ms');
  // A def's own floor rides along when it is larger.
  assert.equal(conductorTellMs(1000, 500), 500);
});

test('the bar→volley mapping: denser patterns as the phases open', () => {
  // Phase 0 (shielded): a fan every 2 bars, odd bars calm.
  assert.equal(conductorVolleyPattern(0, 0), 'fan');
  assert.equal(conductorVolleyPattern(1, 0), null);
  assert.equal(conductorVolleyPattern(2, 0), 'fan');
  assert.equal(conductorVolleyPattern(3, 0), null);
  // Phase 1 (ENRAGED): a volley EVERY bar — fan even, curtain odd.
  for (let bar = 0; bar < 8; bar += 1) {
    assert.equal(conductorVolleyPattern(bar, 1),
      bar % 2 === 0 ? 'fan' : 'curtain');
  }
  // Phase 2 (the core): every bar, plus a radial every 4th bar.
  assert.equal(conductorVolleyPattern(0, 2), 'fan');
  assert.equal(conductorVolleyPattern(1, 2), 'curtain');
  assert.equal(conductorVolleyPattern(3, 2), 'radial');
  assert.equal(conductorVolleyPattern(7, 2), 'radial');
  for (let bar = 0; bar < 16; bar += 1) {
    assert.ok(['fan', 'curtain', 'radial'].includes(conductorVolleyPattern(bar, 2)),
      'phase 2 never rests a bar');
  }
  // Hostile bars/phases never throw and stay in the vocabulary.
  for (const bar of [NaN, -3, 1e9]) {
    for (const phase of [NaN, -1, 9]) {
      const p = conductorVolleyPattern(bar, phase);
      assert.ok(p === null || ['fan', 'curtain', 'radial'].includes(p));
    }
  }
});

test('the hue-change clock counts to the next 2-bar boundary', () => {
  const barMs = 1800;
  // Bar 0, quarter into the bar: the change lands at the bar-2 line —
  // one full bar away plus the remainder of this one.
  const ms = conductorMsToHueChange({ bar: 0, stepInBar: 4 }, barMs);
  assert.ok(Math.abs(ms - (barMs * 2 - barMs / 4)) < 1e-6);
  // Bar 1, on the line: exactly one bar to the boundary.
  assert.equal(conductorMsToHueChange({ bar: 1, stepInBar: 0 }, barMs), barMs);
  // Bar 3: the next boundary is bar 4.
  assert.ok(conductorMsToHueChange({ bar: 3, stepInBar: 0 }, barMs) <= barMs);
  assert.equal(conductorMsToHueChange(null, barMs), Infinity);
});

test('the metronome pulse peaks ON the bar line and decays across it', () => {
  assert.equal(conductorBarPulse({ bar: 0, stepInBar: 0 }), 1);
  assert.equal(conductorBarPulse({ bar: 5, stepInBar: 16 }), 0);
  const mid = conductorBarPulse({ bar: 0, stepInBar: 8 });
  assert.ok(mid > 0 && mid < 1);
  // Monotone decay across the bar (one smooth sweep — never a strobe).
  let prev = 1.0001;
  for (let s = 0; s <= 16; s += 1) {
    const p = conductorBarPulse({ bar: 0, stepInBar: s });
    assert.ok(p <= prev + 1e-9);
    prev = p;
  }
  assert.equal(conductorBarPulse(null), 0);
});

test('the conductor phase thresholds: crack opens ENRAGED, fall opens the core', () => {
  const [t1, t2] = conductorPhaseThresholds(22, 38); // the x1.6 fight's parts
  assert.ok(t1 > t2 && t2 > 0 && t1 < 1);
  // Same structural rule as the mirror's: one spent shield hp lands on
  // (total − 1)/total, the shield's fall on core/total.
  assert.ok(Math.abs(t1 - 59 / 60) < 1e-9);
  assert.ok(Math.abs(t2 - 38 / 60) < 1e-9);
  // The def declares them too (bar pips + Boss rescaling read them).
  const def = BOSS_DEFS.conductor;
  assert.equal(def.phases.rule, 'conductor');
  assert.deepEqual(def.phases.thresholds, conductorPhaseThresholds(14, 24));
  assert.deepEqual(phasePipFractions(def), [14 / 38, 14 / 38 + 24 / 38 / 2]);
});
