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
// The scene keeps ONE timestamp, `abilityReadyAt` (loop-clock ms, pause-
// shifted like every other deadline — see src/scenes/game/pause.js); every
// function below takes a `state` bag exposing that field so tests can pass
// plain objects.

import { HUE_MAGENTA } from './hues.js';

/** Cooldown reduction per Coolant perm tier (src/logic/shop.js). */
export const COOLANT_REDUCTION_PER_TIER = 0.15;
/** Coolant max tier — mirrors the track's maxTier in shop.js. */
export const COOLANT_MAX_TIER = 2;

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
};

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