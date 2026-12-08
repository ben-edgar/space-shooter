// Pure flinker timing rules (v3 M5, DESIGN.md "v3-M5"): the flinker flips
// hue every FLINKER_FLIP_MS with a FLINKER_TELEGRAPH_MS glow warning before
// every flip. The flip schedule is a pure function of the enemy's own
// accumulated clock, so it is testable in Node and unaffected by frame
// timing or pause (the scene accumulates the clock with clamped, slowed
// deltas — same pattern as the formation sway).

import { flipHue } from './hues.js';

/** Gap between two hue flips (ms). DESIGN: "flips hue every 2.5 s". */
export const FLINKER_FLIP_MS = 2500;
/** Glow telegraph before each flip (ms). DESIGN: "400 ms glow telegraph". */
export const FLINKER_TELEGRAPH_MS = 400;

/**
 * The flinker's flip phase for one elapsed-clock value: which cycle we are
 * in, whether the telegraph window is open, and when the next flip lands.
 * - flip 0 happens at elapsed = FLINKER_FLIP_MS, 2*FLINKER_FLIP_MS, ...
 * - the telegraph is the LAST FLINKER_TELEGRAPH_MS of every cycle, i.e. it
 *   always precedes a flip (including the very first one).
 * @param {number} elapsedMs the flinker's own accumulated clock (ms, >= 0)
 * @returns {{index: number, telegraph: boolean, nextFlipAt: number}}
 *   index = flips completed so far (hue = index even → base hue);
 *   telegraph = the glow warning is on; nextFlipAt = the flip deadline.
 */
export function flinkerPhase(elapsedMs) {
  const t = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const index = Math.floor(t / FLINKER_FLIP_MS);
  const cycle = t - index * FLINKER_FLIP_MS;
  const telegraph = cycle >= FLINKER_FLIP_MS - FLINKER_TELEGRAPH_MS;
  return { index, telegraph, nextFlipAt: (index + 1) * FLINKER_FLIP_MS };
}

/**
 * The flinker's hue after `index` flips starting from its spawn hue: even
 * indices keep the base hue, odd ones show the opposite. Pure so the demo
 * autopilot and tests can predict a flinker's hue at any clock value.
 * @param {number} baseHue the hue it spawned with (magenta or cyan)
 * @param {number} index flips completed so far (>= 0)
 * @returns {number} HUE_MAGENTA or HUE_CYAN
 */
export function flinkerHueFor(baseHue, index) {
  const i = Math.max(0, Math.floor(index) || 0);
  return i % 2 === 0 ? baseHue : flipHue(baseHue);
}