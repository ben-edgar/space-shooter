// Missions (v3-M10, DESIGN.md "v3-M10"): a pool of 12 short objectives.
// ALWAYS 3 are ACTIVE; progress persists per mission across runs (it lives
// in the save's `missions` block, sanitised there); crossing 1.0 awards the
// mission's shard reward ONCE and the slot is replaced by a SEEDED draw of
// an unowned mission (never an active or already-completed one — no repeat
// until the pool is exhausted). PURE — no Phaser, no clock: every function
// here is a plain function of (missions state, run stats) so Node tests pin
// the whole economy.
//
// Two progress modes:
// - 'accumulate': the run's contribution ADDS to stored progress
//   (kill-10-tanks over several runs, use-an-ability-3-times, ...);
// - 'best': stored progress is the best single-run value ever seen
//   (reach wave 5, chain ×10 — a worse later run never lowers it).

import { makeRng, pick } from './rng.js';
import { hashString } from './daily.js';
import { isShipId } from './ships.js';
import { ENEMY_TYPES } from './enemyTypes.js';
import { BOSS_ROTATION } from './bosses.js';

/** How many missions are active at all times (DESIGN: always 3). */
export const ACTIVE_COUNT = 3;

/** A non-negative integer, or 0 for anything hostile. */
function toCount(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(Math.max(Math.floor(raw), 0), Number.MAX_SAFE_INTEGER);
}

/** Clamp to [0, 1], hostile values → 0. */
function toFrac(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(Math.max(raw, 0), 1);
}

/** A run-stats read guard: hostile/missing input reads as an empty object. */
function g(rs) {
  return (typeof rs === 'object' && rs !== null) ? rs : {};
}

/**
 * The mission pool (DESIGN's suggested spread, tuned to be achievable and
 * to match what the run state can actually observe — src/scenes/game/
 * runstats.js). Every mission is {id, text (short, display-ready), reward
 * (15–40 shards), mode, check(runStats) → this run's progress 0..1}.
 *
 * runStats fields read here (all sanitised before they arrive, but the
 * checks stay defensive anyway): shipId, bestWave, bestSector, bestChain,
 * shardsEarned, shotsFired, abilityUses, runs, cleanWaves, bossesClean,
 * killsByType {}, picksByRarity {}.
 */
export const MISSIONS = [
  {
    id: 'wave5', text: 'REACH WAVE 5', reward: 15, mode: 'best',
    check: (rs) => toFrac(toCount(g(rs).bestWave) / 5),
  },
  {
    id: 'wave8whisper', text: 'REACH WAVE 8 AS WHISPER', reward: 25,
    mode: 'best',
    check: (rs) => (g(rs).shipId === 'whisper'
      ? toFrac(toCount(g(rs).bestWave) / 8) : 0),
  },
  {
    id: 'sector2', text: 'REACH SECTOR 2', reward: 20, mode: 'best',
    check: (rs) => toFrac(toCount(g(rs).bestSector) / 2),
  },
  {
    id: 'chain10', text: 'BUILD A CHAIN OF 10', reward: 25, mode: 'best',
    check: (rs) => toFrac(toCount(g(rs).bestChain) / 10),
  },
  {
    id: 'bossFlawless', text: 'BEAT A BOSS UNTOUCHED', reward: 40,
    mode: 'accumulate',
    check: (rs) => toFrac(toCount(g(rs).bossesClean)),
  },
  {
    id: 'tanks10', text: 'DESTROY 10 TANKS', reward: 20, mode: 'accumulate',
    check: (rs) => toFrac(toCount(g(rs).killsByType?.tank) / 10),
  },
  {
    id: 'shards25', text: 'COLLECT 25 SHARDS', reward: 15, mode: 'accumulate',
    check: (rs) => toFrac(toCount(g(rs).shardsEarned) / 25),
  },
  {
    id: 'abilities3', text: 'USE YOUR ABILITY 3 TIMES', reward: 20,
    mode: 'accumulate',
    check: (rs) => toFrac(toCount(g(rs).abilityUses) / 3),
  },
  {
    id: 'rare3', text: 'PICK 3 RARE UPGRADES', reward: 25,
    mode: 'accumulate',
    check: (rs) => toFrac(toCount(g(rs).picksByRarity?.rare) / 3),
  },
  {
    id: 'cleanWave', text: 'CLEAR A WAVE WITHOUT LOSING A LIFE', reward: 15,
    mode: 'accumulate',
    check: (rs) => toFrac(toCount(g(rs).cleanWaves)),
  },
  {
    id: 'runs3', text: 'PLAY 3 RUNS', reward: 20, mode: 'best',
    check: (rs) => toFrac(toCount(g(rs).runs) / 3),
  },
  {
    id: 'shots150', text: 'FIRE 150 SHOTS', reward: 15, mode: 'accumulate',
    check: (rs) => toFrac(toCount(g(rs).shotsFired) / 150),
  },
];

/** Every mission id, in pool order. */
export const MISSION_IDS = MISSIONS.map((m) => m.id);

/** Every known enemy type / boss id / rarity the stats may mention. */
const KNOWN_KILL_TYPES = new Set(ENEMY_TYPES);
const KNOWN_BOSS_IDS = new Set(BOSS_ROTATION);
const KNOWN_RARITIES = new Set(['common', 'rare', 'epic']);

/**
 * Look a mission up by id.
 * @param {string} id
 * @returns {?object} the MISSIONS entry or null
 */
export function missionById(id) {
  return MISSIONS.find((m) => m.id === id) ?? null;
}

/**
 * Deterministic draw of `count` missions, excluding the given ids: the rng
 * is seeded from the exclusion set itself, so the same history always draws
 * the same missions (testable, and identical across profiles — e2e depends
 * on it). Empty pool → fewer (or zero) missions.
 * @param {string[]} excluded ids that must not be drawn
 * @param {number} [count=ACTIVE_COUNT]
 * @returns {string[]} drawn mission ids
 */
export function drawMissions(excluded = [], count = ACTIVE_COUNT) {
  const excludedSet = new Set(excluded);
  const candidates = MISSIONS.filter((m) => !excludedSet.has(m.id));
  const rng = makeRng(hashString([...candidates.map((m) => m.id)].join(',')));
  const drawn = [];
  const pool = [...candidates];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const [m] = pool.splice(Math.floor(rng() * pool.length), 1);
    drawn.push(m.id);
  }
  return drawn;
}

/**
 * A brand-new missions block: 3 active missions drawn deterministically
 * (nothing owned or completed yet), no progress, nothing completed.
 * @returns {{active: string[], progress: Object<string, number>,
 *            completed: string[]}}
 */
export function freshMissions() {
  const active = drawMissions([], ACTIVE_COUNT);
  const progress = {};
  for (const id of active) progress[id] = 0;
  return { active, progress, completed: [] };
}

/**
 * Sanitise a stored missions block: ids filtered to the real pool and
 * deduped, a completed id never also active, a hand-edited list LONGER than
 * ACTIVE_COUNT trimmed to its most-progressed ids (ties by pool order),
 * progress a clamped 0..1 number
 * per active id only, and the active list topped back up to ACTIVE_COUNT by
 * the same deterministic draw (so a v2 save from before missions existed —
 * or a hand-trimmed one — always shows 3 active missions).
 * @param {*} raw whatever the save held
 * @returns {{active: string[], progress: Object<string, number>,
 *            completed: string[]}}
 */
export function sanitizeMissions(raw) {
  const obj = (typeof raw === 'object' && raw !== null && !Array.isArray(raw))
    ? raw : {};
  const completed = [];
  if (Array.isArray(obj.completed)) {
    for (const id of obj.completed) {
      if (MISSION_IDS.includes(id) && !completed.includes(id)) {
        completed.push(id);
      }
    }
  }
  const active = [];
  if (Array.isArray(obj.active)) {
    for (const id of obj.active) {
      if (MISSION_IDS.includes(id) && !completed.includes(id)
        && !active.includes(id)) {
        active.push(id);
      }
    }
  }
  const rawProgress = (typeof obj.progress === 'object'
    && obj.progress !== null && !Array.isArray(obj.progress))
    ? obj.progress : {};
  // A hand-edited save can hold MORE than ACTIVE_COUNT valid active ids: keep
  // only the 3 with the highest progress (ties break by pool order) so
  // "always 3 active" holds unconditionally — the dropped ids stay unowned
  // and can be drawn again later.
  let kept = active;
  if (kept.length > ACTIVE_COUNT) {
    kept = [...kept].sort((a, b) => {
      const pa = toFrac(rawProgress[a]);
      const pb = toFrac(rawProgress[b]);
      if (pb !== pa) return pb - pa;
      return MISSION_IDS.indexOf(a) - MISSION_IDS.indexOf(b);
    }).slice(0, ACTIVE_COUNT);
  }
  for (const id of drawMissions([...kept, ...completed],
    ACTIVE_COUNT - kept.length)) {
    kept.push(id);
  }
  const progress = {};
  for (const id of kept) progress[id] = toFrac(rawProgress[id]);
  return { active: kept, progress, completed };
}

/**
 * Fold one finished run into the missions block (PURE — returns a new
 * block): every active mission's progress advances by its check (accumulate
 * adds, best takes the max), missions crossing 1.0 are COMPLETED (reward
 * paid, moved to `completed`, progress dropped) and each freed slot is
 * replaced by a seeded draw of an unowned mission. When the pool is
 * exhausted every mission is done: the slots simply stay empty.
 * @param {{active: string[], progress: Object<string, number>,
 *          completed: string[]}} missions the current (sanitised) block
 * @param {object} runStats the run's observables (see the MISSIONS comment;
 *        hostile/missing fields read as 0)
 * @returns {{missions: {active: string[], progress: Object<string, number>,
 *                        completed: string[]},
 *            completed: Array<{id: string, text: string, reward: number}>,
 *            bonusShards: number}}
 */
export function advanceMissions(missions, runStats) {
  const current = sanitizeMissions(missions);
  const rs = (typeof runStats === 'object' && runStats !== null)
    ? runStats : {};
  const progress = { ...current.progress };
  const completedList = [...current.completed];
  const newlyDone = [];
  const keep = [];
  for (const id of current.active) {
    const def = missionById(id);
    if (!def) continue; // unreachable after sanitise, defensive anyway
    const value = toFrac(def.check(rs));
    const prev = toFrac(progress[id]);
    const next = def.mode === 'best'
      ? Math.max(prev, value)
      : Math.min(1, prev + value);
    progress[id] = next;
    if (next >= 1) {
      newlyDone.push({ id, text: def.text, reward: def.reward });
      completedList.push(id);
    } else {
      keep.push(id);
    }
  }
  const active = keep;
  let bonusShards = 0;
  for (const done of newlyDone) {
    bonusShards += done.reward;
    delete progress[done.id];
  }
  // Replace each freed slot with a seeded draw of an unowned mission. The
  // seed is derived from the ownership history, so the same state always
  // replaces the same way (deterministic, cross-platform, e2e-checkable).
  for (let i = 0; i < newlyDone.length; i++) {
    // drawMissions seeds itself from the exclusion set, which is exactly
    // this ownership history — same state, same replacement, always.
    const [replacement] = drawMissions([...active, ...completedList], 1);
    if (replacement) {
      active.push(replacement);
      progress[replacement] = 0;
    }
  }
  const finalProgress = {};
  for (const id of active) finalProgress[id] = toFrac(progress[id]);
  return {
    missions: { active, progress: finalProgress, completed: completedList },
    completed: newlyDone,
    bonusShards,
  };
}

/**
 * The display fraction for a mission row (Hangar): the stored progress.
 * @param {object} missions the missions block
 * @param {string} id a mission id
 * @returns {number} 0..1
 */
export function progressOf(missions, id) {
  return toFrac(missions?.progress?.[id]);
}

// Keep the type/rarity sets referenced (documented above; exported shapes
// used by save.js sanitisation live there).
export { KNOWN_KILL_TYPES, KNOWN_BOSS_IDS, KNOWN_RARITIES };

/** Is `shipId` a real ship? Re-exported convenience for callers building run stats. */
export { isShipId };