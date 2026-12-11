// Juice + player particle FX + debug shard scatter (extracted from
// src/scenes/Game.js unchanged — M2 split).
import { shardSpawnCount } from '../../urlOptions.js';
import { clamp } from '../../logic/layout.js';
import { playfieldOf } from '../../ui/viewport.js';
import { neonText } from '../../ui/neonText.js';
import { explodeCapped } from '../../logic/particleCap.js';
import { playSfx } from '../../audio/Sfx.js';

// Score popups (M9): small floating "+N" at kill positions, capped so late
// waves don't spam the screen.
const SCORE_POPUP_MAX = 12;
const SCORE_POPUP_MS = 500;
const SCORE_POPUP_RISE = 34;

// v5-M10 shot feel: muzzle flash + hit squash + kill punch.
const MUZZLE_FLARE_MS = 90; // one tiny flare per volley, gone in 2 frames+
const SQUASH_MS = 120; // the hit squash settle
const SQUASH_FRACTION = 0.16; // wider & shorter by this fraction
const KILL_FLARE_MS = 130; // the punchier last-hit flare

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
 * v5-M10: the muzzle flash of a player volley — a tiny hue-tinted flare at
 * the muzzle plus a 3-particle spark puff (capped by the global budget).
 * Reduced Flashing gates the REPEATING flare image (a volley fires every
 * ~200 ms); the small spark burst is a particle, not a strobe, and stays.
 * `scene.muzzleFlares` counts the flares actually drawn (e2e seam).
 * @param {import('../Game.js').default} scene
 * @param {number} x muzzle x
 * @param {number} y muzzle y
 * @param {number} hue the shot's hue (tints flare + sparks)
 */
export function muzzleFlash(scene, x, y, hue) {
  if (!scene.reducedFlash) {
    const flare = scene.add.image(x, y, 'spark')
      .setTint(hue).setDepth(6).setScale(1.1).setAlpha(0.95);
    scene.tweens.add({
      targets: flare,
      scale: 0.15,
      alpha: 0,
      duration: MUZZLE_FLARE_MS,
      ease: 'Quad.easeOut',
      onComplete: () => flare.destroy(),
    });
    scene.muzzleFlares = (scene.muzzleFlares ?? 0) + 1;
  }
  const fx = muzzleFx(scene);
  if (fx) {
    fx.setParticleTint(hue);
    explodeCapped(scene, fx, 3, x, y);
  }
}

/** Lazy muzzle spark emitter (registered with the particle budget on use;
 *  the 'spark' texture is built by the Enemies manager before any shot). */
function muzzleFx(scene) {
  if (!scene.muzzleFx && scene.textures.exists('spark')) {
    scene.muzzleFx = scene.add.particles(0, 0, 'spark', {
      speed: { min: 30, max: 110 },
      lifespan: 130,
      scale: { start: 0.9, end: 0 },
      alpha: { start: 0.9, end: 0 },
      // A tint OP must exist in the config or setParticleTint has nothing
      // to write (ops.tint would be null); the shot's hue repaints it.
      tint: 0xffffff,
      blendMode: 'ADD',
      emitting: false,
    }).setDepth(6);
    scene.particleEmitters.push(scene.muzzleFx);
  }
  return scene.muzzleFx ?? null;
}

/**
 * v5-M10: a matching shot landed — the enemy SQUASHES a little (wider &
 * shorter for SQUASH_MS, then settles). Motion, not a flash, so Reduced
 * Flashing does not gate it. One squash at a time per enemy; enemies.kill
 * kills the tween with the sprite.
 * @param {import('../Game.js').default} scene
 * @param {object} enemy a living enemy sprite
 */
export function squashEnemy(scene, enemy) {
  if (!enemy || !enemy.active || enemy.hp <= 0) return;
  if (enemy.squashTween && enemy.squashTween.isPlaying()) return;
  enemy.setScale(1 + SQUASH_FRACTION, 1 - SQUASH_FRACTION);
  enemy.squashTween = scene.tweens.add({
    targets: enemy,
    scaleX: 1,
    scaleY: 1,
    duration: SQUASH_MS,
    ease: 'Quad.easeOut',
    onComplete: () => { enemy.squashTween = null; },
  });
}

/**
 * v5-M10: the LAST hit before a kill is punchier — a quick white flare and
 * a bigger hue-tinted spark burst on top of the stock death explosion.
 * Reduced Flashing gates the repeating flare image; the capped burst stays.
 * @param {import('../Game.js').default} scene
 * @param {number} x kill x
 * @param {number} y kill y
 * @param {number} hue the dead enemy's hue
 */
export function killPunch(scene, x, y, hue) {
  if (!scene.reducedFlash) {
    const flare = scene.add.image(x, y, 'spark')
      .setTint(0xffffff).setDepth(6).setScale(1.6).setAlpha(0.9);
    scene.tweens.add({
      targets: flare,
      scale: 0.3,
      alpha: 0,
      duration: KILL_FLARE_MS,
      ease: 'Quad.easeOut',
      onComplete: () => flare.destroy(),
    });
  }
  if (scene.enemies && scene.enemies.fx) {
    scene.enemies.fx.setParticleTint(hue);
    explodeCapped(scene, scene.enemies.fx, 8, x, y);
  }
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

// --- v3-M12 wave-clear celebration -----------------------------------------
//
// Sequence: a burst at the clear moment, then "WAVE CLEAR" slides in, holds
// and slides out (WAVE_CLEAR_MS total). The upgrade card waits for the slide
// to finish (Game.update gates showUpgradeScreen on scene.waveClearUntil), so
// the two never fight. On a BOSS wave this runs only after the boss death
// sequence completed (bossBlocksWaveClear), so the finale gets its own beat
// first — see the boss slow-mo in src/entities/Boss.js payOut().
export const WAVE_CLEAR_SLIDE_IN_MS = 200;
export const WAVE_CLEAR_HOLD_MS = 300;
export const WAVE_CLEAR_SLIDE_OUT_MS = 200;
/** The full slide duration — the card gate (scene.waveClearUntil). */
export const WAVE_CLEAR_MS =
  WAVE_CLEAR_SLIDE_IN_MS + WAVE_CLEAR_HOLD_MS + WAVE_CLEAR_SLIDE_OUT_MS;
const WAVE_CLEAR_SLIDE_OFFSET = 280; // px the text travels in/out

/**
 * The wave-clear moment: a bounded white burst + expanding ring at the
 * formation's last position (the player's spot — the clear is detected in
 * Game.update) plus the "WAVE CLEAR" slide. Stamps scene.waveClearUntil (a
 * pause-shifted loop-clock deadline) so the upgrade card waits it out.
 * @param {import('../Game.js').default} scene
 * @param {number} now scene time in ms
 */
export function showWaveClear(scene, now) {
  const field = playfieldOf(scene);
  const cx = field.cx;
  const cy = field.y + field.height / 2 - 40;
  scene.waveClearUntil = now + WAVE_CLEAR_MS;
  // Burst: one ring + a small white burst at the ship (bounded by the
  // global particle cap — a busy wave can never stack unbounded sparks).
  const ring = scene.add.image(cx, cy, 'ring')
    .setTint(0xffffff).setDepth(6).setScale(0.6).setAlpha(0.8);
  scene.tweens.add({
    targets: ring,
    scale: 6,
    alpha: 0,
    duration: 420,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
  explodeCapped(scene, scene.deathFx, 16, scene.player.sprite.x,
    scene.player.sprite.y);
  // The slide itself: neon layers ride in from the right, hold, ride out.
  const layers = neonText(scene, cx, cy, 'WAVE CLEAR', {
    fontSize: '34px',
    color: '#eafeff',
    glow: '#22e6ff',
    depth: 20,
  });
  for (const layer of layers) layer.setAlpha(0);
  // e2e seam: the live slide layers (null once the slide is over).
  scene.waveClearText = layers;
  if (!scene.attract) playSfx('waveStart');
  const slide = { x: cx + WAVE_CLEAR_SLIDE_OFFSET, a: 0 };
  scene.tweens.add({
    targets: slide,
    x: cx,
    a: 1,
    duration: WAVE_CLEAR_SLIDE_IN_MS,
    ease: 'Cubic.easeOut',
    onUpdate: () => applyWaveClearLayers(scene, slide),
    onComplete: () => {
      scene.tweens.add({
        targets: slide,
        x: cx - WAVE_CLEAR_SLIDE_OFFSET,
        a: 0,
        duration: WAVE_CLEAR_SLIDE_OUT_MS,
        delay: WAVE_CLEAR_HOLD_MS,
        ease: 'Cubic.easeIn',
        onUpdate: () => applyWaveClearLayers(scene, slide),
        onComplete: () => {
          scene.waveClearText = null;
          for (const layer of layers) {
            if (layer.active) layer.destroy();
          }
        },
      });
    },
  });
}

/**
 * Safety guard for the slide: if the scene restarted (or the run ended)
 * mid-slide, the layers are gone and the tween must not write to them.
 */
function applyWaveClearLayers(scene, slide) {
  if (!scene.waveClearText) return;
  const baseAlpha = [0.3, 0.55, 1];
  scene.waveClearText.forEach((layer, i) => {
    if (!layer.active) return;
    layer.setPosition(slide.x, layer.y).setAlpha(baseAlpha[i] * slide.a);
  });
}
