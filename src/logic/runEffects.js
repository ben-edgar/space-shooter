// Run upgrade EFFECTS (v3 M3): pure derived stats computed from the run's
// upgrade LEVELS (src/logic/upgrades.js freshStacks/takeUpgrade state; the
// values are now per-level tables, not per-stack rates). The Game scene
// recomputes these on every pick and reads them for firing, movement,
// damage, aegis and drops. Everything here is Phaser-free and Node-testable.
//
// Base values mirror the pre-upgrade tuning so an unupgraded run behaves
// exactly like v1: 220ms fire cooldown, 520 px/s bullets, 280 px/s ship.
//
// M3 note: v2's per-stack rate constants (RAPID_FIRE_RATE & co) are gone —
// each upgrade's numbers live in its `levels` table in upgrades.js. The v2
// field names on the derived object (fireCooldownMs, volley, ...)
// are KEPT so the scene's current wiring keeps working; M3's new
// upgrades add NEW fields (listed under "M3 fields" below) that the card
// screen wiring task consumes.
//
// v5-M4 note: Phase Rounds is REMOVED (wrong-hue shots never damage — the
// core rule; chromaticMark replaced it). The legacy phase fields
// (phaseRounds, phaseChip, wrongHueChip) stay on the derived object as
// DEAD zeros so old readers keep working, but nothing derives damage from
// them anymore. The M4 flip-reward effects live in
// src/logic/flipUpgrades.js deriveFlipEffects — the scene merges them as
// `runEffects.flip`.

import { levelValue, levelStat, MAX_LEVEL } from './upgrades.js';

/** Fire cooldown with no upgrades (ms) — Player's v1 default. */
export const BASE_FIRE_COOLDOWN_MS = 220;
/** Bullet speed with no upgrades (px/s) — Bullets' v1 SPEED. */
export const BASE_BULLET_SPEED = 520;
/** Ship move speed with no upgrades (px/s) — Player's v1 speed. */
export const BASE_MOVE_SPEED = 280;
/** Shard pickup radius with no Magnet (px). M6 consumes this. */
export const BASE_PICKUP_RADIUS = 70;
// M7 (ships): when a SHIP is given to deriveEffects, its stats REPLACE the
// v1 base values above (a run's fire cooldown is the ship's divided by the
// Rapid Fire rate, its speed the ship's times the Thrust rate, etc.). The
// Bulwark's 'shieldStart' special adds one free Aegis charge on top of the
// upgrade levels; it refills per wave like any Aegis charge.
export const SHIP_AEGIS_BONUS = 1;

// Permanent Precision track rate (v2 M8, src/logic/shop.js): each tier
// divides the cooldown by (1 + 0.08*tier), multiplicative with Rapid Fire.
export const PERM_PRECISION_RATE = 0.08;

/** Fan step between volley bullets, degrees (Spread Shot). */
export const SPREAD_STEP_DEG = 9;

// Homing Rounds tuning: bullets curve gently toward the NEAREST matching-hue
// enemy within range; the level table in upgrades.js sets the turn rate.
export const HOMING_RANGE_PX = 300;
export const HOMING_TURN_RATE = 2.6; // v2/L1 turn rate, rad/s

// Nova Flip tuning: 1 damage to enemies within the radius (any hue), gated
// by a cooldown so holding the flip key can't fire a shockwave every frame.
export const NOVA_COOLDOWN_MS = 400;
export const NOVA_RADIUS_PX = 140; // v2/L1 radius; levels scale it

// Wing Drone tuning: follows the ship at this offset, fires one
// matching-hue bullet per drone on this clock.
export const DRONE_OFFSET = { x: -38, y: 10 };
export const DRONE_FIRE_MS = 800;

// M3 tuning constants for the new upgrades:
export const FROST_SLOW_PCT = 0.25; // Frost Rounds chill strength
export const STORM_NOVA_RADIUS_PX = 100; // Storm Barrel kill-burst radius
export const MIDAS_SCORE_MUL = 0.5; // Midas Touch's cursed score penalty
export const EXECUTOR_DURATION_MS = 2000; // Executor fire-rate buff window
export const EXECUTOR_MAX_STACKS = 3; // Executor buff stacking cap

/** Clamp a value into [min, max]. */
function clampN(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

/** levels value helper: missing/NaN counts as level 0. */
function n(stacks, id) {
  const v = stacks?.[id];
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/** The level table value (number) an owned upgrade grants at its level. */
function val(stacks, id) {
  const v = levelValue(id, n(stacks, id));
  return Number.isFinite(v) ? v : 0;
}

/** One key of an object-valued level (0 when unowned/missing). */
function stat(stacks, id, key) {
  const v = levelStat(id, n(stacks, id), key);
  return Number.isFinite(v) ? v : 0;
}

/**
 * Fire cooldown in ms: base divided by (1 + rapidFire + bloodOath), times
 * Heavy Caliber's cooldown multiplier, and by the permanent Precision
 * multiplier (1 + 0.08*permTier, M8). Levels shorten the cooldown
 * monotonically but never to zero or negative.
 */
export function fireCooldownMs(stacks, base = BASE_FIRE_COOLDOWN_MS,
  permTier = 0) {
  const perm = Number.isFinite(permTier) && permTier > 0 ? permTier : 0;
  const rapid = val(stacks, 'rapidFire');
  const oath = val(stacks, 'bloodOath');
  const heavyMul = stat(stacks, 'heavyCaliber', 'cooldownMul') || 1;
  return base / (1 + rapid + oath) * heavyMul
    / (1 + PERM_PRECISION_RATE * perm);
}

/** Bullet speed in px/s: base times (1 + the Bullet Speed level value). */
export function bulletSpeed(stacks, base = BASE_BULLET_SPEED) {
  return base * (1 + val(stacks, 'bulletSpeed'));
}

/** Ship move speed in px/s: base times (1 + the Thrust level value). */
export function moveSpeed(stacks, base = BASE_MOVE_SPEED) {
  return base * (1 + val(stacks, 'thrust'));
}

/**
 * Shard pickup radius in px: base times (1 + the Magnet level value), and
 * times Singularity's x3 when evolved. M6 seam.
 */
export function pickupRadius(stacks, base = BASE_PICKUP_RADIUS) {
  const sing = stat(stacks, 'singularity', 'pickupMul') || 1;
  return base * (1 + val(stacks, 'magnet')) * sing;
}

/**
 * Damage per hit: `base` (1, or the ship's damage on M7 ships), plus the
 * Overcharge and Heavy Caliber level values.
 */
export function bulletDamage(stacks, base = 1) {
  return base + val(stacks, 'overcharge') + stat(stacks, 'heavyCaliber', 'damage');
}

/**
 * Bullets per volley: 1 base, plus the Spread level value; Prism Lance
 * guarantees at least its 3-bullet lance (evolved upgrades merge as a
 * MAXIMUM with their pair, never a downgrade).
 */
export function volleySize(stacks) {
  return Math.max(1 + val(stacks, 'spread'),
    stat(stacks, 'prismLance', 'bullets'));
}

/**
 * Fan angles for a volley of `count` bullets, in RADIANS, symmetric around
 * straight up (0). count 1 gives [0]; count 2 gives ±SPREAD_STEP_DEG/2.
 * @param {number} count
 * @returns {number[]}
 */
export function volleyAngles(count) {
  const c = Math.max(1, Math.floor(count) || 1);
  const step = (SPREAD_STEP_DEG * Math.PI) / 180;
  const angles = [];
  for (let i = 0; i < c; i++) angles.push((i - (c - 1) / 2) * step);
  return angles;
}

/**
 * Extra enemies a bullet passes through after damaging one (total enemies
 * hit = 1 + this). Piercing's level value, at least Prism Lance's 3.
 */
export function pierceExtra(stacks) {
  return Math.max(val(stacks, 'piercing'),
    stat(stacks, 'prismLance', 'pierce'));
}

/**
 * Aegis shield charges: the Aegis level value plus an optional ship bonus
 * (the Bulwark's 'shieldStart' special, M7). Refilled per wave.
 */
export function aegisCharges(stacks, shipBonus = 0) {
  return val(stacks, 'aegis') + shipBonus;
}

/**
 * Shard drop modifiers for src/logic/economy.js rollDrop: Scavenger adds
 * drop chance, Wealth adds value (v2 shape, kept).
 * @returns {{dropBonus: number, valueBonus: number}}
 */
export function dropMods(stacks) {
  return {
    dropBonus: val(stacks, 'scavengerRun'),
    valueBonus: val(stacks, 'wealth'),
  };
}

/**
 * Every derived stat in one plain object — the shape the Game scene caches
 * as `runEffects` and Bullets/Player read. Pure function of the levels and,
 * on M7, the ship: when `ship` (a src/logic/ships.js entry) is given, its
 * speed, fireCooldownMs and damage REPLACE the v1 base values, and its
 * 'shieldStart' special adds SHIP_AEGIS_BONUS Aegis charges on top.
 *
 * v2 fields (fireCooldownMs, bulletSpeed, moveSpeed, pickupRadius, damage,
 * volley, volleyAngles, pierceExtra, phaseRounds (dead since v5-M4),
 * homing, novaFlip,
 * wingDrone, aegis, dropBonus, valueBonus) keep their meaning. M3 fields
 * are new and additive:
 *   phaseChip, homingTurnRate, novaRadius, droneCount, droneDamage,
 *   prismLance, pierceDamageBonus, hueStorm, wrongHueChip, swarmCore,
 *   singularity, dropAll, twinEvery, ricochetBounces, enemySlow,
 *   frostSlowPct, frostDuration, berserkRate, thornRadius, critChance,
 *   hitboxScale, stormNovaChance, stormNovaRadius, shieldRegenMs,
 *   dodgeChance, bloodOathRate, shardMul, scoreMul, waveShardBonus,
 *   enemyBulletSlow, enemyFireRateUp, ramDamage, executorRate,
 *   executorDurationMs, executorMaxStacks, levels
 * @param {Object<string, number>} stacks run levels (freshStacks shape)
 * @param {{speed?: number, fireCooldownMs?: number, damage?: number,
 *          special?: string}|null} [ship] the ship's stat line, or null
 * @param {{precision?: number}} [perm] the save's permanent tracks (M8)
 */
export function deriveEffects(stacks = {}, ship = null, perm = {}) {
  const mods = dropMods(stacks);
  const aegisBonus = ship && ship.special === 'shieldStart'
    ? SHIP_AEGIS_BONUS : 0;
  const permPrecision = Number.isFinite(perm?.precision) && perm.precision > 0
    ? perm.precision : 0;
  const vs = volleySize(stacks);
  // v5-M4: phaseRounds is gone from the pool — even a stale stack entry
  // cannot revive wrong-hue chips (the core rule). The legacy fields below
  // stay as dead zeros; the mark math lives in flipUpgrades.js.
  const hueStorm = n(stacks, 'hueStorm') > 0;
  const novaActive = n(stacks, 'novaFlip') > 0 || hueStorm;
  const novaRadius = (val(stacks, 'novaFlip') || (hueStorm ? NOVA_RADIUS_PX : 0))
    * (stat(stacks, 'hueStorm', 'novaRadiusMul') || 1);
  const drones = Math.max(stat(stacks, 'wingDrone', 'drones'),
    stat(stacks, 'swarmCore', 'drones'));
  const droneDamage = stat(stacks, 'wingDrone', 'droneDamage')
    + stat(stacks, 'swarmCore', 'droneDamageBonus');
  const singularity = n(stacks, 'singularity') > 0;
  const singLevels = levelValue('singularity', n(stacks, 'singularity'));
  const frostOwned = n(stacks, 'frostRounds') > 0;
  const quickOwned = n(stacks, 'quickDraw') > 0;
  return {
    fireCooldownMs: fireCooldownMs(
      stacks, ship?.fireCooldownMs ?? BASE_FIRE_COOLDOWN_MS, permPrecision),
    bulletSpeed: bulletSpeed(stacks),
    moveSpeed: moveSpeed(stacks, ship?.speed ?? BASE_MOVE_SPEED),
    pickupRadius: pickupRadius(stacks),
    damage: bulletDamage(stacks, ship?.damage ?? 1),
    volley: vs,
    volleyAngles: volleyAngles(vs), // radians
    // v5-M9: the ship's own pierce (Lancet's needle: 1) ADDS to the
    // upgrade-derived budget — ships never lose the upgrade's value.
    pierceExtra: pierceExtra(stacks)
      + (Number.isFinite(ship?.pierce) ? ship.pierce : 0),
    // v5-M4 legacy dead fields (kept as constants; nothing damages from
    // them — wrong-hue shots NEVER damage).
    phaseRounds: false,
    phaseChip: 0,
    homing: n(stacks, 'homing') > 0,
    homingTurnRate: val(stacks, 'homing') || HOMING_TURN_RATE,
    novaFlip: novaActive,
    novaRadius,
    wingDrone: drones > 0,
    droneCount: drones,
    droneDamage,
    aegis: aegisCharges(stacks, aegisBonus),
    dropBonus: mods.dropBonus,
    valueBonus: mods.valueBonus,
    // --- M3 fields -----------------------------------------------------
    prismLance: n(stacks, 'prismLance') > 0,
    pierceDamageBonus: stat(stacks, 'prismLance', 'pierceDamage'),
    hueStorm,
    wrongHueChip: 0,
    swarmCore: n(stacks, 'swarmCore') > 0,
    singularity,
    dropAll: !!(singLevels && singLevels.dropAll),
    twinEvery: val(stacks, 'twinCannon'), // every Nth volley; 0 = none
    ricochetBounces: val(stacks, 'ricochet'),
    enemySlow: val(stacks, 'slowField'),
    frostSlowPct: frostOwned ? FROST_SLOW_PCT : 0,
    frostDuration: val(stacks, 'frostRounds'),
    berserkRate: val(stacks, 'berserk'), // fire rate per life lost
    thornRadius: val(stacks, 'thornBurst'),
    critChance: val(stacks, 'luckyCharm'),
    hitboxScale: quickOwned ? val(stacks, 'quickDraw') : 1,
    stormNovaChance: val(stacks, 'stormBarrel'),
    stormNovaRadius: n(stacks, 'stormBarrel') > 0 ? STORM_NOVA_RADIUS_PX : 0,
    shieldRegenMs: val(stacks, 'shieldBattery') * 1000,
    dodgeChance: val(stacks, 'warpDrive'),
    bloodOathRate: val(stacks, 'bloodOath'),
    shardMul: val(stacks, 'midasTouch') || 1,
    scoreMul: n(stacks, 'midasTouch') > 0 ? MIDAS_SCORE_MUL : 1,
    waveShardBonus: val(stacks, 'greedy'),
    enemyBulletSlow: stat(stacks, 'feverDream', 'bulletSlow'),
    enemyFireRateUp: stat(stacks, 'feverDream', 'enemyFireUp'),
    ramDamage: val(stacks, 'kineticLeap'),
    executorRate: val(stacks, 'executor'),
    executorDurationMs: n(stacks, 'executor') > 0 ? EXECUTOR_DURATION_MS : 0,
    executorMaxStacks: n(stacks, 'executor') > 0 ? EXECUTOR_MAX_STACKS : 0,
    levels: { ...stacks },
  };
}

/**
 * Derived effects of an unupgraded run (all-zero levels): the v1 behavior,
 * used as the Bullets fallback before the Game wires real effects.
 */
export const NO_EFFECTS = deriveEffects({});

/** Normalize an angle to (-PI, PI]. */
export function normalizeAngle(a) {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x <= -Math.PI) x += 2 * Math.PI;
  return x;
}

/**
 * Homing steer (Homing Rounds): rotate a velocity vector toward (tx, ty) by
 * at most `maxTurnRad` radians THIS call, keeping the speed constant. Pure
 * vector math so the curve is testable in Node; the scene passes
 * maxTurnRad = runEffects.homingTurnRate * dt/1000 per frame.
 * @returns {{vx: number, vy: number}} the new velocity
 */
export function steerToward(vx, vy, x, y, tx, ty, maxTurnRad) {
  const speed = Math.hypot(vx, vy);
  if (speed === 0) return { vx, vy };
  const turn = clampN(
    normalizeAngle(Math.atan2(ty - y, tx - x) - Math.atan2(vy, vx)),
    -Math.abs(maxTurnRad), Math.abs(maxTurnRad));
  const a = Math.atan2(vy, vx) + turn;
  return { vx: Math.cos(a) * speed, vy: Math.sin(a) * speed };
}

/** Re-exported so consumers can cap levels without importing upgrades.js. */
export { MAX_LEVEL };