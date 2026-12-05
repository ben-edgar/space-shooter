// Enemy drones: neon magenta hexagons (single hue for now; the hue field is
// the hook for the M4 magenta/cyan twist). They fly in staggered from above,
// settle into a grid formation and sway side to side. From M3 on, individual
// drones break off and dive at the player along bezier paths (src/logic/dive.js)
// before flying back to their slot (rejoin — divers are shootable the whole
// way and only hurt the player on contact while diving).
import {
  swayOffset,
  swayRamp,
  formationSlots,
  flyInDelay,
  flyInStart,
} from '../logic/formation.js';
import { divePath, diveShotsDue, chooseDiveSide } from '../logic/dive.js';

// Single source of truth for the current enemy hue. M4 will vary this.
export const ENEMY_HUE = 0xff2bd6; // magenta #ff2bd6

const ENEMY_W = 22;
const ENEMY_H = 22;

// Formation defaults.
const ROWS = 3;
const COLS = 6;
const SPACING_X = 64;
const SPACING_Y = 46;
const TOP_Y = 96; // y of the first row once settled

// Sway tuning (seconds / px).
const SWAY_AMPLITUDE = 34;
const SWAY_FREQUENCY = 0.35; // Hz
const SWAY_PHASE_STEP = 0.35; // radians per column
const SWAY_RAMP_S = 0.75; // seconds to ease into full sway after settling

// Fly-in tuning (ms).
const FLY_IN_DURATION = 900;
const FLY_IN_STAGGER = 110;

// Dive tuning (ms / px). Durations get per-dive jitter in beginDive().
const DIVE_MIN_MS = 1900;
const DIVE_JITTER_MS = 600;
const DIVE_SWING_MIN = 80;
const DIVE_SWING_JITTER = 60;
const DIVE_MARGIN = 16; // keep dive paths this far inside the screen edges
const RETURN_SPEED = 380; // px/s back to the formation slot

export function buildEnemyTexture(scene) {
  if (scene.textures.exists('enemy')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const cx = ENEMY_W / 2;
  const cy = ENEMY_H / 2;

  // Soft glow halo.
  g.fillStyle(ENEMY_HUE, 0.16);
  g.fillCircle(cx, cy, ENEMY_W / 2);

  // Hexagon body. Points are plain {x, y} objects (fillPoints accepts any[]).
  const r = ENEMY_W / 2 - 2;
  const points = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2; // pointy top
    points.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  g.fillStyle(ENEMY_HUE, 1);
  g.fillPoints(points, true);
  g.lineStyle(2, 0xff9dee, 1);
  g.strokePoints(points, true);

  // Dark core "eye".
  g.fillStyle(0x05010f, 1);
  g.fillCircle(cx, cy, 3.5);

  g.generateTexture('enemy', ENEMY_W, ENEMY_H);
  g.destroy();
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
   */
  constructor(scene, enemyBullets) {
    buildEnemyTexture(scene);
    buildSparkTexture(scene);
    this.scene = scene;
    this.enemyBullets = enemyBullets;
    /** @type {Phaser.Physics.Arcade.Group} */
    this.group = scene.physics.add.group();
    // True while any enemy is still flying IN (state 'entering', i.e. its
    // fly-in tween is running). 'returning' divers don't count: they're
    // already on-screen and heading home to the formation.
    this.flying = false;

    // Shared one-shot particle emitter for kill pops (full juice is M5).
    this.fx = scene.add.particles(0, 0, 'spark', {
      speed: { min: 70, max: 190 },
      lifespan: 260,
      scale: { start: 1.1, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: ENEMY_HUE,
      blendMode: 'ADD',
      emitting: false,
    });
    this.fx.setDepth(5);
  }

  /**
   * Spawn a fresh formation that flies in and settles into a swaying grid.
   */
  spawnFormation() {
    // Guard against stacking: ignore requests while a formation is alive.
    // Game.js only spawns when isEmpty(), so this is a safety net; M4's
    // multi-wave logic must clear (or wait for) the old formation first.
    if (this.group.countActive(true) > 0) return;
    const { width } = this.scene.scale;
    const centerX = width / 2;
    const slots = formationSlots(ROWS, COLS, SPACING_X, SPACING_Y);
    this.flying = true;

    slots.forEach((slot, i) => {
      const targetX = centerX + slot.x - ((COLS - 1) * SPACING_X) / 2;
      const targetY = TOP_Y + slot.y;
      const start = flyInStart(i, { x: targetX, y: targetY }, {
        above: TOP_Y + 40, // start above the top of the screen
        scatter: 26,
      });

      const enemy = this.group.create(start.x, start.y, 'enemy');
      enemy.setCollideWorldBounds(false);
      /** Hue hook for M4: one field, currently always magenta. */
      enemy.hue = ENEMY_HUE;
      enemy.hp = 1;
      enemy.baseX = targetX;
      enemy.baseY = targetY;
      enemy.state = 'entering';
      enemy.swayPhase = slot.col * SWAY_PHASE_STEP;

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
    const { width, height } = this.scene.scale;
    // Swing outward where there's room; near the screen edges the side is
    // flipped inward so the path can't bulge off-screen (src/logic/dive.js).
    const swing = DIVE_SWING_MIN + Math.random() * DIVE_SWING_JITTER;
    const side = chooseDiveSide(enemy.x, width, swing);
    const duration = DIVE_MIN_MS + Math.random() * DIVE_JITTER_MS;
    const endY = height - 70; // just above the player's row
    const path = divePath(enemy.x, enemy.y, playerX, endY, {
      swing,
      side,
      minX: DIVE_MARGIN,
      maxX: width - DIVE_MARGIN,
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
        // the ramp the enemy would snap sideways by up to ±SWAY_AMPLITUDE.
        const settleMs = enemy.settleTimeMs ?? timeMs;
        const ramp = swayRamp((timeMs - settleMs) / 1000, SWAY_RAMP_S);
        const offset = swayOffset(t, SWAY_AMPLITUDE, SWAY_FREQUENCY, enemy.swayPhase);
        enemy.x = enemy.baseX + offset * ramp;
      } else if (enemy.state === 'diving') {
        const d = enemy.dive;
        const elapsed = timeMs - d.startedAt;
        const raw = Math.min(1, elapsed / d.duration);
        const eased = raw * raw; // accelerate into the swoop
        const p = d.path.pointAt(eased);
        enemy.x = p.x;
        enemy.y = p.y;
        // Drop fire on a deterministic schedule while diving. Only count a
        // shot when a bullet was actually created (fireAt can return null).
        const due = diveShotsDue(elapsed);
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

  /** Kill pop: particle burst, then destroy. Call from the overlap handler. */
  kill(enemy) {
    if (!enemy.active || enemy.hp <= 0) return;
    enemy.hp = 0;
    // Stop the fly-in tween so it can't write to the destroyed sprite.
    this.scene.tweens.killTweensOf(enemy);
    enemy.flyInTween = null;
    // Tint per enemy hue so M4's magenta/cyan pops are correct end-to-end.
    this.fx.setParticleTint(enemy.hue);
    this.fx.explode(10, enemy.x, enemy.y);
    enemy.destroy();
  }

  /** True when nothing is alive and nothing is still flying in. */
  isEmpty() {
    return this.group.countActive(true) === 0 && !this.flying;
  }

  /** X positions of all alive enemies (autopilot targets). */
  aliveXs() {
    return this.group
      .getChildren()
      .filter((e) => e.active && e.hp > 0)
      .map((e) => e.x);
  }

  /** Positions of enemies currently diving (autopilot threat input). */
  diverPositions() {
    return this.group
      .getChildren()
      .filter((e) => e.active && e.state === 'diving')
      .map((e) => ({ x: e.x, y: e.y }));
  }
}