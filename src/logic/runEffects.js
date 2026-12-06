// Run upgrade EFFECTS (v2 M5): pure derived stats computed from the run's
// upgrade stacks (src/logic/upgrades.js freshStacks/takeUpgrade state). The
// Game scene recomputes these on every pick and reads them for firing,
// movement, damage, aegis and drops. Everything here is Phaser-free and
// Node-testable; M6 (shards) will read pickupRadius/dropMods from the same
// object.
//
// Base values mirror the pre-upgrade tuning so an unupgraded run behaves
// exactly like v1: 220ms fire cooldown, 520 px/s bullets, 280 px/s ship.

/** Fire cooldown with no upgrades (ms) — Player's v1 default. */
export const BASE_FIRE_COOLDOWN_MS = 220;
/** Bullet speed with no upgrades (px/s) — Bullets' v1 SPEED. */
export const BASE_BULLET_SPEED = 520;
/** Ship move speed with no upgrades (px/s) — Player's v1 speed. */
export const BASE_MOVE_SPEED = 280;
/** Shard pickup radius with no Magnet stacks (px). M6 consumes this. */
export const BASE_PICKUP_RADIUS = 70;
// M7 (ships): when a SHIP is given to deriveEffects, its stats REPLACE the
// v1 base values above (a run's fire cooldown is the ship's divided by the
// Rapid Fire rate, its speed the ship's times the Thrust rate, etc.). The
// Bulwark's 'shieldStart' special adds one free Aegis charge on top of the
// upgrade stacks; it refills per wave like any Aegis charge.
export const SHIP_AEGIS_BONUS = 1;

// Per-stack rates (DESIGN.md: Run upgrades table).
export const RAPID_FIRE_RATE = 0.18; // cooldown divided by 1 + rate*stacks
// Permanent Precision track rate (v2 M8, src/logic/shop.js): each tier also
// divides the cooldown by (1 + 0.08*tier), stacking multiplicatively with
// the run's Rapid Fire stacks.
export const PERM_PRECISION_RATE = 0.08;
export const BULLET_SPEED_RATE = 0.15;
export const THRUST_RATE = 0.12;
export const MAGNET_RATE = 0.6;
export const SCAVENGER_DROP_BONUS = 0.1; // +10% drop chance per stack

/** Fan step between volley bullets, degrees (Spread Shot). */
export const SPREAD_STEP_DEG = 9;

// Homing Rounds tuning: bullets curve gently toward the NEAREST matching-hue
// enemy within range, at a limited turn rate (a curve, never a lock-on snap).
export const HOMING_RANGE_PX = 300;
export const HOMING_TURN_RATE = 2.6; // rad/s

// Nova Flip tuning: 1 damage to enemies within the radius (any hue), gated by
// a cooldown so holding the flip key can't fire a shockwave every frame.
export const NOVA_RADIUS_PX = 140;
export const NOVA_COOLDOWN_MS = 400;

// Wing Drone tuning: follows the ship at this offset, fires one
// matching-hue bullet on this clock.
export const DRONE_OFFSET = { x: -38, y: 10 };
export const DRONE_FIRE_MS = 800;

/** Clamp a value into [min, max]. */
function clampN(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

/** stacks value helper: missing/NaN counts as 0. */
function n(stacks, id) {
  const v = stacks?.[id];
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Fire cooldown in ms: base divided by (1 + 0.18*rapidFire) and by the
 * permanent Precision multiplier (1 + 0.08*permTier, M8). More stacks is
 * a shorter cooldown, never zero or negative.
 */
export function fireCooldownMs(stacks, base = BASE_FIRE_COOLDOWN_MS,
  permTier = 0) {
  const perm = Number.isFinite(permTier) && permTier > 0 ? permTier : 0;
  return base / (1 + RAPID_FIRE_RATE * n(stacks, 'rapidFire'))
    / (1 + PERM_PRECISION_RATE * perm);
}

/** Bullet speed in px/s: base times (1 + 0.15*bulletSpeed). */
export function bulletSpeed(stacks, base = BASE_BULLET_SPEED) {
  return base * (1 + BULLET_SPEED_RATE * n(stacks, 'bulletSpeed'));
}

/** Ship move speed in px/s: base times (1 + 0.12*thrust). */
export function moveSpeed(stacks, base = BASE_MOVE_SPEED) {
  return base * (1 + THRUST_RATE * n(stacks, 'thrust'));
}

/** Shard pickup radius in px: base times (1 + 0.6*magnet). M6 seam. */
export function pickupRadius(stacks, base = BASE_PICKUP_RADIUS) {
  return base * (1 + MAGNET_RATE * n(stacks, 'magnet'));
}

/**
 * Damage per hit: `base` (1, or the ship's damage on M7 ships), +1 per
 * Overcharge stack.
 */
export function bulletDamage(stacks, base = 1) {
  return base + n(stacks, 'overcharge');
}

/** Bullets per volley: 1 base, +1 per Spread stack. */
export function volleySize(stacks) {
  return 1 + n(stacks, 'spread');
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
 * Extra enemies a bullet passes through after damaging one: 0 without
 * Piercing, else the stack count (total enemies hit = 1 + stacks).
 */
export function pierceExtra(stacks) {
  return n(stacks, 'piercing');
}

/**
 * Aegis shield charges: the stack count (max 2) plus an optional ship bonus
 * (the Bulwark's 'shieldStart' special, M7). Refilled per wave.
 */
export function aegisCharges(stacks, shipBonus = 0) {
  return n(stacks, 'aegis') + shipBonus;
}

/**
 * Shard drop modifiers for src/logic/economy.js rollDrop: Scavenger adds
 * drop chance, Wealth adds value. Stored from M5 on; M6 wires them in.
 * @returns {{dropBonus: number, valueBonus: number}}
 */
export function dropMods(stacks) {
  return {
    dropBonus: SCAVENGER_DROP_BONUS * n(stacks, 'scavengerRun'),
    valueBonus: n(stacks, 'wealth'),
  };
}

/**
 * Every derived stat in one plain object — the shape the Game scene caches as
 * `runEffects` and Bullets/Player read. Pure function of the stacks and, on
 * M7, the ship: when `ship` (a src/logic/ships.js entry) is given, its speed,
 * fireCooldownMs and damage REPLACE the v1 base values, and its 'shieldStart'
 * special adds SHIP_AEGIS_BONUS Aegis charges on top of the stacks.
 * @param {Object<string, number>} stacks run stacks (freshStacks shape)
 * @param {{speed?: number, fireCooldownMs?: number, damage?: number,
 *          special?: string}|null} [ship] the ship's stat line, or null
 * @param {{precision?: number}} [perm] the save's permanent tracks (M8):
 *        only `precision` feeds the fire cooldown here.
 */
export function deriveEffects(stacks = {}, ship = null, perm = {}) {
  const mods = dropMods(stacks);
  const aegisBonus = ship && ship.special === 'shieldStart'
    ? SHIP_AEGIS_BONUS : 0;
  const permPrecision = Number.isFinite(perm?.precision) && perm.precision > 0
    ? perm.precision : 0;
  return {
    fireCooldownMs: fireCooldownMs(
      stacks, ship?.fireCooldownMs ?? BASE_FIRE_COOLDOWN_MS, permPrecision),
    bulletSpeed: bulletSpeed(stacks),
    moveSpeed: moveSpeed(stacks, ship?.speed ?? BASE_MOVE_SPEED),
    pickupRadius: pickupRadius(stacks),
    damage: bulletDamage(stacks, ship?.damage ?? 1),
    volley: volleySize(stacks),
    volleyAngles: volleyAngles(volleySize(stacks)), // radians
    pierceExtra: pierceExtra(stacks),
    phaseRounds: n(stacks, 'phaseRounds') > 0,
    homing: n(stacks, 'homing') > 0,
    novaFlip: n(stacks, 'novaFlip') > 0,
    wingDrone: n(stacks, 'wingDrone') > 0,
    aegis: aegisCharges(stacks, aegisBonus),
    dropBonus: mods.dropBonus,
    valueBonus: mods.valueBonus,
  };
}

/**
 * Derived effects of an unupgraded run (all-zero stacks): the v1 behavior,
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
 * maxTurnRad = HOMING_TURN_RATE * dt/1000 per frame.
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