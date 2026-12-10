// Shard pickups (v2 M6): the small gold diamonds enemies drop. Drawn in
// code (a rotating diamond, gold/white — deliberately NEITHER magenta nor
// cyan so a shard is never mistaken for a hue-locked target), drifted toward
// the player by the magnet, collected within the pickup radius, and swept to
// the player when the wave clears. All the rules live in src/logic/shards.js;
// this class owns the sprites, the sparkle and the sound.
// v3 M1a: shards live on the full-width playfield, and relayout() re-projects
// them onto a new rect on resize (fixing v2's accepted stranded-shard quirk).
import {
  shouldCollect, driftRadius, sweepTargets,
  SHARD_SWEEP_MS, SHARD_DRIFT_SPEED,
} from '../logic/shards.js';
import { projectX, clampIntoField } from '../logic/playfield.js';
import { explodeCapped } from '../logic/particleCap.js';
import { playSfxInScene } from '../audio/Sfx.js';

/** Gold: neutral currency color, distinct from both enemy hues. */
export const SHARD_COLOR = 0xffd23f;
/** Diamond texture size in px. */
const SHARD_SIZE = 14;
/** Idle spin, radians per second. */
const SHARD_SPIN_RATE = 3.2;
// M9 juice: the "+N" popup at a pickup point — bounded so a 20-shard wave-end
// sweep doesn't stack two dozen labels at once.
const POPUP_MAX = 10;
const POPUP_MS = 450;
const POPUP_RISE = 26;

/** Build the shard diamond texture once per scene (idempotent). */
export function buildShardTexture(scene) {
  if (scene.textures.exists('shard')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const s = SHARD_SIZE;
  const c = s / 2;
  // Soft glow halo (same trick as the enemy textures).
  g.fillStyle(SHARD_COLOR, 0.18);
  g.fillCircle(c, c, c);
  // The diamond itself: white-edged gold, tiny white core.
  const pts = [{ x: c, y: 1 }, { x: s - 1, y: c }, { x: c, y: s - 1 }, { x: 1, y: c }];
  g.fillStyle(SHARD_COLOR, 1);
  g.fillPoints(pts, true);
  g.lineStyle(1.5, 0xffffff, 0.9);
  g.strokePoints(pts, true);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(c, c, 1.8);
  g.generateTexture('shard', s, s);
  g.destroy();
}

export default class ShardPickups {
  /**
   * @param {Phaser.Scene} scene
   * @param {object} [opts]
   * @param {(rec: object) => void} [opts.onCollect] fired once per collected
   *        shard (the Game uses it to update the HUD counter)
   */
  constructor(scene, opts = {}) {
    buildShardTexture(scene);
    this.scene = scene;
    /** @type {Array<{sprite: Phaser.GameObjects.Image, value: number, collected: boolean, sweeping: boolean}>} */
    this.shards = [];
    /** Shards collected so far this run (the HUD run counter). */
    this.collected = 0;
    /** Live "+N" pickup popups (bounded by POPUP_MAX; e2e seam). */
    this.activePopups = 0;
    this.onCollect = opts.onCollect ?? null;
    // Gold sparkle on collect — deliberately NOT the hue-tinted kill burst,
    // so pickup feedback never reads as an enemy hit.
    this.fx = scene.add.particles(0, 0, 'spark', {
      speed: { min: 40, max: 170 },
      lifespan: 360,
      scale: { start: 1.2, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: SHARD_COLOR,
      blendMode: 'ADD',
      emitting: false,
    }).setDepth(5);
  }

  /**
   * Drop a shard at a position (called from the Game's kill path).
   * @param {number} x
   * @param {number} y
   * @param {number} [value=1] shards this pickup is worth (the "+N" popup)
   */
  spawn(x, y, value = 1) {
    const sprite = this.scene.add.image(x, y, 'shard').setDepth(3);
    this.shards.push({ sprite, value: Math.max(1, value | 0), collected: false, sweeping: false });
  }

  /** Shards still on the field (uncollected, including mid-sweep ones). */
  count() {
    return this.shards.reduce((n, r) => n + (r.collected ? 0 : 1), 0);
  }

  /** True while any swept shard is still flying to the player. */
  sweeping() {
    return this.shards.some((r) => r.sweeping && !r.collected);
  }

  /**
   * One frame: spin every shard, drift the ones inside the magnet band
   * toward the player, collect the ones inside the pickup radius.
   * @param {number} deltaMs frame delta (spin/drift integration)
   * @param {{x: number, y: number}} player player position
   * @param {number} pickupR effective pickup radius (px)
   */
  update(deltaMs, player, pickupR) {
    if (!player) return;
    const bandR = driftRadius(pickupR);
    const step = (SHARD_DRIFT_SPEED * deltaMs) / 1000;
    for (const rec of this.shards) {
      if (rec.collected || rec.sweeping) continue;
      rec.sprite.rotation += (SHARD_SPIN_RATE * deltaMs) / 1000;
      const dx = player.x - rec.sprite.x;
      const dy = player.y - rec.sprite.y;
      const dist = Math.hypot(dx, dy);
      if (shouldCollect(dist, pickupR)) {
        this.collect(rec);
        continue;
      }
      // Gentle magnet pull inside the (larger) drift band.
      if (dist > 0.001 && dist <= bandR) {
        rec.sprite.x += (dx / dist) * step;
        rec.sprite.y += (dy / dist) * step;
      }
    }
  }

  /**
   * v5-M9 HUE NOVA: drop a shard at (x, y) and fling it toward the player —
   * a converted enemy bullet becoming currency in flight. The shard arcs
   * over `ms` to (tx, ty) (the ship's position at nova time — the ship may
   * have moved, the collection still lands) and collects itself there. The
   * tween rides the scene's tween manager, so a pause simply defers it.
   * @param {number} x origin x (the bullet's last position)
   * @param {number} y origin y
   * @param {number} tx player x at nova time
   * @param {number} ty player y at nova time
   * @param {number} [ms=480] flight time
   * @param {number} [value=1] shard value
   */
  fling(x, y, tx, ty, ms = 480, value = 1) {
    // sweeping=true keeps the magnet drift and the wave-clear sweep OFF the
    // in-flight shard: the tween owns it until it lands and collects.
    const rec = { collected: false, sweeping: true, value: Math.max(1, value | 0) };
    const sprite = this.scene.add.image(x, y, 'shard').setDepth(3);
    rec.sprite = sprite;
    this.shards.push(rec);
    this.scene.tweens.add({
      targets: sprite,
      x: tx,
      y: ty,
      duration: ms,
      ease: 'Cubic.easeIn',
      onComplete: () => this.collect(rec),
    });
    return rec;
  }

  /** Collect one shard: sparkle, "+N" popup, sound, counter, callback. Idempotent. */
  collect(rec) {
    if (rec.collected) return;
    rec.collected = true;
    explodeCapped(this.scene, this.fx, 8, rec.sprite.x, rec.sprite.y);
    this.spawnValuePopup(rec.sprite.x, rec.sprite.y, rec.value);
    rec.sprite.destroy();
    this.collected += 1;
    playSfxInScene(this.scene, 'shardPickup');
    if (this.onCollect) this.onCollect(rec);
  }

  /** M9 juice: a tiny gold "+N" that rises and fades at the pickup point. */
  spawnValuePopup(x, y, value) {
    if (this.activePopups >= POPUP_MAX) return;
    this.activePopups += 1;
    const label = this.scene.add.text(x, y - 12, `+${value}`, {
      fontFamily: 'monospace',
      fontSize: '13px',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(8).setAlpha(0.95);
    this.scene.tweens.add({
      targets: label,
      y: label.y - POPUP_RISE,
      alpha: 0,
      duration: POPUP_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.activePopups -= 1;
        label.destroy();
      },
    });
  }

  /**
   * Wave-end sweep: every remaining shard flies to the player over
   * SHARD_SWEEP_MS, then collects (sparkle + sound at the player). Returns
   * how many shards were swept.
   * @param {number} playerX
   * @param {number} playerY
   */
  sweep(playerX, playerY) {
    const targets = sweepTargets(this.shards);
    for (const rec of targets) {
      rec.sweeping = true;
      this.scene.tweens.add({
        targets: rec.sprite,
        x: playerX,
        y: playerY,
        duration: SHARD_SWEEP_MS,
        ease: 'Cubic.easeIn',
        onComplete: () => this.collect(rec),
      });
    }
    return targets.length;
  }

  /**
   * Resize safety (v3 M1a): re-project every uncollected, non-sweeping
   * shard onto the new playfield rect (relative x preserved, clamped inside
   * the field with a small margin). Swept shards are mid-tween to the
   * player and land correctly wherever the player is; collected ones are
   * already gone. This fixes v2's accepted quirk of shards stranded off
   * screen after a resize.
   * @param {{x: number, width: number}|null} oldField previous playfield
   *        rect (null = nothing to re-project)
   * @param {{x: number, width: number}} field current playfield rect
   */
  relayout(oldField, field) {
    for (const rec of this.shards) {
      if (rec.collected || rec.sweeping) continue;
      const x = oldField ? projectX(rec.sprite.x, oldField, field) : rec.sprite.x;
      rec.sprite.x = clampIntoField(x, field, 8);
    }
  }
}