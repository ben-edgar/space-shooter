// Juice + player particle FX + debug shard scatter (extracted from
// src/scenes/Game.js unchanged — M2 split).
import { shardSpawnCount } from '../../urlOptions.js';
import { clamp } from '../../logic/layout.js';

// Score popups (M9): small floating "+N" at kill positions, capped so late
// waves don't spam the screen.
const SCORE_POPUP_MAX = 12;
const SCORE_POPUP_MS = 500;
const SCORE_POPUP_RISE = 34;

/**
 * M9 juice: a small floating "+N" at a kill position (white, rises and
 * fades over SCORE_POPUP_MS; tank kills get a slightly bigger font).
 * Concurrent popups are capped at SCORE_POPUP_MAX so a 32-enemy wave
 * clearing at once can't spam the screen (the seam tests read
 * `activePopups`).
 */
export function spawnScorePopup(scene, x, y, points, type) {
  if (scene.activePopups >= SCORE_POPUP_MAX) return;
  scene.activePopups += 1;
  const label = scene.add.text(x, y - 12, `+${points}`, {
    fontFamily: 'monospace',
    fontSize: type === 'tank' ? '18px' : '13px',
    color: '#ffffff',
  }).setOrigin(0.5).setDepth(8).setAlpha(0.95);
  scene.tweens.add({
    targets: label,
    y: label.y - SCORE_POPUP_RISE,
    alpha: 0,
    duration: SCORE_POPUP_MS,
    ease: 'Cubic.easeOut',
    onComplete: () => {
      scene.activePopups -= 1;
      label.destroy();
    },
  });
}

/**
 * Create the three player-side particle emitters, in order (insertion order
 * matters for equal-depth rendering):
 * - playerFx: cyan pop for the player (shares the spark texture, own tint)
 * - deathFx: white half of the death burst — bigger and brighter than the
 *   cyan pop, so losing a life reads as a proper explosion
 * - missFx: wrong-hue pass-through feedback, a tiny gray flicker at the
 *   impact point. Deliberately weak — the bullet is NOT consumed.
 * @returns {{playerFx: object, deathFx: object, missFx: object}}
 */
export function createPlayerFx(scene) {
  const playerFx = scene.add.particles(0, 0, 'spark', {
    speed: { min: 90, max: 260 },
    lifespan: 420,
    scale: { start: 1.5, end: 0 },
    alpha: { start: 1, end: 0 },
    tint: 0x22e6ff,
    blendMode: 'ADD',
    emitting: false,
  }).setDepth(5);

  const deathFx = scene.add.particles(0, 0, 'spark', {
    speed: { min: 120, max: 340 },
    lifespan: 520,
    scale: { start: 1.8, end: 0 },
    alpha: { start: 1, end: 0 },
    tint: 0xffffff,
    blendMode: 'ADD',
    emitting: false,
  }).setDepth(5);

  const missFx = scene.add.particles(0, 0, 'spark', {
    speed: { min: 20, max: 70 },
    lifespan: 140,
    scale: { start: 0.7, end: 0 },
    alpha: { start: 0.8, end: 0 },
    tint: 0xbfc3cc,
    blendMode: 'ADD',
    emitting: false,
  }).setDepth(5);

  return { playerFx, deathFx, missFx };
}

/**
 * ?shards=N debug seam: scatter N shard pickups across the mid-screen so
 * shard visuals can be screenshotted without killing anything.
 */
export function scatterDebugShards(scene, field) {
  const debugShards = shardSpawnCount();
  if (debugShards > 0) {
    const rowY = field.y + field.height * 0.45;
    for (let i = 0; i < debugShards; i++) {
      const x = clamp(
        field.cx + (i - (debugShards - 1) / 2) * 48,
        field.x + 24, field.right - 24);
      scene.shardPickups.spawn(x, rowY);
    }
  }
}