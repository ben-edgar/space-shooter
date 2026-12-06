// Pure hue-matching rules for the M4 twist. No Phaser here so it can be
// tested in Node. The whole twist in one line: only a bullet whose hue
// equals the enemy's hue deals damage; the other hue passes through.

/** Magenta #ff2bd6 — one of the two game hues. */
export const HUE_MAGENTA = 0xff2bd6;
/** Cyan #22e6ff — the other game hue. */
export const HUE_CYAN = 0x22e6ff;

/** Both playable hues, in a stable order. */
export const HUES = [HUE_MAGENTA, HUE_CYAN];

/**
 * Can a bullet of `bulletHue` damage an enemy of `enemyHue`? Only an exact
 * hue match deals damage; everything else passes through (with a spark).
 * @param {number} bulletHue
 * @param {number} enemyHue
 * @returns {boolean}
 */
export function canDamage(bulletHue, enemyHue) {
  return bulletHue === enemyHue;
}

/**
 * Flip a hue to its opposite: magenta ⇄ cyan. Any unknown value becomes
 * magenta (defensive: the twist needs two well-defined states).
 * @param {number} hue
 * @returns {number} the other hue
 */
export function flipHue(hue) {
  return hue === HUE_MAGENTA ? HUE_CYAN : HUE_MAGENTA;
}

/**
 * The hue of the shotIndex-th shot for an altHue gun (the Prism ship's
 * special, v2 M7): shots alternate magenta and cyan REGARDLESS of the
 * player's current hue — the cycle is a pure function of the shot count, so
 * it is deterministic and testable (shot 0 magenta, 1 cyan, 2 magenta, ...).
 * @param {number} shotIndex 0-based count of shots fired so far
 * @returns {number} HUE_MAGENTA or HUE_CYAN
 */
export function altHueForShot(shotIndex) {
  const i = Number.isFinite(shotIndex) && shotIndex >= 0
    ? Math.floor(shotIndex) : 0;
  return i % 2 === 0 ? HUE_MAGENTA : HUE_CYAN;
}

/**
 * CSS hex string for a hue (HUD/labels), e.g. '#ff2bd6'.
 * @param {number} hue
 * @returns {string}
 */
export function hueHex(hue) {
  return `#${hue.toString(16).padStart(6, '0')}`;
}

/**
 * Assign a hue to each of `count` enemies of a wave. `cyanRatio` (0..1) is
 * the share of cyan drones; the rest are magenta. Randomness is injected so
 * tests are deterministic. When the wave asks for a mix (cyanRatio > 0 and
 * there are at least two enemies) at least one of each hue is guaranteed,
 * so a mixed wave can never accidentally come out single-hue.
 * @param {number} count how many enemies the wave spawns
 * @param {number} cyanRatio share of cyan enemies, clamped to [0, 1]
 * @param {() => number} [rng=Math.random] uniform [0,1)
 * @returns {number[]} one hue per enemy
 */
export function assignWaveHues(count, cyanRatio, rng = Math.random) {
  const ratio = Math.min(Math.max(cyanRatio, 0), 1);
  const hues = [];
  for (let i = 0; i < count; i++) {
    hues.push(rng() < ratio ? HUE_CYAN : HUE_MAGENTA);
  }
  // Guarantee the mix: a wave that asked for cyan must show some cyan, and
  // one that asked for none must stay pure magenta.
  if (count >= 2 && ratio > 0) {
    const hasCyan = hues.includes(HUE_CYAN);
    const hasMagenta = hues.includes(HUE_MAGENTA);
    if (!hasCyan) {
      hues[Math.floor(rng() * count) % count] = HUE_CYAN;
    } else if (!hasMagenta && ratio < 1) {
      hues[Math.floor(rng() * count) % count] = HUE_MAGENTA;
    }
  }
  return hues;
}
