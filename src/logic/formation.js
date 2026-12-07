// Pure formation math: grid slots, sine sway and fly-in timing.
// No Phaser here so it can be tested in Node.

/**
 * Sine sway offset for a formation (or one enemy of it) at time t.
 * @param {number} t time in seconds
 * @param {number} amplitude max horizontal offset in px (>= 0)
 * @param {number} frequency cycles per second (> 0)
 * @param {number} phase phase shift in radians (lets columns sway out of step)
 * @returns {number} horizontal offset in px, in [-amplitude, amplitude]
 */
export function swayOffset(t, amplitude, frequency, phase = 0) {
  return amplitude * Math.sin(2 * Math.PI * frequency * t + phase);
}

/**
 * 0-to-1 ramp applied to the sway offset after an enemy settles, so it glides
 * into the sway instead of jumping (the fly-in tween ends at the base slot,
 * but swayOffset at settle time can be up to +/- amplitude away). Smoothstep,
 * so both ends of the ramp have zero slope.
 * @param {number} elapsed seconds since the enemy settled
 * @param {number} rampDuration seconds for the ramp to reach full sway
 * @returns {number} 0..1
 */
export function swayRamp(elapsed, rampDuration) {
  if (rampDuration <= 0) return 1;
  const t = Math.min(Math.max(elapsed / rampDuration, 0), 1);
  return t * t * (3 - 2 * t); // smoothstep
}

/**
 * Grid slot position relative to the formation's top-left anchor.
 * @param {number} col 0-based column
 * @param {number} row 0-based row
 * @param {number} spacingX horizontal distance between columns in px
 * @param {number} spacingY vertical distance between rows in px
 * @returns {{x: number, y: number}}
 */
export function gridSlot(col, row, spacingX = 64, spacingY = 48) {
  return { x: col * spacingX, y: row * spacingY };
}

/**
 * All slots of a rectangular formation, in row-major order.
 * @param {number} rows
 * @param {number} cols
 * @param {number} spacingX
 * @param {number} spacingY
 * @returns {Array<{col: number, row: number, x: number, y: number}>}
 */
export function formationSlots(rows, cols, spacingX = 64, spacingY = 48) {
  const slots = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const { x, y } = gridSlot(col, row, spacingX, spacingY);
      slots.push({ col, row, x, y });
    }
  }
  return slots;
}

/**
 * The guardian's LINKED ally column (v3 M5): the closest COLUMN neighbor in
 * the same row — the slot a guardian spawns beside. Left neighbor wins the
 * (always equidistant) tie; a lone edge column links inward. Returns null
 * only for a 1-column formation (no neighbor exists).
 * @param {number} col the guardian's 0-based column
 * @param {number} cols the formation's column count
 * @returns {number|null} the ally's column, or null when there is none
 */
export function guardianNeighborCol(col, cols) {
  if (cols <= 1) return null;
  if (col > 0) return col - 1;
  return col + 1; // right edge links inward
}

/**
 * Fly-in delay for the i-th enemy so they arrive staggered, in seconds.
 * @param {number} index 0-based index in the formation (row-major)
 * @param {number} stagger seconds between consecutive enemies
 */
export function flyInDelay(index, stagger = 0.12) {
  return index * stagger;
}

/**
 * Fly-in start position for the i-th enemy: above the screen, with a small
 * per-enemy x scatter so the entry looks organic. Pure and deterministic.
 * @param {number} index 0-based index in the formation
 * @param {{x: number, y: number}} slot target slot (absolute px)
 * @param {object} [opts]
 * @param {number} [opts.above] how far above the slot to start (px)
 * @param {number} [opts.scatter] max horizontal scatter (px)
 */
export function flyInStart(index, slot, opts = {}) {
  const { above = 80, scatter = 24 } = opts;
  // Deterministic pseudo-scatter from the index: stable across frames.
  const scatterX = ((index * 37) % 21) - 10; // -10..10, scaled below
  const k = scatter / 10;
  return { x: slot.x + scatterX * k, y: slot.y - above - (index % 3) * 12 };
}
