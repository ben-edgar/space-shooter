// Dive re-projection across a viewport resize (extracted from
// src/entities/Enemies.js unchanged — M2 split).
import { projectX, clampIntoField } from '../../logic/playfield.js';
import { DIVE_MARGIN } from './constants.js';

/**
 * Re-project one diving enemy's in-flight geometry onto a new playfield
 * rect: relative x across the field is preserved for every path control
 * point (or the kamikaze's launch origin), clamped to the dive margins,
 * and the sprite snaps onto the projected curve at its current progress.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @param {Phaser.GameObjects.Sprite} enemy a diving enemy
 * @param {{x: number, width: number}} oldField previous playfield rect
 * @param {{x: number, width: number}} field current playfield rect
 */
export function reprojectDive(mgr, enemy, oldField, field) {
  const d = enemy.dive;
  if (!d) return;
  // Only x is re-projected: y is intentionally untouched because the
  // playfield height is the constant 960 (src/logic/playfield.js) and the
  // canvas never gets shorter than that under Scale.EXPAND, so field.y
  // never changes across a resize and dive y-coordinates stay valid.
  const proj = (x) => clampIntoField(
    projectX(x, oldField, field), field, DIVE_MARGIN);
  if (d.linear) {
    d.origin.x = proj(d.origin.x);
  } else if (d.path) {
    // v3-M8: sweep paths carry only start/end (no bezier control points) —
    // project whichever keys this path actually has.
    for (const key of ['start', 'c1', 'c2', 'end']) {
      if (d.path[key]) d.path[key].x = proj(d.path[key].x);
    }
  }
  // Snap onto the projected path at the same progress the next update
  // would compute (identical easing), so the sprite never lags a frame
  // outside the new field.
  const elapsed = mgr.scene.time.now - d.startedAt;
  if (d.linear) {
    const s = elapsed / 1000;
    enemy.setPosition(
      d.origin.x + d.linear.vx * s, d.origin.y + d.linear.vy * s);
  } else if (d.path) {
    const raw = Math.min(1, elapsed / d.duration);
    const eased = raw * raw; // same easing as update()
    const p = d.path.pointAt(eased);
    enemy.setPosition(p.x, p.y);
  }
}