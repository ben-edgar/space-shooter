// Formation spawn + per-frame behavior loop for the Enemies manager
// (extracted from src/entities/Enemies.js unchanged — M2 split).
import {
  swayOffset,
  swayRamp,
  formationSlots,
  flyInDelay,
  flyInStart,
} from '../../logic/formation.js';
import { diveShotsDue } from '../../logic/dive.js';
import { assignWaveHues } from '../../logic/hues.js';
import { waveConfig } from '../../logic/waves.js';
import { statsFor } from '../../logic/enemyTypes.js';
import { kamikazeDiveDelayMs, SNIPER_FIRST_SHOT_MS } from '../../logic/roster.js';
import { playfieldOf } from '../../ui/viewport.js';
import {
  ENEMY_W, SPACING_Y, TOP_Y,
  SWAY_AMPLITUDE, SWAY_FREQUENCY, SWAY_PHASE_STEP, SWAY_RAMP_S,
  FLY_IN_DURATION, FLY_IN_STAGGER, FROST_TINT, MIN_SLOW_FACTOR, MAX_STEP_MS,
} from './constants.js';
import { enemyTextureKey } from './textures.js';
import {
  beginKamikazeDive, fireSniperShot, spawnSplitlings, beginReturn,
} from './maneuvers.js';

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
  const slots = formationSlots(rows, cols, spacingX, SPACING_Y);
  const hues = assignWaveHues(rows * cols, cfg.cyanRatio, rng);
  mgr.flying = true;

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
    const enemy = mgr.group.create(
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
      // launching on the same frame (mgr.rng is the seeded enemy channel).
      enemy.kamiDelayMs = kamikazeDiveDelayMs(mgr.rng);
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

    enemy.flyInTween = mgr.scene.tweens.add({
      targets: enemy,
      x: targetX,
      y: targetY,
      duration: FLY_IN_DURATION,
      delay: flyInDelay(i, FLY_IN_STAGGER / 1000) * 1000,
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
        }
      },
    });
  });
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
  if (!cfg || cfg.wave !== mgr.waveCfg || cfg.mul !== fireMul) {
    cfg = {
      wave: mgr.waveCfg,
      mul: fireMul,
      firstShotMs: mgr.waveCfg.fire.firstShotMs / fireMul,
      intervalMs: mgr.waveCfg.fire.intervalMs / fireMul,
      maxShots: mgr.waveCfg.fire.maxShots,
    };
    mgr.diveFireCfg = cfg;
  }
  return cfg;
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
  // schedule and the sniper cooldown both shrink by this factor.
  const fireMul = 1 + (Number.isFinite(eff?.enemyFireRateUp)
    ? eff.enemyFireRateUp : 0);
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
    if (enemy.state === 'formation') {
      if (enemy.behavior === 'kamikaze') {
        // Kamikazes skip the sway: parked dead straight, they launch one
        // dive a short stagger after settling, then stay put afterwards.
        const delay = enemy.kamiDelayMs;
        if (delay !== null && delay !== undefined && player
          && timeMs - (enemy.settleTimeMs ?? timeMs) >= delay) {
          beginKamikazeDive(mgr, enemy, player.x);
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
          swaySeconds, amplitude, SWAY_FREQUENCY, enemy.swayPhase);
        enemy.x = enemy.baseX + offset * ramp;
        // Snipers hold the top row and fire one aimed shot per cooldown.
        if (enemy.behavior === 'sniper' && player
          && enemy.nextShotAt !== null && timeMs >= enemy.nextShotAt) {
          fireSniperShot(mgr, enemy, player, timeMs, fireMul);
        }
      }
    } else if (enemy.state === 'diving') {
      const d = enemy.dive;
      // Scaled elapsed: this is the dive's own clock, slowed by Slow Field
      // and the enemy's chill (position, shot schedule and the return check
      // all read it, so a slowed diver is slow in every respect).
      d.effMs = (d.effMs ?? 0) + dt * slow;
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
          { aimed: true });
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
  mgr.flying = anyFlying;
}