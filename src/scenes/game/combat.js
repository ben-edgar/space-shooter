// Bullet-vs-enemy combat: the overlap handler, damage/kill resolution,
// the hit flash and the roster debug seam (extracted from
// src/scenes/Game.js unchanged — M2 split).
import { canDamage } from '../../logic/hues.js';
import { statsFor } from '../../logic/enemyTypes.js';
import { mergeDropMods } from '../../logic/shards.js';
import { rollDrop } from '../../logic/economy.js';
import { spawnScorePopup } from './fx.js';
import {
  NOVA_RADIUS_PX, NOVA_COOLDOWN_MS,
} from '../../logic/runEffects.js';

// Wrong-hue spark retrigger gate: one flicker per this many ms per bullet,
// so a bullet lingering inside a pass-through enemy doesn't strobe.
const SPARK_COOLDOWN_MS = 200;
const WRONG_HUE_FLASH_MS = 70; // white tint flicker on a pass-through hit
const SHAKE_DIVER_KILL_RADIUS = 130; // px: divers shot this close shake the screen
const SHAKE_DIVER_KILL_MS = 120;
const SHAKE_DIVER_KILL_INTENSITY = 0.008;

/**
 * Bullet-vs-enemy overlap. Matching hue: pop, score, bullet consumed
 * (unless Piercing still has budget — the bullet passes on through and
 * damages each enemy at most once). Wrong hue: the bullet passes through
 * with a gray flicker at the impact point (rate-limited); with Phase
 * Rounds the SAME gate also chips 1 damage per cooldown window instead.
 * @param {import('../Game.js').default} scene
 */
export function onBulletHitEnemy(scene, bullet, enemy) {
  // During the game-over freeze nothing may change: the score handed to
  // GameOver must equal the score shown on the HUD.
  if (scene.stoppingAt !== null) return;
  if (!bullet.active || !enemy.active || enemy.hp <= 0) return;
  if (!canDamage(bullet.hue, enemy.hue)) {
    const now = scene.time.now;
    if (now - bullet.lastSparkAt >= SPARK_COOLDOWN_MS) {
      bullet.lastSparkAt = now;
      scene.missFx.explode(3, bullet.x, bullet.y);
      // Subtle white flicker on the drone itself: the bullet passed, but
      // the hull acknowledges the hit. Rate gate keeps it from strobing.
      flashEnemy(scene, enemy);
      // Phase Rounds (M5): wrong-hue shots chip 1 damage on the same
      // cooldown gate, so a lingering bullet can't melt a tank per frame.
      if (scene.runEffects.phaseRounds) damageEnemy(scene, enemy);
    }
    return; // pass-through: the bullet is NOT destroyed
  }
  // Piercing: a bullet that survived a hit must not re-chip the same enemy
  // on the next overlap frame while it is still inside it.
  if (bullet.hitSet && bullet.hitSet.has(enemy)) return;
  damageEnemy(scene, enemy, bullet.dmg ?? 1);
  if (bullet.pierceLeft > 0) {
    bullet.hitSet.add(enemy);
    bullet.pierceLeft -= 1; // bullet keeps flying to the next enemy
  } else {
    bullet.destroy();
  }
}

/**
 * A hit landed: `dmg` hp of damage (1 base, +1 per Overcharge stack; Nova
 * Flips and Phase Rounds always chip 1). Non-fatal hits (the tank has 4)
 * flash white and award nothing; the fatal hit pops the enemy, runs the
 * nearby-kill shake and awards the type's points (enemyTypes stats).
 * @param {import('../Game.js').default} scene
 */
export function damageEnemy(scene, enemy, dmg = 1) {
  if (!enemy.active || enemy.hp <= 0) return;
  enemy.hp -= dmg;
  if (enemy.hp > 0) {
    // Armored, not dead: the white hit flash sells the "chipping it down".
    flashEnemy(scene, enemy);
    return;
  }
  // Juice: shooting a diver down right next to the ship is a big moment —
  // a short shake for that case only (never on formation kills).
  if (enemy.state === 'diving'
    && Math.hypot(enemy.x - scene.player.sprite.x, enemy.y - scene.player.sprite.y)
      < SHAKE_DIVER_KILL_RADIUS) {
    scene.shake(SHAKE_DIVER_KILL_MS, SHAKE_DIVER_KILL_INTENSITY);
  }
  // Captured BEFORE the kill destroys the sprite (M6 drop position/type).
  const dropX = enemy.x;
  const dropY = enemy.y;
  const dropType = enemy.type;
  scene.enemies.kill(enemy);
  // Shard drop (M6): one roll on the dedicated drop-rng channel with the
  // run + permanent Scavenger/Wealth/Magnetism-free mods merged in. The
  // enemy is already destroyed, so the position/type were captured above.
  const amount = rollDrop(
    dropType, scene.dropRng, mergeDropMods(scene.runEffects, scene.permDropMods));
  if (amount > 0) scene.shardPickups.spawn(dropX, dropY, amount);
  // Kills award the type's points (diver 10, splitling 5, sniper 25, ... —
  // src/logic/enemyTypes.js; wave 1 divers score exactly the v1 10).
  scene.score += statsFor(enemy.type).points;
  scene.scoreText.setText(`SCORE ${scene.score}`);
  // M9: floating "+N" at the kill position (bounded, white, tank bigger).
  spawnScorePopup(scene, dropX, dropY, statsFor(enemy.type).points, dropType);
}

/**
 * Very brief solid-white tint on an enemy (wrong-hue pass-through feedback).
 * Rate-limited by the caller's spark cooldown; the pending clear is stored
 * on the enemy so re-hits restart instead of stacking.
 */
export function flashEnemy(scene, enemy) {
  if (enemy.flashTimer) enemy.flashTimer.remove(false);
  enemy.setTintFill(0xffffff);
  enemy.flashTimer = scene.time.delayedCall(WRONG_HUE_FLASH_MS, () => {
    enemy.flashTimer = null;
    if (enemy.active) enemy.clearTint();
  });
}

/**
 * Debug seam for the e2e roster tests: apply `hits` matching-hue-equivalent
 * damage hits to every alive enemy of one type (bypassing the hue check and
 * any bullets — ?god=1 keeps the player alive while it runs). Returns the
 * number of hits actually applied. Kills go through damageEnemy, so score,
 * flashes and splitter splits all behave exactly like real shots.
 * @param {import('../Game.js').default} scene
 * @param {string} type enemy type id
 * @param {number} [hits=1] damage per enemy
 */
export function debugHitType(scene, type, hits = 1) {
  let applied = 0;
  for (const e of [...scene.enemies.group.getChildren()]) {
    if (!e.active || e.type !== type) continue;
    for (let h = 0; h < hits; h++) {
      if (!e.active || e.hp <= 0) break;
      damageEnemy(scene, e);
      applied++;
    }
  }
  return applied;
}

/**
 * Debug seam (v3): kill up to `n` INDIVIDUAL alive enemies through the real
 * kill pipeline (score, popups, death effects, drops all behave like real
 * shots). Used by the busy-screenshot specs, which need a guaranteed pair of
 * overlapping popups mid-fight without waiting for autopilot kill pace. The
 * wave is never cleared by this seam on purpose when enemies remain.
 * @param {import('../Game.js').default} scene
 * @param {number} n max enemies to kill
 * @returns {number} enemies actually killed
 */
export function debugKillN(scene, n = 1) {
  let killed = 0;
  for (const e of [...scene.enemies.group.getChildren()]) {
    if (killed >= n) break;
    if (!e.active || e.hp <= 0) continue;
    damageEnemy(scene, e, e.hp); // one lethal hit, however tanky
    killed++;
  }
  return killed;
}

/**
 * Nova Flip (M5): a hue flip emits a shockwave dealing 1 damage to every
 * enemy within NOVA_RADIUS_PX (ANY hue). Cooldown-gated (NOVA_COOLDOWN_MS)
 * so mashing the flip key can't fire one per frame.
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function tryNovaFlip(scene, time) {
  if (!scene.runEffects.novaFlip || scene.player.dead) return;
  if (time - scene.novaReadyAt < NOVA_COOLDOWN_MS) return;
  scene.novaReadyAt = time;
  const x = scene.player.sprite.x;
  const y = scene.player.sprite.y;
  // White shockwave ring expanding to exactly the damage radius.
  const ring = scene.add.image(x, y, 'ring')
    .setTint(0xffffff).setDepth(6).setScale(0.5).setAlpha(0.95);
  scene.tweens.add({
    targets: ring,
    scale: (NOVA_RADIUS_PX * 2) / 28, // the ring texture is 28px across
    alpha: 0,
    duration: 300,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
  for (const e of [...scene.enemies.group.getChildren()]) {
    if (!e.active) continue;
    if (Math.hypot(e.x - x, e.y - y) <= NOVA_RADIUS_PX) {
      damageEnemy(scene, e); // 1 chip, any hue
    }
  }
}