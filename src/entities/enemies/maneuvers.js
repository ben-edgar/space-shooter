// Per-enemy maneuvers: dive launches, sniper shots, splitter bursts and the
// fly-home tween (extracted from src/entities/Enemies.js unchanged — M2
// split). Every function takes the Enemies manager as its first argument.
import { divePath, chooseDiveSide, sweepPath, pincerPath } from '../../logic/dive.js';
import { modifierEffects } from '../../logic/modifiers.js';
import {
  statsFor, SPLITTER_CHILD, SPLITTER_CHILD_COUNT,
  scaledHp, buildPressureMul,
} from '../../logic/enemyTypes.js';
import {
  LANCER_CHARGE_SPEED, LANCER_TELEGRAPH_MS, lancerChargeVelocity,
  WEAVER_BULLET_SPEED, WEAVER_CURTAIN_MS, WEAVER_MIN_GAP_PX,
  WEAVER_SWAY_AMP, WEAVER_SWAY_PERIOD_MS,
  weaverBulletCount, weaverGapCenter, weaverCurtainXs, weaverCurtainY,
} from '../../logic/v5enemies.js';
import { totalStackLevels } from '../../logic/upgrades.js';
import { playSfxInScene } from '../../audio/Sfx.js';
import {
  aimVelocity, kamikazeVelocity, tankDiveDurationMs,
  splitlingDiveParams, SNIPER_COOLDOWN_MS,
  SNIPER_BULLET_SPEED, KAMIKAZE_SPEED,
} from '../../logic/roster.js';
import { playfieldOf, playfieldDisplayWidth } from '../../ui/viewport.js';
import { widthScale } from '../../logic/playfield.js';
import {
  DIVE_SWING_MIN, DIVE_SWING_JITTER, DIVE_MARGIN,
  RETURN_SPEED, TANK_SWING_FACTOR,
} from './constants.js';
import { clamp } from '../../logic/layout.js';

/**
 * Break one settled enemy off the formation: it dives at playerX along a
 * bezier that swings out to the side first, fires aimed shots on a fixed
 * schedule (src/logic/dive.js), then flies back to its slot. The dive ends
 * just above the player's row, so playerY isn't needed.
 *
 * v3-M8 patterns (opts.pattern, rolled per dive on the seeded dive channel):
 * - 'arc' (default): the original swoop bezier,
 * - 'sweep': an S-curve across the screen to the OPPOSITE side,
 * - 'pincer': bulge outward, then hook across so the descent arrives at the
 *   ship's x from the far side (the scheduler pairs it with a diver from
 *   the other side; both converge on the ship x captured at dive start).
 * Swift Winds (v3-M8 modifier) shrinks every formation dive's duration.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @param {object} [opts] { pattern: 'arc'|'sweep'|'pincer' }
 * @returns {boolean} whether the dive started
 */
export function beginDive(mgr, enemy, playerX, opts = {}) {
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
  // Swift Winds (v3-M8): every formation dive runs 40% faster.
  const waveMod = modifierEffects(mgr.scene.waveModifier);
  duration *= waveMod?.diveDurationMul ?? 1;
  const pattern = opts.pattern ?? 'arc';
  const endY = field.bottom - 70; // just above the player's row
  const bounds = {
    minX: field.x + DIVE_MARGIN,
    maxX: field.right - DIVE_MARGIN,
  };
  let path;
  if (pattern === 'sweep') {
    // Cross to the far side of the screen (src/logic/dive.js sweepPath):
    // a diver on the left ends up right, and vice versa.
    const toRight = enemy.x < field.x + field.width / 2;
    const endX = toRight
      ? field.right - DIVE_MARGIN - 48
      : field.x + DIVE_MARGIN + 48;
    path = sweepPath(enemy.x, enemy.y, endX, endY, bounds);
  } else if (pattern === 'pincer') {
    // Converge on the ship's x from the far side (src/logic/dive.js
    // pincerPath); the pair's other half launches alongside.
    path = pincerPath(enemy.x, enemy.y, playerX, endY, {
      swing: Math.max(swing, 90),
      ...bounds,
    });
  } else {
    // Swing outward where there's room; near the field edges the side is
    // flipped inward so the path can't bulge off-screen (src/logic/dive.js).
    const side = chooseDiveSide(enemy.x - field.x, field.width, swing);
    path = divePath(enemy.x, enemy.y, playerX, endY, {
      swing,
      side,
      ...bounds,
    });
  }
  enemy.state = 'diving';
  enemy.dive = {
    path,
    pattern,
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
 * Launch a lancer's telegraphed charge (v5-M7, src/logic/v5enemies.js): the
 * lancer STOPS in the formation, locks the player's CURRENT position, shows
 * the 0.5 s LINE telegraph along its charge path (drawn every frame from
 * updateFormation — a line, never a strobe, so Reduced Flashing keeps it
 * readable), then charges dead straight along it at LANCER_CHARGE_SPEED.
 * The clock runs on the clamped, slowed delta like every other enemy timer.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @param {object} enemy the settled lancer
 * @param {{x: number, y: number}} player player position at launch
 * @returns {boolean} whether the telegraph opened
 */
export function beginLancerCharge(mgr, enemy, player) {
  if (!enemy || !enemy.active || enemy.state !== 'formation') return false;
  const v = lancerChargeVelocity(enemy.x, enemy.y, player.x, player.y);
  if (!v) return false;
  enemy.state = 'telegraph';
  enemy.lancerT = 0;
  enemy.lancerDir = v;
  playSfxInScene(mgr.scene, 'enemyLancer');
  return true;
}

/**
 * Fire one weaver curtain (v5-M7): a row of SLOW bullets across the whole
 * playfield on a static sine shape (weaverCurtainY — the shape rides in y,
 * so the horizontal gap is untouched), swaying sideways on ONE shared phase
 * (weaverSwayX is applied by EnemyBullets as a per-curtain uniform offset).
 * The gap is >= WEAVER_MIN_GAP_PX at every firing distance (pure guarantee
 * in src/logic/v5enemies.js, unit-tested against the ship width). The gap
 * centre is a seeded draw on the enemy channel, so ?seed=N pins it.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @param {object} enemy the weaver
 * @param {number} timeMs scene time (the curtain's t0)
 * @returns {number} bullets actually fired
 */
export function fireWeaverCurtain(mgr, enemy, timeMs) {
  const field = playfieldOf(mgr.scene);
  const gapCenter = weaverGapCenter(field.width, mgr.rng, WEAVER_MIN_GAP_PX);
  const xs = weaverCurtainXs({
    fieldWidth: field.width,
    gapCenter,
    count: weaverBulletCount(field.width, WEAVER_MIN_GAP_PX),
  });
  let fired = 0;
  for (const x of xs) {
    const bullet = mgr.enemyBullets.fire(
      field.x + x, weaverCurtainY(x, enemy.y + 12),
      0, WEAVER_BULLET_SPEED,
      // sigilHue: v3-M11 colorblind marks (ignored when marks are off).
      { sigilHue: enemy.hue });
    if (bullet) {
      // Uniform sway: every bullet of the curtain shares t0/period/amp, so
      // EnemyBullets shifts the whole row by the SAME offset — the gap
      // width is invariant (src/logic/v5enemies.js weaverSwayX).
      bullet.sine = {
        baseX: bullet.x, t0: timeMs,
        periodMs: WEAVER_SWAY_PERIOD_MS, amp: WEAVER_SWAY_AMP,
      };
      fired += 1;
    }
  }
  if (fired > 0) playSfxInScene(mgr.scene, 'enemyWeaver');
  return fired;
}

/**
 * The weaver's next-curtain deadline after one fired (v5-M5 width scaling:
 * a narrow playfield stretches the interval so a phone never faces a
 * desktop's curtain cadence in a third of the width).
 * @param {import('../Enemies.js').default} mgr
 * @param {number} timeMs
 * @param {number} fireMul Fever Dream-style rate multiplier
 * @returns {number} the next shot's scene-time deadline
 */
export function weaverNextShotAt(mgr, timeMs, fireMul = 1) {
  const width = playfieldDisplayWidth(mgr.scene);
  return timeMs + WEAVER_CURTAIN_MS
    / Math.max(0.1, fireMul)
    / widthScale(width);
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
  // the fire line and the direction into the fair-aim cone. sigilHue:
  // v3-M11 colorblind marks (ignored when marks are off).
  const bullet = mgr.enemyBullets.fire(
    enemy.x, fromY, v.vx, v.vy, { aimed: true, sigilHue: enemy.hue });
  if (bullet) {
    // v5-M5: the sniper's fire interval stretches on narrow playfields
    // (x 1/widthScale), like every other enemy fire schedule.
    enemy.nextShotAt = timeMs + SNIPER_COOLDOWN_MS
      / Math.max(0.1, fireMul)
      / widthScale(playfieldDisplayWidth(mgr.scene));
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
    const e = mgr.group.create(x, y, mgr.textureKeyFor(SPLITTER_CHILD, hue));
    e.setCollideWorldBounds(false);
    e.hue = hue;
    e.type = SPLITTER_CHILD;
    e.behavior = statsFor(SPLITTER_CHILD).behavior;
    // v5-M3: splitlings ride the SAME hp curve as every other spawn —
    // wave curve × the run's build pressure, rounded per enemy (never
    // elite: the roll stays formation/squad-only).
    const wave = mgr.waveCfg?.wave ?? 1;
    e.hp = Math.max(1, Math.round(scaledHp(SPLITTER_CHILD, wave)
      * buildPressureMul(totalStackLevels(mgr.scene.runStacks ?? {}))));
    e.maxHp = e.hp; // v3-M12 damage-number gate reads maxHp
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
