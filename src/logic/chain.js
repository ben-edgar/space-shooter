// Hue-chain rules (v3-M7). Pure — no Phaser, no scene — so every rule is
// testable in Node. The contract (DESIGN v3-M7):
// - BUILD: +1 per kill (drone kills count; so do boss part kills — the
//   scene routes both through here).
// - BREAK on exactly two things:
//   (a) a player bullet TOUCHING an enemy whose hue does NOT match the
//       bullet (the pass-through spark path), and
//   (b) the player being hit.
// - MISSED shots never break the chain (spreading fire would make it
//   unfair), but a "fizzle" costs 2: a volley that hits NOTHING while a
//   matching-hue enemy IS on screen AND the volley passed the enemy rows.
// - EXEMPT from breaking: wing-drone shots, homing curve-overshoots,
//   Phase Rounds / wrongHueChip chips, and Prism's alternating gun (its
//   off-hue bullets pass through "purified"). The scene marks exempt
//   bullets at fire time (bullet.chainSafe) and passes `chipped` for the
//   Phase Rounds case.
// - REWARDS: scoreMul = 1 + 0.1 × chain, cap ×3 (chain 20); shard drop
//   chance +1% per chain, cap +20%. Kill pitch rises a semitone per chain
//   step, cap +12 (see src/audio/Sfx.js).

/** Score multiplier per chain step (1 + 0.1 × chain). */
export const CHAIN_SCORE_MUL_PER = 0.1;
/** Score multiplier cap (reached at chain 20). */
export const CHAIN_SCORE_MUL_CAP = 3;
/** Drop-chance bonus per chain step (+1% per chain). */
export const CHAIN_DROP_BONUS_PER = 0.01;
/** Drop-chance bonus cap (+20%, reached at chain 20). */
export const CHAIN_DROP_BONUS_CAP = 0.2;
/** A fizzle costs the chain this much (min 0). */
export const FIZZLE_COST = 2;
/**
 * Minimum ms between two fizzles (the tuning knob behind DESIGN's "normal
 * play never notices"): a burst of aimed whiffs — the target of a volley
 * in flight died to another shot — can only ever cost the chain once per
 * window, while sustained deliberate spraying still bleeds it steadily.
 * The gate is scene-side (it needs the pause-shifted clock); the rule
 * itself is unchanged.
 */
export const FIZZLE_COOLDOWN_MS = 1500;
/** The HUD "CHAIN ×N" appears from this chain up (with the shimmer ring). */
export const CHAIN_HUD_AT = 5;
/** Kill-sound pitch cap in semitones (one semitone per chain step). */
export const CHAIN_PITCH_CAP = 12;

/** A non-negative integer chain (hostile values clamp to 0). */
function sanitizeChain(chain) {
  if (typeof chain !== 'number' || !Number.isFinite(chain)) return 0;
  return Math.max(0, Math.floor(chain));
}

/**
 * A fresh chain state for one run. `volleys` tracks in-flight volleys for
 * the fizzle rule (see openVolley/noteVolleyMiss below).
 * @returns {{chain: number, best: number, volleySeq: number,
 *            volleys: Map<number, object>}}
 */
export function createChainState() {
  return { chain: 0, best: 0, volleySeq: 0, volleys: new Map() };
}

/**
 * A kill landed: chain +1 and the run best follows. Every kill builds —
 * drone kills, boss part kills, splitter children, ram kills included.
 * @param {object} state a chain state
 * @returns {number} the new chain length
 */
export function recordKill(state) {
  state.chain = sanitizeChain(state.chain) + 1;
  if (state.best < state.chain) state.best = state.chain;
  return state.chain;
}

/**
 * Is a wrong-hue touch EXEMPT from breaking the chain? Exactly the four
 * DESIGN exemptions: a wing-drone shot, a homing curve-overshoot, a
 * Phase Rounds / wrongHueChip CHIP (the chip is deliberate damage), and
 * Prism's alternating gun ("purified"). The scene collapses the first,
 * second and fourth into one bullet-level flag (`droneShot` — set at fire
 * time for drone shots, homing bullets and altHue-ship bullets alike).
 * @param {{droneShot?: boolean, chipped?: boolean}} [opts]
 * @returns {boolean} whether the touch must NOT break the chain
 */
export function isExemptWrongHueTouch(opts = {}) {
  return opts.droneShot === true || opts.chipped === true;
}

/**
 * A player bullet touched an enemy whose hue does NOT match: the one touch
 * that breaks the chain (unless exempt). Returns whether the chain BROKE
 * (false when it was already 0 or the touch is exempt — so callers can
 * gate the break feedback on it).
 * @param {object} state a chain state
 * @param {{droneShot?: boolean, chipped?: boolean}} [opts]
 * @returns {boolean} whether this touch broke a non-zero chain
 */
export function recordWrongHueTouch(state, opts = {}) {
  if (isExemptWrongHueTouch(opts)) return false;
  const broke = sanitizeChain(state.chain) > 0;
  state.chain = 0;
  return broke;
}

/**
 * The player was hit: the second (and last) thing that breaks the chain.
 * @param {object} state a chain state
 * @returns {boolean} whether this hit broke a non-zero chain
 */
export function recordPlayerHit(state) {
  const broke = sanitizeChain(state.chain) > 0;
  state.chain = 0;
  return broke;
}

/**
 * A volley fizzled: it hit nothing while a matching-hue enemy was on
 * screen and it passed the enemy rows. Costs FIZZLE_COST, never below 0.
 * @param {object} state a chain state
 * @returns {number} the new chain length
 */
export function recordFizzle(state) {
  state.chain = Math.max(0, sanitizeChain(state.chain) - FIZZLE_COST);
  return state.chain;
}

/**
 * The score multiplier for a chain: 1 + 0.1 × chain, cap ×3 (chain 20).
 * Computed as (10 + chain)/10 to stay in exact decimals.
 * @param {number} chain
 * @returns {number} the multiplier (1 .. 3)
 */
export function effectiveScoreMul(chain) {
  const c = sanitizeChain(chain);
  return Math.min(CHAIN_SCORE_MUL_CAP, (10 + c) / 10);
}

/**
 * The extra shard drop chance for a chain: +1% per chain, cap +20%.
 * @param {number} chain
 * @returns {number} the additive drop-chance bonus (0 .. 0.2)
 */
export function dropBonus(chain) {
  const c = sanitizeChain(chain);
  return Math.min(CHAIN_DROP_BONUS_CAP, CHAIN_DROP_BONUS_PER * c);
}

/**
 * The kill-sound pitch step for a chain: one semitone per chain, cap +12.
 * @param {number} chain
 * @returns {number} semitones (0 .. 12)
 */
export function killPitchSemis(chain) {
  return Math.min(CHAIN_PITCH_CAP, sanitizeChain(chain));
}

// --- volley bookkeeping (the fizzle rule) ----------------------------------
// A "volley" is everything one bullets.fire() call spawns (the fan, the
// twin bolt, or a single drone shot). A volley FIZZLES when every bullet
// of it left the screen WITHOUT touching anything (hit flag), at least one
// bullet passed the enemy rows (reached the top) and a matching-hue enemy
// is on screen at resolution time (the scene checks that last part — it
// needs the enemy list; this module stays pure).

/** Cap on tracked volleys: stale ones (a scene never finishes them) drop. */
const VOLLEY_TRACK_CAP = 64;

/**
 * Open a volley of `hue` bullets. Call once per bullets.fire(), then once
 * per spawned bullet via volleyBulletAdded.
 * @param {object} state a chain state
 * @param {number} hue the volley's bullet hue
 * @returns {number|null} the volley id, or null without a state
 */
export function openVolley(state, hue) {
  if (!state || typeof state !== 'object') return null;
  if (state.volleys.size >= VOLLEY_TRACK_CAP) {
    // Drop the OLDEST tracked volley (Map preserves insertion order).
    const oldest = state.volleys.keys().next();
    if (!oldest.done) state.volleys.delete(oldest.value);
  }
  state.volleySeq += 1;
  const id = state.volleySeq;
  state.volleys.set(id, {
    hue, pending: 0, hit: false, passedRows: false,
    sumX: 0, sumY: 0, missed: 0, x: 0, y: 0,
  });
  return id;
}

/** One bullet of the volley spawned: it owes one resolution. */
export function volleyBulletAdded(state, id) {
  const v = state && id != null ? state.volleys.get(id) : null;
  if (v) v.pending += 1;
}

/**
 * A bullet of the volley TOUCHED something (any enemy, boss part or mine —
 * a volley that touched anything never fizzles). The volley is done: the
 * fizzle question is closed.
 * @param {object} state a chain state
 * @param {number} id the bullet's volleyId
 */
export function noteVolleyHit(state, id) {
  if (!state || id == null) return;
  const v = state.volleys.get(id);
  if (!v) return;
  v.hit = true;
  state.volleys.delete(id);
}

/**
 * One bullet of the volley left the screen without touching anything.
 * @param {object} state a chain state
 * @param {number} id the bullet's volleyId
 * @param {{passedRows?: boolean, x?: number, y?: number}} info where it
 *        left and whether it crossed the enemy rows (reached the top).
 * @returns {object|null} the resolved volley record (with the average
 *          miss position in x/y) when this was the volley's LAST bullet
 *          and it never hit anything; null while the volley still has
 *          bullets in flight or it already touched something.
 */
export function noteVolleyMiss(state, id, info = {}) {
  const v = state && id != null ? state.volleys.get(id) : null;
  if (!v) return null;
  v.pending -= 1;
  v.missed += 1;
  v.sumX += Number.isFinite(info.x) ? info.x : 0;
  v.sumY += Number.isFinite(info.y) ? info.y : 0;
  if (info.passedRows === true) v.passedRows = true;
  if (v.pending > 0) return null;
  state.volleys.delete(id);
  if (v.hit || v.pending < 0) return null;
  v.x = v.missed > 0 ? v.sumX / v.missed : 0;
  v.y = v.missed > 0 ? v.sumY / v.missed : 0;
  return v;
}

/**
 * The pure fizzle predicate: a fully-resolved volley fizzles when it hit
 * nothing, at least one bullet passed the enemy rows, and a matching-hue
 * enemy was on screen at resolution time (the scene supplies that).
 * @param {object} volley a resolved volley record
 * @param {boolean} matchingHueOnScreen
 * @returns {boolean}
 */
export function shouldFizzle(volley, matchingHueOnScreen) {
  return !!(volley && !volley.hit && volley.passedRows
    && matchingHueOnScreen === true);
}