// Menu pulse math (v5-M15). PURE — no Phaser, no audio imports beyond the
// track constants: the Title's logo pulses gently on the MENU music's bar
// grid, exactly the way the Conductor's metronome glow reads ITS grid
// (src/entities/bossConductor.js + conductorBarPulse in v5bosses.js) — one
// smooth sweep per bar, brightest on the bar line, never a strobe.
//
// The scheduler seam (Music.js getBarBeat) deliberately returns null for
// the menu track, so the Title runs the same INTERNAL musical clock the
// Conductor falls back to: the menu tempo's bar grid anchored at the
// screen's own start. That keeps the pulse locked to the menu music's
// tempo — and still pulsing with the music MUTED or absent, because the
// grid is pure math on a clock, not on the audio.

import { TRACK_TEMPO, STEPS_PER_BAR } from './music.js';

/** The menu track's tempo (bpm) — src/logic/music.js TRACK_TEMPO.menu. */
export const MENU_BPM = TRACK_TEMPO.menu;
/** Steps per bar on the menu grid (same constant the scheduler uses). */
export const MENU_STEPS_PER_BAR = STEPS_PER_BAR;

/**
 * The bar pulse for the menu grid at a moment: 1 exactly on the bar line,
 * decaying to 0 across the bar (one smooth sweep — same curve family as
 * conductorBarPulse, never a strobe). Pure.
 * @param {number} timeMs ms since the grid's anchor (clamped >= 0)
 * @param {number} [bpm=MENU_BPM] grid tempo
 * @param {number} [stepsPerBar=MENU_STEPS_PER_BAR] grid resolution
 * @returns {number} 0..1
 */
export function menuPulse(timeMs, bpm = MENU_BPM, stepsPerBar = MENU_STEPS_PER_BAR) {
  const steps = Number.isFinite(stepsPerBar) && stepsPerBar > 0
    ? Math.floor(stepsPerBar) : MENU_STEPS_PER_BAR;
  const stepDur = (60000 / (Number.isFinite(bpm) && bpm > 0 ? bpm : MENU_BPM))
    / steps;
  if (!(stepDur > 0)) return 0;
  const t = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0;
  const posSteps = t / stepDur;
  const bar = Math.floor(posSteps / steps);
  const stepInBar = posSteps - bar * steps;
  const frac = stepInBar / steps;
  return (1 - frac) * (1 - frac);
}

/**
 * The pulse's visual mapping for the Title logo: a GENTLE scale lift —
 * `amp` is the fraction of scale added at full pulse (default 3.5%), so
 * the name breathes without ever thumping. Pure.
 * @param {number} pulse 0..1 from menuPulse
 * @param {number} [amp=0.035] max scale lift fraction
 * @returns {number} scale multiplier >= 1
 */
export function pulseToScale(pulse, amp = 0.035) {
  const p = Number.isFinite(pulse) ? Math.min(1, Math.max(0, pulse)) : 0;
  return 1 + (Number.isFinite(amp) ? amp : 0.035) * p;
}