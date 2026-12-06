// Enemy drones: neon hexagons in one of the two game hues (magenta or cyan,
// the M4 twist — each wave assigns hues via src/logic/hues.js). They fly in
// staggered from above, settle into a grid formation and sway side to side.
// Individual drones break off and dive at the player along bezier paths
// (src/logic/dive.js) before flying back to their slot (rejoin — divers are
// shootable the whole way and only hurt the player on contact while diving).
// Dive timing and fire schedules come from the wave config (src/logic/waves.js).
import {
  swayOffset,
  swayRamp,
  formationSlots,
  flyInDelay,
  flyInStart,
} from '../logic/formation.js';
import { divePath, diveShotsDue, chooseDiveSide } from '../logic/dive.js';
import { assignWaveHues, HUE_MAGENTA, HUE_CYAN } from '../logic/hues.js';
import { waveConfig } from '../logic/waves.js';
import { baseOf } from '../ui/viewport.js';
import { buildRingTexture } from './Player.js';
import { playSfxInScene } from '../audio/Sfx.js';

// Per-hue texture variants: each hue gets its own generated texture with a
// matching bright outline, so no tint multiplication muddies the colors.
const HUE_STYLES = {
  [HUE_MAGENTA]: { texture: 'enemyMagenta', stroke: 0xff9dee },
  [HUE_CYAN]: { texture: 'enemyCyan', stroke: 0x9df3ff },
};

const ENEMY_W = 22;
const ENEMY_H = 22;

// Formation tuning. Rows/cols come from the wave config; these are the caps.
// Sizes are tuned against the 540-wide BASE area (src/logic/layout.js), not
// the (possibly wider/taller) EXPAND canvas: 4 rows x 8 cols at spacing 64
// still leaves double-digit margins on each side after the sway amplitude.
const MAX_SPACING_X = 64;
const SPACING_Y = 46;
const TOP_Y = 110; // y of the first row once settled (relative to base top)

// Sway tuning (seconds / px).
const SWAY_AMPLITUDE = 34;
const SWAY_FREQUENCY = 0.35; // Hz
const SWAY_PHASE_STEP = 0.35; // radians per column
const SWAY_RAMP_S = 0.75; // seconds to ease into full sway after settling

// Fly-in tuning (ms).
const FLY_IN_DURATION = 900;
const FLY_IN_STAGGER = 110;

// Dive tuning (ms / px). The duration/gap numbers come from the wave config;
// these are the non-scaling bits. Durations get per-dive jitter in beginDive()
// (via this.rng, so ?seed=N makes dives reproducible).
const DIVE_SWING_MIN = 80;
const DIVE_SWING_JITTER = 60;
const DIVE_MARGIN = 16; // keep dive paths this far inside the base edges
const RETURN_SPEED = 380; // px/s back to the formation slot

function buildEnemyHueTexture(scene, hue) {
  const key = HUE_STYLES[hue].texture;
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const cx = ENEMY_W / 2;
  const cy = ENEMY_H / 2;

  // Soft glow halo.
  g.fillStyle(hue, 0.16);
  g.fillCircle(cx, cy, ENEMY_W / 2);

  // Hexagon body. Points are plain {x, y} objects (fillPoints accepts any[]).
  const r = ENEMY_W / 2 - 2;
  const points = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2; // pointy top
    points.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  g.fillStyle(hue, 1);
  g.fillPoints(points, true);
  g.lineStyle(2, HUE_STYLES[hue].stroke, 1);
  g.strokePoints(points, true);

  // Dark core "eye".
  g.fillStyle(0x05010f, 1);
  g.fillCircle(cx, cy, 3.5);

  g.generateTexture(key, ENEMY_W, ENEMY_H);
  g.destroy();
}

export function buildEnemyTexture(scene) {
  buildEnemyHueTexture(scene, HUE_MAGENTA);
  buildEnemyHueTexture(scene, HUE_CYAN);
}

export function buildSparkTexture(scene) {
  if (scene.textures.exists('spark')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillCircle(3, 3, 3);
  g.generateTexture('spark', 6, 6);
  g.destroy();
}

export default class Enemies {
  /**
   * @param {Phaser.Scene} scene
   * @param {import('./EnemyBullets.js').default} enemyBullets
   * @param {object} [opts]
   * @param {() => number} [opts.rng=Math.random] gameplay randomness source
   *        (dive swing/duration jitter); the Game injects the seeded ?seed=N
   *        generator here so runs are reproducible
   */
  constructor(scene, enemyBullets, opts = {}) {
    buildEnemyTexture(scene);
    buildSparkTexture(scene);
    this.scene = scene;
    this.enemyBullets = enemyBullets;
    /** Gameplay randomness (seeded via ?seed=N, else Math.random). */
    this.rng = opts.rng ?? Math.random;
    /** @type {Phaser.Physics.Arcade.Group} */
    this.group = scene.physics.add.group();
    // True while any enemy is still flying IN (state 'entering', i.e. its
    // fly-in tween is running). 'returning' divers don't count: they're
    // already on-screen and heading home to the formation.
    this.flying = false;
    // Difficulty knobs for this formation (src/logic/waves.js waveConfig).
    this.waveCfg = waveConfig(1);

    // Shared one-shot particle emitter for kill bursts (M5 juice: bigger and
    // hue-tinted; the tint is set per kill from the enemy's hue).
    this.fx = scene.add.particles(0, 0, 'spark', {
      speed: { min: 90, max: 280 },
      lifespan: 420,
      scale: { start: 1.5, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: HUE_MAGENTA,
      blendMode: 'ADD',
      emitting: false,
    });
    this.fx.setDepth(5);
    // Lingering embers: a few slow, long-lived sparks so a kill leaves a
    // faint trail instead of vanishing in one frame.
    this.embers = scene.add.particles(0, 0, 'spark', {
      speed: { min: 8, max: 40 },
      lifespan: 750,
      scale: { start: 0.8, end: 0 },
      alpha: { start: 0.7, end: 0 },
      tint: HUE_MAGENTA,
      blendMode: 'ADD',
      emitting: false,
    });
    this.embers.setDepth(5);
    // Reuse the hue-flip ring texture for the kill "pop" (idempotent build).
    buildRingTexture(scene);
  }

  /**
   * Spawn a fresh formation for a wave: flies in and settles into a swaying
   * grid whose size and hue mix come from the wave config.
   * @param {object} [cfg] waveConfig result; defaults to wave 1
   * @param {() => number} [rng=Math.random] randomness for hue assignment
   *        (injected seam for deterministic tests; no behavior change)
   * @returns {boolean} whether the formation spawned (false when a formation
   *          is already alive and the request was refused)
   */
  spawnFormation(cfg = waveConfig(1), rng = Math.random) {
    // Guard against stacking: refuse requests while a formation is alive.
    if (this.group.countActive(true) > 0) return false;
    this.waveCfg = cfg;
    // Layout against the BASE area (540x960 centred in the canvas), not the
    // raw canvas: the formation must sit in the guaranteed-visible region.
    const base = baseOf(this.scene);
    const centerX = base.cx;
    const { rows, cols } = cfg;
    // Widen the grid up to MAX_SPACING_X, but squeeze it on screen when many
    // columns are asked for (4x8 on the 540px base still leaves margins).
    const spacingX = cols > 1
      ? Math.min(MAX_SPACING_X, (base.width - 64) / (cols - 1))
      : MAX_SPACING_X;
    const slots = formationSlots(rows, cols, spacingX, SPACING_Y);
    const hues = assignWaveHues(rows * cols, cfg.cyanRatio, rng);
    this.flying = true;

    slots.forEach((slot, i) => {
      const targetX = centerX + slot.x - ((cols - 1) * spacingX) / 2;
      const targetY = base.y + TOP_Y + slot.y;
      const start = flyInStart(i, { x: targetX, y: targetY }, {
        above: TOP_Y + 40, // start above the top of the screen
        scatter: 26,
      });

      const hue = hues[i];
      const enemy = this.group.create(start.x, start.y, HUE_STYLES[hue].texture);
      enemy.setCollideWorldBounds(false);
      /** The enemy's hue — the M4 damage rule reads this. */
      enemy.hue = hue;
      enemy.hp = 1;
      enemy.baseX = targetX;
      enemy.baseY = targetY;
      // Grid slot index: lets relayout() re-derive baseX/baseY against a new
      // base rect after a viewport resize (M1 review: stale coordinates).
      enemy.slotIndex = i;
      enemy.state = 'entering';
      enemy.swayPhase = slot.col * SWAY_PHASE_STEP;
      // Sway room shrinks as the formation widens so edge drones (and their
      // sway) stay inside the base area.
      const formW = (cols - 1) * spacingX + ENEMY_W;
      enemy.swayAmplitude = Math.max(0, Math.min(
        SWAY_AMPLITUDE, (base.width - 24 - formW) / 2));

      enemy.flyInTween = this.scene.tweens.add({
        targets: enemy,
        x: targetX,
        y: targetY,
        duration: FLY_IN_DURATION,
        delay: flyInDelay(i, FLY_IN_STAGGER / 1000) * 1000,
        ease: 'Sine.easeOut',
        onComplete: () => {
          if (enemy.active) {
            enemy.state = 'formation';
            enemy.settleTimeMs = this.scene.time.now;
          }
        },
      });
    });
    return true;
  }

  /**
   * Break one settled enemy off the formation: it dives at playerX along a
   * bezier that swings out to the side first, fires aimed shots on a fixed
   * schedule (src/logic/dive.js), then flies back to its slot. The dive ends
   * just above the player's row, so playerY isn't needed.
   * @returns {boolean} whether the dive started
   */
  beginDive(enemy, playerX) {
    if (!enemy || !enemy.active || enemy.state !== 'formation') return false;
    const base = baseOf(this.scene);
    // Swing outward where there's room; near the base edges the side is
    // flipped inward so the path can't bulge off-screen (src/logic/dive.js).
    const swing = DIVE_SWING_MIN + this.rng() * DIVE_SWING_JITTER;
    // Side choice works in base-relative x (the canvas may be wider, so the
    // enemy's canvas x isn't comparable to the base width directly).
    const side = chooseDiveSide(enemy.x - base.x, base.width, swing);
    // Dive length scales with the wave (src/logic/waves.js waveConfig).
    const { durationMinMs, durationJitterMs } = this.waveCfg.dive;
    const duration = durationMinMs + this.rng() * durationJitterMs;
    const endY = base.bottom - 70; // just above the player's row
    const path = divePath(enemy.x, enemy.y, playerX, endY, {
      swing,
      side,
      minX: base.x + DIVE_MARGIN,
      maxX: base.right - DIVE_MARGIN,
    });
    enemy.state = 'diving';
    enemy.dive = {
      path,
      startedAt: this.scene.time.now,
      duration,
      shotsFired: 0,
    };
    return true;
  }

  /**
   * Re-place the formation against the CURRENT base rect after a viewport
   * resize: baseX/baseY (and the sway room) are recomputed from the grid, so
   * settled enemies glide back onto their slots on the next update. Enemies
   * still flying in or returning snap to their (new) slot — their tweens
   * target the old coordinates, which would otherwise drag them off-base.
   * Divers MID-DIVE keep their bezier: it finishes on its own and the
   * subsequent return flies to the updated slot. Chosen over recomputing an
   * in-flight path because it can't crash and only a diver already committed
   * to a swoop briefly ignores the new layout.
   */
  relayout() {
    const active = this.group.getChildren().filter((e) => e.active);
    if (active.length === 0) return;
    const base = baseOf(this.scene);
    const { rows, cols } = this.waveCfg;
    const spacingX = cols > 1
      ? Math.min(MAX_SPACING_X, (base.width - 64) / (cols - 1))
      : MAX_SPACING_X;
    const slots = formationSlots(rows, cols, spacingX, SPACING_Y);
    const centerX = base.cx;
    const formW = (cols - 1) * spacingX + ENEMY_W;
    const swayRoom = Math.max(0, Math.min(
      SWAY_AMPLITUDE, (base.width - 24 - formW) / 2));
    for (const enemy of active) {
      const slot = slots[enemy.slotIndex];
      if (!slot) continue;
      enemy.baseX = centerX + slot.x - ((cols - 1) * spacingX) / 2;
      enemy.baseY = base.y + TOP_Y + slot.y;
      enemy.swayAmplitude = swayRoom;
      if (enemy.state === 'entering' || enemy.state === 'returning') {
        // The in-flight tween targets the OLD slot: stop it and snap to the
        // new one (settleTimeMs restarts the sway ramp so it glides in).
        this.scene.tweens.killTweensOf(enemy);
        enemy.flyInTween = null;
        enemy.setPosition(enemy.baseX, enemy.baseY);
        enemy.state = 'formation';
        enemy.settleTimeMs = this.scene.time.now;
      }
      // 'formation' enemies are repositioned from baseX on the next update;
      // 'diving' enemies finish their (old) bezier, then return home.
    }
  }

  /** Send a diver home: tween back to its slot, then rejoin the formation. */
  beginReturn(enemy) {
    enemy.state = 'returning';
    enemy.dive = null;
    const dist = Math.hypot(enemy.baseX - enemy.x, enemy.baseY - enemy.y);
    this.scene.tweens.add({
      targets: enemy,
      x: enemy.baseX,
      y: enemy.baseY,
      duration: Math.max(600, (dist / RETURN_SPEED) * 1000),
      ease: 'Sine.easeInOut',
      onComplete: () => {
        if (enemy.active) {
          enemy.state = 'formation';
          // Restart the sway ramp from zero so rejoining glides in.
          enemy.settleTimeMs = this.scene.time.now;
        }
      },
    });
  }

  /** Advance the sway and any dives. Call once per frame. */
  update(timeMs, player = null) {
    const t = timeMs / 1000;
    let anyFlying = false;
    for (const enemy of this.group.getChildren()) {
      if (!enemy.active) continue;
      if (enemy.state === 'formation') {
        // Ramp the sway in from the settle moment: the fly-in tween ends at
        // baseX, but the sine offset can be far from zero then, so without
        // the ramp the enemy would snap sideways by up to ±swayAmplitude.
        const settleMs = enemy.settleTimeMs ?? timeMs;
        const ramp = swayRamp((timeMs - settleMs) / 1000, SWAY_RAMP_S);
        const amplitude = enemy.swayAmplitude ?? SWAY_AMPLITUDE;
        const offset = swayOffset(t, amplitude, SWAY_FREQUENCY, enemy.swayPhase);
        enemy.x = enemy.baseX + offset * ramp;
      } else if (enemy.state === 'diving') {
        const d = enemy.dive;
        const elapsed = timeMs - d.startedAt;
        const raw = Math.min(1, elapsed / d.duration);
        const eased = raw * raw; // accelerate into the swoop
        const p = d.path.pointAt(eased);
        enemy.x = p.x;
        enemy.y = p.y;
        // Drop fire on a deterministic schedule while diving; the schedule
        // (first shot, interval, cap) comes from the wave config. Only count
        // a shot when a bullet was actually created (fireAt can return null).
        const due = diveShotsDue(elapsed, this.waveCfg.fire);
        if (player && due > d.shotsFired) {
          const bullet = this.enemyBullets.fireAt(
            enemy.x, enemy.y + 10, player.x, player.y);
          if (bullet) d.shotsFired = due;
        }
        if (raw >= 1) this.beginReturn(enemy);
      } else if (enemy.state === 'entering') {
        // 'entering': the fly-in tween is still carrying this drone in from
        // above the screen. 'returning' divers move on their own tween and
        // are not counted as flying in.
        anyFlying = true;
      }
    }
    this.flying = anyFlying;
  }

  /** Kill pop: hue-tinted burst + lingering embers + ring pop, then destroy.
   * Call from the overlap handler. */
  kill(enemy) {
    if (!enemy.active || enemy.hp <= 0) return;
    enemy.hp = 0;
    // Stop the fly-in tween so it can't write to the destroyed sprite.
    this.scene.tweens.killTweensOf(enemy);
    enemy.flyInTween = null;
    // Tint per enemy hue so the magenta/cyan bursts are correct end-to-end.
    this.fx.setParticleTint(enemy.hue);
    this.fx.explode(20, enemy.x, enemy.y);
    this.embers.setParticleTint(enemy.hue);
    this.embers.explode(5, enemy.x, enemy.y);
    // Quick expanding ring "pop" in the enemy's hue (scale/alpha juice).
    const ring = this.scene.add.image(enemy.x, enemy.y, 'ring')
      .setTint(enemy.hue)
      .setDepth(6)
      .setScale(0.5)
      .setAlpha(0.9);
    this.scene.tweens.add({
      targets: ring,
      scale: 2.4,
      alpha: 0,
      duration: 200,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
    playSfxInScene(this.scene, 'explosion');
    enemy.destroy();
  }

  /** True when nothing is alive and nothing is still flying in. */
  isEmpty() {
    return this.group.countActive(true) === 0 && !this.flying;
  }

  /** X positions and hues of all alive enemies (autopilot targets). */
  aliveTargets() {
    return this.group
      .getChildren()
      .filter((e) => e.active && e.hp > 0)
      .map((e) => ({ x: e.x, hue: e.hue }));
  }

  /** X positions of all alive enemies (kept for debugging/tools). */
  aliveXs() {
    return this.aliveTargets().map((t) => t.x);
  }

  /** Positions of enemies currently diving (autopilot threat input). */
  diverPositions() {
    return this.group
      .getChildren()
      .filter((e) => e.active && e.state === 'diving')
      .map((e) => ({ x: e.x, y: e.y }));
  }
}
