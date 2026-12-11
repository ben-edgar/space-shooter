// Per-ship gun shapes (v5-M9): pure firing-behavior data for the new hulls,
// Phaser-free so the cadence/angle math is unit-testable in Node. The old
// four ships have NO plan here (gunPlanFor returns null) and fire exactly
// the pre-M9 volley. Also home for the Echo ghost-volley cadence and the
// Halo satellites' orbit/recharge math (same rule: pure, tested).

/** Moth side-gun splay, degrees either side of straight up. */
export const MOTH_SIDE_GUN_DEG = 22;

/**
 * Moth forward-shot cadence: the weak centre shot fires on every Nth volley
 * (the diagonal side guns fire EVERY volley). Volley 1 counts as 1, so the
 * forward shot rides volleys 1, 3, 5, ... — half the side-gun cadence.
 */
export const MOTH_FORWARD_EVERY = 2;

/**
 * The two diagonal side-gun angles in RADIANS, symmetric around straight
 * up (0): -22° and +22°.
 * @returns {number[]}
 */
export function mothSideGunAngles() {
  const r = (MOTH_SIDE_GUN_DEG * Math.PI) / 180;
  return [-r, r];
}

/**
 * Does the Moth's weak forward shot fire on this volley? Pure cadence
 * predicate (1-based volley count): true on odd volleys — every other shot,
 * so the forward gun runs at half the side guns' cadence. Hostile counts
 * degrade to false.
 * @param {number} volleyCount the player's volley counter AFTER increment
 * @returns {boolean}
 */
export function mothFiresForward(volleyCount) {
  if (!Number.isFinite(volleyCount) || volleyCount < 1) return false;
  return Math.floor(volleyCount) % MOTH_FORWARD_EVERY === 1;
}

/**
 * The gun plan of a ship, or null for every ship without one (the old four
 * and any unknown id — their volley shape comes from the run effects alone).
 * Currently only the Moth's 'twinDiagonal' special.
 * @param {?object} ship a src/logic/ships.js entry
 * @returns {?{sideAngles: number[], forwardEvery: number}}
 */
export function gunPlanFor(ship) {
  if (!ship || ship.special !== 'twinDiagonal') return null;
  return {
    sideAngles: mothSideGunAngles(),
    forwardEvery: MOTH_FORWARD_EVERY,
  };
}

/**
 * Anvil shell speed multiplier: shells are BIGGER and SLOWER than the
 * standard bolt (they keep the hue rule — the shell is tinted with the
 * shot's hue like any bullet, src/entities/Bullets.js).
 */
export const SHELL_SPEED_MUL = 0.7;

/** The Phaser texture key of the shell bolt (built in Bullets.js). */
export const SHELL_TEXTURE = 'bulletShell';

/** True for shell ships (the Anvil's 'shells' special). */
export function isShellShip(ship) {
  return Boolean(ship) && ship.special === 'shells';
}

// --- v5-M9 Echo: the ghost volley (pure cadence) -----------------------------

/** ECHO: every Nth volley repeats as a ghost (volleys 4, 8, 12, ...). */
export const ECHO_GHOST_EVERY = 4;
/** ECHO: the ghost repeats the volley this long after it (ms). */
export const ECHO_GHOST_DELAY_MS = 150;

/** True for Echo ('echoVolley' special). */
export function isEchoShip(ship) {
  return Boolean(ship) && ship.special === 'echoVolley';
}

/**
 * Does this volley get a ghost echo? Pure cadence predicate (1-based
 * volley count AFTER increment): true on volleys 4, 8, 12, .... Hostile
 * counts degrade to false.
 * @param {number} volleyCount the player's volley counter AFTER increment
 * @returns {boolean}
 */
export function echoFiresGhost(volleyCount) {
  if (!Number.isFinite(volleyCount) || volleyCount < 1) return false;
  return Math.floor(volleyCount) % ECHO_GHOST_EVERY === 0;
}

// --- v5-M9 Halo: the orbiting satellites (pure math) --------------------------

/** HALO carries exactly two satellites. */
export const SATELLITE_COUNT = 2;
/** Each satellite blocks ONE enemy bullet, then recharges this long (ms).
 *  The recharge is PER SATELLITE — one shot down never grounds the other. */
export const SATELLITE_RECHARGE_MS = 6000;
/** Orbit radius around the ship (px at base scale). */
export const SATELLITE_ORBIT_RADIUS_PX = 38;
/** One full orbit takes this long (ms). */
export const SATELLITE_ORBIT_PERIOD_MS = 1600;
/** Contact radius: a bullet this close to an UP satellite is blocked (px).
 *  Enemy bullets are 14px dots (r 7); the satellite dot is ~10px — 12 is a
 *  generous, honest contact band (frame-step proof: bullets move <= ~8px
 *  per frame, well inside it). */
export const SATELLITE_CONTACT_PX = 12;

/** True for Halo ('satellites' special). */
export function isSatelliteShip(ship) {
  return Boolean(ship) && ship.special === 'satellites';
}

/**
 * The orbit angle (radians) of satellite `index` at scene time `t`:
 * the two dots sit opposite each other (π apart) and circle the ship once
 * per SATELLITE_ORBIT_PERIOD_MS. Hostile time degrades to the base angle.
 * @param {number} index 0 or 1
 * @param {number} t scene time in ms
 * @returns {number} radians
 */
export function satelliteAngle(index, t) {
  const i = Number.isFinite(index) ? Math.floor(index) : 0;
  const time = Number.isFinite(t) ? t : 0;
  const spin = (2 * Math.PI * time) / SATELLITE_ORBIT_PERIOD_MS;
  return spin + (i * Math.PI);
}

/**
 * The orbit position of satellite `index` around (shipX, shipY).
 * @param {number} index 0 or 1
 * @param {number} shipX
 * @param {number} shipY
 * @param {number} t scene time in ms
 * @returns {{x: number, y: number}}
 */
export function satellitePos(index, shipX, shipY, t) {
  const a = satelliteAngle(index, t);
  return {
    x: shipX + Math.cos(a) * SATELLITE_ORBIT_RADIUS_PX,
    y: shipY + Math.sin(a) * SATELLITE_ORBIT_RADIUS_PX,
  };
}

/**
 * Is satellite `sat` able to block right now? Up until its (pause-shifted)
 * `downUntil` stamp; missing/hostile stamps mean up (a fresh run's satellites
 * all block). Pure.
 * @param {{downUntil?: number}|null} sat
 * @param {number} now scene time in ms
 * @returns {boolean}
 */
export function satelliteUp(sat, now) {
  if (!sat) return false;
  return !Number.isFinite(sat.downUntil) || now >= sat.downUntil;
}

/**
 * The recharge stamp after a satellite blocked a bullet at `now`: it comes
 * back SATELLITE_RECHARGE_MS later — INDIVIDUALLY, the other satellite keeps
 * orbiting and blocking through the whole window (the cleaner reading of
 * DESIGN's "each block one enemy bullet (recharge 6 s)").
 * @param {number} now scene time in ms
 * @returns {number} the downUntil stamp
 */
export function satelliteDownUntil(now) {
  const t = Number.isFinite(now) ? now : 0;
  return t + SATELLITE_RECHARGE_MS;
}