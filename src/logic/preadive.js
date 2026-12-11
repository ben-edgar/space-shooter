// The pre-dive tell (v5-M12, DESIGN: "Readable in the busiest waves").
// Pure timing, no Phaser — unit-tested in Node.
//
// An ordinary diver (the dive scheduler's pick) no longer leaves the
// formation cold: it hangs in a 'pre-diving' wind-up for PRE_DIVE_TELL_MS
// showing a steady glint (alpha ramps 0 -> 1, never oscillates, so Reduced
// Flashing keeps it fully readable), THEN the dive launches. Lancers keep
// their separate 0.5 s LINE telegraph and kamikazes their parked-launch —
// this tell is only the formation-exit moment for ordinary divers.

/**
 * The tell length (ms). The DESIGN floor is 300 ms ("long enough to
 * react"); 350 keeps a beat of pressure after it.
 */
export const PRE_DIVE_TELL_MS = 350;

/**
 * Has the wind-up finished (launch the dive)? The clock is the caller's
 * clamped, slowed per-frame accumulation (pause- and Slow-Field-proof).
 * @param {number} tellT accumulated ms since the tell opened
 * @returns {boolean}
 */
export function preDiveDone(tellT) {
  return tellT >= PRE_DIVE_TELL_MS;
}

/**
 * The glint's alpha for the wind-up: a steady 0 -> 1 ramp over the tell
 * (a glint BRIGHTENING into the launch, never a strobe — Reduced Flashing
 * safe). Clamped at both ends.
 * @param {number} tellT accumulated ms since the tell opened
 * @returns {number} 0..1
 */
export function preDiveGlintAlpha(tellT) {
  if (!Number.isFinite(tellT) || tellT <= 0) return 0;
  return Math.min(1, tellT / PRE_DIVE_TELL_MS);
}