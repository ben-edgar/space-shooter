// v3-M12 feel + performance plumbing: the hit-stop freeze, the floating
// damage numbers, the ?fps=1 frame-time overlay and the frame-time ring
// buffer the perf e2e spec samples. Everything time-based here is the raw
// LOOP clock (scene.time.now), never Phaser timer callbacks.
import { fpsOverlay } from '../../urlOptions.js';
import { setLivesHud } from './hud.js';

// --- Hit-stop (M12) ---------------------------------------------------------
//
// MECHANISM + SAFETY ARGUMENT
// A tank/guardian/boss-part kill stamps `scene.hitStopUntil` = now + 60 ms
// and raises a FOURTH physics-pause holder (physicsPausedByHitStop). While
// it is in the future Game.update skips the whole world section and the
// physics world does not step, so nothing moves, no overlap callback can
// fire and no new kill can chain. It CANNOT break the pause bookkeeping or
// the fair-fire/dive seams because:
// - every deadline in the game (dives, respawns, card phases, boss attacks,
//   ability cooldowns) is a loop-clock timestamp checked in update. During
//   the freeze update does not run, so no deadline is consumed or
//   rescheduled; the freeze only delays checks by ≤60 ms, and Phaser's
//   Clock/Tween managers keep their own time — a 60 ms cosmetic overlap
//   with a delayedCall (e.g. the white hit flash) is imperceptible and
//   stateless, so no timestamp shift is needed anywhere (contrast: a real
//   pause can last minutes and MUST shift, see logic/pause.js).
// - The user pause (P) during a hit-stop simply defers the release: update
//   returns before the hit-stop check, and after resume `time` is already
//   past hitStopUntil, so the first resumed frame releases it. No stale
//   freeze survives (hitStopUntil is deliberately NOT pause-shifted).
// - Hit-stop is physics-pause-based, so it composes with the boss slow-mo
//   (a different mechanism: physics.world.timeScale) — and no hit-stop is
//   ever armed during the boss death sequence (damagePart refuses hits in
//   'dying'/'cleared' states, so killPylon/killSegment cannot run there).
export const HITSTOP_MS = 60;

/**
 * Arm a short world freeze (tank/guardian/boss-part kills). No-ops while
 * the world is already frozen for a real reason (pause, card, game over,
 * an upgrade screen) or when a hit-stop is already in flight — the second
 * kill of a burst never extends the freeze.
 * @param {import('../Game.js').default} scene
 */
export function startHitStop(scene) {
  if (scene.gamePaused || scene.upgradeScreen) return;
  if (scene.stoppingAt !== null) return;
  if (scene.hitStopUntil !== null) return;
  scene.hitStopUntil = scene.time.now + HITSTOP_MS;
  // e2e seam: how many hit-stops this run armed.
  scene.hitStops += 1;
  scene.physicsPausedByHitStop = true;
  scene.syncPhysicsPause();
}

/**
 * Called from Game.update while the world section is being skipped.
 * Returns true while a hit-stop is in flight (update must return early).
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function hitStopGate(scene, time) {
  if (scene.hitStopUntil === null) return false;
  if (time < scene.hitStopUntil) return true;
  scene.hitStopUntil = null;
  scene.physicsPausedByHitStop = false;
  scene.syncPhysicsPause();
  return false;
}

// --- Damage numbers (M12) ---------------------------------------------------
// Small white "-N" floats on NON-fatal hits of 4+ hp enemies (tanks and
// elites) and on every landed boss-part hit — never on 1-2 hp mobs, where
// the kill popup already says everything. Own small cap (independent of the
// score-popup cap): white text, no hue meaning, colorblind-safe.
export const DAMAGE_NUMBER_MAX = 8;
const DAMAGE_NUMBER_MS = 450;
const DAMAGE_NUMBER_RISE = 26;

/**
 * Float a small white "-N" at (x, y), capped at DAMAGE_NUMBER_MAX concurrent
 * numbers (the seam `scene.activeDamageNumbers` counts them live).
 * @param {import('../Game.js').default} scene
 */
export function spawnDamageNumber(scene, x, y, dmg) {
  if (scene.activeDamageNumbers >= DAMAGE_NUMBER_MAX) return;
  scene.activeDamageNumbers += 1;
  const label = scene.add.text(x, y - 10, `-${dmg}`, {
    fontFamily: 'monospace',
    fontSize: '12px',
    fontStyle: 'bold',
    color: '#ffffff',
  }).setOrigin(0.5).setDepth(8).setAlpha(0.9);
  scene.tweens.add({
    targets: label,
    y: label.y - DAMAGE_NUMBER_RISE,
    alpha: 0,
    duration: DAMAGE_NUMBER_MS,
    ease: 'Cubic.easeOut',
    onComplete: () => {
      scene.activeDamageNumbers -= 1;
      label.destroy();
    },
  });
}

// --- Frame-time sampling + ?fps=1 overlay (M12) ------------------------------
// A fixed 120-slot ring buffer of dt samples, written every update frame
// (no allocations). The perf e2e spec (tests/e2e/perf.json) reads the median
// through measureFrameTimes(); ?fps=1 paints it top-right under the HUD,
// refreshed 4x per second (one text update every 250 ms — cheap).
const FRAME_SAMPLES = 120;
const FPS_REFRESH_MS = 250;

/** Median of the last n recorded frame times, or 0 when nothing recorded. */
export function medianFrameTime(scene) {
  const n = Math.min(scene.frameTimeCount, FRAME_SAMPLES);
  if (n === 0) return 0;
  const buf = Array.from(scene.frameTimes.slice(0, n)).sort((a, b) => a - b);
  return buf[Math.floor(n / 2)];
}

/**
 * Record one frame's dt into the ring buffer (called at the TOP of
 * Game.update, before any early return — even frozen frames are frames).
 * @param {import('../Game.js').default} scene
 * @param {number} delta frame delta in ms
 */
export function noteFrameTime(scene, delta) {
  if (!(delta > 0)) return;
  scene.frameTimes[scene.frameTimeIndex] = delta;
  scene.frameTimeIndex = (scene.frameTimeIndex + 1) % FRAME_SAMPLES;
  scene.frameTimeCount = Math.min(scene.frameTimeCount + 1, FRAME_SAMPLES);
  // Monotonic total (the ring count saturates at FRAME_SAMPLES): sampling
  // windows count the DIFFERENCE, which is only correct if it never wraps.
  scene.frameTimeTotal += 1;
}

/**
 * e2e/perf seam: collect frame times for `ms` and resolve with the MEDIAN
 * dt in ms (plus how many samples landed). Awaits in the page — play.mjs
 * evals await expressions.
 * @param {import('../Game.js').default} scene
 * @param {number} ms sampling window in ms
 */
export function measureFrameTimes(scene, ms) {
  return new Promise((resolve) => {
    const startTotal = scene.frameTimeTotal;
    const startAt = scene.time.now;
    setTimeout(() => {
      const collected = scene.frameTimeTotal - startTotal;
      resolve({
        median: medianFrameTime(scene),
        samples: Math.max(0, collected),
        windowMs: scene.time.now - startAt,
      });
    }, ms);
  });
}

/** Build the ?fps=1 overlay text (hidden until the first refresh). */
export function buildFpsOverlay(scene, field) {
  if (!fpsOverlay() || scene.attract) return;
  scene.fpsText = scene.add.text(0, 0, '', {
    fontFamily: 'monospace',
    fontSize: '12px',
    color: '#9aa0b4',
  }).setOrigin(1, 0).setDepth(10).setVisible(true);
  scene.fpsNextRefreshAt = 0;
  layoutFpsOverlay(scene, field);
}

/** Re-place the fps overlay under the right-edge HUD stack (resize-safe). */
export function layoutFpsOverlay(scene, field) {
  if (!scene.fpsText) return;
  scene.fpsText.setPosition(field.right - 16, field.y + 58);
}

/**
 * Tick the overlay at most 4x per second: current dt + median dt.
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function tickFpsOverlay(scene, time) {
  const text = scene.fpsText;
  if (!text || time < scene.fpsNextRefreshAt) return;
  scene.fpsNextRefreshAt = time + FPS_REFRESH_MS;
  const idx = scene.frameTimeIndex === 0
    ? FRAME_SAMPLES - 1
    : scene.frameTimeIndex - 1;
  const current = scene.frameTimeCount > 0 ? scene.frameTimes[idx] : 0;
  text.setText(`${current.toFixed(1)}ms · med ${medianFrameTime(scene).toFixed(1)}ms`);
}

/**
 * Debug seam (v3-M12, used by the feel e2e spec and screenshots): force the
 * low-life state (1 life left) so the red pulse + vignette can be checked
 * without losing lives first. Returns the new life count.
 * @param {import('../Game.js').default} scene
 */
export function debugLowLife(scene) {
  if (scene.demo || scene.attract || scene.stoppingAt !== null) {
    return scene.lives.lives;
  }
  scene.lives = { lives: 1 };
  scene.invulnUntil = scene.time.now + 999999; // stay alive for the check
  setLivesHud(scene);
  return scene.lives.lives;
}
