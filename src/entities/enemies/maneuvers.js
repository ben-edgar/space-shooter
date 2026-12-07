// Per-enemy maneuvers: dive launches, sniper shots, splitter bursts and the
// fly-home tween (extracted from src/entities/Enemies.js unchanged — M2
// split). Every function takes the Enemies manager as its first argument.
import { divePath, chooseDiveSide } from '../../logic/dive.js';
import {
  statsFor, SPLITTER_CHILD, SPLITTER_CHILD_COUNT,
} from '../../logic/enemyTypes.js';
import {
  aimVelocity, kamikazeVelocity, tankDiveDurationMs,
  splitlingDiveParams, SNIPER_COOLDOWN_MS,
  SNIPER_BULLET_SPEED, KAMIKAZE_SPEED,
} from '../../logic/roster.js';
import { playfieldOf } from '../../ui/viewport.js';
import {
  DIVE_SWING_MIN, DIVE_SWING_JITTER, DIVE_MARGIN,
  RETURN_SPEED, TANK_SWING_FACTOR,
} from './constants.js';
import { enemyTextureKey } from './textures.js';
import { clamp } from '../../logic/layout.js';

/**
 * Break one settled enemy off the formation: it dives at playerX along a
 * bezier that swings out to the side first, fires aimed shots on a fixed
 * schedule (src/logic/dive.js), then flies back to its slot. The dive ends
 * just above the player's row, so playerY isn't needed.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @returns {boolean} whether the dive started
 */
export function beginDive(mgr, enemy, playerX) {
  if (!enemy || !enemy.active || enemy.state !== 'formation') return false;
  const field = playfieldOf(mgr.scene);
  let swing = DIVE_SWING_MIN + mgr.rng() * DIVE_SWING_JITTER;
  // Dive length scales with the wave (src/logic/waves.js waveConfig).
  const { durationMinMs, durationJitterMs } = mgr.waveCfg.dive;
  let duration = durationMinMs + mgr.rng() * durationJitterMs;
  if (enemy.behavior === 'tank') {
    // Heavy and slow: a tighter swoop at a stretched-out duration, and a
    // speed-up once below half hp (src/logic/roster.js).
    swing *= TANK_SWING_FACTOR;
    duration = tankDiveDurationMs(duration, enemy.hp / statsFor('tank').hp);
  }
  // Swing outward where there's room; near the field edges the side is
  // flipped inward so the path can't bulge off-screen (src/logic/dive.js).
  const side = chooseDiveSide(enemy.x - field.x, field.width, swing);
  const endY = field.bottom - 70; // just above the player's row
  const path = divePath(enemy.x, enemy.y, playerX, endY, {
    swing,
    side,
    minX: field.x + DIVE_MARGIN,
    maxX: field.right - DIVE_MARGIN,
  });
  enemy.state = 'diving';
  enemy.dive = {
    path,
    startedAt: mgr.scene.time.now,
    duration,
    shotsFired: 0,
  };
  return true;
}

/**
 * Launch a kamikaze: NO bezier and NO sway — one constant velocity dead
 * straight from its position at the player's x (captured at launch, via
 * the pure kamikazeVelocity in src/logic/roster.js) to the row just above
 * the player. Like divers, kamikazes hurt the player on contact only while
 * diving and fly home afterwards.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @returns {boolean} whether the dive started
 */
export function beginKamikazeDive(mgr, enemy, playerX) {
  if (!enemy || !enemy.active || enemy.state !== 'formation') return false;
  const field = playfieldOf(mgr.scene);
  const endY = field.bottom - 70; // just above the player's row
  const v = kamikazeVelocity(enemy.x, enemy.y, playerX, endY, KAMIKAZE_SPEED);
  if (!v) return false;
  enemy.state = 'diving';
  enemy.dive = {
    linear: v,
    origin: { x: enemy.x, y: enemy.y },
    startedAt: mgr.scene.time.now,
    duration: ((endY - enemy.y) / v.vy) * 1000,
    shotsFired: 0,
  };
  return true;
}

/**
 * A sniper's aimed shot: one bullet straight at the player's CURRENT
 * position (src/logic/roster.js aimVelocity), on the SNIPER_COOLDOWN_MS
 * clock — divided by Fever Dream's fire-rate factor (v3 M3). Only fires
 * when a bullet was actually created.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @param {number} [fireMul=1] enemy fire-rate multiplier (Fever Dream)
 */
export function fireSniperShot(mgr, enemy, player, timeMs, fireMul = 1) {
  const fromY = enemy.y + 10;
  const v = aimVelocity(
    enemy.x, fromY, player.x, player.y, SNIPER_BULLET_SPEED);
  if (!v) return;
  // Aimed shot: the fire() chokepoint (v3 M1b) clamps the origin up to
  // the fire line and the direction into the fair-aim cone.
  const bullet = mgr.enemyBullets.fire(
    enemy.x, fromY, v.vx, v.vy, { aimed: true });
  if (bullet) {
    enemy.nextShotAt = timeMs + SNIPER_COOLDOWN_MS / Math.max(0.1, fireMul);
  }
}

/**
 * Spawn a splitter's splitlings at its death position (deferred to the
 * next update via pendingSplits — spawning bodies inside physics overlap
 * callbacks is unsafe). Each splitling dives immediately on a quick,
 * erratic bezier (tight swing, short duration — src/logic/roster.js), has
 * no formation slot, and peels off the top of the screen after its dive.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 */
export function spawnSplitlings(mgr, x, y, hue) {
  const field = playfieldOf(mgr.scene);
  for (let i = 0; i < SPLITTER_CHILD_COUNT; i++) {
    const e = mgr.group.create(x, y, enemyTextureKey(SPLITTER_CHILD, hue));
    e.setCollideWorldBounds(false);
    e.hue = hue;
    e.type = SPLITTER_CHILD;
    e.behavior = statsFor(SPLITTER_CHILD).behavior;
    e.hp = statsFor(SPLITTER_CHILD).hp;
    e.child = true; // no grid slot: leaves the screen after its dive
    e.slotIndex = -1;
    e.diveEligible = false;
    const params = splitlingDiveParams(mgr.rng);
    // Erratic: each splitling scatters to a different target x and swings
    // to its own side, so the pair fans out around the splitter's death.
    const targetX = clamp(
      x + (mgr.rng() * 2 - 1) * params.targetScatter,
      field.x + DIVE_MARGIN, field.right - DIVE_MARGIN);
    const side = i === 0 ? -1 : 1;
    const path = divePath(x, y, targetX, field.bottom - 70, {
      swing: params.swing,
      side,
      minX: field.x + DIVE_MARGIN,
      maxX: field.right - DIVE_MARGIN,
    });
    e.state = 'diving';
    e.dive = {
      path,
      startedAt: mgr.scene.time.now,
      duration: params.durationMs,
      shotsFired: 0,
    };
  }
}

/** Send a diver home: tween back to its slot, then rejoin the formation.
 * Splitlings have no slot — they peel upward off the screen and despawn.
 * @param {import('../Enemies.js').default} mgr the Enemies manager */
export function beginReturn(mgr, enemy) {
  enemy.dive = null;
  if (enemy.child) {
    const field = playfieldOf(mgr.scene);
    enemy.state = 'leaving';
    mgr.scene.tweens.add({
      targets: enemy,
      y: field.y - 60,
      duration: 900,
      ease: 'Sine.easeIn',
      onComplete: () => {
        if (enemy.active) enemy.destroy();
      },
    });
    return;
  }
  enemy.state = 'returning';
  const dist = Math.hypot(enemy.baseX - enemy.x, enemy.baseY - enemy.y);
  mgr.scene.tweens.add({
    targets: enemy,
    x: enemy.baseX,
    y: enemy.baseY,
    duration: Math.max(600, (dist / RETURN_SPEED) * 1000),
    ease: 'Sine.easeInOut',
    onComplete: () => {
      if (enemy.active) {
        enemy.state = 'formation';
        // Restart the sway ramp from zero so rejoining glides in.
        enemy.settleTimeMs = mgr.scene.time.now;
        enemy.swayT = 0;
        // A kamikaze attacks once: after its dive it parks in the row as
        // a still target instead of re-launching forever.
        if (enemy.behavior === 'kamikaze') enemy.kamiDelayMs = null;
      }
    },
  });
}