// Enemy drones: neon magenta hexagons (single hue for now; the hue field is
// the hook for the M4 magenta/cyan twist). They fly in staggered from above,
// settle into a grid formation and sway side to side. Formation and sway math
// lives in the pure module src/logic/formation.js.
/* global Phaser */
import {
  swayOffset,
  swayRamp,
  formationSlots,
  flyInDelay,
  flyInStart,
} from '../logic/formation.js';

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

export function buildEnemyTexture(scene) {
  if (scene.textures.exists('enemy')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const cx = ENEMY_W / 2;
  const cy = ENEMY_H / 2;

  // Soft glow halo.
  g.fillStyle(ENEMY_HUE, 0.16);
  g.fillCircle(cx, cy, ENEMY_W / 2);

  // Hexagon body.
  const r = ENEMY_W / 2 - 2;
  const points = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2; // pointy top
    points.push(new Phaser.Geom.Point(cx + r * Math.cos(a), cy + r * Math.sin(a)));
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
  /** @param {Phaser.Scene} scene */
  constructor(scene) {
    buildEnemyTexture(scene);
    buildSparkTexture(scene);
    this.scene = scene;
    /** @type {Phaser.Physics.Arcade.Group} */
    this.group = scene.physics.add.group();
    this.flying = false; // true while any enemy is still entering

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

  /** Advance the sway. Call once per frame. */
  update(timeMs) {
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
      } else {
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
}