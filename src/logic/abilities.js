// Ship abilities (v3 M4): the PURE cooldown/eligibility math behind every
// ship's active ability. No Phaser: each ship has one ability on a cooldown,
// the Hangar's permanent Coolant track shortens the cooldown, and the demo
// autopilot's "use it when a diver is close" rule lives here too so it can be
// unit-tested in Node.
//
//   Whisper  Dash       240 px burst toward facing, 250 ms i-frames   CD  8 s
//   Wasp     Hue Burst  12-shot alternating-hue fan                  CD 10 s
//   Bulwark  Aegis Wall 4 s invulnerable                             CD 12 s
//   Prism    Hue Pulse  nova: 2 dmg to ALL current-hue enemies       CD  9 s
//
// v5-M9 adds the five new hulls' abilities:
//   Lancet   Overcharge 3 s of DOUBLE damage                         CD 18 s
//   Moth     Flare      decoy pulls the next DIVES for 3 s           CD 16 s
//   Anvil    Quake      shockwave: formation knocked UP,
//                       divers stunned 1.5 s                         CD 20 s
//   Echo     Rewind     snap back to where you were 2 s ago          CD 14 s
//   Halo     Hue Nova   nearby enemy bullets BECOME SHARDS           CD 18 s
//
// The scene keeps ONE timestamp, `abilityReadyAt` (loop-clock ms, pause-
// shifted like every other deadline — see src/scenes/game/pause.js); every
// function below takes a `state` bag exposing that field so tests can pass
// plain objects.

import { HUE_MAGENTA } from './hues.js';

/** Cooldown reduction per Coolant perm tier (src/logic/shop.js). */
export const COOLANT_REDUCTION_PER_TIER = 0.15;
/** Coolant max tier — mirrors the track's maxTier in shop.js. */
export const COOLANT_MAX_TIER = 2;

// v5-M9 Echo REWIND constants (declared above the table: the ability def
// references them; the pure helpers that use them live below).
/** How far back REWIND reaches (ms) — DESIGN: "where you were 2 s ago". */
export const REWIND_WINDOW_MS = 2000;
/**
 * How far a recorded sample may sit from the exact 2-s-ago mark and still
 * count (ms): samples land on frames (~16-33 ms apart), so the lookup takes
 * the CLOSEST sample; anything past this tolerance means there is no history
 * that old yet (the run just started) and the snap does not fire.
 */
export const REWIND_TOLERANCE_MS = 400;
/** Cap of the position ring buffer (samples are pushed per frame). */
export const REWIND_RING_CAP = 240;
/** HUE NOVA: enemy bullets within this radius of the ship convert (px). */
export const HUE_NOVA_RADIUS_PX = 150;

/**
 * The ability table, one entry per ship (keyed by ship id). `key` is the
 * trigger key for documentation; the scene wires `Z` for all ships (v4-M3).
 */
export const ABILITIES = [
  {
    shipId: 'whisper', id: 'dash', name: 'DASH', key: 'Z',
    cdMs: 8000, distancePx: 240, iFramesMs: 250, dashMs: 110,
  },
  {
    shipId: 'wasp', id: 'hueBurst', name: 'HUE BURST', key: 'Z',
    cdMs: 10000, shots: 12,
  },
  {
    shipId: 'bulwark', id: 'aegisWall', name: 'AEGIS WALL', key: 'Z',
    cdMs: 12000, invulnMs: 4000,
  },
  {
    shipId: 'prism', id: 'huePulse', name: 'HUE PULSE', key: 'Z',
    cdMs: 9000, damage: 2,
  },
  // v5-M9: the five new ships. The old four entries above never change.
  {
    shipId: 'lancet', id: 'overcharge', name: 'OVERCHARGE', key: 'Z',
    cdMs: 18000, durationMs: 3000,
  },
  {
    shipId: 'moth', id: 'flare', name: 'FLARE', key: 'Z',
    cdMs: 16000, durationMs: 3000,
  },
  {
    shipId: 'anvil', id: 'quake', name: 'QUAKE', key: 'Z',
    cdMs: 20000, stunMs: 1500, pushPx: 64, pushMs: 700,
  },
  {
    shipId: 'echo', id: 'rewind', name: 'REWIND', key: 'Z',
    cdMs: 14000, rewindMs: REWIND_WINDOW_MS, toleranceMs: REWIND_TOLERANCE_MS,
  },
  {
    shipId: 'halo', id: 'hueNova', name: 'HUE NOVA', key: 'Z',
    cdMs: 18000, radiusPx: HUE_NOVA_RADIUS_PX,
  },
];

/** Hue Burst fan: total spread in degrees, symmetric around straight up. */
export const HUE_BURST_SPREAD_DEG = 120;

/**
 * v4-M5: the one-line description shown under the ability name on Ship
 * Select, keyed by ability id. Pure data; the scene never hardcodes these.
 */
export const ABILITY_ONE_LINERS = {
  dash: 'A QUICK DODGE WITH BRIEF INVULNERABILITY',
  hueBurst: 'A 12-SHOT FAN OF ALTERNATING HUES',
  aegisWall: '4 SECONDS OF INVULNERABILITY',
  huePulse: 'DAMAGES EVERY ENEMY OF YOUR HUE',
  overcharge: 'DOUBLE DAMAGE FOR 3 SECONDS',
  flare: 'A DECOY THAT PULLS THE NEXT DIVES',
  quake: 'SHOCKWAVE KNOCKS THE FORMATION BACK',
  rewind: 'SNAP BACK TO WHERE YOU WERE 2S AGO',
  hueNova: 'NEARBY ENEMY SHOTS BECOME SHARDS',
};

// --- v5-M9 Echo REWIND (pure ring-buffer math) ---------------------------------

/**
 * A fresh, empty rewind ring buffer. Plain array so the scene can shift the
 * sample timestamps over a pause through the generic timeBookkeeping path
 * (each sample exposes its `t` as a number).
 * @returns {Array<{t: number, x: number, y: number}>}
 */
export function createRewindRing() {
  return [];
}

/**
 * Record one position sample, dropping the oldest when the ring is full.
 * Hostile inputs are skipped (never poison the ring). Pure.
 * @param {Array<{t: number, x: number, y: number}>} ring
 * @param {number} x ship x at time t
 * @param {number} y ship y at time t
 * @param {number} t scene time in ms (pause-shifted like every deadline)
 * @param {number} [cap=REWIND_RING_CAP] max samples kept
 */
export function pushRewindSample(ring, x, y, t, cap = REWIND_RING_CAP)
{
  if (!Array.isArray(ring)
    || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(t)) {
    return;
  }
  ring.push({ t, x, y });
  const max = Number.isFinite(cap) && cap > 0 ? Math.floor(cap)
    : REWIND_RING_CAP;
  while (ring.length > max) ring.shift();
}

/**
 * The position to REWIND to: the sample closest to `now - windowMs`, but
 * ONLY when it is within `toleranceMs` of that mark (no history that old
 * yet -> null, the ship stays put). Pure — the ring is a plain array of
 * {t, x, y} samples and tests pass their own.
 * @param {Array<{t: number, x: number, y: number}>} ring
 * @param {number} now scene time in ms
 * @param {number} [windowMs=REWIND_WINDOW_MS] how far back to reach
 * @param {number} [toleranceMs=REWIND_TOLERANCE_MS] max sample drift
 * @returns {?{t: number, x: number, y: number}}
 */
export function rewindTarget(ring, now, windowMs = REWIND_WINDOW_MS,
  toleranceMs = REWIND_TOLERANCE_MS) {
  if (!Array.isArray(ring) || ring.length === 0
    || !Number.isFinite(now)) {
    return null;
  }
  const want = now - (Number.isFinite(windowMs) && windowMs > 0
    ? windowMs : REWIND_WINDOW_MS);
  const tol = Number.isFinite(toleranceMs) && toleranceMs > 0
    ? toleranceMs : REWIND_TOLERANCE_MS;
  let best = null;
  let bestD = Infinity;
  for (const s of ring) {
    if (!s || !Number.isFinite(s.t)) continue;
    const d = Math.abs(s.t - want);
    if (d < bestD) { bestD = d; best = s; }
  }
  if (!best || bestD > tol) return null;
  return best;
}

// --- v5-M9 Halo HUE NOVA (pure selection) ---------------------------------------

/**
 * The bullets HUE NOVA converts: every entry of `bullets` within
 * `radiusPx` of (shipX, shipY), in input order. Pure selection over plain
 * {x, y} points (the scene maps the answers back to live sprites); entries
 * with hostile coordinates never convert. Hostile radius degrades to the
 * contract default.
 * @param {Array<{x: number, y: number}>} bullets
 * @param {number} shipX
 * @param {number} shipY
 * @param {number} [radiusPx=HUE_NOVA_RADIUS_PX]
 * @returns {Array<{x: number, y: number}>}
 */
export function hueNovaSelect(bullets, shipX, shipY, radiusPx = HUE_NOVA_RADIUS_PX) {
  if (!Array.isArray(bullets)
    || !Number.isFinite(shipX) || !Number.isFinite(shipY)) {
    return [];
  }
  const r = Number.isFinite(radiusPx) && radiusPx > 0
    ? radiusPx : HUE_NOVA_RADIUS_PX;
  const out = [];
  for (const b of bullets) {
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    if (Math.hypot(b.x - shipX, b.y - shipY) <= r) out.push(b);
  }
  return out;
}

// --- v5-M9 ability effects (pure) -----------------------------------------

/** Overcharge doubles the shot damage for its window. */
export const OVERCHARGE_DAMAGE_MUL = 2;

/**
 * Is the Lancet's Overcharge window still open at `now`? The scene keeps
 * ONE pause-shifted timestamp (`overchargeUntil`, src/scenes/game/pause.js);
 * missing/hostile values mean never overcharged.
 * @param {{overchargeUntil?: number}|null} state the scene (or test bag)
 * @param {number} now scene time in ms
 * @returns {boolean}
 */
export function overchargeActive(state, now) {
  return Number.isFinite(state?.overchargeUntil) && now < state.overchargeUntil;
}

/**
 * The damage a shot deals with (or without) Overcharge: doubled while the
 * window is open, untouched otherwise. Pure — the scene multiplies at fire
 * time so in-flight bullets keep the damage they were fired with.
 * @param {number} dmg base shot damage
 * @param {boolean} active overchargeActive()'s answer
 * @returns {number}
 */
export function overchargeDamage(dmg, active) {
  const d = Number.isFinite(dmg) ? dmg : 0;
  return active ? d * OVERCHARGE_DAMAGE_MUL : d;
}

/**
 * Is the Moth's Flare decoy still up at `now`? Same one-timestamp pattern
 * (`flareUntil`); divers launched while it is up retarget its position.
 * @param {{flareUntil?: number}|null} state the scene (or test bag)
 * @param {number} now scene time in ms
 * @returns {boolean}
 */
export function flareActive(state, now) {
  return Number.isFinite(state?.flareUntil) && now < state.flareUntil;
}

/**
 * The dive-retarget predicate: the x the NEXT dives should converge on.
 * While the flare is up it is the flare's x; otherwise null (the caller
 * falls back to the ship's x — the pre-M9 behavior). The flare position is
 * captured at USE time (`flareX`), so a decoy stays where it was lit even
 * as the ship moves away.
 * @param {{flareUntil?: number, flareX?: number}|null} state
 * @param {number} now scene time in ms
 * @returns {number|null}
 */
export function flareTargetX(state, now) {
  if (!flareActive(state, now)) return null;
  return Number.isFinite(state?.flareX) ? state.flareX : null;
}

/** Anvil quake: divers are stunned this long (ms). */
export const QUAKE_STUN_MS = 1500;
/** Anvil quake: the formation is knocked UP this far at the peak (px). */
export const QUAKE_PUSH_PX = 64;
/** Anvil quake: the up-and-back push plays over this window (ms). */
export const QUAKE_PUSH_MS = 700;

/**
 * The quake's formation-push curve: how far UP (px) the formation sits at
 * `elapsedMs` after the shockwave — a half sine that starts at 0, peaks at
 * QUAKE_PUSH_PX halfway through the window and settles back to 0 (the
 * formation is knocked back up, then drifts home). Negative/hostile
 * elapsed degrades to 0 (the push hasn't started / can't run backwards).
 * @param {number} elapsedMs ms since the quake fired
 * @param {number} [pushMs=QUAKE_PUSH_MS] window length in ms
 * @param {number} [pushPx=QUAKE_PUSH_PX] peak lift in px
 * @returns {number} upward px, 0..pushPx
 */
export function quakePushOffsetPx(elapsedMs, pushMs = QUAKE_PUSH_MS,
  pushPx = QUAKE_PUSH_PX) {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  const span = Number.isFinite(pushMs) && pushMs > 0 ? pushMs : QUAKE_PUSH_MS;
  const peak = Number.isFinite(pushPx) ? pushPx : QUAKE_PUSH_PX;
  const t = Math.min(1, elapsedMs / span);
  // Past the window the push is OVER: exactly 0 (not a float dust of
  // sin(pi)), so the formation's y settles back on baseY cleanly.
  if (t >= 1) return 0;
  return peak * Math.sin(Math.PI * t);
}

/**
 * Is a diver stunned by a quake right now? The scene stamps `stunUntil`
 * (pause-shifted) on every diver at quake time; a stunned diver's dive
 * clock stops (src/entities/enemies/behavior.js) so it hangs in place.
 * @param {{stunUntil?: number}|null} enemy the diver (or test bag)
 * @param {number} now scene time in ms
 * @returns {boolean}
 */
export function diveStunActive(enemy, now) {
  return Number.isFinite(enemy?.stunUntil) && now < enemy.stunUntil;
}

/**
 * The one-line description of an ability (v4-M5), or '' for unknown ones.
 * @param {?object} def an ABILITIES entry
 * @returns {string}
 */
export function abilityOneLiner(def) {
  if (!def) return '';
  return ABILITY_ONE_LINERS[def.id] ?? '';
}

/**
 * The cooldown label from the table: `CD 8s` — the number always comes from
 * cdMs, never hardcoded.
 * @param {?object} def an ABILITIES entry
 * @returns {string}
 */
export function abilityCooldownLabel(def) {
  if (!def) return '';
  return `CD ${def.cdMs / 1000}s`;
}

/**
 * The full ability line on Ship Select (v4-M5): `DASH — CD 8s` — name and
 * cooldown from the table.
 * @param {?object} def an ABILITIES entry
 * @returns {string}
 */
export function abilityLineText(def) {
  if (!def) return '';
  return `${def.name} — ${abilityCooldownLabel(def)}`;
}

/**
 * The ability of a ship, or null for an unknown ship id.
 * @param {string} shipId
 * @returns {?object} an ABILITIES entry
 */
export function abilityFor(shipId) {
  return ABILITIES.find((a) => a.shipId === shipId) ?? null;
}

/**
 * Cooldown fraction removed by the Coolant perm track (v3 M4): 15% per tier,
 * capped at the track's max tier; hostile levels degrade to 0.
 * @param {number} level save.perm.coolant
 * @returns {number} 0, 0.15 or 0.30
 */
export function coolantReduction(level) {
  if (!Number.isFinite(level) || level <= 0) return 0;
  const tier = Math.min(Math.floor(level), COOLANT_MAX_TIER);
  return tier * COOLANT_REDUCTION_PER_TIER;
}

/**
 * The ability's cooldown in ms for a Coolant tier.
 * @param {object} def an ABILITIES entry
 * @param {number} [coolantLevel=0] save.perm.coolant
 * @returns {number} ms
 */
export function abilityCooldownMs(def, coolantLevel = 0) {
  if (!def) return 0;
  return Math.round(def.cdMs * (1 - coolantReduction(coolantLevel)));
}

/**
 * Is the ability ready at `now`? Missing/hostile timestamps count as ready
 * (a fresh run's abilityReadyAt is 0).
 * @param {{abilityReadyAt?: number}} state the scene (or a test bag)
 * @param {number} now scene time in ms
 * @returns {boolean}
 */
export function abilityReady(state, now) {
  const readyAt = state?.abilityReadyAt;
  return !Number.isFinite(readyAt) || now >= readyAt;
}

/**
 * The next-ready timestamp after using the ability at `now`. The ability is
 * resolved from `state.shipId` (the scene exposes it; test bags can too).
 * @param {{shipId?: string, abilityReadyAt?: number}} state
 * @param {number} now scene time in ms
 * @param {number} [coolantLevel=0] save.perm.coolant
 * @returns {number} scene time in ms (now when the ship has no ability)
 */
export function nextReadyAt(state, now, coolantLevel = 0) {
  return now + abilityCooldownMs(abilityFor(state?.shipId), coolantLevel);
}

/**
 * Cooldown progress for the HUD ring: 0 right after a use, 1 when ready
 * (and forever after). Clamped to [0, 1]. The ability is resolved from
 * `state.shipId`; a ship without an ability reads as always ready.
 * @param {{shipId?: string, abilityReadyAt?: number}} state
 * @param {number} now scene time in ms
 * @param {number} [coolantLevel=0] save.perm.coolant
 * @returns {number} 0..1
 */
export function cooldownProgress(state, now, coolantLevel = 0) {
  const def = abilityFor(state?.shipId);
  if (!def) return 1;
  const readyAt = state?.abilityReadyAt;
  if (!Number.isFinite(readyAt) || now >= readyAt) return 1;
  const cd = abilityCooldownMs(def, coolantLevel);
  if (cd <= 0) return 1;
  const remaining = readyAt - now;
  return Math.min(1, Math.max(0, 1 - remaining / cd));
}

/**
 * Hue Burst fan angles in RADIANS: `count` shots symmetric around straight
 * up (0), spanning HUE_BURST_SPREAD_DEG. count 1 gives [0].
 * @param {number} [count=12]
 * @returns {number[]}
 */
export function hueBurstAngles(count = 12) {
  const c = Math.max(1, Math.floor(count) || 1);
  const spread = (HUE_BURST_SPREAD_DEG * Math.PI) / 180;
  const angles = [];
  for (let i = 0; i < c; i++) {
    angles.push((i - (c - 1) / 2) * (spread / (c - 1 || 1)));
  }
  return angles;
}

/**
 * Hue Burst hues: `count` entries alternating magenta/cyan, starting with
 * `startHue` (the ship's current hue) so the centre shot always matches.
 * @param {number} [count=12]
 * @param {number} [startHue=HUE_MAGENTA]
 * @returns {number[]}
 */
export function hueBurstHues(count = 12, startHue = HUE_MAGENTA) {
  const c = Math.max(1, Math.floor(count) || 1);
  const other = startHue === HUE_MAGENTA ? 0x22e6ff : HUE_MAGENTA;
  const hues = [];
  for (let i = 0; i < c; i++) hues.push(i % 2 === 0 ? startHue : other);
  return hues;
}

/**
 * Distance from the ship to the CLOSEST diver, or null when there are no
 * divers (the autopilot's ability trigger input).
 * @param {number} shipX
 * @param {number} shipY
 * @param {Array<{x: number, y: number}>|null} divers
 * @returns {number|null} px
 */
export function closestDiverDistance(shipX, shipY, divers) {
  if (!Array.isArray(divers) || divers.length === 0) return null;
  let best = Infinity;
  for (const d of divers) {
    if (!d) continue;
    const dist = Math.hypot(d.x - shipX, d.y - shipY);
    if (dist < best) best = dist;
  }
  return Number.isFinite(best) ? best : null;
}

/**
 * v4-M4 readout label: the trigger key plus the ability name — `Z DASH` on
 * keyboard, `✦ DASH` on touch (device-aware, like the tutorial hint text).
 * @param {?object} def an ABILITIES entry (null -> empty label)
 * @param {boolean} touch isTouchDevice()'s answer
 * @returns {string}
 */
export function abilityReadoutLabel(def, touch) {
  if (!def) return '';
  return `${touch ? '✦' : def.key} ${def.name}`;
}

/**
 * The charging countdown label: seconds left with ONE decimal ("6.4s").
 * Negative/NaN remaining clamps to "0.0s" (the caller shows READY instead).
 * @param {number} remainingMs ms until the ability is ready again
 * @returns {string}
 */
export function abilityCountdownText(remainingMs) {
  const seconds = Math.max(0, remainingMs) / 1000;
  return `${seconds.toFixed(1)}s`;
}

/**
 * The sub-line under the ability name (v4-M4): the countdown while charging,
 * the word `READY` at full charge (and for a fresh run, where the ready
 * timestamp is missing). The scene paints READY gold (#ffd75e).
 * @param {number} remainingMs ms until ready (non-finite = never charged)
 * @returns {string} "6.4s"-style countdown or "READY"
 */
export function abilityReadoutSub(remainingMs) {
  if (Number.isFinite(remainingMs) && remainingMs > 0) {
    return abilityCountdownText(remainingMs);
  }
  return 'READY';
}

/**
 * v4-M4: should the off-cooldown gold pulse + chime fire this frame? True
 * exactly once per USE, when a charging ability turns ready — never at run
 * start (the armed flag is only set when the ability fires, and the caller
 * disarms it here). Pure: the scene passes a bag with `abilityChargeArmed`.
 * @param {{abilityChargeArmed?: boolean}|null} state the scene (or test bag)
 * @param {boolean} ready is the ability ready right now
 * @returns {boolean}
 */
export function abilityReadyPulseDue(state, ready) {
  return Boolean(state && state.abilityChargeArmed === true && ready);
}

/**
 * The demo autopilot's ability rule (v3 M4): fire the ability when it is
 * READY and a diver is within `triggerPx` of the ship. Pure so ?demo=1 and
 * tests agree on exactly when the ability goes off.
 * @param {object} def an ABILITIES entry (null disables)
 * @param {{abilityReadyAt?: number}} state the scene (or a test bag)
 * @param {number} now scene time in ms
 * @param {number} [coolantLevel=0] save.perm.coolant
 * @param {number|null} closestDiverPx closest diver distance (null = none)
 * @param {number} [triggerPx=200] diver must be this close
 * @returns {boolean}
 */
export function autoUseAbility(def, state, now, coolantLevel = 0,
  closestDiverPx = null, triggerPx = 200) {
  if (!def) return false;
  if (!abilityReady(state, now)) return false;
  if (closestDiverPx == null || closestDiverPx > triggerPx) return false;
  return true;
}