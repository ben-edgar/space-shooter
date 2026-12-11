// Formation spawn + per-frame behavior loop for the Enemies manager
// (extracted from src/entities/Enemies.js unchanged — M2 split).
import {
  swayOffset,
  swayRamp,
  shapeSlots,
  slotSpanX,
  flyInDelay,
  flyInStart,
  guardianNeighborCol,
  NARROW_PILLAR_WIDTH,
} from '../../logic/formation.js';
import { diveShotsDue } from '../../logic/dive.js';
import { modifierEffects } from '../../logic/modifiers.js';
import { assignWaveHues } from '../../logic/hues.js';
import { waveConfig } from '../../logic/waves.js';
import {
  statsFor, rollElite, GUARDIAN_SHIELD_HP,
  scaledHp, buildPressureMul,
} from '../../logic/enemyTypes.js';
import { totalStackLevels } from '../../logic/upgrades.js';
import { flinkerPhase, flinkerHueFor } from '../../logic/flinker.js';
import {
  kamikazeDiveDelayMs, SNIPER_FIRST_SHOT_MS,
  MINER_HOVER_RATIO, MINER_DROP_MS, MINER_FIRST_DROP_MS,
  MINER_SWAY_AMPLITUDE, MINER_SWAY_PERIOD_MS,
} from '../../logic/roster.js';
import { flipHue } from '../../logic/hues.js';
import {
  BINARY_REBUILD_MS, BINARY_REBUILD_HP, binaryInWindow,
  LANCER_TELEGRAPH_MS, lancerDelayMs,
  WEAVER_FIRST_SHOT_MS,
} from '../../logic/v5enemies.js';
import {
  quakePushOffsetPx, diveStunActive, QUAKE_PUSH_MS, QUAKE_PUSH_PX,
} from '../../logic/abilities.js';
import { preDiveDone, preDiveGlintAlpha } from '../../logic/preadive.js';
import { bastionCoreTextureKey } from './textures.js';
import { playSfxInScene } from '../../audio/Sfx.js';
import { playfieldOf, playfieldDisplayWidth } from '../../ui/viewport.js';
import {
  reactionGapMinY, reactionGapSlotMaxY,
  scaledFireIntervalMs, effectiveDiverCap,
} from '../../logic/playfield.js';
import {
  ENEMY_W, SPACING_Y, TOP_Y,
  SWAY_AMPLITUDE, SWAY_FREQUENCY, SWAY_PHASE_STEP, SWAY_RAMP_S,
  FLY_IN_DURATION, FLY_IN_STAGGER, FROST_TINT, MIN_SLOW_FACTOR, MAX_STEP_MS,
} from './constants.js';
import {
  beginDive, beginKamikazeDive, fireSniperShot, spawnSplitlings, beginReturn,
  beginLancerCharge, fireWeaverCurtain, weaverNextShotAt,
} from './maneuvers.js';

/**
 * The TOTAL upgrade LEVELS the run holds at spawn time (v5-M3 build
 * pressure): the sum of scene.runStacks levels. Run cards ONLY — the save's
 * permanent tracks (permStats: hull lives, magnetism, precision, ...) are
 * NOT run upgrades and deliberately do not count (the existing code treats
 * them as separate run state: hull feeds lives, not runEffects).
 * @param {import('../Enemies.js').default} mgr
 * @returns {number}
 */
function levelsHeld(mgr) {
  return totalStackLevels(mgr.scene.runStacks ?? {});
}

/**
 * The v5-M3 spawn hp for one enemy: the wave-curve hp (scaledHp — elite
 * modifiers first, wave curve from wave 8) times the run's BUILD PRESSURE
 * (buildPressureMul — +3% per upgrade level the run holds, cap +45%),
 * rounded per enemy and never below 1.
 * @param {import('../Enemies.js').default} mgr
 * @param {string} type enemy type id
 * @param {number} wave 1-based wave number
 * @param {boolean} elite
 * @returns {number}
 */
function spawnHp(mgr, type, wave, elite) {
  return Math.max(1, Math.round(
    scaledHp(type, wave, elite) * buildPressureMul(levelsHeld(mgr))));
}

/**
 * Per-enemy setup shared by spawnFormation AND spawnSquad (v5-M3): the
 * type/hue/elite fields, the v5-M3 hp composition, the cosmetic rings, the
 * behavior-specific clocks and the standard fly-in tween + settle logic.
 * @param {import('../Enemies.js').default} mgr
 * @param {object} o
 * @param {Phaser.Physics.Arcade.Sprite} o.enemy the fresh group member
 * @param {{x: number, y: number}} o.start fly-in origin (above the screen)
 * @param {number} o.targetX settled slot x (absolute)
 * @param {number} o.targetY settled slot y (absolute)
 * @param {number} o.hue
 * @param {string} o.type
 * @param {boolean} o.elite
 * @param {number} o.slotIndex formation slot index (relayout re-projection)
 * @param {number} o.slotRow
 * @param {number} o.slotCol
 * @param {number} o.swayAmplitude px room for this enemy's sway
 * @param {number} o.flyInOrder stagger index within this spawn batch
 * @param {number} o.wave 1-based wave number (elite roll)
 */
function setupEnemy(mgr, o) {
  const { enemy, start, targetX, targetY } = o;
  const stats = statsFor(o.type);
  /** The enemy's hue — the hue-match damage rule reads this. */
  enemy.hue = o.hue;
  /** Roster type id (src/logic/enemyTypes.js); stats + behavior key it. */
  enemy.type = o.type;
  enemy.behavior = stats.behavior;
  // v5-M4 Chromatic Mark: the mark-state id, FRESH per spawn (a pooled or
  // re-tweened hull never inherits an old foe's marks). Assigned lazily by
  // scenes/game/flipRewards.js from scene.markSeq on the first mark.
  enemy.markId = null;
  // Elites (v3 M5): rolled BEFORE setupEnemy on the dedicated elite channel
  // (mgr.eliteRng) so ?seed=N stays deterministic without shifting the
  // other streams. The roll short-circuits rather than always drawing:
  // rollElite returns false WITHOUT touching the rng before
  // ELITE_FIRST_WAVE (wave 8 since v5-M3), and the splitling check skips
  // the draw too — so the draw count depends on the wave and roster, but
  // is fully determined by them (reproducible). Elites can be any type but
  // splitlings (which never spawn in a formation anyway).
  enemy.elite = o.elite;
  // v5-M3 hp: the wave curve (elite-aware) times the run's build pressure,
  // rounded per enemy (src/logic/enemyTypes.js scaledHp/buildPressureMul).
  enemy.hp = spawnHp(mgr, o.type, o.wave, o.elite);
  // v3-M12: max hp rides on the enemy so the damage-number gate
  // (4+ hp enemies) reads the ELITE-modified value, not the base table.
  enemy.maxHp = enemy.hp;
  if (o.elite) {
    // Glowing outline: a white ring that pulses on the enemy (M5).
    enemy.eliteRing = mgr.scene.add.image(start.x, start.y, 'ring')
      .setTint(0xffffff).setDepth(4).setScale(1).setAlpha(0.5);
    mgr.scene.tweens.add({
      targets: enemy.eliteRing,
      scale: 1.35,
      alpha: 0.95,
      duration: 450,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
  // Only 'formation'-family behaviors join the dive scheduler; snipers
  // never dive, kamikazes launch their own one-shot straight dive, and
  // miners hold their hover row instead (v3 M5). Flinkers and guardians
  // dive like divers (their gimmicks ride along).
  enemy.diveEligible = stats.behavior === 'formation'
    || stats.behavior === 'flinker'
    || stats.behavior === 'guardian';
  if (stats.behavior === 'kamikaze') {
    // One rng draw per kamikaze so a group fans out instead of all
    // launching on the same frame (mgr.rng is the seeded enemy channel).
    enemy.kamiDelayMs = kamikazeDiveDelayMs(mgr.rng);
  }
  if (stats.behavior === 'flinker') {
    // Hue-flip clock (v3 M5): accumulated like swayT (clamped, slowed)
    // so Slow Field / Frost scale it smoothly; baseHue is the spawn hue
    // the pure flinkerHueFor flips from.
    enemy.baseHue = o.hue;
    enemy.flinkT = 0;
    enemy.appliedFlipIndex = 0;
    enemy.flinkIndex = 0;
    enemy.flinkTelegraph = false;
  }
  if (stats.behavior === 'guardian') {
    // Shield 2 hp (v3 M5): shown as a bright ring riding the enemy; the
    // core hp only takes damage once the shield is at 0.
    enemy.shield = GUARDIAN_SHIELD_HP;
    enemy.shieldRing = mgr.scene.add.image(start.x, start.y, 'ring')
      .setTint(0xffffff).setDepth(4).setScale(1.6).setAlpha(0.75);
  }
  if (stats.behavior === 'bastion') {
    // v5-M7: the shell is a SECOND hp layer over the core (BASTION_SHELL_HP
    // base, wave-curve + elite + build-pressure scaled like every hp —
    // spawnHp already composes all three). The core visual is a small
    // solid hex in the OPPOSITE hue riding the dark vault (it flips out of
    // sight — and the sprite swaps to the solid core texture — the moment
    // the shell breaks; see combat.js damageEnemy).
    enemy.shell = spawnHp(mgr, 'bastion', o.wave, o.elite);
    enemy.shellMax = enemy.shell;
    enemy.coreImg = mgr.scene.add.image(
      start.x, start.y, bastionCoreTextureKey(flipHue(o.hue)))
      .setDepth(5);
  }
  if (stats.behavior === 'lancer') {
    // v5-M7: one seeded draw per lancer so a group fans out like the
    // kamikazes (mgr.rng is the seeded enemy channel — ?seed=N holds).
    enemy.lancerDelayMs = lancerDelayMs(mgr.rng);
  }
  enemy.baseX = targetX;
  enemy.baseY = targetY;
  // Grid slot index: lets relayout() re-derive baseX/baseY against a new
  // playfield rect after a viewport resize (M1 review: stale coordinates).
  enemy.slotIndex = o.slotIndex;
  // Row/col of the slot: the guardian link reads these to find the
  // closest column neighbor at spawn (v3 M5).
  enemy.slotRow = o.slotRow;
  enemy.slotCol = o.slotCol;
  enemy.state = 'entering';
  enemy.swayPhase = o.slotCol * SWAY_PHASE_STEP;
  enemy.swayAmplitude = o.swayAmplitude;

  enemy.flyInTween = mgr.scene.tweens.add({
    targets: enemy,
    x: targetX,
    y: targetY,
    duration: FLY_IN_DURATION,
    delay: flyInDelay(o.flyInOrder, FLY_IN_STAGGER / 1000) * 1000,
    ease: 'Sine.easeOut',
    onComplete: () => {
      if (enemy.active) {
        enemy.state = 'formation';
        enemy.settleTimeMs = mgr.scene.time.now;
        // Sway clock: per-enemy accumulated time so Slow Field / Frost
        // (v3 M3) scale the sway speed without snapping the phase.
        enemy.swayT = 0;
        // Snipers arm their aimed-shot clock when they settle.
        if (enemy.behavior === 'sniper') {
          enemy.nextShotAt = enemy.settleTimeMs + SNIPER_FIRST_SHOT_MS;
        }
        if (enemy.behavior === 'miner') {
          // Miners (v3 M5) leave the grid row and fly to the hover line
          // (~35% of the playfield), then sway in place and drop mines.
          const field2 = playfieldOf(mgr.scene);
          enemy.hoverY = field2.y + field2.height * MINER_HOVER_RATIO;
          enemy.state = 'flying-to-hover';
          mgr.scene.tweens.add({
            targets: enemy,
            y: enemy.hoverY,
            duration: 700,
            ease: 'Sine.easeOut',
            onComplete: () => {
              if (!enemy.active) return;
              enemy.state = 'hovering';
              enemy.hoverT = 0;
              enemy.nextDropAt = mgr.scene.time.now + MINER_FIRST_DROP_MS;
            },
          });
        }
        if (enemy.behavior === 'weaver') {
          // v5-M7: weavers hold their grid row and fire sine curtains on
          // the sniper-style clock (first one shortly after settling).
          enemy.nextShotAt = mgr.scene.time.now + WEAVER_FIRST_SHOT_MS;
        }
      }
    },
  });
}

/**
 * Guardian links (v3 M5): each guardian picks the closest COLUMN neighbor
 * in its row (left wins the tie — src/logic/formation.js). While the
 * guardian lives, that ally takes NO damage (any hue, chip or shockwave
 * alike); the link line is drawn between them every frame and breaks when
 * the guardian dies (Enemies.kill). Runs over EVERY alive member, so a
 * v5-M3 squad's own guardians link inside their squad row too.
 * @param {import('../Enemies.js').default} mgr
 */
function linkGuardians(mgr) {
  const byCell = new Map();
  for (const enemy of mgr.group.getChildren()) {
    if (!enemy.active) continue;
    byCell.set(`${enemy.slotRow},${enemy.slotCol}`, enemy);
  }
  for (const enemy of mgr.group.getChildren()) {
    if (!enemy.active || enemy.behavior !== 'guardian') continue;
    // v5-M3 squad members search their neighbor INSIDE the squad's column
    // span (their slotRow is the squad row, so they can never link into
    // the base grid anyway).
    const cols = enemy.squad ? enemy.squadCols : mgr.waveCfg.cols;
    const allyCol = guardianNeighborCol(enemy.slotCol, cols);
    const ally = allyCol === null ? null
      : byCell.get(`${enemy.slotRow},${allyCol}`);
    if (ally && ally !== enemy) {
      enemy.linkedAlly = ally;
      ally.linkedFrom = enemy;
    }
  }
}

/**
 * Binary pairs (v5-M7): every two binaries in the wave link into ONE pair
 * (slot order), joined by a thin beam drawn each frame in updateFormation.
 * The pair's two orbs are forced to OPPOSITE hues (the DESIGN read: a
 * magenta + a cyan orb), the second orb's sprite swapping to match. An odd
 * leftover binary stays unpaired — it fights like a plain 2-hp foe and dies
 * like one (no rebuild; documented decision — the formation COUNT stays
 * exactly what the wave config rolled, which every count-based tool relies
 * on). Pure bookkeeping over the live group — tested via the e2e specs.
 * @param {import('../Enemies.js').default} mgr
 */
export function pairBinaryOrbs(mgr) {
  const binaries = mgr.group.getChildren()
    .filter((e) => e.active && e.type === 'binary' && !e.pair);
  for (let i = 0; i + 1 < binaries.length; i += 2) {
    const a = binaries[i];
    const b = binaries[i + 1];
    // Force the pair to opposite hues (the wave's cyan ratio may have
    // handed both orbs the same one): flip the second, swap its texture.
    if (b.hue === a.hue) {
      b.hue = flipHue(a.hue);
      b.setTexture(mgr.textureKeyFor('binary', b.hue));
    }
    a.pair = b;
    b.pair = a;
  }
}

/**
 * Spawn a fresh formation for a wave: flies in and settles into a swaying
 * grid whose size and hue mix come from the wave config, and whose roster
 * comes from the injected type list (src/logic/roster.js pickWaveTypes —
 * one type per slot, drawn from the wave's type mix).
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @param {object} [cfg] waveConfig result; defaults to wave 1
 * @param {() => number} [rng=Math.random] randomness for hue assignment
 *        (injected seam for deterministic tests; no behavior change)
 * @param {string[]} [types] one enemy type id per slot; missing entries
 *        default to 'diver' (the v1 wave shape)
 * @returns {boolean} whether the formation spawned (false when a formation
 *          is already alive and the request was refused)
 */
export function spawnFormation(mgr, cfg = waveConfig(1), rng = Math.random, types = null) {
  // Guard against stacking: refuse requests while a formation is alive.
  if (mgr.group.countActive(true) > 0) return false;
  mgr.waveCfg = cfg;
  // Layout against the FULL-WIDTH playfield (v3 M1a): enemies and their
  // shots reach the far left and right of the canvas, not a 540 column.
  const field = playfieldOf(mgr.scene);
  const centerX = field.cx;
  const { rows, cols } = cfg;
  // Spread the grid wider on wide screens (spacing scales with the width),
  // capped so it still fits its margins even with many columns.
  const spacingX = mgr.spacingFor(field.width, cols);
  // v3-M8: the wave's SHAPE (grid/wedge/pillars/stagger, seeded from wave 6
  // on) places the slots; shapeSlots centers x on 0 and keeps the slot count
  // and row/col indices, so 'grid' lands on exactly the old pixels.
  // v5-M5: portrait playfields split the pillars into 4 edge columns, and
  // every shape's lowest slot is clamped to the reaction gap (minSlotY =
  // shipY - 0.45 * fieldHeight, slot-relative via TOP_Y).
  // v5-M5 keys the portrait split off the ON-SCREEN width (the 540-px-min
  // canvas is squeezed below it on phones); the slot geometry itself stays
  // in game px against the full field.
  const displayW = playfieldDisplayWidth(mgr.scene);
  const slots = shapeSlots(cfg.shape, rows, cols, spacingX, SPACING_Y, {
    narrow: displayW < NARROW_PILLAR_WIDTH,
    fieldWidth: field.width,
    maxBandY: reactionGapSlotMaxY(field.height, TOP_Y),
  });
  const hues = assignWaveHues(rows * cols, cfg.cyanRatio, rng);
  mgr.flying = true;

  slots.forEach((slot, i) => {
    const targetX = centerX + slot.x;
    const targetY = field.y + TOP_Y + slot.y;
    const start = flyInStart(i, { x: targetX, y: targetY }, {
      above: TOP_Y + 40, // start above the top of the screen
      scatter: 26,
    });
    // Sway room shrinks as the formation widens so edge drones (and their
    // sway) stay inside the playfield. v5-M5: measured from the ACTUAL slot
    // span, so the edge-hugging portrait pillars get the same guarantee.
    const formW = slotSpanX(slots) + ENEMY_W;
    const swayAmplitude = Math.max(0, Math.min(
      SWAY_AMPLITUDE, (field.width - 24 - formW) / 2));
    const type = types?.[i] ?? 'diver';
    setupEnemy(mgr, {
      enemy: mgr.group.create(start.x, start.y, mgr.textureKeyFor(type, hues[i])),
      start,
      targetX,
      targetY,
      hue: hues[i],
      type,
      // Event-fixed elite roll: exactly one per slot, wave 8 on (v5-M3).
      elite: type !== 'splitling' && rollElite(cfg.wave, mgr.eliteRng),
      slotIndex: i,
      slotRow: slot.row,
      slotCol: slot.col,
      swayAmplitude,
      flyInOrder: i,
      wave: cfg.wave,
    });
  });
  linkGuardians(mgr);
  pairBinaryOrbs(mgr);
  return true;
}

/**
 * v5-M3 reinforcement squad: `size` extra enemies fly in on the SAME
 * fly-in paths as a normal formation (flyInStart + the standard tween) and
 * settle into ONE centered row directly BELOW the wave's grid. They ride
 * the same wave config: same hp curve (scaledHp × build pressure), same
 * elite rolls on the same seeded channels, same dive eligibility. Squad
 * members are NEVER splitter parents (noSplit — a squad splitter does not
 * burst, the simpler reading of the DESIGN rule "never roll as splitters'
 * parents").
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @param {object} cfg the wave's (shaped) waveConfig result
 * @param {number} size squad size (squadPlan.squadSize; 4-6)
 * @param {string[]} [types] one type id per member (pickWaveTypes result)
 * @returns {boolean} whether the squad spawned
 */
export function spawnSquad(mgr, cfg, size, types = null) {
  if (!(size > 0)) return false;
  mgr.waveCfg = cfg;
  const field = playfieldOf(mgr.scene);
  const centerX = field.cx;
  // One row, centered under the base grid's last row; spacing follows the
  // same width-scaled rule as the grid (spacingFor caps it to fit).
  const cols = size;
  const spacingX = mgr.spacingFor(field.width, cols);
  const row = cfg.rows; // the first row BELOW the base grid
  const hues = assignWaveHues(size, cfg.cyanRatio, mgr.scene.rng);
  const formW = (cols - 1) * spacingX + ENEMY_W;
  const swayAmplitude = Math.max(0, Math.min(
    SWAY_AMPLITUDE, (field.width - 24 - formW) / 2));
  // Center the squad's columns on the grid's column span.
  const colShift = Math.floor((cfg.cols - cols) / 2);
  mgr.flying = true;
  for (let i = 0; i < size; i++) {
    const targetX = centerX + (i - (cols - 1) / 2) * spacingX;
    // v5-M5: the squad row respects the reaction gap like every slot.
    const targetY = field.y + Math.min(
      TOP_Y + row * SPACING_Y, reactionGapMinY(field.height));
    const start = flyInStart(i, { x: targetX, y: targetY }, {
      above: TOP_Y + 40,
      scatter: 26,
    });
    const type = types?.[i] ?? 'diver';
    const enemy = mgr.group.create(
      start.x, start.y, mgr.textureKeyFor(type, hues[i]));
    enemy.setCollideWorldBounds(false);
    // v5-M3: squad members count toward the wave total and fight like any
    // formation member, but never burst into splitlings.
    enemy.squad = true;
    enemy.noSplit = true;
    enemy.squadCols = cols;
    setupEnemy(mgr, {
      enemy,
      start,
      targetX,
      targetY,
      hue: hues[i],
      type,
      elite: type !== 'splitling' && rollElite(cfg.wave, mgr.eliteRng),
      slotIndex: cfg.count + i, // past the base grid (relayout special-case)
      slotRow: row,
      slotCol: colShift + i,
      swayAmplitude,
      flyInOrder: i,
      wave: cfg.wave,
    });
  }
  linkGuardians(mgr);
  pairBinaryOrbs(mgr);
  return true;
}

/**
 * The dive-fire schedule config for `mgr`, HOISTED out of the per-frame /
 * per-diver loop (v3 M3 review fix): one object per (waveCfg, fireMul)
 * pair, rebuilt only when the wave config or the Fever Dream multiplier
 * changes instead of every diving enemy on every frame.
 * @param {import('../Enemies.js').default} mgr
 * @param {number} fireMul
 */
function diveFireConfig(mgr, fireMul) {
  let cfg = mgr.diveFireCfg;
  // v5-M5: bullet density scales with the playfield width — the narrower the
  // field, the longer the fire interval (x 1/widthScale), so a phone doesn't
  // face a desktop's cadence in a third of the width. Rebuilt on resize too.
  const width = playfieldDisplayWidth(mgr.scene);
  if (!cfg || cfg.wave !== mgr.waveCfg || cfg.mul !== fireMul
    || cfg.width !== width) {
    cfg = {
      wave: mgr.waveCfg,
      mul: fireMul,
      width,
      firstShotMs: mgr.waveCfg.fire.firstShotMs / fireMul,
      intervalMs: scaledFireIntervalMs(
        mgr.waveCfg.fire.intervalMs / fireMul, width),
      maxShots: mgr.waveCfg.fire.maxShots,
    };
    mgr.diveFireCfg = cfg;
  }
  return cfg;
}

/**
 * v5-M7: is there a slot under the v5-M3 concurrent-diver cap for a
 * SELF-LAUNCHING enemy (kamikaze dive, lancer telegraphed charge) to launch
 * into? Counts the dives and the lancer telegraphs already in flight (both
 * occupy the field's dive budget) against effectiveDiverCap. A held launch
 * simply retries on the next frame — the kamikaze's dive is still its one
 * and only dive. Pure read of the group — the cap the m3-difficulty spec
 * holds never depends on the scheduler seeing these launches.
 * @param {import('../Enemies.js').default} mgr
 * @param {object} enemy the launcher (excluded from its own count)
 * @returns {boolean}
 */
function selfLaunchSlotOpen(mgr, enemy) {
  let inFlight = 0;
  const cap = effectiveDiverCap(mgr.waveCfg.maxDivers ?? 1,
    playfieldDisplayWidth(mgr.scene));
  for (const o of mgr.group.getChildren()) {
    if (!o.active || o.child) continue;
    // v5-M12 review: a PRE-diving enemy occupies its slot too (dive.js
    // counts it) — otherwise a kamikaze/lancer could launch during a tell
    // and briefly exceed the cap by one.
    if (o.state === 'diving' || o.state === 'pre-diving'
      || (o.state === 'telegraph' && o !== enemy)) inFlight += 1;
  }
  return inFlight < cap;
}

/**
 * Advance the sway and any dives. Call once per frame.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 * @param {number} timeMs scene time in ms
 * @param {?{x: number, y: number}} [player] player position (null while dead)
 */
export function updateFormation(mgr, timeMs, player = null) {
  // Flush splitter deaths queued during last frame's overlap callbacks.
  while (mgr.pendingSplits.length > 0) {
    const split = mgr.pendingSplits.pop();
    spawnSplitlings(mgr, split.x, split.y, split.hue);
  }
  let anyFlying = false;
  // Slow Field / Frost Rounds (v3 M3): movement runs on clamped per-frame
  // deltas scaled by the slow factor, accumulated into per-enemy clocks
  // (swayT / dive.effMs) instead of wall time — a chill landing mid-dive
  // slows the remaining path smoothly, and a paused/frozen frame (no update
  // calls, clamped dt) can never teleport anything.
  const last = mgr.lastFrameMs ?? timeMs;
  mgr.lastFrameMs = timeMs;
  const dt = Math.min(MAX_STEP_MS, Math.max(0, timeMs - last));
  const eff = mgr.scene.runEffects;
  const globalSlow = Number.isFinite(eff?.enemySlow) ? eff.enemySlow : 0;
  const frostPct = Number.isFinite(eff?.frostSlowPct) ? eff.frostSlowPct : 0;
  // Fever Dream (v3 M3): enemies open fire more often — the dive shot
  // schedule and the sniper cooldown both shrink by this factor. Iron Rain
  // (v3-M8 wave modifier) multiplies in on top of it.
  const ironRain = modifierEffects(mgr.scene.waveModifier)?.fireRateMul ?? 1;
  const fireMul = (1 + (Number.isFinite(eff?.enemyFireRateUp)
    ? eff.enemyFireRateUp : 0)) * ironRain;
  // v5-M3 formation sway: amplitude AND frequency scale with the wave
  // (swayMul — +1.5%/wave past 7, cap 1.45; 1 through wave 7).
  const swayMul = mgr.waveCfg.swayMul ?? 1;
  // v5-M9 Anvil Quake: while the push window runs, every SETTLED formation
  // enemy is lifted UP by the pure quakePushOffsetPx curve (it starts and
  // ends at 0, so formation positions are untouched before and after).
  const quakeStart = mgr.scene.quakeStartedAt;
  const quakeLift = Number.isFinite(quakeStart)
    ? -quakePushOffsetPx(timeMs - quakeStart, QUAKE_PUSH_MS, QUAKE_PUSH_PX)
    : 0;
  for (const enemy of mgr.group.getChildren()) {
    if (!enemy.active) continue;
    // Frost Rounds: a chilled enemy moves slower and tints ice-blue until
    // frostUntil lapses (a hit re-arms the deadline; see combat.js).
    const chilled = Number.isFinite(enemy.frostUntil)
      && timeMs < enemy.frostUntil;
    if (chilled !== !!enemy.chilled) {
      enemy.chilled = chilled;
      if (!enemy.flashTimer) {
        if (chilled) enemy.setTint(FROST_TINT);
        else enemy.clearTint();
      }
    }
    const slow = Math.max(MIN_SLOW_FACTOR,
      1 - globalSlow - (chilled ? frostPct : 0));
    // Flinker hue-flip clock (v3 M5): runs in EVERY state (a diving
    // flinker keeps blinking) on the clamped, slowed delta — the pure
    // schedule lives in src/logic/flinker.js. On a flip the sprite swaps
    // to the other hue's texture; during the 400 ms telegraph it swells
    // and glows so the flip is readable.
    if (enemy.behavior === 'flinker') {
      enemy.flinkT = (enemy.flinkT ?? 0) + dt * slow;
      const phase = flinkerPhase(enemy.flinkT);
      enemy.flinkIndex = phase.index;
      enemy.flinkTelegraph = phase.telegraph;
      if (phase.index !== (enemy.appliedFlipIndex ?? 0)) {
        enemy.appliedFlipIndex = phase.index;
        enemy.hue = flinkerHueFor(enemy.baseHue, phase.index);
        enemy.setTexture(mgr.textureKeyFor('flinker', enemy.hue));
      }
      enemy.setScale(phase.telegraph ? 1.3 : 1);
    }
    // Cosmetic rings ride their enemy every frame (elite glow, guardian
    // shield). The shield ring's alpha/scale read the CURRENT shield hp so
    // chipping it down is visible without any cross-module updates.
    if (enemy.eliteRing) enemy.eliteRing.setPosition(enemy.x, enemy.y);
    if (enemy.shieldRing) {
      enemy.shieldRing.setPosition(enemy.x, enemy.y);
      const sh = Math.max(0, enemy.shield ?? 0);
      enemy.shieldRing.setVisible(sh > 0);
      enemy.shieldRing.setAlpha(sh >= 2 ? 0.75 : 0.4);
      enemy.shieldRing.setScale(sh >= 2 ? 1.6 : 1.35);
    }
    // v5-M7 bastion: the core hex rides the shell's dark vault and hides
    // the moment the shell breaks (combat.js flips the hue then).
    if (enemy.coreImg) {
      enemy.coreImg.setPosition(enemy.x, enemy.y);
      enemy.coreImg.setVisible((enemy.shell ?? 0) > 0
        && enemy.state !== 'down');
    }
    // v5-M7 BINARY: a downed orb waits out its 1.5 s rebuild window on its
    // own clamped, slowed clock (pause-proof like every enemy timer). At
    // the deadline it REVIVES at 1 hp with an expanding ring + zap — a
    // shape, never a strobe (Reduced Flashing safe). The window itself is
    // telegraphed by the closing ring drawn in the linkFx pass below.
    if (enemy.state === 'down') {
      enemy.downT = (enemy.downT ?? 0) + dt * slow;
      if (!binaryInWindow(enemy.downT)) {
        enemy.state = 'formation';
        enemy.down = false;
        enemy.hp = BINARY_REBUILD_HP;
        enemy.maxHp = BINARY_REBUILD_HP;
        enemy.swayT = 0;
        enemy.setAlpha(1);
        mgr.expandRing(enemy.x, enemy.y, enemy.hue, 2.4, 320);
        playSfxInScene(mgr.scene, 'enemyBinary');
      }
      continue;
    }
    if (enemy.state === 'formation') {
      // v5-M9 Anvil Quake: settled enemies ride the lift curve EVERY frame
      // (unconditional, so the formation settles back onto baseY exactly
      // when the push ends — a skip-on-zero would strand it mid-lift).
      // Outside a quake quakeLift is 0 and this is a no-op write.
      enemy.y = enemy.baseY + quakeLift;
      if (enemy.behavior === 'kamikaze') {
        // Kamikazes skip the sway: parked dead straight, they launch one
        // dive a short stagger after settling, then stay put afterwards.
        // v5-M7: the launch respects the v5-M3 concurrent-diver cap like
        // the scheduler does (a full field just delays the launch a frame —
        // it is still the one-shot dive), so self-launchers (kamikaze,
        // lancer) can never push the concurrent count past the cap.
        const delay = enemy.kamiDelayMs;
        if (delay !== null && delay !== undefined && player
          && timeMs - (enemy.settleTimeMs ?? timeMs) >= delay
          && selfLaunchSlotOpen(mgr, enemy)) {
          beginKamikazeDive(mgr, enemy, player.x);
        }
      } else if (enemy.behavior === 'lancer') {
        // v5-M7 lancers park like kamikazes (no sway — "flies to a stop")
        // and open their telegraphed charge a short stagger after settling
        // (one seeded draw each, so a group fans out). The charge IS a
        // dive for the v5-M3 cap (see selfLaunchSlotOpen): a lancer whose
        // launch would max the field out holds until a slot opens.
        const delay = enemy.lancerDelayMs;
        if (delay !== null && delay !== undefined && player
          && timeMs - (enemy.settleTimeMs ?? timeMs) >= delay
          && selfLaunchSlotOpen(mgr, enemy)) {
          beginLancerCharge(mgr, enemy, player);
        }
      } else {
        // Ramp the sway in from the settle moment: the fly-in tween ends at
        // baseX, but the sine offset can be far from zero then, so without
        // the ramp the enemy would snap sideways by up to ±swayAmplitude.
        enemy.swayT = (enemy.swayT ?? 0) + dt * slow;
        const swaySeconds = enemy.swayT / 1000;
        const ramp = swayRamp(swaySeconds, SWAY_RAMP_S);
        const amplitude = enemy.swayAmplitude ?? SWAY_AMPLITUDE;
        const offset = swayOffset(
          swaySeconds, amplitude * swayMul,
          SWAY_FREQUENCY * swayMul, enemy.swayPhase);
        enemy.x = enemy.baseX + offset * ramp;
        // Snipers hold the top row and fire one aimed shot per cooldown.
        if (enemy.behavior === 'sniper' && player
          && enemy.nextShotAt !== null && timeMs >= enemy.nextShotAt) {
          fireSniperShot(mgr, enemy, player, timeMs, fireMul);
        }
        // v5-M7 weavers hold their row and fire one sine curtain per
        // cooldown (the gap guarantee lives in src/logic/v5enemies.js).
        if (enemy.behavior === 'weaver' && player
          && enemy.nextShotAt !== null && timeMs >= enemy.nextShotAt) {
          fireWeaverCurtain(mgr, enemy, timeMs);
          enemy.nextShotAt = weaverNextShotAt(mgr, timeMs, fireMul);
        }
      }
    } else if (enemy.state === 'flying-to-hover') {
      // Miner transit (v3 M5): the hover tween carries it; nothing to do.
      anyFlying = true;
    } else if (enemy.state === 'hovering') {
      // Miners (v3 M5) hold the hover row: a gentle sway in place plus a
      // mine drop on a fixed 1.8 s clock (the clock is the sniper pattern:
      // loop time, pause-shifted via timeBookkeeping). The drop goes to the
      // Mines manager — mines are hue-colored destructible entities, NOT
      // enemy bullets (documented in src/entities/Mines.js).
      enemy.hoverT = (enemy.hoverT ?? 0) + dt * slow;
      const hoverSeconds = enemy.hoverT / 1000;
      const ramp = swayRamp(hoverSeconds, 1.2);
      enemy.x = enemy.baseX + swayOffset(
        hoverSeconds, MINER_SWAY_AMPLITUDE * swayMul,
        (1000 / MINER_SWAY_PERIOD_MS) * swayMul,
        enemy.swayPhase) * ramp;
      if (mgr.scene.mines && enemy.nextDropAt !== null
        && timeMs >= enemy.nextDropAt) {
        mgr.scene.mines.spawn(enemy.x, enemy.y + 16, enemy.hue);
        enemy.nextDropAt = timeMs + MINER_DROP_MS;
      }
    } else if (enemy.state === 'pre-diving') {
      // v5-M12 pre-dive tell: the scheduler's pick hangs here for
      // PRE_DIVE_TELL_MS showing a steady glint (drawn in the linkFx pass
      // below — a brightening SHAPE, never a strobe, Reduced Flashing
      // safe), THEN the dive launches for real. The clock is the clamped,
      // slowed delta like every other enemy timer (pause- and Slow-Field-
      // proof), so the tell always lasts at least PRE_DIVE_TELL_MS of
      // game time — the react window the DESIGN asks for.
      const pd = enemy.preDive;
      if (!pd) {
        enemy.state = 'formation';
      } else {
        pd.t += dt * slow;
        if (preDiveDone(pd.t)) {
          enemy.preDive = null;
          enemy.state = 'formation';
          // beginDive requires 'formation' — hand it back first, then
          // launch. A refused launch (killed this very frame) just leaves
          // the enemy settled in its slot.
          if (beginDive(mgr, enemy, pd.targetX, { pattern: pd.pattern })) {
            if (pd.log) {
              // v5-M12: the diveLog entry is filed at the LAUNCH (the tell
              // delays it 350 ms) — same seeded order as before. durationMs
              // is the real dive's now that beginDive has run.
              pd.log.durationMs = enemy.dive ? enemy.dive.duration : null;
              mgr.scene.diveLog.push(pd.log);
            }
          }
        }
      }
    } else if (enemy.state === 'telegraph') {
      // v5-M7 LANCER: the 0.5 s LINE telegraph (drawn in the linkFx pass —
      // a solid line, never a strobe, so Reduced Flashing keeps it fully
      // readable). The clock is the clamped, slowed delta; at the deadline
      // the charge launches dead straight along the locked direction at
      // LANCER_CHARGE_SPEED (the kamikaze's linear-dive path carries it).
      enemy.lancerT = (enemy.lancerT ?? 0) + dt * slow;
      if (enemy.lancerT >= LANCER_TELEGRAPH_MS) {
        const field2 = playfieldOf(mgr.scene);
        const endY = field2.bottom - 70;
        const v = enemy.lancerDir;
        enemy.state = 'diving';
        enemy.dive = {
          linear: v,
          origin: { x: enemy.x, y: enemy.y },
          startedAt: timeMs,
          duration: v.vy > 0 ? ((endY - enemy.y) / v.vy) * 1000 : 600,
          shotsFired: 0,
        };
      }
    } else if (enemy.state === 'diving') {
      const d = enemy.dive;
      // Scaled elapsed: this is the dive's own clock, slowed by Slow Field
      // and the enemy's chill (position, shot schedule and the return check
      // all read it, so a slowed diver is slow in every respect). A diver
      // STUNNED by an Anvil quake (v5-M9) freezes in place: the clock
      // stops for the whole stun window (the pure diveStunActive gate).
      const stunned = diveStunActive(enemy, timeMs);
      d.effMs = (d.effMs ?? 0) + (stunned ? 0 : dt * slow);
      const elapsed = d.effMs;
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
      // (first shot, interval, cap) comes from the wave config (cached per
      // wave x fireMul — see diveFireConfig). Only count a shot when a
      // bullet was actually created (fireAt can return null).
      const due = diveShotsDue(elapsed, diveFireConfig(mgr, fireMul));
      if (player && due > d.shotsFired) {
        // Dive/scheduled shot: aimed at the player, so marked aimed for
        // the fair-shot chokepoint (v3 M1b fire-line + cone clamp).
        const bullet = mgr.enemyBullets.fireAt(
          enemy.x, enemy.y + 10, player.x, player.y, undefined,
          // sigilHue: v3-M11 colorblind marks (ignored when marks are off).
          { aimed: true, sigilHue: enemy.hue });
        if (bullet) d.shotsFired = due;
      }
      if (elapsed >= d.duration) beginReturn(mgr, enemy);
    } else if (enemy.state === 'entering') {
      // 'entering': the fly-in tween is still carrying this drone in from
      // above the screen. 'returning' divers move on their own tween and
      // are not counted as flying in.
      anyFlying = true;
    }
  }
  // Sector accent under-glow (v3-M8): a faint dot of the sector's accent
  // color under every alive enemy — the palette's presence in the formation
  // without tinting the hue-locked sprites (the hue rule needs those pixels
  // pure). Drawn on its own graphics layer BELOW the enemies (depth -5).
  const accent = mgr.scene.sectorAccent;
  if (accent !== null && accent !== undefined) {
    mgr.accentFx.clear();
    mgr.accentFx.fillStyle(accent, 0.1);
    for (const enemy of mgr.group.getChildren()) {
      if (!enemy.active) continue;
      mgr.accentFx.fillCircle(enemy.x, enemy.y + 5, 16);
    }
  } else if (!mgr.accentFx.isEmpty()) {
    mgr.accentFx.clear();
  }
  // Guardian link lines (v3 M5): one hue-tinted line per alive guardian
  // whose linked ally is still alive — visible proof of who is shielded.
  // The shielded ally itself gets a faint white ring so the player can see
  // WHICH drone the link protects.
  // v5-M7 rides the same layer: binary beams between paired orbs (plus the
  // closing rebuild ring over a downed one) and the lancer's charge line.
  mgr.linkFx.clear();
  for (const enemy of mgr.group.getChildren()) {
    if (!enemy.active || enemy.behavior !== 'guardian') continue;
    const ally = enemy.linkedAlly;
    if (!ally || !ally.active || enemy.hp <= 0) continue;
    mgr.linkFx.lineStyle(4, enemy.hue, 0.25);
    mgr.linkFx.lineBetween(enemy.x, enemy.y, ally.x, ally.y);
    mgr.linkFx.lineStyle(1.5, 0xffffff, 0.6);
    mgr.linkFx.lineBetween(enemy.x, enemy.y, ally.x, ally.y);
    mgr.linkFx.strokeCircle(ally.x, ally.y, 20);
  }
  const field3 = playfieldOf(mgr.scene);
  for (const enemy of mgr.group.getChildren()) {
    if (!enemy.active) continue;
    if (enemy.type === 'binary' && enemy.pair && enemy.pair.active
      // Draw each beam once: the lower-slot orb owns it.
      && enemy.slotIndex < enemy.pair.slotIndex) {
      const p = enemy.pair;
      if (enemy.state !== 'down' && p.state !== 'down') {
        mgr.linkFx.lineStyle(4, 0xffffff, 0.18);
        mgr.linkFx.lineBetween(enemy.x, enemy.y, p.x, p.y);
        mgr.linkFx.lineStyle(1.5, enemy.hue, 0.8);
        mgr.linkFx.lineBetween(enemy.x, enemy.y, p.x, p.y);
      } else {
        // The window is open: the surviving orb's beam to the downed one
        // goes dim and thin — the pair is wounded, not linked.
        const downed = enemy.state === 'down' ? enemy : p;
        mgr.linkFx.lineStyle(1, 0xffffff, 0.3);
        mgr.linkFx.lineBetween(enemy.x, enemy.y, downed.x, downed.y);
        // Rebuild telegraph: a ring closing in on the downed orb as the
        // 1.5 s window runs out (a shape, never a strobe).
        const left = 1 - Math.min(1, (downed.downT ?? 0) / BINARY_REBUILD_MS);
        mgr.linkFx.lineStyle(2, downed.hue, 0.85);
        mgr.linkFx.strokeCircle(downed.x, downed.y, 8 + 18 * left);
      }
    }
    if (enemy.behavior === 'lancer' && enemy.state === 'telegraph'
      && enemy.lancerDir) {
      // The charge line: from the lancer along its locked direction to the
      // bottom of the field (locked at the telegraph's opening — the player
      // has the whole 0.5 s to step off it).
      const v = enemy.lancerDir;
      const t = v.vy > 0 ? (field3.bottom - enemy.y) / v.vy : 0;
      const ex = enemy.x + v.vx * t;
      mgr.linkFx.lineStyle(3, enemy.hue, 0.35);
      mgr.linkFx.lineBetween(enemy.x, enemy.y, ex, field3.bottom);
      mgr.linkFx.lineStyle(1, 0xffffff, 0.8);
      mgr.linkFx.lineBetween(enemy.x, enemy.y, ex, field3.bottom);
    }
    if (enemy.state === 'pre-diving' && enemy.preDive) {
      // v5-M12 pre-dive tell: a steady glint — a ring tightening around the
      // diver plus a 4-point star above its head, both BRIGHTENING from 0 to
      // full over the tell (a ramp, never an oscillation: Reduced Flashing
      // safe). Distinct from the lancer's line and the guardian's shield
      // ring: this is the formation-exit moment for ordinary divers.
      const a = preDiveGlintAlpha(enemy.preDive.t);
      mgr.linkFx.lineStyle(1.5, 0xffffff, 0.7 * a);
      mgr.linkFx.strokeCircle(enemy.x, enemy.y, 17 - 5 * a);
      const gx = enemy.x;
      const gy = enemy.y - 22;
      const arm = 4 + 3 * a;
      mgr.linkFx.lineStyle(1.5, 0xffffff, 0.9 * a);
      mgr.linkFx.lineBetween(gx - arm, gy, gx + arm, gy);
      mgr.linkFx.lineBetween(gx, gy - arm, gx, gy + arm);
      mgr.linkFx.fillStyle(0xffffff, a);
      mgr.linkFx.fillCircle(gx, gy, 1.5);
    }
  }
  mgr.flying = anyFlying;
}
