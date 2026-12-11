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

// --- v3-M8: formation SHAPES (endless variety) -----------------------------
//
// From wave 6 the seeded rng picks a shape per wave instead of the plain
// grid. Every shape keeps the wave's slot COUNT (rows*cols) and the slot
// row/col indices, so the roster, elite/guardian links and relayout all keep
// working; only the (x, y) placement changes.

/** The shape ids, in the order the seeded draw indexes them. */
export const FORMATION_SHAPES = ['grid', 'wedge', 'pillars', 'stagger'];

/** First wave a non-grid shape can be picked (waves 1-5 are always grid).
 * The draw is SKIPPED before this wave, so ?seed= streams stay untouched. */
export const FORMATION_SHAPE_FIRST_WAVE = 6;

// Wedge: how much narrower the deepest row gets (fraction of the top row's
// width removed at the tip of the V).
const WEDGE_TAPER = 0.65;

// Pillars: the tallest a single pillar column may grow, in px. The stack is
// compressed to fit when the raw rows*spacingY would exceed it (a 4x8 wave
// would otherwise run 690px down the screen). v5-M5 further caps the band
// with the reaction gap (opts.maxBandY), which is tighter on every screen.
const PILLAR_MAX_BAND = 620;

// v5-M5 portrait pillars: on playfields narrower than this, the two pillar
// columns split into TWO PER SIDE (4 total) hugging the very field edges,
// with the rows compressed into the band between the top margin and the
// reaction gap.
export const NARROW_PILLAR_WIDTH = 500;

// v5-M5: how far inside the field edge the outermost portrait pillar column
// sits (center-relative x = ±(fieldWidth / 2 - PILLAR_EDGE_INSET)).
const PILLAR_EDGE_INSET = 26;

/**
 * Pick this wave's formation shape (v3-M8). Waves before
 * FORMATION_SHAPE_FIRST_WAVE are always 'grid' and draw NOTHING (the seeded
 * channel stays untouched — the same short-circuit contract rollElite and
 * rollModifier use). From wave 6 on, exactly one draw picks the shape.
 * @param {number} wave 1-based wave number
 * @param {() => number} [rng=Math.random] uniform [0,1) source
 * @returns {string} a FORMATION_SHAPES id
 */
export function pickFormationShape(wave, rng = Math.random) {
  if (!Number.isFinite(wave) || Math.floor(wave) < FORMATION_SHAPE_FIRST_WAVE) {
    return 'grid'; // no draw before the first shape wave
  }
  const i = Math.floor(rng() * FORMATION_SHAPES.length);
  return FORMATION_SHAPES[Math.min(FORMATION_SHAPES.length - 1, Math.max(0, i))];
}

/**
 * Pillar slots: all `count` enemies stacked into vertical columns at the
 * formation's edges. WIDE playfields get TWO columns (the grid's outer ones);
 * v5-M5 narrow playfields (`opts.narrow` + `opts.fieldWidth`) get TWO PER
 * SIDE (4 total) hugging the very edges instead, so the columns read as edge
 * pillars on a phone. Each column's rows are compressed to at most
 * `min(PILLAR_MAX_BAND, opts.maxBandY)` px tall — the reaction-gap ceiling
 * (v5-M5) keeps the lowest slot above the ship's row. Slot row/col keep
 * their row-major indices so guardian links and relayout still work.
 * @param {number} count total slots (rows*cols)
 * @param {number} cols the wave's column count (places the two wide pillars)
 * @param {number} spacingX column spacing (sets how far apart the pillars are)
 * @param {number} spacingY raw vertical spacing (compressed to fit the band)
 * @param {object} [opts]
 * @param {boolean} [opts.narrow] portrait playfield: 4 edge columns
 * @param {number} [opts.fieldWidth] playfield width in px (narrow mode)
 * @param {number} [opts.maxBandY] reaction-gap band ceiling in slot-relative px
 * @param {number} [opts.edgeInset] narrow-mode inset from the field edges
 * @returns {Array<{col: number, row: number, x: number, y: number}>}
 */
function pillarSlots(count, cols, spacingX, spacingY, opts = {}) {
  const { narrow = false, fieldWidth = null, maxBandY = Infinity,
    edgeInset = PILLAR_EDGE_INSET } = opts;
  const band = Math.min(PILLAR_MAX_BAND, maxBandY);
  const stepsFor = (n) => {
    if (n <= 1) return 0;
    return Math.min((n - 1) * spacingY, band) / (n - 1);
  };
  if (narrow && fieldWidth !== null) {
    // v5-M5 portrait: 2 columns per side at the very edges. Column k fills
    // row-major (i % 4), so the four lengths stay within one of each other.
    const edgeX = Math.max(1, fieldWidth / 2 - edgeInset);
    const colXs = [-edgeX, -edgeX + spacingX, edgeX - spacingX, edgeX];
    const lens = [0, 0, 0, 0];
    for (let i = 0; i < count; i++) lens[i % 4]++;
    const steps = lens.map(stepsFor);
    const slots = [];
    for (let i = 0; i < count; i++) {
      const k = i % 4;
      const j = Math.floor(i / 4);
      slots.push({ col: k, row: j, x: colXs[k], y: j * steps[k] });
    }
    return slots;
  }
  const half = (cols - 1) / 2;
  const nLeft = Math.ceil(count / 2);
  const stepLeft = stepsFor(nLeft);
  const stepRight = stepsFor(count - nLeft);
  const slots = [];
  for (let i = 0; i < count; i++) {
    const left = i < nLeft;
    const j = left ? i : i - nLeft;
    slots.push({
      col: i % cols,
      row: Math.floor(i / cols),
      x: (left ? -half : half) * spacingX,
      y: j * (left ? stepLeft : stepRight),
    });
  }
  return slots;
}

/**
 * The slots of a wave's formation SHAPE, centered on x = 0 (the caller adds
 * the playfield center; y stays top-anchored like formationSlots). 'grid'
 * reproduces formationSlots minus the caller-side centering, so waves 1-5
 * land on exactly the pixels they always did (the reaction-gap clamp never
 * engages at their row counts). Unknown shapes fall back to 'grid'
 * (defensive; the picker only returns real ids).
 * @param {string} shape a FORMATION_SHAPES id
 * @param {number} rows
 * @param {number} cols
 * @param {number} spacingX
 * @param {number} spacingY
 * @param {object} [opts] v5-M5 shape options — see pillarSlots for the
 *        pillar keys, plus `maxBandY`: the reaction-gap ceiling in
 *        slot-relative px every shape's lowest slot is clamped to
 *        (Infinity = no clamp; the default keeps the pre-M5 geometry).
 * @returns {Array<{col: number, row: number, x: number, y: number}>}
 */
export function shapeSlots(shape, rows, cols,
  spacingX = 64, spacingY = 48, opts = {}) {
  const s = FORMATION_SHAPES.includes(shape) ? shape : 'grid';
  const maxBandY = opts.maxBandY ?? Infinity;
  if (s === 'pillars') {
    return pillarSlots(rows * cols, cols, spacingX, spacingY,
      { ...opts, maxBandY });
  }
  const slots = [];
  const cx = (cols - 1) / 2;
  // Stagger's bounding box is half a column wider than the grid's, so its
  // centering shifts a quarter column left to keep the block centered.
  const shift = s === 'stagger' ? 0.25 : 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let x = (col - cx - shift) * spacingX;
      const y = row * spacingY;
      if (s === 'wedge') {
        // V pointing DOWN: each row narrows toward the tip; the deepest row
        // keeps only (1 - WEDGE_TAPER) of the top row's width.
        const taper = rows <= 1 ? 1
          : 1 - WEDGE_TAPER * (row / (rows - 1));
        x *= taper;
      } else if (s === 'stagger' && row % 2 === 1) {
        x += spacingX / 2; // checkerboard offset rows
      }
      slots.push({ col, row, x, y });
    }
  }
  // v5-M5 reaction-gap backstop: grid/wedge/stagger never reach the ceiling
  // at their real row counts (the tallest grid row sits far above it), but
  // ANY future tall layout compresses proportionally instead of pinching.
  let maxY = 0;
  for (const slot of slots) if (slot.y > maxY) maxY = slot.y;
  if (maxY > maxBandY && maxY > 0) {
    const k = maxBandY / maxY;
    for (const slot of slots) slot.y *= k;
  }
  return slots;
}

/**
 * The x-span of a set of slots (max x - min x, 0 for a single/empty set).
 * v5-M5: spawn code and relayout derive the sway room from THIS instead of
 * the grid's column span, so the edge-hugging portrait pillars (whose span
 * is not the grid's) still get sway room capped inside the field.
 * @param {Array<{x: number}>} slots
 * @returns {number}
 */
export function slotSpanX(slots) {
  let minX = Infinity;
  let maxX = -Infinity;
  for (const s of slots) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
  }
  return Number.isFinite(minX) ? maxX - minX : 0;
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
