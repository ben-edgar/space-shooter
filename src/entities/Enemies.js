// Enemy drones (v2 roster): five types with distinct drawn shapes AND
// behaviors (src/logic/enemyTypes.js stats + src/logic/roster.js math). Every
// enemy is hue-locked magenta or cyan (assigned per wave via
// src/logic/hues.js) — the SHAPE and SIZE carry the type read, the hue stays
// the fill. Types fly in staggered from above and settle into a grid that
// sways; divers break off along bezier paths (src/logic/dive.js), snipers
// stay put and fire aimed shots, tanks dive slow and armored, splitters
// burst into splitlings on death, and kamikazes launch one fast dead-straight
// dive. Dive timing and fire schedules come from the wave config
// (src/logic/waves.js).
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
import {
  statsFor, SPLITTER_CHILD, SPLITTER_CHILD_COUNT,
} from '../logic/enemyTypes.js';
import {
  aimVelocity, kamikazeVelocity, kamikazeDiveDelayMs, tankDiveDurationMs,
  splitlingDiveParams, SNIPER_FIRST_SHOT_MS, SNIPER_COOLDOWN_MS,
  SNIPER_BULLET_SPEED, KAMIKAZE_SPEED,
} from '../logic/roster.js';
import { playfieldOf } from '../ui/viewport.js';
import {
  columnSpacing, projectX, clampIntoField,
} from '../logic/playfield.js';
import { clamp } from '../logic/layout.js';
import { buildRingTexture } from './Player.js';
import { playSfxInScene } from '../audio/Sfx.js';

// Per-hue outline styles: each hue gets its own generated textures with a
// matching bright outline, so no tint multiplication muddies the colors.
const HUE_STYLES = {
  [HUE_MAGENTA]: { stroke: 0xff9dee },
  [HUE_CYAN]: { stroke: 0x9df3ff },
};

// Grid math (sway room, formation width) still uses the basic 22px cell; the
// per-type texture sizes vary around it (the tank is bigger, splitlings tiny).
const ENEMY_W = 22;

/** Texture size in px per type: shape AND size read the type at a glance. */
const TYPE_SIZES = {
  diver: 22, // triangle, pointing down
  splitling: 14, // small square
  sniper: 24, // diamond
  kamikaze: 22, // dart/arrow
  tank: 32, // big hexagon
  splitter: 22, // ring
};

/** Texture key for one type+hue pair (generated on demand, both hues eager). */
export function enemyTextureKey(type, hue) {
  return `enemy_${type}_${hue === HUE_CYAN ? 'c' : 'm'}`;
}

// Shape drawers: plain graphics calls on a size x size cell, hue-filled with
// a bright outline. All shapes are drawn point/face DOWN where it matters —
// enemies come at the player from above.
const SHAPES = {
  diver(g, s, hue, stroke) {
    const cx = s / 2;
    const pts = [{ x: cx, y: s - 2 }, { x: 2, y: 3 }, { x: s - 2, y: 3 }];
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2, stroke, 1);
    g.strokePoints(pts, true);
    g.fillStyle(0x05010f, 1);
    g.fillCircle(cx, s * 0.42, 3);
  },
  splitling(g, s, hue, stroke) {
    g.fillStyle(hue, 1);
    g.fillRect(2, 2, s - 4, s - 4);
    g.lineStyle(2, stroke, 1);
    g.strokeRect(2, 2, s - 4, s - 4);
    g.fillStyle(0x05010f, 1);
    g.fillRect(s / 2 - 2, s / 2 - 2, 4, 4);
  },
  sniper(g, s, hue, stroke) {
    const cx = s / 2;
    const pts = [
      { x: cx, y: 1 }, { x: s - 1, y: cx }, { x: cx, y: s - 1 }, { x: 1, y: cx },
    ];
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2, stroke, 1);
    g.strokePoints(pts, true);
    g.fillStyle(0x05010f, 1);
    g.fillCircle(cx, cx, 3.5);
  },
  kamikaze(g, s, hue, stroke) {
    const cx = s / 2;
    // Downward dart: nose at the bottom, swept wings up top.
    const pts = [
      { x: cx, y: s - 1 }, { x: s - 2, y: 2 }, { x: cx, y: s * 0.42 },
      { x: 2, y: 2 },
    ];
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2, stroke, 1);
    g.strokePoints(pts, true);
  },
  tank(g, s, hue, stroke) {
    const cx = s / 2;
    const r = s / 2 - 2;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2; // pointy top
      pts.push({ x: cx + r * Math.cos(a), y: cx + r * Math.sin(a) });
    }
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2.5, stroke, 1);
    g.strokePoints(pts, true);
    // Armor plating: a second inner hex outline + heavy dark core.
    g.lineStyle(1.5, stroke, 0.55);
    g.strokePoints(pts.map((p) => ({
      x: cx + (p.x - cx) * 0.55, y: cx + (p.y - cx) * 0.55,
    })), true);
    g.fillStyle(0x05010f, 1);
    g.fillCircle(cx, cx, 4.5);
  },
  splitter(g, s, hue, stroke) {
    const cx = s / 2;
    // A true ring: thick hue band with bright edges and a hollow dark core,
    // visually nothing like the solid diver triangle.
    g.lineStyle(s * 0.2, hue, 1);
    g.strokeCircle(cx, cx, s / 2 - s * 0.14);
    g.lineStyle(1.5, stroke, 1);
    g.strokeCircle(cx, cx, s / 2 - 1);
    g.lineStyle(1.5, stroke, 0.7);
    g.strokeCircle(cx, cx, s / 2 - s * 0.26);
  },
};

function buildEnemyTypeTexture(scene, type, hue) {
  const key = enemyTextureKey(type, hue);
  if (scene.textures.exists(key)) return;
  const s = TYPE_SIZES[type];
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Soft glow halo (shared by every shape).
  g.fillStyle(hue, 0.16);
  g.fillCircle(s / 2, s / 2, s / 2);
  SHAPES[type](g, s, hue, HUE_STYLES[hue].stroke);
  g.generateTexture(key, s, s);
  g.destroy();
}

export function buildEnemyTexture(scene) {
  for (const type of Object.keys(TYPE_SIZES)) {
    buildEnemyTypeTexture(scene, type, HUE_MAGENTA);
    buildEnemyTypeTexture(scene, type, HUE_CYAN);
  }
}

export function buildSparkTexture(scene) {
  if (scene.textures.exists('spark')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillCircle(3, 3, 3);
  g.generateTexture('spark', 6, 6);
  g.destroy();
}

/** Thin white line shard for the 'Shatter' boom cosmetic (v2 M8). */
export function buildShardLineTexture(scene) {
  if (scene.textures.exists('shardline')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillRect(0, 0, 10, 2);
  g.generateTexture('shardline', 10, 2);
  g.destroy();
}

/** Small white diamond for the sniper's diamond-shatter death (M9). */
export function buildDiamondShardTexture(scene) {
  if (scene.textures.exists('diamondshard')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillPoints([
    { x: 5, y: 0 }, { x: 10, y: 5 }, { x: 5, y: 10 }, { x: 0, y: 5 },
  ], true);
  g.generateTexture('diamondshard', 10, 10);
  g.destroy();
}

// Formation tuning. Rows/cols come from the wave config; these are the caps.
// v3 M1a: sizes are tuned against the FULL-WIDTH playfield (src/logic/
// playfield.js). The column spacing scales with the width (68 * speedScale)
// and is capped so the grid still fits its margins even at the 4x8 max.
const SPACING_Y = 46;
const TOP_Y = 110; // y of the first row once settled (relative to field top)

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
const DIVE_MARGIN = 16; // keep dive paths this far inside the field edges
const RETURN_SPEED = 380; // px/s back to the formation slot
// Tanks are heavy: their swoop is a tighter arc (swing scaled by this).
const TANK_SWING_FACTOR = 0.5;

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
    buildShardLineTexture(scene);
    buildDiamondShardTexture(scene);
    this.scene = scene;
    this.enemyBullets = enemyBullets;
    /**
     * Equipped BOOM cosmetic (v2 M8): switches the kill explosion's look
     * ('boom.burst' default | 'boom.ring' | 'boom.shatter' | 'boom.supernova').
     * Purely visual — kills, drops and scoring are untouched.
     */
    this.boomStyle = opts.boomStyle ?? 'boom.burst';
    /** Gameplay randomness (seeded via ?seed=N, else Math.random). */
    this.rng = opts.rng ?? Math.random;
    /** @type {Phaser.Physics.Arcade.Group} */
    this.group = scene.physics.add.group();
    // True while any enemy is still flying IN (state 'entering', i.e. its
    // fly-in tween is running). 'returning' divers don't count: they're
    // already on-screen and heading home to the formation.
    this.flying = false;
    // Splitter deaths queue their splitlings here (kill() runs inside physics
    // overlap callbacks; spawning bodies mid-callback is unsafe, so update()
    // flushes this list at the start of the next frame instead).
    this.pendingSplits = [];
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
    // Shatter boom (M8 cosmetic): line shards flung radially, spun as they
    // fly. Only emitted when boomStyle is 'boom.shatter'.
    this.shards = scene.add.particles(0, 0, 'shardline', {
      speed: { min: 130, max: 340 },
      lifespan: 420,
      rotate: { min: 0, max: 360 },
      scale: { start: 1, end: 0.3 },
      alpha: { start: 1, end: 0 },
      blendMode: 'ADD',
      emitting: false,
    });
    this.shards.setDepth(5);
    // Directional spark cone for the kamikaze's dive-vector explosion (M9):
    // the emitter angle is re-aimed per kill along the dive velocity, then
    // one bounded burst (14 sparks) fires down the cone.
    this.coneFx = scene.add.particles(0, 0, 'spark', {
      speed: { min: 150, max: 420 },
      lifespan: 320,
      scale: { start: 1.3, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: HUE_MAGENTA,
      blendMode: 'ADD',
      emitting: false,
    });
    this.coneFx.setDepth(5);
    // Reuse the hue-flip ring texture for the kill "pop" (idempotent build).
    buildRingTexture(scene);
  }

  /**
   * Column spacing for a formation of `cols` columns on a playfield of
   * `width` px: the DESIGN v3-M1 scale (68 * speedScale) capped so the grid
   * still fits with 32px side margins. Shared by spawnFormation and
   * relayout so both always agree.
   * @param {number} width playfield width in px
   * @param {number} cols column count (>= 1)
   * @returns {number} spacing in px
   */
  spacingFor(width, cols) {
    const scaled = columnSpacing(width);
    if (cols <= 1) return scaled;
    return Math.min(scaled, (width - 64) / (cols - 1));
  }

  /**
   * Spawn a fresh formation for a wave: flies in and settles into a swaying
   * grid whose size and hue mix come from the wave config, and whose roster
   * comes from the injected type list (src/logic/roster.js pickWaveTypes —
   * one type per slot, drawn from the wave's type mix).
   * @param {object} [cfg] waveConfig result; defaults to wave 1
   * @param {() => number} [rng=Math.random] randomness for hue assignment
   *        (injected seam for deterministic tests; no behavior change)
   * @param {string[]} [types] one enemy type id per slot; missing entries
   *        default to 'diver' (the v1 wave shape)
   * @returns {boolean} whether the formation spawned (false when a formation
   *          is already alive and the request was refused)
   */
  spawnFormation(cfg = waveConfig(1), rng = Math.random, types = null) {
    // Guard against stacking: refuse requests while a formation is alive.
    if (this.group.countActive(true) > 0) return false;
    this.waveCfg = cfg;
    // Layout against the FULL-WIDTH playfield (v3 M1a): enemies and their
    // shots reach the far left and right of the canvas, not a 540 column.
    const field = playfieldOf(this.scene);
    const centerX = field.cx;
    const { rows, cols } = cfg;
    // Spread the grid wider on wide screens (spacing scales with the width),
    // capped so it still fits its margins even with many columns.
    const spacingX = this.spacingFor(field.width, cols);
    const slots = formationSlots(rows, cols, spacingX, SPACING_Y);
    const hues = assignWaveHues(rows * cols, cfg.cyanRatio, rng);
    this.flying = true;

    slots.forEach((slot, i) => {
      const targetX = centerX + slot.x - ((cols - 1) * spacingX) / 2;
      const targetY = field.y + TOP_Y + slot.y;
      const start = flyInStart(i, { x: targetX, y: targetY }, {
        above: TOP_Y + 40, // start above the top of the screen
        scatter: 26,
      });

      const hue = hues[i];
      const type = types?.[i] ?? 'diver';
      const stats = statsFor(type);
      const enemy = this.group.create(
        start.x, start.y, enemyTextureKey(type, hue));
      enemy.setCollideWorldBounds(false);
      /** The enemy's hue — the hue-match damage rule reads this. */
      enemy.hue = hue;
      /** Roster type id (src/logic/enemyTypes.js); stats + behavior key it. */
      enemy.type = type;
      enemy.behavior = stats.behavior;
      enemy.hp = stats.hp;
      // Only 'formation' behaviors join the dive scheduler; snipers never
      // dive at all and kamikazes launch their own one-shot straight dive.
      enemy.diveEligible = stats.behavior === 'formation';
      if (stats.behavior === 'kamikaze') {
        // One rng draw per kamikaze so a group fans out instead of all
        // launching on the same frame (this.rng is the seeded enemy channel).
        enemy.kamiDelayMs = kamikazeDiveDelayMs(this.rng);
      }
      enemy.baseX = targetX;
      enemy.baseY = targetY;
      // Grid slot index: lets relayout() re-derive baseX/baseY against a new
      // playfield rect after a viewport resize (M1 review: stale coordinates).
      enemy.slotIndex = i;
      enemy.state = 'entering';
      enemy.swayPhase = slot.col * SWAY_PHASE_STEP;
      // Sway room shrinks as the formation widens so edge drones (and their
      // sway) stay inside the playfield.
      const formW = (cols - 1) * spacingX + ENEMY_W;
      enemy.swayAmplitude = Math.max(0, Math.min(
        SWAY_AMPLITUDE, (field.width - 24 - formW) / 2));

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
            // Snipers arm their aimed-shot clock when they settle.
            if (enemy.behavior === 'sniper') {
              enemy.nextShotAt = enemy.settleTimeMs + SNIPER_FIRST_SHOT_MS;
            }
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
    const field = playfieldOf(this.scene);
    let swing = DIVE_SWING_MIN + this.rng() * DIVE_SWING_JITTER;
    // Dive length scales with the wave (src/logic/waves.js waveConfig).
    const { durationMinMs, durationJitterMs } = this.waveCfg.dive;
    let duration = durationMinMs + this.rng() * durationJitterMs;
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
      startedAt: this.scene.time.now,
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
   * @returns {boolean} whether the dive started
   */
  beginKamikazeDive(enemy, playerX) {
    if (!enemy || !enemy.active || enemy.state !== 'formation') return false;
    const field = playfieldOf(this.scene);
    const endY = field.bottom - 70; // just above the player's row
    const v = kamikazeVelocity(enemy.x, enemy.y, playerX, endY, KAMIKAZE_SPEED);
    if (!v) return false;
    enemy.state = 'diving';
    enemy.dive = {
      linear: v,
      origin: { x: enemy.x, y: enemy.y },
      startedAt: this.scene.time.now,
      duration: ((endY - enemy.y) / v.vy) * 1000,
      shotsFired: 0,
    };
    return true;
  }

  /**
   * A sniper's aimed shot: one bullet straight at the player's CURRENT
   * position (src/logic/roster.js aimVelocity), on the SNIPER_COOLDOWN_MS
   * clock. Only fires when a bullet was actually created.
   */
  fireSniperShot(enemy, player, timeMs) {
    const fromY = enemy.y + 10;
    const v = aimVelocity(
      enemy.x, fromY, player.x, player.y, SNIPER_BULLET_SPEED);
    if (!v) return;
    // Aimed shot: the fire() chokepoint (v3 M1b) clamps the origin up to
    // the fire line and the direction into the fair-aim cone.
    const bullet = this.enemyBullets.fire(
      enemy.x, fromY, v.vx, v.vy, { aimed: true });
    if (bullet) enemy.nextShotAt = timeMs + SNIPER_COOLDOWN_MS;
  }

  /**
   * Spawn a splitter's splitlings at its death position (deferred to the
   * next update via pendingSplits — spawning bodies inside physics overlap
   * callbacks is unsafe). Each splitling dives immediately on a quick,
   * erratic bezier (tight swing, short duration — src/logic/roster.js), has
   * no formation slot, and peels off the top of the screen after its dive.
   */
  spawnSplitlings(x, y, hue) {
    const field = playfieldOf(this.scene);
    for (let i = 0; i < SPLITTER_CHILD_COUNT; i++) {
      const e = this.group.create(x, y, enemyTextureKey(SPLITTER_CHILD, hue));
      e.setCollideWorldBounds(false);
      e.hue = hue;
      e.type = SPLITTER_CHILD;
      e.behavior = statsFor(SPLITTER_CHILD).behavior;
      e.hp = statsFor(SPLITTER_CHILD).hp;
      e.child = true; // no grid slot: leaves the screen after its dive
      e.slotIndex = -1;
      e.diveEligible = false;
      const params = splitlingDiveParams(this.rng);
      // Erratic: each splitling scatters to a different target x and swings
      // to its own side, so the pair fans out around the splitter's death.
      const targetX = clamp(
        x + (this.rng() * 2 - 1) * params.targetScatter,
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
        startedAt: this.scene.time.now,
        duration: params.durationMs,
        shotsFired: 0,
      };
    }
  }

  /**
   * Re-place the formation against the CURRENT playfield rect after a
   * viewport resize (v3 M1a, full-width): baseX/baseY (and the sway room)
   * are recomputed from the grid at the NEW width, so settled enemies (and
   * parked kamikazes) glide onto their new slots on the next update.
   * Enemies still flying in or returning snap to their (new) slot — their
   * tweens target the old coordinates, which would otherwise drag them
   * off-field.
   *
   * When the PREVIOUS rect is given, in-flight geometry is re-projected by
   * the rect change (this is what fixes v2's accepted quirks): dive bezier
   * control points, kamikaze linear origins and the enemies' current
   * positions all follow the field so a mid-dive enemy is never stranded
   * off screen.
   * @param {{x: number, width: number}|null} [oldField] previous playfield
   *        rect (null = first layout, nothing to re-project)
   * @param {{x: number, width: number, y: number, height: number}} [newField]
   *        current playfield rect (defaults to the scene's current field)
   */
  relayout(oldField = null, newField = null) {
    const active = this.group.getChildren().filter((e) => e.active);
    if (active.length === 0) return;
    const field = newField ?? playfieldOf(this.scene);
    const { rows, cols } = this.waveCfg;
    const spacingX = this.spacingFor(field.width, cols);
    const slots = formationSlots(rows, cols, spacingX, SPACING_Y);
    const centerX = field.cx;
    const formW = (cols - 1) * spacingX + ENEMY_W;
    const swayRoom = Math.max(0, Math.min(
      SWAY_AMPLITUDE, (field.width - 24 - formW) / 2));
    for (const enemy of active) {
      const slot = slots[enemy.slotIndex];
      if (slot) {
        enemy.baseX = centerX + slot.x - ((cols - 1) * spacingX) / 2;
        enemy.baseY = field.y + TOP_Y + slot.y;
        enemy.swayAmplitude = swayRoom;
      }
      if (enemy.state === 'diving' && enemy.dive && oldField) {
        // v3 M1a resize safety (fixes v2's mid-dive quirk): re-project the
        // bezier control points / kamikaze origin by the rect change, then
        // snap the enemy onto the re-projected curve at its current progress
        // so it never sits off the new field. Checked BEFORE the slot lookup
        // so splitlings (slotIndex -1, no slot) are re-projected too.
        this.reprojectDive(enemy, oldField, field);
      } else if (slot
        && (enemy.state === 'entering' || enemy.state === 'returning')) {
        // The in-flight tween targets the OLD slot: stop it and snap to the
        // new one (settleTimeMs restarts the sway ramp so it glides in).
        this.scene.tweens.killTweensOf(enemy);
        enemy.flyInTween = null;
        enemy.setPosition(enemy.baseX, enemy.baseY);
        enemy.state = 'formation';
        enemy.settleTimeMs = this.scene.time.now;
        // Snipers re-arm their shot clock when snapped onto a new slot.
        if (enemy.behavior === 'sniper') {
          enemy.nextShotAt = enemy.settleTimeMs + SNIPER_FIRST_SHOT_MS;
        }
      } else if (slot && enemy.state === 'formation'
        && enemy.behavior === 'kamikaze') {
        // Parked kamikazes skip the sway in update(), so nothing else would
        // rewrite their x: snap them onto the new baseX here, or they would
        // keep a stale x and launch their dive from the old field position.
        enemy.x = enemy.baseX;
        enemy.y = enemy.baseY;
      }
      // Other 'formation' enemies (divers, snipers, tanks, splitters) are
      // repositioned from baseX + sway on the next update.
    }
  }

  /**
   * Re-project one diving enemy's in-flight geometry onto a new playfield
   * rect: relative x across the field is preserved for every path control
   * point (or the kamikaze's launch origin), clamped to the dive margins,
   * and the sprite snaps onto the projected curve at its current progress.
   * @param {Phaser.GameObjects.Sprite} enemy a diving enemy
   * @param {{x: number, width: number}} oldField previous playfield rect
   * @param {{x: number, width: number}} field current playfield rect
   */
  reprojectDive(enemy, oldField, field) {
    const d = enemy.dive;
    if (!d) return;
    // Only x is re-projected: y is intentionally untouched because the
    // playfield height is the constant 960 (src/logic/playfield.js) and the
    // canvas never gets shorter than that under Scale.EXPAND, so field.y
    // never changes across a resize and dive y-coordinates stay valid.
    const proj = (x) => clampIntoField(
      projectX(x, oldField, field), field, DIVE_MARGIN);
    if (d.linear) {
      d.origin.x = proj(d.origin.x);
    } else if (d.path) {
      for (const key of ['start', 'c1', 'c2', 'end']) {
        d.path[key].x = proj(d.path[key].x);
      }
    }
    // Snap onto the projected path at the same progress the next update
    // would compute (identical easing), so the sprite never lags a frame
    // outside the new field.
    const elapsed = this.scene.time.now - d.startedAt;
    if (d.linear) {
      const s = elapsed / 1000;
      enemy.setPosition(
        d.origin.x + d.linear.vx * s, d.origin.y + d.linear.vy * s);
    } else if (d.path) {
      const raw = Math.min(1, elapsed / d.duration);
      const eased = raw * raw; // same easing as update()
      const p = d.path.pointAt(eased);
      enemy.setPosition(p.x, p.y);
    }
  }

  /** Send a diver home: tween back to its slot, then rejoin the formation.
   * Splitlings have no slot — they peel upward off the screen and despawn. */
  beginReturn(enemy) {
    enemy.dive = null;
    if (enemy.child) {
      const field = playfieldOf(this.scene);
      enemy.state = 'leaving';
      this.scene.tweens.add({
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
          // A kamikaze attacks once: after its dive it parks in the row as
          // a still target instead of re-launching forever.
          if (enemy.behavior === 'kamikaze') enemy.kamiDelayMs = null;
        }
      },
    });
  }

  /** Advance the sway and any dives. Call once per frame. */
  update(timeMs, player = null) {
    // Flush splitter deaths queued during last frame's overlap callbacks.
    while (this.pendingSplits.length > 0) {
      const split = this.pendingSplits.pop();
      this.spawnSplitlings(split.x, split.y, split.hue);
    }
    const t = timeMs / 1000;
    let anyFlying = false;
    for (const enemy of this.group.getChildren()) {
      if (!enemy.active) continue;
      if (enemy.state === 'formation') {
        if (enemy.behavior === 'kamikaze') {
          // Kamikazes skip the sway: parked dead straight, they launch one
          // dive a short stagger after settling, then stay put afterwards.
          const delay = enemy.kamiDelayMs;
          if (delay !== null && delay !== undefined && player
            && timeMs - (enemy.settleTimeMs ?? timeMs) >= delay) {
            this.beginKamikazeDive(enemy, player.x);
          }
        } else {
          // Ramp the sway in from the settle moment: the fly-in tween ends at
          // baseX, but the sine offset can be far from zero then, so without
          // the ramp the enemy would snap sideways by up to ±swayAmplitude.
          const settleMs = enemy.settleTimeMs ?? timeMs;
          const ramp = swayRamp((timeMs - settleMs) / 1000, SWAY_RAMP_S);
          const amplitude = enemy.swayAmplitude ?? SWAY_AMPLITUDE;
          const offset = swayOffset(t, amplitude, SWAY_FREQUENCY, enemy.swayPhase);
          enemy.x = enemy.baseX + offset * ramp;
          // Snipers hold the top row and fire one aimed shot per cooldown.
          if (enemy.behavior === 'sniper' && player
            && enemy.nextShotAt !== null && timeMs >= enemy.nextShotAt) {
            this.fireSniperShot(enemy, player, timeMs);
          }
        }
      } else if (enemy.state === 'diving') {
        const d = enemy.dive;
        const elapsed = timeMs - d.startedAt;
        if (d.linear) {
          // Kamikaze: constant velocity, dead straight (no bezier).
          const s = elapsed / 1000;
          enemy.x = d.origin.x + d.linear.vx * s;
          enemy.y = d.origin.y + d.linear.vy * s;
        } else {
          const raw = Math.min(1, elapsed / d.duration);
          const eased = raw * raw; // accelerate into the swoop
          const p = d.path.pointAt(eased);
          enemy.x = p.x;
          enemy.y = p.y;
        }
        // Drop fire on a deterministic schedule while diving; the schedule
        // (first shot, interval, cap) comes from the wave config. Only count
        // a shot when a bullet was actually created (fireAt can return null).
        const due = diveShotsDue(elapsed, this.waveCfg.fire);
        if (player && due > d.shotsFired) {
          // Dive/scheduled shot: aimed at the player, so marked aimed for
          // the fair-shot chokepoint (v3 M1b fire-line + cone clamp).
          const bullet = this.enemyBullets.fireAt(
            enemy.x, enemy.y + 10, player.x, player.y, undefined,
            { aimed: true });
          if (bullet) d.shotsFired = due;
        }
        if (elapsed >= d.duration) this.beginReturn(enemy);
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
   * Call from the overlap handler (or the debug damage seam). Splitters
   * queue their splitlings for the next frame instead of dying quietly. */
  kill(enemy) {
    if (!enemy.active) return;
    enemy.hp = 0;
    // Stop the fly-in tween so it can't write to the destroyed sprite.
    this.scene.tweens.killTweensOf(enemy);
    enemy.flyInTween = null;
    if (enemy.flashTimer) {
      enemy.flashTimer.remove(false);
      enemy.flashTimer = null;
    }
    // Tint per enemy hue so the magenta/cyan bursts are correct end-to-end.
    // The BOOM cosmetic (M8) switches the kill's LOOK only.
    switch (this.boomStyle) {
      case 'boom.ring':
        // Two expanding rings in the enemy's hue: a clean shockwave, no sparks.
        this.expandRing(enemy.x, enemy.y, enemy.hue, 3.2, 340);
        this.scene.time.delayedCall(60, () => {
          if (this.scene.sys.isActive()) {
            this.expandRing(enemy.x, enemy.y, enemy.hue, 1.8, 260);
          }
        });
        break;
      case 'boom.shatter':
        // Line shards flung outward + a couple of embers, no burst cloud.
        this.shards.setParticleTint(enemy.hue);
        this.shards.explode(9, enemy.x, enemy.y);
        this.embers.setParticleTint(enemy.hue);
        this.embers.explode(3, enemy.x, enemy.y);
        break;
      case 'boom.supernova': {
        // A bigger, brighter flash: dense burst, white core flare and a
        // short camera shake (the biggest kill in the game).
        this.fx.setParticleTint(enemy.hue);
        this.fx.explode(36, enemy.x, enemy.y);
        this.embers.setParticleTint(enemy.hue);
        this.embers.explode(8, enemy.x, enemy.y);
        const flare = this.scene.add.image(enemy.x, enemy.y, 'spark')
          .setTint(0xffffff).setDepth(6).setScale(1).setAlpha(1);
        this.scene.tweens.add({
          targets: flare,
          scale: 7,
          alpha: 0,
          duration: 280,
          ease: 'Cubic.easeOut',
          onComplete: () => flare.destroy(),
        });
        this.expandRing(enemy.x, enemy.y, enemy.hue, 2.4, 260);
        // Screen shake respects settings.screenShake via the scene seam (M9).
        this.scene.shake(140, 0.007);
        break;
      }
      default: {
        // 'boom.burst' (and any unknown style): the M5 look, unchanged.
        this.fx.setParticleTint(enemy.hue);
        this.fx.explode(20, enemy.x, enemy.y);
        this.embers.setParticleTint(enemy.hue);
        this.embers.explode(5, enemy.x, enemy.y);
        this.expandRing(enemy.x, enemy.y, enemy.hue, 2.4, 200);
        break;
      }
    }
    // M9: the TYPE adds its own death signature on top of the boom style
    // (all bounded: a handful of sprites/particles per kill, pooled textures).
    this.typeDeathFx(enemy);
    if (enemy.type === 'splitter') {
      // Deferred to the next update (see pendingSplits).
      this.pendingSplits.push({ x: enemy.x, y: enemy.y, hue: enemy.hue });
    }
    playSfxInScene(this.scene, 'explosion');
    enemy.destroy();
  }

  /** Quick expanding ring "pop" in a hue (kill juice; scales with the boom style). */
  expandRing(x, y, hue, scale, durationMs) {
    const ring = this.scene.add.image(x, y, 'ring')
      .setTint(hue)
      .setDepth(6)
      .setScale(0.5)
      .setAlpha(0.9);
    this.scene.tweens.add({
      targets: ring,
      scale,
      alpha: 0,
      duration: durationMs,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  /**
   * M9 per-type death signature, layered ON TOP of the equipped boom style:
   * - diver: the stock burst + embers (already the base look — nothing here)
   * - splitling: a tiny pop ring (the base burst is already proportionate)
   * - sniper: diamond shatter — 4 hue-tinted shards fly off diagonally
   * - tank: heavy shockwave ring + extra embers + a bigger camera shake
   *   (shake goes through scene.shake, so settings.screenShake gates it)
   * - splitter: quick double-ring plus two ring fragments orbiting the death
   *   point while the splitlings launch (purely cosmetic; the splitlings
   *   themselves spawn via pendingSplits on the next frame)
   * - kamikaze: a cone of sparks along its dive vector (straight down when
   *   killed before launching)
   * All bounded: at most a handful of sprites/particles per kill.
   */
  typeDeathFx(enemy) {
    const { x, y, hue, type } = enemy;
    switch (type) {
      case 'sniper': {
        for (let i = 0; i < 4; i++) {
          const a = Math.PI / 4 + (i * Math.PI) / 2;
          const shard = this.scene.add.image(x, y, 'diamondshard')
            .setTint(hue).setDepth(6).setScale(1.2).setAlpha(1)
            .setRotation(a);
          this.scene.tweens.add({
            targets: shard,
            x: x + Math.cos(a) * 62,
            y: y + Math.sin(a) * 62,
            rotation: a + Math.PI,
            alpha: 0,
            duration: 340,
            ease: 'Cubic.easeOut',
            onComplete: () => shard.destroy(),
          });
        }
        break;
      }
      case 'tank': {
        // Heavy burst accent: a wide shockwave, a second ember puff and the
        // biggest kill shake in the game (gated by settings.screenShake).
        this.expandRing(x, y, hue, 4.6, 420);
        this.embers.setParticleTint(hue);
        this.embers.explode(6, x, y);
        this.scene.shake(200, 0.012);
        break;
      }
      case 'splitter': {
        this.expandRing(x, y, hue, 2.2, 200);
        this.scene.time.delayedCall(70, () => {
          if (this.scene.sys.isActive()) {
            this.expandRing(x, y, hue, 3.1, 260);
          }
        });
        // Two ring fragments orbit the death point briefly while the
        // splitlings launch — the "ring pops into fragments" read.
        const orbit = { a: 0 };
        const frags = [0, Math.PI].map((offset) => this.scene.add
          .image(x, y, 'ring')
          .setTint(hue).setDepth(6).setScale(0.32).setAlpha(0.95));
        this.scene.tweens.add({
          targets: orbit,
          a: Math.PI * 1.5,
          duration: 320,
          ease: 'Sine.easeOut',
          onUpdate: () => {
            frags.forEach((frag, i) => {
              const a = orbit.a + (i === 0 ? 0 : Math.PI);
              frag.setPosition(x + Math.cos(a) * 18, y + Math.sin(a) * 18);
            });
          },
          onComplete: () => {
            for (const frag of frags) {
              if (frag.active) frag.destroy();
            }
          },
        });
        break;
      }
      case 'kamikaze': {
        // Sparks fan along the dive vector: the launch velocity while diving,
        // straight down (90°) when it dies parked in the formation.
        const v = enemy.dive && enemy.dive.linear;
        const deg = v
          ? (Math.atan2(v.vy, v.vx) * 180) / Math.PI
          : 90;
        this.coneFx.setEmitterAngle({ min: deg - 26, max: deg + 26 });
        this.coneFx.setParticleTint(hue);
        this.coneFx.explode(14, x, y);
        break;
      }
      case 'splitling': {
        // Tiny pop: a small quick ring on top of the base burst.
        this.expandRing(x, y, hue, 1.3, 150);
        break;
      }
      default:
        break; // diver: the stock burst + embers ARE its signature
    }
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
