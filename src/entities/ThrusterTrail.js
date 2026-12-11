// v5-M11 "a ship that feels alive": the THRUSTER TRAIL — a short plume in
// the ship's current hue that STRETCHES WITH SPEED behind it (and streams
// slightly against the direction of travel).
//
// Technique: one Phaser Graphics object redrawn each frame with two nested
// translucent triangles (a soft outer plume + a bright inner core) plus an
// engine-glow dot. That's ~3 fills on a single display object per frame —
// no particles, no pool, no allocations beyond the draw itself — so it
// costs a fraction of a millisecond and never touches the global particle
// budget (src/logic/particleCap.js). A hue flip recolors the plume through
// a ~150 ms swirl lerp (startSwirl + swirlTrailColor in
// src/logic/shipFeel.js), so the recolor is visible from the corner of
// the eye. The Player (gameplay + demo) and the Ship Select preview both
// drive it from their real per-frame movement, keyboard and touch alike.
/* global Phaser */
import {
  trailLengthPx, swirlTrailColor, swirlProgress, SWIRL_MS,
} from '../logic/shipFeel.js';

// How far the tail streams AGAINST the movement at full speed (fraction of
// the trail length): moving right, the plume trails down-left, like exhaust.
const STREAM_FRACTION = 0.45;
// The plume's gentle "alive" flicker (fraction of its length, ~8 Hz).
const FLICKER_FRACTION = 0.08;

export default class ThrusterTrail {
  /**
   * @param {Phaser.Scene} scene the scene that owns the display list
   * @param {object} [opts]
   * @param {number} [opts.depth=-1] draw depth (below the hull at 0)
   */
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.gfx = scene.add.graphics().setDepth(opts.depth ?? -1);
    /** {from, to, at} while a flip recolors the plume, else null. */
    this.swirl = null;
    this._visible = true;
    /** The plume length (px) drawn last frame (e2e/test seam). */
    this.lastLen = 0;
  }

  /** The plume is hidden while the ship is wrecked (or the owner says so). */
  setVisible(v) {
    this._visible = Boolean(v);
    if (!this._visible) this.gfx.clear();
    return this;
  }

  /** Begin a hue-flip recolor: old hue -> new hue over SWIRL_MS from `time`. */
  startSwirl(fromHue, toHue, time) {
    this.swirl = {
      from: fromHue, to: toHue,
      at: Number.isFinite(time) ? time : this.scene.time.now,
    };
  }

  /** The plume's color right now (lerped through an active swirl). */
  colorAt(time) {
    const sw = this.swirl;
    if (!sw) return null; // caller's hue stands
    const el = (Number.isFinite(time) ? time : this.scene.time.now) - sw.at;
    if (swirlProgress(el) >= 1 && el >= SWIRL_MS) this.swirl = null;
    return swirlTrailColor(sw.from, sw.to, el);
  }

  /**
   * Redraw the plume for one frame.
   * @param {object} o
   * @param {number} o.x hull center x
   * @param {number} o.y engine line y (the ship's tail)
   * @param {number} o.vx signed horizontal speed (px/s) — sign streams it
   * @param {number} o.maxSpeed the reference full speed (px/s)
   * @param {number} o.hue the ship's current hue (0xRRGGBB)
   * @param {number} o.hullWidth the hull's drawn width (px) — plume width
   * @param {number} o.time scene time (ms), drives the flicker + swirl
   */
  update(o) {
    const g = this.gfx;
    g.clear();
    this.lastLen = 0;
    if (!this._visible || !o) return;
    const time = Number.isFinite(o.time) ? o.time : this.scene.time.now;
    const vx = Number.isFinite(o.vx) ? o.vx : 0;
    const max = Number.isFinite(o.maxSpeed) && o.maxSpeed > 1 ? o.maxSpeed : 300;
    const flick = 1 + FLICKER_FRACTION
      * Math.sin(time * 0.05 + o.x * 0.13); // cheap deterministic wobble
    const len = trailLengthPx(vx, max) * flick;
    this.lastLen = len;
    const width = Math.max(4, (Number.isFinite(o.hullWidth) ? o.hullWidth : 8));
    // Stream against the movement: the exhaust leaves where the ship was.
    const tailX = o.x - Math.max(-1, Math.min(1, vx / max))
      * len * STREAM_FRACTION;
    const tailY = o.y + len;
    // The recolor: through a flip swirl the plume lerps old hue -> new.
    const sw = this.colorAt(time);
    const color = sw ?? (Number.isFinite(o.hue) ? o.hue : 0xffffff);

    // Soft outer plume.
    g.fillStyle(color, 0.26);
    g.fillTriangle(o.x - width / 2, o.y, o.x + width / 2, o.y, tailX, tailY);
    // Bright inner core (shorter and thinner: reads as the hot exhaust).
    g.fillStyle(color, 0.85);
    g.fillTriangle(o.x - width * 0.22, o.y, o.x + width * 0.22, o.y,
      o.x - (o.x - tailX) * 0.35, o.y + len * 0.62);
    // Engine glow dot right at the tail.
    g.fillStyle(color, 0.9);
    g.fillCircle(o.x, o.y + 2, Math.max(1.6, width * 0.16));
  }

  /** Hide and free the graphics object (scene shutdown cleanup). */
  destroy() {
    if (this.gfx && !this.gfx.destroyed) this.gfx.destroy();
    this.swirl = null;
  }
}