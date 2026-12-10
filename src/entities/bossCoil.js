// v5-M8 Task 3: COIL SERPENT (DESIGN "v5-M8" boss 4). A long segmented
// body (7 segments, 4 hp each, alternating hues) winds across the field on
// a sine coil; the HEAD (16 hp, the core part) is the weak point and only
// takes damage once the segment directly BEHIND it is broken (the pure
// coilHeadVulnerable rule — Boss.coreLocked reads it). The serpent SPEEDS
// UP as it shortens (coilSpeedMul: 1× at full length → 1.6× with the body
// gone — the path phase advances faster, never a teleport). Phases from the
// segments remaining (coilPhaseIndex): 0 fresh body → 1 the body down to
// ≤ 4 → 2 the head exposed. Every attack telegraphs ≥ 400 ms; the aimed
// fan rides the fair-aim chokepoint and the tail spits run slow and
// straight down, so a safe spot is reachable at 390×844 — and the coil
// path never sinks into the lower field (maxYRatio), so it cannot camp
// the ship row. No rng anywhere: the whole fight is rhythmic and
// ?seed=-deterministic by construction. Pure math in src/logic/v5bosses.js.
import { clamp } from '../logic/layout.js';
import { playfieldOf } from '../ui/viewport.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { killPitchSemisOf } from '../scenes/game/chain.js';
import { explodeCapped } from '../logic/particleCap.js';
import {
  volleyOffsetDeg, offsetAimVelocities, BOSS_TELEGRAPH_MS, partHpFor,
} from '../logic/bosses.js';
import {
  coilSegmentHues, coilSpeedMul, coilPathPoint,
} from '../logic/v5bosses.js';

// The locked-head gray (the same inert read every locked core uses) and
// the open-head white.
const CORE_LOCKED_TINT = 0x9aa0b4;

/**
 * Build the coil textures (white bases, tinted at runtime):
 * - bossCoilHead: an angular viper head — a swept wedge with a jaw notch,
 *   two dark eye sockets and a crest fin (clearly the lead of a body).
 * - bossCoilSegment: one ringed vertebra — a plated ring with a dark core
 *   and two side fins.
 * @param {Phaser.Scene} scene
 */
export function buildCoilTextures(scene) {
  if (scene.textures.exists('bossCoilHead')
      && scene.textures.exists('bossCoilSegment')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Head: 104x76 — a swept wedge facing down (the way it strikes).
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(52, 76); // the snout (points at the player)
  g.lineTo(84, 40);
  g.lineTo(96, 12); // right crest sweep
  g.lineTo(64, 20);
  g.lineTo(52, 0); // the crest fin
  g.lineTo(40, 20);
  g.lineTo(8, 12); // left crest sweep
  g.lineTo(20, 40);
  g.closePath();
  g.fillPath();
  // Eye sockets + the jaw notch (dark, the tint reads through).
  g.fillStyle(0x000000, 0.5);
  g.fillCircle(36, 34, 7);
  g.fillCircle(68, 34, 7);
  g.fillRect(44, 58, 16, 6); // the jaw notch
  g.generateTexture('bossCoilHead', 104, 76);
  // Segment: 60x52 — a ringed vertebra with side fins.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.fillEllipse(30, 26, 44, 40);
  g.fillTriangle(8, 12, 8, 40, 0, 26); // left fin
  g.fillTriangle(52, 12, 52, 40, 60, 26); // right fin
  g.fillStyle(0x000000, 0.42);
  g.fillEllipse(30, 26, 20, 18); // the dark core
  g.generateTexture('bossCoilSegment', 60, 52);
  g.destroy();
}

/**
 * Build the coil's parts: the HEAD (the core part — hue-less, locked gray
 * until the segment behind it breaks) + the 7 body segments in alternating
 * hues (index 0 = directly behind the head). The path phase accumulator
 * starts at 0 (the fight is deterministic from the fly-in).
 * @param {import('./Boss.js').default} boss
 * @param {(role: string, texture: string, type: string) => Phaser.GameObjects.Sprite} makePart
 * @param {number} loopScale the full hp multiplier
 */
export function buildCoil(boss, makePart, loopScale) {
  const def = boss.def;
  boss.core = makePart('core', 'bossCoilHead', 'bossCore');
  // The head has NO hue: locked (gray) while the behind segment lives,
  // then white and open to ANY hue (the break is the mechanic).
  boss.core.hue = null;
  boss.core.baseTint = CORE_LOCKED_TINT;
  boss.core.setTint(CORE_LOCKED_TINT);
  boss.core.maxHp = boss.core.hp = partHpFor(def.core.hp, loopScale);
  boss.segments = [];
  const hues = coilSegmentHues(def.segments.count);
  for (let i = 0; i < def.segments.count; i += 1) {
    const seg = makePart(`seg${i}`, 'bossCoilSegment', 'bossSegment');
    seg.hue = hues[i];
    seg.baseTint = hues[i];
    seg.setTint(hues[i]);
    seg.maxHp = seg.hp = partHpFor(def.segments.hp, loopScale);
    boss.segments.push(seg);
  }
  // The path phase (radians) — advanced by runCoil at the speed ramp.
  boss.coilPhase = 0;
  boss.lastCoilTime = null;
  boss.spitIndex = 0;
}

/**
 * The live body segments (active, hp > 0), ordered from the head back.
 * @param {import('./Boss.js').default} boss
 * @returns {Phaser.GameObjects.Sprite[]}
 */
export function coilLiveSegments(boss) {
  return boss.segments.filter((s) => s.active && s.hp > 0);
}

/**
 * The serpent's CURRENT speed multiplier (the pure ramp the DESIGN names):
 * 1× at full length, rising as segments fall. Exposed for the e2e
 * speed-up check and the HUD-less readability ("it speeds up as it
 * shortens").
 * @param {import('./Boss.js').default} boss
 * @returns {number}
 */
export function coilSpeed(boss) {
  return coilSpeedMul(coilLiveSegments(boss).length, boss.segments.length);
}

/**
 * The coil's anchor positions: the head rides the sine coil across the
 * UPPER field; every live segment lags the link ahead of it by
 * trailGapMs worth of path phase (the body closes up over the dead —
 * the k-th survivor rides lag k+1). The bob is clamped so no part of the
 * body sinks below maxYRatio of the field — the path cannot camp the
 * ship row. Resize-safe (every term is field-relative).
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @returns {Object<string, {x: number, y: number}>}
 */
export function coilAnchors(boss, time) {
  const field = playfieldOf(boss.scene);
  const P = boss.def.path;
  const swayAmp = Math.min(field.width * P.swayRatio, P.swayMax);
  // The baseline + bob live in the upper field: the deepest the body
  // ever rides is maxYRatio of the field, ship row never.
  const baseY = field.y + field.height * P.topRatio;
  const maxY = field.y + field.height * P.maxYRatio;
  const bobAmp = Math.min(P.bobAmp, Math.max(0, maxY - baseY));
  const out = {};
  const lagStep = (Math.PI * 2 * P.trailGapMs) / P.swayPeriodMs;
  out.core = coilPathPoint(boss.coilPhase, 0, field.cx, swayAmp, baseY,
    bobAmp);
  // Survivors close up over the dead: the k-th live segment rides lag k+1.
  let k = 0;
  for (const seg of boss.segments) {
    if (!seg.active || seg.hp <= 0) continue;
    out[seg.role] = coilPathPoint(boss.coilPhase, (k + 1) * lagStep,
      field.cx, swayAmp, baseY, bobAmp);
    k += 1;
  }
  return out;
}

/**
 * The coil's per-frame logic (state 'fighting'): advance the path phase
 * by dt × the speed ramp (the serpent speeds up as it shortens — a smooth
 * phase advance, never a teleport). Held across a phase beat (the beat
 * only stops ATTACKS; the body keeps winding). No rng — deterministic.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
export function runCoil(boss, time) {
  const P = boss.def.path;
  const dt = boss.lastCoilTime === null ? 0
    : Math.min(100, time - boss.lastCoilTime);
  boss.lastCoilTime = time;
  const step = (Math.PI * 2 * dt) / P.swayPeriodMs;
  boss.coilPhase += step * coilSpeed(boss);
}

/**
 * The coil's attacks (state 'fighting', not during a phase beat):
 * - the FAN: the head's aimed pair (fair-aim cone) — phase 1 tightens
 *   the cadence, phase 2 (the head fight) tightens it further;
 * - the SPIT (phase ≥ 1): the TAIL segment spits slow bullets straight
 *   down, its maw marked by the 400 ms telegraph swell — slow, unaimed
 *   and single-file, so stepping aside is always enough.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @param {import('../entities/Player.js').default} player
 */
export function runCoilAttacks(boss, time, player) {
  const a = boss.def.attacks;
  const head = boss.core;
  if (!head.active || head.hp <= 0) return;
  // --- the head's aimed fan --------------------------------------------------
  const fanInterval = boss.phase === 0 ? a.fan.intervalMs
    : boss.phase === 1 ? Math.round(a.fan.intervalMs * 0.75)
      : Math.round(a.fan.intervalMs * 0.6);
  const telStart = boss.nextFanAt - BOSS_TELEGRAPH_MS;
  if (time >= telStart && time < boss.nextFanAt) {
    boss.setTelegraph(head, (time - telStart) / BOSS_TELEGRAPH_MS);
  }
  if (time >= boss.nextFanAt) {
    boss.clearTelegraph(head);
    boss.nextFanAt = boss.nextFanAt + fanInterval;
    const offDegs = [];
    for (let i = 0; i < a.fan.shots; i += 1) {
      offDegs.push(volleyOffsetDeg(i, a.fan.shots, a.fan.spreadDeg));
    }
    const vels = offsetAimVelocities(head.x, head.y + 26,
      player.x, player.y, offDegs, a.fan.speed);
    for (const vel of vels) {
      boss.enemyBullets.fire(head.x, head.y + 26, vel.vx, vel.vy,
        { aimed: true, sigilHue: null });
    }
    playSfxInScene(boss.scene, 'shoot');
  }
  // --- the tail's slow spit (phase ≥ 1) ---------------------------------------
  if (boss.phase >= 1) {
    const tail = coilLiveSegments(boss).slice(-1)[0] ?? null;
    if (tail) {
      const sTel = boss.nextSpitAt - BOSS_TELEGRAPH_MS;
      if (time >= sTel && time < boss.nextSpitAt) {
        boss.setTelegraph(tail, (time - sTel) / BOSS_TELEGRAPH_MS);
      }
      if (time >= boss.nextSpitAt) {
        boss.clearTelegraph(tail);
        boss.nextSpitAt = boss.nextSpitAt + a.spit.intervalMs;
        // Straight down, slow: a single readable thread from the tail —
        // the fair-fire contract (the origin obeys the fire line; the
        // coil rides high, so it always does).
        boss.enemyBullets.fire(tail.x, tail.y + 20, 0, a.spit.speed,
          { sigilHue: tail.hue });
        boss.spitIndex += 1;
        playSfxInScene(boss.scene, 'shoot');
      }
    }
  }
}

/**
 * A body segment's hp hit 0: it pops in its own hue (ring + burst). When
 * the segment DIRECTLY BEHIND THE HEAD falls, the head's lock breaks with
 * it — the head wakes hue-less white ("hit me, any hue") and the
 * 'coilOpen' snarl lands. The caller (Boss.damagePart) already ran the
 * chain kill + hit-stop.
 * @param {import('./Boss.js').default} boss
 * @param {Phaser.GameObjects.Sprite} seg
 */
export function killCoilSegment(boss, seg) {
  const en = boss.scene.enemies;
  en.fx.setParticleTint(seg.hue);
  explodeCapped(boss.scene, en.fx, 16, seg.x, seg.y);
  en.embers.setParticleTint(seg.hue);
  explodeCapped(boss.scene, en.embers, 5, seg.x, seg.y);
  en.expandRing(seg.x, seg.y, seg.hue, 2.6, 260);
  playSfxInScene(boss.scene, 'explosion', killPitchSemisOf(boss.scene));
  boss.scene.shake(90, 0.004);
  boss.scene.tweens.killTweensOf(seg);
  seg.destroy();
  const behind = boss.segments[0];
  if (seg === behind && (!behind || !behind.active || behind.hp <= 0)) {
    unlockCoilHead(boss);
  }
}

/**
 * The head's lock fell (the segment directly behind it broke): the head
 * wakes hue-less — bright white, any hue lands, and the snarl marks it.
 * @param {import('./Boss.js').default} boss
 */
export function unlockCoilHead(boss) {
  const head = boss.core;
  if (!head.active) return;
  head.baseTint = 0xffffff;
  head.setTint(0xffffff);
  const en = boss.scene.enemies;
  en.expandRing(head.x, head.y, 0xffffff, 3.0, 320);
  playSfxInScene(boss.scene, 'coilOpen');
}

/**
 * The coil's death flourish (beginDeath): the head is down — the body
 * COLLAPSES, every remaining segment popping in its hue down the coil
 * (one link per short beat) with the deep 'bossCoil' swell.
 * @param {import('./Boss.js').default} boss
 */
export function coilDeathFlourish(boss) {
  playSfxInScene(boss.scene, 'bossCoil');
  const en = boss.scene.enemies;
  en.expandRing(boss.core.x, boss.core.y, 0xffffff, 4.6, 420);
  const live = coilLiveSegments(boss);
  live.forEach((seg, i) => {
    boss.later(110 * (i + 1), () => {
      if (!boss.scene.sys.isActive() || !seg.active) return;
      en.fx.setParticleTint(seg.hue);
      explodeCapped(boss.scene, en.fx, 10, seg.x, seg.y);
      en.expandRing(seg.x, seg.y, seg.hue, 1.8, 200);
      playSfxInScene(boss.scene, 'explosion');
      boss.scene.tweens.killTweensOf(seg);
      seg.destroy();
    });
  });
}