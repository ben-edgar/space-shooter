// v5-M4 "Upgrades that reward flipping" — PURE math and state machines for
// the flip-era upgrades (DESIGN.md "v5-M4"). No Phaser: every function is
// a pure function of plain values / plain state, unit-tested in Node
// (tests/m4flip.test.js). The Game scene (a later wiring task) owns the
// clocks and passes `now` timestamps in; the rules live here.
//
// Upgrades covered:
// - chromaticMark: wrong-hue hits MARK a foe; the next MATCHING hit deals
//   +1 per mark and clears them (maxMarks = 1/2/3). Marks never damage —
//   wrong-hue shots NEVER damage (the core rule).
// - hueStorm (evolution, pair chromaticMark + novaFlip): flipping detonates
//   EVERY mark on screen for 1 damage each; nova radius doubles.
// - flipCharge: flipping within 1 s after a kill arms +1/+2/+3 damage for
//   the NEXT volley only.
// - rhythm: alternating kill hues adds +4% fire rate per alternation,
//   capped +12/+20/+28%; two same-hue kills in a row reset to 0.
// - parry: flipping within 120/160/200 ms BEFORE an enemy bullet would hit
//   absorbs it (pure time-window check).
// - overflow: overkill damage carries 25/50/75% to the nearest same-hue
//   enemy (integer floor — the scene applies whole damage points).
// - chainArc: at chain 10+, a kill arcs 1 damage to the 1/2/3 nearest
//   same-hue enemies.
// - secondWind: once per run, a lethal hit clears every enemy bullet and
//   leaves the player alive with 2 s invulnerability.

import { levelValue } from './upgrades.js';

// --- chromaticMark ----------------------------------------------------------

/** maxMarks by level (level 0 = not owned): [1, 2, 3]. */
const MARK_MAX = [1, 2, 3];

/**
 * How many marks a foe can carry at `level` (1/2/3; 0 when unowned or the
 * level is not a positive integer).
 * @param {number} level chromaticMark level
 * @returns {number}
 */
export function markMaxMarks(level) {
  const l = Math.floor(Number(level)) || 0;
  return l >= 1 && l <= MARK_MAX.length ? MARK_MAX[l - 1] : 0;
}

/**
 * Fresh mark state: enemy id -> mark count. Enemy ids are the scene's
 * (Entity keys or numeric ids); this module never inspects them.
 * @returns {Object<string|number, number>}
 */
export function createMarks() {
  return {};
}

/** How many marks a foe currently carries (0 when unmarked/unknown). */
export function marksOn(marks, enemyId) {
  const n = marks?.[enemyId];
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * A WRONG-hue hit lands on `enemyId`: add one mark, capped at the level's
 * maxMarks. Wrong-hue hits deal NO damage and still break the chain (the
 * chain rule lives in src/logic/chain.js, untouched). Returns a NEW state.
 * @param {Object<string|number, number>} marks
 * @param {string|number} enemyId
 * @param {number} level chromaticMark level
 * @returns {Object<string|number, number>} the new mark state
 */
export function addMark(marks, enemyId, level) {
  const max = markMaxMarks(level);
  if (max < 1 || enemyId === undefined || enemyId === null) return { ...(marks ?? {}) };
  const cur = marksOn(marks, enemyId);
  if (cur >= max) return { ...(marks ?? {}) }; // cap: no new state churn
  return { ...(marks ?? {}), [enemyId]: cur + 1 };
}

/**
 * A MATCHING hit resolves against `enemyId`: the hit deals +1 damage per
 * mark and the marks are CLEARED. Returns the bonus damage and the new
 * state (identity-preserving when there was nothing to pay out).
 * @param {Object<string|number, number>} marks
 * @param {string|number} enemyId
 * @returns {{bonus: number, marks: Object<string|number, number>}}
 */
export function matchingHit(marks, enemyId) {
  const bonus = marksOn(marks, enemyId);
  if (bonus === 0) return { bonus: 0, marks: marks ?? createMarks() };
  const next = { ...(marks ?? {}) };
  delete next[enemyId];
  return { bonus, marks: next };
}

/**
 * Hue Storm detonation: every mark on screen pops for `damagePerMark`
 * each. Returns the total damage and the (emptied) mark state.
 * @param {Object<string|number, number>} marks
 * @param {number} [damagePerMark=1] 1 per DESIGN (Hue Storm: 1 dmg each)
 * @returns {{damage: number, marks: Object<string|number, number>}}
 */
export function detonateAllMarks(marks, damagePerMark = 1) {
  const per = Number.isFinite(damagePerMark) ? Math.max(0, damagePerMark) : 0;
  const source = marks ?? {};
  let count = 0;
  for (const id of Object.keys(source)) count += marksOn(source, id);
  return { damage: count * per, marks: {} };
}

// --- hueStorm (evolution predicate + numbers) -------------------------------

/** True when the run holds Hue Storm (evolved from chromaticMark+novaFlip). */
export function isHueStorm(stacks) {
  const l = stacks?.hueStorm;
  return Number.isFinite(l) && l > 0;
}

/** Nova radius multiplier with Hue Storm: x2 on a flip-detonation, else 1. */
export function stormNovaRadiusMul(stacks) {
  return isHueStorm(stacks) ? 2 : 1;
}

/** Damage per detonated mark with Hue Storm: 1, else 0. */
export function stormMarkDamage(stacks) {
  return isHueStorm(stacks) ? 1 : 0;
}

// --- flipCharge --------------------------------------------------------------

/** Flip Charge window after a kill (ms). */
export const FLIP_CHARGE_WINDOW_MS = 1000;

/** Fresh flipCharge state: no kill recorded. */
export function createFlipCharge() {
  return { killAt: null };
}

/** A kill happened at `now` (ms): record it (the flip window opens). */
export function flipChargeOnKill(state, now) {
  return { ...(state ?? createFlipCharge()), killAt: now };
}

/**
 * A flip happened at `now`: the bonus is armed when the flip is within
 * FLIP_CHARGE_WINDOW_MS AFTER the last kill. Bonus = the level value
 * (+1/+2/+3); 0 outside the window or when unowned.
 * @param {{killAt: number|null}} state
 * @param {number} now ms timestamp of the flip
 * @param {number} level flipCharge level
 * @returns {{bonus: number, state: {killAt: number|null}}}
 */
export function flipChargeOnFlip(state, now, level) {
  const s = state ?? createFlipCharge();
  const bonus = markFlipChargeBonus(s, now, level);
  return { bonus, state: s };
}

/** Pure predicate+number: bonus damage armed by flipping at `now`. */
export function markFlipChargeBonus(state, now, level) {
  const s = state ?? createFlipCharge();
  if (s.killAt === null || !Number.isFinite(s.killAt)) return 0;
  const dt = now - s.killAt;
  if (dt < 0 || dt > FLIP_CHARGE_WINDOW_MS) return 0;
  const l = Math.floor(Number(level)) || 0;
  return l >= 1 && l <= 3 ? l : 0;
}

/**
 * The armed bonus has been spent (the volley fired with it): clear the
 * kill so ONE volley only gets the bonus. Returns a NEW state.
 */
export function flipChargeConsume(state) {
  return { ...(state ?? createFlipCharge()), killAt: null };
}

// --- rhythm ------------------------------------------------------------------

/** Fire-rate bonus per completed alternation. */
export const RHYTHM_STEP = 0.04;
/** Bonus caps by level: +12% / +20% / +28%. */
const RHYTHM_CAPS = [0.12, 0.20, 0.28];

/** Fire-rate cap by rhythm level (0 when unowned). */
export function rhythmCap(level) {
  const l = Math.floor(Number(level)) || 0;
  return l >= 1 && l <= RHYTHM_CAPS.length ? RHYTHM_CAPS[l - 1] : 0;
}

/** Fresh rhythm state: no kill yet. */
export function createRhythm() {
  return { lastHue: null, alternations: 0 };
}

/**
 * A kill of `hue` (any hashable hue id, 'magenta'/'cyan'/sigil): a DIFFERENT
 * hue than the last kill adds one alternation; the SAME hue as the last
 * kill resets the streak to 0 (DESIGN: "two same-hue kills in a row reset
 * it"). Returns a NEW state.
 */
export function rhythmOnKill(state, hue) {
  const s = state ?? createRhythm();
  if (s.lastHue !== null && s.lastHue === hue) {
    return { lastHue: hue, alternations: 0 };
  }
  return {
    lastHue: hue,
    alternations: s.lastHue === null ? 0 : s.alternations + 1,
  };
}

/**
 * The fire-rate bonus the rhythm state earns at `level`:
 * min(alternations x 4%, cap(level)). 0 when unowned.
 */
export function rhythmBonus(state, level) {
  const cap = rhythmCap(level);
  if (cap === 0) return 0;
  const s = state ?? createRhythm();
  const n = Number.isFinite(s.alternations) && s.alternations > 0
    ? s.alternations : 0;
  return Math.min(n * RHYTHM_STEP, cap);
}

// --- parry -------------------------------------------------------------------

/** Parry windows by level (ms BEFORE impact): 120 / 160 / 200. */
const PARRY_WINDOWS_MS = [120, 160, 200];

/** The parry window in ms for `level` (0 when unowned). */
export function parryWindowMs(level) {
  const l = Math.floor(Number(level)) || 0;
  return l >= 1 && l <= PARRY_WINDOWS_MS.length ? PARRY_WINDOWS_MS[l - 1] : 0;
}

/**
 * Pure time-window check: does a flip at `flipAt` parry a bullet that would
 * hit at `impactAt`? True when the flip lands in [impactAt - window,
 * impactAt] — i.e. within `window` ms BEFORE (or exactly at) impact, never
 * after. Chain-safe: parrying is not a hit (the chain module is untouched).
 */
export function isParry(level, impactAt, flipAt) {
  const window = parryWindowMs(level);
  if (window === 0) return false;
  const lead = impactAt - flipAt;
  return lead >= 0 && lead <= window;
}

// --- overflow ----------------------------------------------------------------

/** Carry fraction by level: 25% / 50% / 75%. */
const OVERFLOW_PCTS = [0.25, 0.50, 0.75];

/** The carry fraction for `level` (0 when unowned). */
export function overflowPct(level) {
  const l = Math.floor(Number(level)) || 0;
  return l >= 1 && l <= OVERFLOW_PCTS.length ? OVERFLOW_PCTS[l - 1] : 0;
}

/**
 * How much overkill damage CARRIES to the nearest same-hue enemy:
 * floor(overkill x pct) — whole damage points, so the scene can apply it
 * directly (floor(1 x 25%) = 0, floor(4 x 25%) = 1, floor(3 x 75%) = 2).
 * Negative or garbage overkill carries nothing.
 */
export function overflowCarry(overkill, level) {
  const pct = overflowPct(level);
  const o = Number.isFinite(overkill) && overkill > 0 ? overkill : 0;
  return pct === 0 ? 0 : Math.floor(o * pct);
}

// --- chainArc ----------------------------------------------------------------

/** The chain count at which Chain Arc starts arcing. */
export const CHAIN_ARC_MIN_CHAIN = 10;
/** Damage per arc target (flat 1). */
export const CHAIN_ARC_DAMAGE = 1;
/** Arc targets by level: 1 / 2 / 3. */
const CHAIN_ARC_TARGETS = [1, 2, 3];

/** How many nearest same-hue enemies a kill arcs to at `level` (0 unowned). */
export function chainArcTargets(level) {
  const l = Math.floor(Number(level)) || 0;
  return l >= 1 && l <= CHAIN_ARC_TARGETS.length ? CHAIN_ARC_TARGETS[l - 1] : 0;
}

/** Pure predicate: does the chain activate Chain Arc right now? */
export function chainArcActive(chain, level) {
  const c = Math.floor(Number(chain)) || 0;
  return chainArcTargets(level) > 0 && c >= CHAIN_ARC_MIN_CHAIN;
}

/** Damage a kill arcs right now: 1 while active, else 0. */
export function chainArcDamage(chain, level) {
  return chainArcActive(chain, level) ? CHAIN_ARC_DAMAGE : 0;
}

// --- secondWind ---------------------------------------------------------------

/** Invulnerability a Second Wind grant leaves (ms). */
export const SECOND_WIND_INVULN_MS = 2000;
/** Uses per run (flat 1 — maxLevel 1). */
export const SECOND_WIND_USES = 1;

/** Fresh secondWind state: the one use is available. */
export function createSecondWind() {
  return { used: false };
}

/** True while the once-per-run save is still available. */
export function secondWindAvailable(state) {
  return !(state?.used === true);
}

/**
 * A lethal hit resolves: if the use is available, consume it and return the
 * grant {invulnMs}; otherwise null (the hit lands). Pure — the scene clears
 * the enemy bullets itself.
 */
export function secondWindTrigger(state) {
  if (!secondWindAvailable(state)) return null;
  return { invulnMs: SECOND_WIND_INVULN_MS, state: { used: true } };
}

// --- derived effects for the card wiring (one object, runEffects-style) ------

/**
 * Every v5-M4 flip-upgrade stat in one plain object, derived from run
 * levels — the shape the Game scene merges into its effects cache (the
 * wiring task). Fields are 0/false when the upgrade is unowned, so "the run
 * has it" is `field > 0`.
 * @param {Object<string, number>} stacks run levels (freshStacks shape)
 */
export function deriveFlipEffects(stacks = {}) {
  const cm = levelValue('chromaticMark', stacks?.chromaticMark);
  const fc = levelValue('flipCharge', stacks?.flipCharge);
  const ca = levelValue('chainArc', stacks?.chainArc);
  const sw = Number.isFinite(stacks?.secondWind) && stacks.secondWind > 0;
  return {
    chromaticMark: cm > 0,
    chromaticMarkMax: markMaxMarks(cm),
    hueStorm: isHueStorm(stacks),
    hueStormNovaMul: stormNovaRadiusMul(stacks),
    markDetonateDamage: stormMarkDamage(stacks),
    flipCharge: fc > 0,
    flipChargeWindowMs: fc > 0 ? FLIP_CHARGE_WINDOW_MS : 0,
    flipChargeBonus: fc > 0 ? fc : 0, // +1/+2/+3 on the armed volley
    rhythmStep: rhythmCap(stacks?.rhythm) > 0 ? RHYTHM_STEP : 0,
    rhythmCap: rhythmCap(stacks?.rhythm),
    parryWindowMs: parryWindowMs(stacks?.parry),
    overflowPct: overflowPct(stacks?.overflow),
    chainArcMinChain: ca > 0 ? CHAIN_ARC_MIN_CHAIN : 0,
    chainArcTargets: ca > 0 ? ca : 0,
    chainArcDamage: ca > 0 ? CHAIN_ARC_DAMAGE : 0,
    secondWind: sw,
    secondWindInvulnMs: sw ? SECOND_WIND_INVULN_MS : 0,
    secondWindUses: sw ? SECOND_WIND_USES : 0,
  };
}