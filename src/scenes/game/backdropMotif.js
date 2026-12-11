/* global Phaser */
// Sector backdrop motifs (v4-M12, DESIGN: "The place, too"): the light
// background layer the pure ids in src/logic/motifs.js name. Everything is
// drawn BEHIND the starfield (MOTIF_DEPTH = -13, below the far star layer at
// -12) so it can never compete with enemies, bullets or the HUD; colors ride
// the sector accent (already chosen to avoid the magenta/cyan game hues) at
// low alpha, and every motion is slow and steady (Reduced Flashing safe —
// there is nothing here that could strobe).
//
// Lifecycle: wave.js applySectorPalette calls setSectorMotif on EVERY wave
// (a no-op inside a sector), so the motif appears at the run start (wave 1)
// and crossfades at each sector boundary: the outgoing motif fades out over
// ~1s while the incoming one fades in — matching the music engine's bar-line
// crossfade feel. Boss waves keep the sector's motif (the sector palette
// already stays during bosses). Object counts come from the pure budget
// (MOTIF_COUNTS): <= 20 per motif AND across a 1s crossfade.
//
// e2e seams: scene.motifId (string), scene.motif.items (live objects),
// scene.motifOutgoing (the fading-out predecessor, null once it is gone).
import {
  motifIdForSector, MOTIF_COUNTS, MOTIF_BUDGET,
} from '../../logic/motifs.js';

/** Depth: below every starfield layer (-12..-10), above the camera bg. */
export const MOTIF_DEPTH = -13;

/** Crossfade length (ms), in and out — matches the ~1s music fades. */
export const MOTIF_FADE_MS = 1000;

// Per-frame movement clamp (ms), same guard as Starfield.
const MAX_DT = 100;

// Golden-ratio scatter: deterministic "random" placement without an rng
// channel (the motif must never touch the seeded gameplay streams).
const PHI = 0.6180339887;
const PSI = 0.4142135624;

/**
 * Build the shared white textures once per scene (everything tints them):
 * - motif-soft: a soft-edged blob (used as wisp, petal and bubble, and
 *   stretched wide as an amber shimmer band),
 * - motif-rock: an irregular asteroid silhouette polygon.
 * (The emerald grid is drawn with a plain Graphics object — see
 * drawGridLines below; a full-canvas TileSprite was too slow.)
 * @param {Phaser.Scene} scene
 */
export function ensureMotifTextures(scene) {
  if (!scene.textures.exists('motif-soft')) {
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    // Concentric circles with a small per-ring alpha build a soft falloff
    // (center ends up ~0.47 effective — the sprite's own low alpha scales it
    // down to a few percent on screen).
    for (let i = 0; i < 6; i++) {
      g.fillStyle(0xffffff, 0.1);
      g.fillCircle(48, 48, 48 - i * 8);
    }
    g.generateTexture('motif-soft', 96, 96);
    g.destroy();
  }
  if (!scene.textures.exists('motif-rock')) {
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    g.fillStyle(0xffffff, 1);
    g.fillPoints([
      { x: 2, y: 14 }, { x: 8, y: 4 }, { x: 18, y: 2 }, { x: 28, y: 8 },
      { x: 30, y: 18 }, { x: 24, y: 27 }, { x: 12, y: 29 }, { x: 4, y: 24 },
    ], true);
    g.generateTexture('motif-rock', 32, 32);
    g.destroy();
  }
}

// The EMERALD DEPTHS grid cell size (px).
const GRID_CELL = 64;

// v5-M6 Task 3: the grid SCROLLS again — slowly (a few px per second),
// cheaply: the Graphics object is drawn one cell taller/wider than the
// canvas on every side and then MOVED (setPosition) with the offset wrapped
// modulo the cell — the grid is periodic, so the wrap is invisible, and a
// transform update on one object costs a fraction of the scrolling
// TileSprite v4 measured away. Redraws still happen only on resize.
const GRID_SCROLL_VX = 2.2; // px/s sideways
const GRID_SCROLL_VY = 1.4; // px/s down

/**
 * Draw the EMERALD DEPTHS grid into one Graphics object: faint lines every
 * GRID_CELL px, one cell of margin beyond the canvas on every side (so the
 * object can scroll within [-CELL, 0) without ever showing an edge — see
 * GRID_SCROLL above). Static geometry: scrolled by moving the object, not
 * by redrawing; redrawn only when the canvas resizes.
 * @param {Phaser.GameObjects.Graphics} g
 * @param {number} accent
 * @param {number} width
 * @param {number} height
 */
export function drawGridLines(g, accent, width, height) {
  g.clear();
  g.lineStyle(1, accent, 1);
  for (let x = -GRID_CELL; x <= width + GRID_CELL; x += GRID_CELL) {
    g.lineBetween(x, -GRID_CELL, x, height + GRID_CELL);
  }
  for (let y = -GRID_CELL; y <= height + GRID_CELL; y += GRID_CELL) {
    g.lineBetween(-GRID_CELL, y, width + GRID_CELL, y);
  }
}

/**
 * Scatter `count` items deterministically across the current canvas.
 * @param {number} count
 * @param {number} width
 * @param {number} height
 * @returns {Array<{x: number, y: number}>}
 */
export function motifScatter(count, width, height) {
  const spots = [];
  for (let i = 0; i < count; i++) {
    spots.push({
      x: ((i * PHI + PHI) % 1) * width,
      y: ((i * PSI + PSI) % 1) * height,
    });
  }
  return spots;
}

/**
 * Build one live motif instance (objects at alpha 0 — the fade-in drives
 * them up). Motion fields ride on each item; updateSectorMotif steps them.
 * @param {Phaser.Scene} scene
 * @param {string} id one of MOTIF_IDS
 * @param {number} accent sector accent color (the tint — never a game hue)
 * @param {number} now scene time in ms
 * @returns {{id: string, born: number, dyingStart: number|null,
 *   items: Array<object>}}
 */
export function buildMotif(scene, id, accent, now) {
  ensureMotifTextures(scene);
  const { width, height } = scene.scale;
  const spots = motifScatter(MOTIF_COUNTS[id], width, height);
  const items = [];
  /** Soft-blob drift item (wisps, petals, bubbles). */
  const blob = (i, opts) => {
    const go = scene.add.image(spots[i].x, spots[i].y, 'motif-soft')
      .setDepth(MOTIF_DEPTH).setTint(accent).setAlpha(0);
    items.push({
      go,
      x: spots[i].x, y: spots[i].y,
      vx: opts.vx, vy: opts.vy,
      swayAmp: opts.swayAmp ?? 0,
      swayFreq: opts.swayFreq ?? 0,
      phase: i * 1.7,
      scale: opts.scale,
      baseAlpha: opts.alpha,
      spin: opts.spin ?? 0,
    });
    go.setScale(opts.scale);
  };
  if (id === 'azure-wisps') {
    // 6 slow nebula wisps: big soft blobs drifting down-right.
    for (let i = 0; i < MOTIF_COUNTS[id]; i++) {
      blob(i, {
        vx: 2 + (i % 3), vy: 6 + (i % 3) * 2,
        scale: 2.2 + (i % 3) * 0.8,
        alpha: 0.09 + (i % 3) * 0.02,
      });
    }
  } else if (id === 'rose-petals') {
    // 12 petal dots: small, drifting down with a gentle sideways sway.
    for (let i = 0; i < MOTIF_COUNTS[id]; i++) {
      blob(i, {
        vx: 0, vy: 14 + (i % 4) * 2,
        swayAmp: 12 + (i % 3) * 4, swayFreq: 0.0005 + (i % 3) * 0.0002,
        scale: 0.12 + (i % 3) * 0.04,
        alpha: 0.12 + (i % 3) * 0.03,
      });
    }
  } else if (id === 'emerald-depths') {
    // 1 faint grid (one Graphics object, SLOW-SCROLLED by moving it —
    // v5-M6 Task 3) + 7 slow rising bubbles.
    const grid = scene.add.graphics().setDepth(MOTIF_DEPTH).setAlpha(0);
    drawGridLines(grid, accent, width, height);
    items.push({
      go: grid, kind: 'grid', baseAlpha: 0.07,
      accent, w: width, h: height,
      sx: 0, sy: 0,
    });
    for (let i = 0; i < MOTIF_COUNTS[id] - 1; i++) {
      const b = i + 1;
      blob(b, {
        vx: 0, vy: -(10 + (b % 4) * 2),
        swayAmp: 6 + (b % 3) * 2, swayFreq: 0.0006 + (b % 3) * 0.0002,
        scale: 0.08 + (b % 3) * 0.03,
        alpha: 0.1 + (b % 3) * 0.02,
      });
    }
  } else { // 'amber-shimmer'
    // 3 wide heat-shimmer bands creeping sideways...
    for (let i = 0; i < 3; i++) {
      const go = scene.add.image(spots[i].x, spots[i].y, 'motif-soft')
        .setDepth(MOTIF_DEPTH).setTint(accent).setAlpha(0);
      go.setScale(5 + i * 1.5, 1 + i * 0.3);
      items.push({
        go,
        x: spots[i].x, y: spots[i].y,
        vx: i % 2 === 0 ? 3 + i : -(3 + i), vy: 0,
        swayAmp: 0, swayFreq: 0, phase: 0,
        scale: null, baseAlpha: 0.07 + i * 0.015, spin: 0,
      });
    }
    // ...over 5 slow asteroid silhouettes sinking with a lazy spin.
    for (let i = 0; i < 5; i++) {
      const b = i + 3;
      const go = scene.add.image(spots[b].x, spots[b].y, 'motif-rock')
        .setDepth(MOTIF_DEPTH).setTint(accent).setAlpha(0);
      const scale = 0.8 + (i % 3) * 0.7;
      go.setScale(scale);
      items.push({
        go,
        x: spots[b].x, y: spots[b].y,
        vx: 0, vy: 5 + (i % 3) * 2,
        swayAmp: 0, swayFreq: 0, phase: 0,
        scale, baseAlpha: 0.07 + (i % 3) * 0.025,
        spin: 2 + (i % 3),
      });
    }
  }
  return { id, born: now, dyingStart: null, items };
}

/** Destroy every object of a motif instance. */
export function destroyMotif(motif) {
  for (const item of motif.items) item.go.destroy();
  motif.items.length = 0;
}

/**
 * Start (or keep) the sector's motif. Called from wave.js applySectorPalette
 * on EVERY wave — a same-sector call is a no-op, so the motif appears at the
 * run start and crossfades exactly at sector boundaries.
 * @param {import('../Game.js').default} scene
 * @param {number} sector 1-based sector number
 */
export function setSectorMotif(scene, sector) {
  const id = motifIdForSector(sector);
  if (scene.motif && scene.motif.id === id) return;
  if (scene.motif) {
    // Crossfade: the old motif keeps drifting while it fades out (~1s).
    // A predecessor still fading (two boundaries <1s apart) is destroyed
    // outright so its objects can never be orphaned.
    if (scene.motifOutgoing) destroyMotif(scene.motifOutgoing);
    scene.motif.dyingStart = scene.time.now;
    scene.motifOutgoing = scene.motif;
  }
  scene.motif = buildMotif(scene, id, scene.sectorPalette.accent,
    scene.time.now);
  scene.motifId = id;
}

/** Step one motif: drift, sway, spin, wrap and the in/out alpha fades. */
function stepMotif(scene, motif, now, dt) {
  const s = scene.scale;
  const fadeIn = Math.min(1, (now - motif.born) / MOTIF_FADE_MS);
  const fadeOut = motif.dyingStart === null
    ? 1
    : Math.max(0, 1 - (now - motif.dyingStart) / MOTIF_FADE_MS);
  for (const item of motif.items) {
    if (item.kind === 'grid') {
      // Scrolling grid: the geometry is static (redrawn only on a resize),
      // the OBJECT moves — the offset wraps modulo the cell, and the grid
      // is periodic with the cell, so the wrap is invisible. One
      // setPosition per frame; no TileSprite, no redraw (perf spec).
      if (item.w !== s.width || item.h !== s.height) {
        drawGridLines(item.go, item.accent, s.width, s.height);
        item.w = s.width; item.h = s.height;
      }
      item.sx = (item.sx + (GRID_SCROLL_VX * dt) / 1000) % GRID_CELL;
      item.sy = (item.sy + (GRID_SCROLL_VY * dt) / 1000) % GRID_CELL;
      item.go.setPosition(item.sx - GRID_CELL, item.sy - GRID_CELL);
      // v5-M12: the proximity dim scales the motif alphas down while enemy
      // bullets fly near the ship (scene.motifDim, 1 = untouched).
      item.go.setAlpha(item.baseAlpha * fadeIn * fadeOut
        * (scene.motifDim ?? 1));
      continue;
    }
    item.x += (item.vx * dt) / 1000;
    item.y += (item.vy * dt) / 1000;
    if (item.spin) item.go.rotation += (item.spin * dt * Math.PI) / 1800;
    // Wrap around the canvas (margin covers the sprite's own radius).
    const m = 96 * (item.scale ?? 5) * 0.5 + 24;
    if (item.y > s.height + m) item.y = -m;
    else if (item.y < -m) item.y = s.height + m;
    if (item.x > s.width + m) item.x = -m;
    else if (item.x < -m) item.x = s.width + m;
    const sway = item.swayAmp
      ? item.swayAmp * Math.sin(now * item.swayFreq + item.phase)
      : 0;
    item.go.setPosition(item.x + sway, item.y);
    // v5-M12: proximity dim (see the grid branch above).
    item.go.setAlpha(item.baseAlpha * fadeIn * fadeOut
      * (scene.motifDim ?? 1));
  }
}

/**
 * Per-frame driver (called from Game.update next to starfield.update, so the
 * motif keeps drifting through the WAVE cards and the upgrade screen).
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function updateSectorMotif(scene, time) {
  if (!scene.motif) return;
  const dt = scene.motifLast === undefined
    ? 0 : Math.min(MAX_DT, time - scene.motifLast);
  scene.motifLast = time;
  stepMotif(scene, scene.motif, time, dt);
  if (scene.motifOutgoing) {
    stepMotif(scene, scene.motifOutgoing, time, dt);
    if (scene.motifOutgoing.dyingStart !== null
      && time - scene.motifOutgoing.dyingStart >= MOTIF_FADE_MS) {
      destroyMotif(scene.motifOutgoing);
      scene.motifOutgoing = null;
    }
  }
}