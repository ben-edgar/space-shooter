// URL option helpers shared by the entry point and the scenes.
// ?demo=1        attract-mode autopilot
// ?scene=<Key>   start directly in that scene (case-insensitive)
// ?pauseat=<ms>  debug seam: auto-pause the Game once at that scene time
// ?wave=N        debug seam: the Game starts at wave N (clamped to 1..999)
// ?bosses=N      debug seam: the run's bossesPassed counter starts at N
//                (clamped to 0..99), so the next boss scales as if the run
//                had already passed N bosses (e.g. wave 15 + bosses=2)
// ?boss=<key>    v5-M8 debug seam: start the run AT a boss's wave — keys
//                twin/warden/queen/eclipse/loom/mirror/coil/conductor
//                (e.g. ?boss=eclipse starts at wave 20)
// ?seed=N        debug seam: deterministic seeded RNG for gameplay randomness
// ?god=1         debug seam: the player is invulnerable (for testing tough
//                waves and the debug damage helpers in tests/e2e)
// ?touch=1        force touch mode (touch UI + drag controls) on any device
// ?upgrade=<list>  debug seam: a COMMA LIST of `id` or `id:level` entries.
//                  Bare ids force that upgrade as the next card screen's
//                  first card (multiple bare ids stack in order); `id:level`
//                  entries SEED the run's stacks (the id is owned at that
//                  level from run start, so e.g. ?upgrade=spread:3,piercing:3
//                  opens the Prism Lance evolution). Unknown ids ignored.
// ?offer=<ids>     debug seam: a comma list of pool ids the FIRST card screen
//                  offers verbatim (cardFor at the seeded level); used to
//                  screenshot level-up / cursed / evolved cards on demand.
// ?runShards=N     debug seam: start the run with N spendable run shards
//                  (for card-screen reroll/lock tests; clamped to 0..999).
// ?shards=N        debug seam: spawn N shard pickups mid-screen at Game
//                  start (for shard screenshots; clamped to 1..40)
// ?holdcard=1      debug seam: stretch the WAVE / ⚠ WARNING intro card to
//                  8 s so specs and screenshots can capture it
// ?ship=<id>       debug seam: boot the Game with that ship (src/logic/
//                  ships.js id; unknown ids fall back to the equipped ship)
// ?chain=N         debug seam: start the run with the hue chain at N
//                  (v3-M7; clamped 0..50, for chain HUD/screenshot tests)
// ?modifier=<id>   debug seam: force the wave modifier (v3-M8; a src/logic/
//                  modifiers.js id, e.g. swiftWinds) for EVERY non-boss
//                  wave instead of the seeded 30% roll. Unknown ids ignored.
// ?shape=<id>      debug seam: force the formation shape (v3-M8; a
//                  src/logic/formation.js id, e.g. wedge) for every non-boss
//                  wave instead of the seeded pick. Unknown ids ignored.
// ?daily=1         v3-M10: launch today's DAILY run directly (fixed ship of
//                  the day, ShipSelect bypassed; the Title's D key and the
//                  DAILY button launch the same run via a scene flag).
// ?fps=1            v3-M12: small frame-time overlay (current + median ms,
//                  top-right under the HUD), refreshed 4x per second.
import { makeRng, makeRngChannels } from './logic/rng.js';
import { MODIFIER_IDS } from './logic/modifiers.js';
import { FORMATION_SHAPES } from './logic/formation.js';
import { BOSS_KEY_TO_ID, waveForBossId } from './logic/bosses.js';

function getParams() {
  const search = (window.location?.search ?? '').replace(/^[?#]+/, '');
  return new URLSearchParams(search);
}

/** True when ?demo=1 (or demo=true) is present. */
export function isDemoMode() {
  const demo = getParams().get('demo');
  return demo === '1' || demo === 'true';
}

/** True when ?touch=1 (or touch=true) forces touch mode on. */
export function forceTouch() {
  const touch = getParams().get('touch');
  return touch === '1' || touch === 'true';
}

/**
 * True when ?daily=1 (or daily=true) is present (v3-M10): the Game boots as
 * today's DAILY run — the ship is fixed by the day (src/logic/daily.js),
 * ShipSelect is bypassed and the run's record goes to dailyBests instead of
 * the global high score.
 * @returns {boolean}
 */
export function isDailyMode() {
  const daily = getParams().get('daily');
  return daily === '1' || daily === 'true';
}

/** The raw ?scene= value, or null when absent. */
export function requestedScene() {
  return getParams().get('scene');
}

/**
 * The ?pauseat=<ms> value as a number, or null when absent/invalid. Used to
 * auto-pause a running Game at a known moment (pause screenshotting); the
 * Game consumes it once and never pauses again.
 * @returns {number|null} scene time in ms, or null
 */
export function pauseAtMs() {
  const raw = getParams().get('pauseat');
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * The ?wave=N value: the wave the Game should start at. Defaults to 1;
 * invalid values fall back to 1 and everything clamps into [1, 999] so a
 * typo'd ?wave=999999 can't build a 6-figure formation.
 * @returns {number} 1-based wave number
 */
export function requestedWave() {
  const raw = getParams().get('wave');
  if (raw === null) return 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.min(999, Math.max(1, Math.floor(n)));
}

/**
 * The ?seed=N value as a plain number, or null when absent/invalid. The
 * selection rule that combines this debug seed with the DAILY fallback
 * (daily runs are seeded from the date unless ?seed= wins) lives in the pure
 * resolveRunSeed() in src/logic/daily.js, so it stays unit-testable.
 * @returns {number|null} the floored seed, or null
 */
export function requestedSeed() {
  const raw = getParams().get('seed');
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.floor(n) : null;
}

/**
 * The ?seed=N value as a seeded PRNG, or null when absent/invalid. Gameplay
 * randomness (hue assignment, dive swings/durations/gaps/picks) flows through
 * this, so the same seed replays the same run.
 * @returns {(() => number)|null} uniform [0,1) generator, or null
 */
export function seededRng() {
  const n = requestedSeed();
  return n === null ? null : makeRng(n);
}

/**
 * The ?seed=N value as `count` independent seeded PRNG channels, or null when
 * absent/invalid. Domains with separate determinism needs (hue assignment,
 * the dive scheduler, the dive visuals, the enemy type picks) each take their
 * own channel, so consumption in one domain never shifts another's sequence —
 * which is what keeps dives reproducible across different frame rates.
 * @param {number} [count=2] how many channels to derive
 * @returns {Array<() => number>|null} one uniform [0,1) generator per channel
 */
export function seededRngChannels(count = 2) {
  const n = requestedSeed();
  return n === null ? null : makeRngChannels(n, count);
}

/**
 * The ?upgrade=<list> value parsed into entries (v3 M3). Syntax: a comma
 * list of `id` or `id:level` items. A BARE id is FORCED: the next card
 * screen offers it as its first card (several bare ids stack, in order).
 * An `id:level` item SEEDS the run's stacks: the id starts owned at that
 * level (clamped to the pool's maxLevel), so `?upgrade=spread:3,piercing:3`
 * opens the Prism Lance evolution without playing nine waves first.
 * @returns {Array<{id: string, level: number|null}>} empty when absent
 */
export function forcedUpgrades() {
  const raw = getParams().get('upgrade');
  if (raw === null) return [];
  const out = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon < 0) {
      out.push({ id: trimmed, level: null });
    } else {
      const level = Number(trimmed.slice(colon + 1));
      out.push({
        id: trimmed.slice(0, colon),
        level: Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1,
      });
    }
  }
  return out;
}

/**
 * The raw ?upgrade=<id> value, or null when absent (kept for the v2 call
 * shape; the Game now uses forcedUpgrades()).
 * @returns {string|null}
 */
export function forcedUpgrade() {
  return getParams().get('upgrade');
}

/**
 * The ?offer=<ids> value parsed into a comma list of pool ids (v3 M3 debug
 * seam): the FIRST card screen offers exactly these cards (cardFor at the
 * seeded stack levels) instead of a draft — used to screenshot level-up,
 * cursed and evolved cards on demand. Unknown ids are dropped; short lists
 * are topped up from a normal draft.
 * @returns {string[]}
 */
export function offeredCardIds() {
  const raw = getParams().get('offer');
  if (raw === null) return [];
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * The ?runShards=N value as a non-negative integer, or 0 when absent:
 * spendable run shards the run starts with (card-screen reroll/lock tests;
 * banked at run end like any other shard).
 * @returns {number} 0 when absent, else clamped to 0..999
 */
export function runShardGrant() {
  const raw = getParams().get('runShards');
  if (raw === null) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.min(999, Math.max(0, Math.floor(n)));
}

/**
 * The ?shards=N value as a positive integer, or 0 when absent/invalid: the
 * debug seam that scatters N shard pickups across the mid-screen at Game
 * start, so shard visuals can be screenshotted without killing anything.
 * @returns {number} 0 when absent, else clamped to 1..40
 */
export function shardSpawnCount() {
  const raw = getParams().get('shards');
  if (raw === null) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.min(40, Math.max(1, Math.floor(n)));
}

/**
 * True when ?fps=1 (or fps=true, v3-M12): the Game shows the small
 * frame-time overlay (current + median ms under the HUD, updated 4x/s).
 * The frame-time ring buffer it reads is ALWAYS sampled (cheap, fixed-size),
 * so the perf e2e spec can measure without this flag.
 * @returns {boolean}
 */
export function fpsOverlay() {
  const fps = getParams().get('fps');
  return fps === '1' || fps === 'true';
}

/**
 * True when ?god=1 (or god=true): the debug invulnerability seam used by the
 * e2e roster tests (survive snipers/kamikazes while checking their behavior).
 * @returns {boolean}
 */
export function godMode() {
  const god = getParams().get('god');
  return god === '1' || god === 'true';
}

/**
 * Extra ms to stretch the wave intro card by (?holdcard=1, v3-M6): the
 * WAVE N / "⚠ WARNING" card normally runs 1.4 s / 1.5 s and is gone before
 * a headless screenshot lands — the seam holds it for 8 s so the card (and
 * the frozen world behind it) can be captured and asserted on.
 * @returns {number} 0, or 8000 when held
 */
export function holdCardMs() {
  const hold = getParams().get('holdcard');
  return hold === '1' || hold === 'true' ? 8000 : 0;
}

/**
 * True when ?tutorial=0 (or false) is present (v3-M11): the first-run
 * tutorial never starts this boot — the bare wave 1 runs instead. Used by
 * e2e specs and screenshots that exercise gameplay on a fresh save.
 * @returns {boolean}
 */
export function tutorialDisabled() {
  const t = getParams().get('tutorial');
  return t === '0' || t === 'false';
}

/**
 * The raw ?ship=<id> value, or null when absent. Debug seam for the M7 ship
 * flow: the Game boots with that ship instead of the save's equipped one
 * (only when it names a real ship — unknown ids fall back to the equipped
 * ship), so specs and screenshots can fly
 * any ship with ?scene=Game&ship=<id>.
 * @returns {string|null}
 */
export function requestedShipId() {
  return getParams().get('ship');
}

/**
 * Parse a ?bosses=N-style debug value: a non-negative integer clamped to
 * 0..99, or 0 when absent/invalid. Pure (the URL read lives in
 * requestedBossesStart) so the seam's edge cases stay unit-testable.
 * @param {string|null} raw the raw param value
 * @returns {number} 0 when absent/invalid, else the clamped floor
 */
export function parseBossesStart(raw) {
  if (raw === null) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.min(99, Math.max(0, Math.floor(n)));
}

/**
 * The ?bosses=N value (v5-M3 debug seam): seed the run's bossesPassed
 * counter so the next boss fight measures as if the run had already passed
 * N bosses (bossHpMul scales the next boss by 1.35^N). Clamped to 0..99.
 * @returns {number} 0, or the clamped starting count
 */
export function requestedBossesStart() {
  return parseBossesStart(getParams().get('bosses'));
}

/**
 * Parse a ?boss=<key>-style debug value (v5-M8): a BOSS_KEY_TO_ID key →
 * its boss id, or null for absent/unknown keys (the seam never crashes on
 * a typo; it just does not force a boss).
 * @param {string|null} raw the raw param value
 * @returns {?string} a BOSS_ROTATION id, or null
 */
export function parseBossKey(raw) {
  if (raw === null || raw === undefined) return null;
  return Object.prototype.hasOwnProperty.call(BOSS_KEY_TO_ID, String(raw))
    ? BOSS_KEY_TO_ID[String(raw)]
    : null;
}

/**
 * The ?boss=<key> value (v5-M8 debug seam): the boss id named by the key
 * (twin/warden/queen/eclipse/loom/mirror/coil/conductor), or null.
 * @returns {?string}
 */
export function requestedBossKey() {
  return parseBossKey(getParams().get('boss'));
}

/**
 * The wave a ?boss=<key> run starts at: the rotation slot the boss owns
 * (eclipse → wave 20, conductor → wave 40), or null when the param is
 * absent or unknown. The Game starts AT that wave (requestedWave loses
 * to ?boss= when both are present).
 * @returns {?number}
 */
export function requestedBossStart() {
  const id = requestedBossKey();
  return id == null ? null : waveForBossId(id);
}

/**
 * The ?chain=N value as a non-negative integer, or 0 when absent/invalid
 * (v3-M7 debug seam): the run starts with the hue chain already at N
 * (clamped 0..50) — used to capture the CHAIN HUD / shimmer without
 * grinding a chain first. The run's best-chain stat starts at N too.
 * @returns {number} 0, or the clamped chain start
 */
export function requestedChain() {
  const raw = getParams().get('chain');
  if (raw === null) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.min(50, Math.max(0, Math.floor(n)));
}

/**
 * The ?modifier=<id> value (v3-M8 debug seam): the wave modifier forced
 * for every non-boss wave instead of the seeded roll. Validated against
 * MODIFIER_IDS; unknown ids fall back to no forcing (the seeded roll runs).
 * @returns {string|null} a MODIFIER_IDS entry, or null
 */
export function requestedModifier() {
  const raw = getParams().get('modifier');
  if (raw === null) return null;
  return MODIFIER_IDS.includes(raw) ? raw : null;
}

/**
 * The ?shape=<id> value (v3-M8 debug seam): the formation shape forced for
 * every non-boss wave instead of the seeded pick. Validated against
 * FORMATION_SHAPES; unknown ids fall back to no forcing.
 * @returns {string|null} a FORMATION_SHAPES entry, or null
 */
export function requestedShape() {
  const raw = getParams().get('shape');
  if (raw === null) return null;
  return FORMATION_SHAPES.includes(raw) ? raw : null;
}
