// v5-M8 Task 2: THE LOOM (DESIGN "v5-M8" boss 2). It stretches THREADS of
// slow bullets across the field in both hues (a thread = a line of bullets
// slowly drifting down, swaying on a shared sine); a MATCHING shot cuts a
// thread and opens a gap in it; the CORE is exposed while ≥ 3 threads are
// cut (the pure predicate loomCoreExposed) and cut threads re-grow 6 s
// after their cut. The FRAME (10 hp) is only ever hurt by cuts (1 hp
// each — direct shots spark off the weave); when the frame falls the loom
// enrages (phase 1: the slow radial joins) and at half the core (phase 2)
// the pulses speed up. Every attack telegraphs ≥ 400 ms; the aimed shots
// ride the fair-aim chokepoint and the radials run slow, so a safe spot
// is reachable at 390×844. Pure math in src/logic/v5bosses.js.
import { playfieldOf } from '../ui/viewport.js';
import { clamp } from '../logic/layout.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { killPitchSemisOf } from '../scenes/game/chain.js';
import { explodeCapped } from '../logic/particleCap.js';
import {
  radialAngles, radialOffsetDeg, volleyOffsetDeg, offsetAimVelocities,
  alternateHue, BOSS_TELEGRAPH_MS, partHpFor,
} from '../logic/bosses.js';
import {
  loomThreadHues, loomCoreExposed, loomCutCount, loomNextRegrowAt,
  LOOM_FRAME_DAMAGE_PER_CUT,
} from '../logic/v5bosses.js';

// The gold the loom's frame and shuttle-knot telegraphs are drawn in
// (the same warm metal as the WARNING card, never a strobe).
const LOOM_GOLD = 0xd9b45c;
// The cut-detection window (px): a player bullet within this of a thread
// bullet's centre and of the matching hue cuts the thread.
const CUT_WINDOW_PX = 12;

/**
 * Build the loom textures (white bases, tinted at runtime):
 * - bossLoomFrame: the loom's frame — a wide rectangular weaver's beam
 *   with two shoulder knots and hanging warp ticks (clearly a structure,
 *   not a body).
 * - bossLoomCore: a spool core — a vertical shuttle shape (pointed top
 *   and bottom, a dark thread groove down the middle).
 * @param {Phaser.Scene} scene
 */
export function buildLoomTextures(scene) {
  if (scene.textures.exists('bossLoomFrame')
      && scene.textures.exists('bossLoomCore')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Frame: 200x64 — a weaver's beam with shoulder knots.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.fillRect(6, 24, 188, 16); // the beam
  g.fillCircle(14, 32, 13); // left shoulder knot
  g.fillCircle(186, 32, 13); // right shoulder knot
  g.fillStyle(0x000000, 0.35);
  g.fillRect(6, 29, 188, 5); // the groove the threads wind on
  g.fillStyle(0xffffff, 1);
  for (let i = 0; i < 7; i += 1) {
    g.fillRect(38 + i * 20, 40, 3, 12); // hanging warp ticks
  }
  g.generateTexture('bossLoomFrame', 200, 64);
  // Core: 72x104 — a vertical weaving shuttle.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(36, 0);
  g.lineTo(58, 30);
  g.lineTo(58, 74);
  g.lineTo(36, 104);
  g.lineTo(14, 74);
  g.lineTo(14, 30);
  g.closePath();
  g.fillPath();
  g.fillStyle(0x000000, 0.4);
  g.fillRect(31, 18, 10, 68); // the thread groove
  g.fillStyle(0xffffff, 1);
  g.fillCircle(36, 52, 9); // the bobbin hub
  g.generateTexture('bossLoomCore', 72, 104);
  g.destroy();
}

/**
 * Build the loom's parts: the frame (hue-less gold, ONLY hurt by cuts —
 * scenes/game/boss.js sparks direct shots off it) + the spool core (locked
 * gray until ≥ 3 threads are cut, then hue-less and open to any hue).
 * @param {import('./Boss.js').default} boss
 * @param {(role: string, texture: string, type: string) => Phaser.GameObjects.Sprite} makePart
 * @param {number} loopScale the full hp multiplier
 */
export function buildLoom(boss, makePart, loopScale) {
  const def = boss.def;
  boss.frame = makePart('frame', 'bossLoomFrame', 'bossLoomFrame');
  boss.frame.hue = null;
  boss.frame.baseTint = LOOM_GOLD;
  boss.frame.setTint(LOOM_GOLD);
  boss.frame.maxHp = boss.frame.hp = partHpFor(def.frame.hp, loopScale);
  boss.core = makePart('core', 'bossLoomCore', 'bossCore');
  boss.core.hue = null;
  boss.core.baseTint = 0x9aa0b4;
  boss.core.setTint(0x9aa0b4);
  boss.core.maxHp = boss.core.hp = partHpFor(def.core.hp, loopScale);
  // The woven threads: one record per curtain (pure state; the bullets
  // themselves ride the enemy-bullet pool, tagged with threadId).
  const hues = loomThreadHues(def.threads.count);
  boss.threads = hues.map((hue, i) => ({
    id: i,
    hue,
    cut: false,
    regrowAt: null, // loop-clock deadline (pause-shifted)
    reweaveAt: null, // a drained row re-weaves this long later
    rowY: null, // the row's current y (drifts down)
    slots: [], // the slot x ratios across the field (resize-safe)
  }));
  boss.shuttleGfx = boss.scene.add.graphics().setDepth(1);
  boss.shuttleEvent = null; // { at, xs } during the 400 ms telegraph
  boss.pulseIndex = 0;
  boss.radialIndex = 0;
  boss.exposed = false;
}

/**
 * The loom anchor positions: the core sways high in the field; the frame
 * rides just above it (the shuttles fire from its shoulders). Resize-safe.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @returns {Object<string, {x: number, y: number}>}
 */
export function loomAnchors(boss, time) {
  const field = playfieldOf(boss.scene);
  const L = boss.def.layout;
  const swayAmp = Math.min(field.width * L.swayRatio, L.swayMax);
  const coreY = field.y + field.height * L.topRatio
    + Math.sin((time / L.bobPeriodMs) * Math.PI * 2) * L.bobAmp;
  const margin = L.swayMax * 0.4 + 40;
  const cx = clamp(
    field.cx + Math.sin((time / L.swayPeriodMs) * Math.PI * 2) * swayAmp,
    field.x + margin, field.right - margin);
  return {
    core: { x: cx, y: coreY + 34 },
    frame: { x: cx, y: coreY - 26 },
  };
}

/**
 * The loom's per-frame logic (state 'fighting'): weave/maintain the
 * threads (fill missing bullet slots, recycle rows that reach the bottom,
 * re-grow cut threads on their 6 s clocks), run the exposure predicate
 * and its two edges, and check player shots against the weave. Held
 * across a phase beat (no bullets spawn while the beat is up).
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
export function runLoom(boss, time) {
  const T = boss.def.threads;
  const field = playfieldOf(boss.scene);
  const dt = boss.lastLoomTime === null ? 0
    : Math.min(100, time - boss.lastLoomTime);
  boss.lastLoomTime = time;
  const beat = boss.phaseBeatActive(time);
  for (const th of boss.threads) {
    // Anchor the row's geometry once per fight (resize re-projects the
    // bullets themselves; the slot ratios are field-relative).
    if (th.rowY === null) {
      th.rowY = field.y + field.height * T.rowFracs[th.id % T.rowFracs.length];
      th.slots = threadSlotFractions(field, threadSlotCount(field));
    }
    const members = threadMembers(boss, th.id);
    // A drained UNCUT row (flew off the bottom, or the phase beat cleared
    // it): re-weave a fresh row at the anchor after a short beat — but
    // NEVER during a phase beat (no bullets spawn while it is up), and a
    // CUT row stays empty until its re-grow clock runs.
    if (members.length === 0 && !th.cut && !beat) {
      if (th.reweaveAt === null) th.reweaveAt = time + T.reweaveMs;
      if (time >= th.reweaveAt) {
        th.reweaveAt = null;
        th.rowY = field.y
          + field.height * T.rowFracs[th.id % T.rowFracs.length];
        weaveThread(boss, th);
        boss.scene.enemies.expandRing(field.cx, th.rowY, th.hue, 1.4, 200);
      }
    } else if (!th.cut && members.length < th.slots.length && !beat) {
      // Partially drained (an edge despawn or the beat's doing): top the
      // row back up in place.
      weaveMissingSlots(boss, th, members);
    }
    if (!th.cut && members.length > 0) {
      // The slow drift: the row sinks; each bullet rides it (plus the
      // shared sine sway) — set every frame so the row moves as one.
      th.rowY += (T.descendPxPerSec * dt) / 1000;
      const t0 = time;
      for (const b of members) {
        b.y = th.rowY;
        b.sine = b.sine ?? {
          t0, periodMs: T.driftPeriodMs, amp: T.driftAmpPx,
          baseX: b.x,
        };
      }
      if (th.rowY > field.bottom - 30) {
        // The curtain reached the deck: drain it, re-weave at the anchor.
        for (const b of members) b.destroy();
        th.reweaveAt = time + T.reweaveMs;
      }
    }
    // The re-grow clock (DESIGN: cut threads re-grow every 6 s).
    if (th.cut && th.regrowAt !== null && time >= th.regrowAt) {
      th.cut = false;
      th.regrowAt = null;
      th.reweaveAt = null;
      th.rowY = field.y
        + field.height * T.rowFracs[th.id % T.rowFracs.length];
      weaveThread(boss, th);
      playSfxInScene(boss.scene, 'loomRegrow');
      const f = playfieldOf(boss.scene);
      boss.scene.enemies.expandRing(f.cx, th.rowY, th.hue, 1.6, 220);
    }
  }
  // The exposure predicate (pure): ≥ 3 cut threads open the core.
  const exposed = loomCoreExposed(loomCutCount(boss.threads),
    boss.def.cut.exposeAt);
  if (exposed !== boss.exposed) setLoomExposure(boss, exposed);
  // Player shots vs the weave (the cutting rule lives here, pure-ish).
  if (!beat) checkThreadCuts(boss, time);
  drawShuttleTelegraph(boss, time);
}

/**
 * How many bullet slots a thread gets at this field width: ~one every
 * 30 px, clamped — a phone gets the def's ~13-slot curtain, a desktop a
 * denser one that still reads as a woven line.
 * @param {{width: number}} field
 * @returns {number}
 */
export function threadSlotCount(field) {
  return Math.max(8, Math.min(40, Math.round(field.width / 30)));
}

/**
 * The even slot x ratios a thread's bullets sit at across the field
 * (margin to margin). Pure geometry — a 390-wide phone gets the same
 * full-width curtain as a desktop.
 * @param {{x: number, width: number}} field
 * @param {number} count bullet slots
 * @returns {number[]} fractions 0..1 of the field width
 */
export function threadSlotFractions(field, count) {
  const margin = Math.min(24, field.width * 0.07);
  const usable = field.width - 2 * margin;
  const out = [];
  for (let i = 0; i < count; i += 1) {
    out.push((margin
      + (count === 1 ? usable / 2 : (i * usable) / (count - 1)))
      / field.width);
  }
  return out;
}

/** The active bullets belonging to thread `id` (pool-scanned). */
function threadMembers(boss, id) {
  return boss.scene.enemyBullets.group.getChildren()
    .filter((b) => b.active && b.threadId === id);
}

/** Weave a fresh full row of bullets for `th` at its current rowY. */
function weaveThread(boss, th) {
  const field = playfieldOf(boss.scene);
  th.slots.forEach((frac, i) => {
    fireThreadBullet(boss, th, field.x + frac * field.width, th.rowY, i);
  });
}

/** Top a partially drained row back up (only the missing slots). */
function weaveMissingSlots(boss, th, members) {
  const field = playfieldOf(boss.scene);
  const have = new Set(members.map((b) => b.threadSlot));
  th.slots.forEach((frac, i) => {
    if (have.has(i)) return;
    fireThreadBullet(boss, th, field.x + frac * field.width, th.rowY, i);
  });
}

/** Fire one bullet into thread `th`'s curtain (tagged, hue-tinted, sway-clocked). */
function fireThreadBullet(boss, th, x, y, slot) {
  const T = boss.def.threads;
  // The thread's hue tints its bullets (the curtain reads as MAGENTA or
  // CYAN — the match is the mechanic, the colour is the read).
  const bullet = boss.enemyBullets.fire(x, y, 0, 0,
    { sigilHue: th.hue, tint: th.hue });
  if (!bullet) return;
  bullet.threadId = th.id;
  bullet.threadSlot = slot;
  bullet.sine = {
    t0: boss.scene.time.now,
    periodMs: T.driftPeriodMs,
    amp: T.driftAmpPx,
    baseX: x,
  };
}

/**
 * The cutting rule: a player bullet within CUT_WINDOW_PX of a thread
 * bullet AND of the thread's hue cuts the whole thread (the curtain
 * snaps: every bullet in it pops, opening the gap), spends 1 frame hp
 * and starts the thread's 6 s re-grow clock. A WRONG-hue bullet passes
 * through untouched (the match is the mechanic). Pure-ish: the state
 * changes are the tested predicates in src/logic/v5bosses.js.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
export function checkThreadCuts(boss, time) {
  const bullets = boss.scene.bullets.group.getChildren()
    .filter((b) => b.active);
  if (bullets.length === 0) return;
  for (const tb of boss.scene.enemyBullets.group.getChildren()) {
    if (!tb.active || tb.threadId === null || tb.threadId === undefined) {
      continue;
    }
    const th = boss.threads[tb.threadId];
    if (!th || th.cut) continue;
    for (const pb of bullets) {
      if (!pb.active) continue;
      if (Math.abs(pb.x - tb.x) > CUT_WINDOW_PX
          || Math.abs(pb.y - tb.y) > CUT_WINDOW_PX) continue;
      if (pb.hue !== th.hue) continue; // wrong hue: it passes through
      cutThread(boss, th, pb.x, pb.y, time);
      pb.destroy();
      break;
    }
  }
}

/**
 * Cut thread `th` at (x, y): the whole curtain snaps (every bullet pops
 * — the gap), the frame spends 1 hp per cut (the ONLY way the frame is
 * hurt), and the re-grow clock starts (loomNextRegrowAt — 6 s).
 * @param {import('./Boss.js').default} boss
 * @param {object} th the thread record
 * @param {number} x cut x (the bullet's)
 * @param {number} y cut y
 * @param {number} time scene time in ms
 */
export function cutThread(boss, th, x, y, time) {
  th.cut = true;
  th.regrowAt = loomNextRegrowAt(time, boss.def.cut.regrowMs);
  th.reweaveAt = null;
  for (const b of threadMembers(boss, th.id)) b.destroy();
  const en = boss.scene.enemies;
  en.expandRing(x, y, th.hue, 2.2, 240);
  en.fx.setParticleTint(th.hue);
  explodeCapped(boss.scene, en.fx, 10, x, y);
  playSfxInScene(boss.scene, 'loomThread');
  // The cut spends the frame: 1 hp per cut (the frame is the weave's
  // tension — direct shots spark off it, scenes/game/boss.js).
  if (boss.frame.active && boss.frame.hp > 0) {
    boss.damagePart(boss.frame, LOOM_FRAME_DAMAGE_PER_CUT);
  }
}

/**
 * The exposure EDGES: opening wakes the core (bright white — any hue
 * lands, the same read as the Warden's window); closing re-locks it
 * gray. The predicate itself is pure (loomCoreExposed).
 * @param {import('./Boss.js').default} boss
 * @param {boolean} exposed
 * @param {number} time scene time in ms
 */
export function setLoomExposure(boss, exposed) {
  boss.exposed = exposed;
  const core = boss.core;
  if (!core.active) return;
  const en = boss.scene.enemies;
  if (exposed) {
    core.baseTint = 0xffffff;
    core.setTint(0xffffff);
    en.expandRing(core.x, core.y, 0xffffff, 2.6, 300);
    playSfxInScene(boss.scene, 'hueFlip');
  } else {
    core.baseTint = 0x9aa0b4;
    core.setTint(0x9aa0b4);
    en.expandRing(core.x, core.y, 0x9aa0b4, 1.8, 220);
  }
}

/**
 * The loom's attacks (state 'fighting', not during a phase beat):
 * - the PULSE: the core's aimed 3-fan (fair-aim cone keeps it dodgeable);
 * - the SHUTTLE RUN: paired aimed shots from the frame's shoulders, each
 *   origin marked by a pulsing gold knot for the full 400 ms;
 * - the RADIAL (phase ≥ 1, the frame is down): a slow 8-way ring off the
 *   core with a rotating offset — wide gaps, half the Twin Gate's speed.
 * Phase 2 (half the core) tightens the pulse cadence.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @param {import('../entities/Player.js').default} player
 */
export function runLoomAttacks(boss, time, player) {
  const a = boss.def.attacks;
  // --- the aimed pulse off the core ----------------------------------------
  const pulseInterval = boss.phase >= 2
    ? Math.round(a.pulse.intervalMs * 0.72) : a.pulse.intervalMs;
  const telStart = boss.nextPulseAt - BOSS_TELEGRAPH_MS;
  if (time >= telStart && time < boss.nextPulseAt) {
    boss.setTelegraph(boss.core, (time - telStart) / BOSS_TELEGRAPH_MS);
  }
  if (time >= boss.nextPulseAt) {
    boss.clearTelegraph(boss.core);
    boss.nextPulseAt = boss.nextPulseAt + pulseInterval;
    const hue = alternateHue(boss.pulseIndex);
    boss.pulseIndex += 1;
    const offDegs = [];
    for (let i = 0; i < a.pulse.shots; i += 1) {
      offDegs.push(volleyOffsetDeg(i, a.pulse.shots, a.pulse.spreadDeg));
    }
    const vels = offsetAimVelocities(boss.core.x, boss.core.y + 24,
      player.x, player.y, offDegs, a.pulse.speed);
    for (const vel of vels) {
      boss.enemyBullets.fire(boss.core.x, boss.core.y + 24, vel.vx, vel.vy,
        { aimed: true, sigilHue: hue });
    }
    playSfxInScene(boss.scene, 'shoot');
  }
  // --- the shuttle run: telegraphed shoulder knots, then aimed pairs -------
  if (!boss.shuttleEvent
      && time >= boss.nextShuttleAt - BOSS_TELEGRAPH_MS) {
    const off = a.shuttles.offsetPx;
    boss.shuttleEvent = {
      at: boss.nextShuttleAt,
      xs: [boss.frame.x - off, boss.frame.x + off],
      y: boss.frame.y,
    };
  }
  if (boss.shuttleEvent && time >= boss.shuttleEvent.at) {
    const y = boss.shuttleEvent.y;
    for (const x of boss.shuttleEvent.xs) {
      const vels = offsetAimVelocities(x, y + 10, player.x, player.y, [0],
        a.shuttles.speed);
      const [vel] = vels;
      boss.enemyBullets.fire(x, y + 10, vel.vx, vel.vy,
        { aimed: true, sigilHue: null });
    }
    boss.shuttleEvent = null;
    boss.nextShuttleAt = boss.nextShuttleAt + a.shuttles.intervalMs;
    playSfxInScene(boss.scene, 'shoot');
  }
  // --- the radial (phase ≥ 1): the enraged slow ring ------------------------
  if (boss.phase >= 1) {
    const rTel = boss.nextRadialAt - BOSS_TELEGRAPH_MS;
    if (time >= rTel && time < boss.nextRadialAt) {
      boss.setTelegraph(boss.frame,
        (time - rTel) / BOSS_TELEGRAPH_MS);
    }
    if (time >= boss.nextRadialAt) {
      boss.clearTelegraph(boss.frame);
      boss.nextRadialAt = boss.nextRadialAt + a.radial.intervalMs;
      const angles = radialAngles(a.radial.count,
        radialOffsetDeg(boss.radialIndex, a.radial.count));
      boss.radialIndex += 1;
      for (const deg of angles) {
        const rad = (deg * Math.PI) / 180;
        boss.enemyBullets.fire(boss.core.x, boss.core.y,
          Math.sin(rad) * a.radial.speed, Math.cos(rad) * a.radial.speed,
          { sigilHue: null });
      }
      playSfxInScene(boss.scene, 'explosion');
    }
  }
}

/**
 * The shuttle telegraph: two pulsing gold knots at the pending origins —
 * a steady pulse (one slow sine, Reduced-Flashing safe), on for the full
 * 400 ms before the run.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
function drawShuttleTelegraph(boss, time) {
  const g = boss.shuttleGfx;
  if (!g || !g.active) return;
  g.clear();
  if (!boss.shuttleEvent) return;
  const alpha = 0.35 + 0.25 * (0.5 + 0.5 * Math.sin(time / 90));
  for (const x of boss.shuttleEvent.xs) {
    g.lineStyle(3, LOOM_GOLD, 0.9);
    g.strokeCircle(x, boss.shuttleEvent.y + 10, 14);
    g.fillStyle(LOOM_GOLD, alpha);
    g.fillCircle(x, boss.shuttleEvent.y + 10, 9);
  }
}

/**
 * The loom's frame fell: it SHATTERS (gold burst + knots spin off) with
 * the deep 'bossLoom' swell — the enrage (phase 1) lands with it.
 * @param {import('./Boss.js').default} boss
 * @param {Phaser.GameObjects.Sprite} frame
 */
export function shatterLoomFrame(boss, frame) {
  const en = boss.scene.enemies;
  en.fx.setParticleTint(LOOM_GOLD);
  explodeCapped(boss.scene, en.fx, 30, frame.x, frame.y);
  en.embers.setParticleTint(LOOM_GOLD);
  explodeCapped(boss.scene, en.embers, 10, frame.x, frame.y);
  en.expandRing(frame.x, frame.y, LOOM_GOLD, 4.4, 380);
  playSfxInScene(boss.scene, 'bossLoom', killPitchSemisOf(boss.scene));
  boss.scene.shake(180, 0.007);
  boss.scene.tweens.killTweensOf(frame);
  frame.destroy();
}

/**
 * The loom's death flourish (beginDeath): the whole weave snaps at once —
 * every remaining thread pops in its hue and the 'bossLoom' swell lands.
 * @param {import('./Boss.js').default} boss
 */
export function loomDeathFlourish(boss) {
  for (const th of boss.threads) {
    for (const b of threadMembers(boss, th.id)) b.destroy();
  }
  playSfxInScene(boss.scene, 'bossLoom');
  const en = boss.scene.enemies;
  en.expandRing(boss.core.x, boss.core.y, LOOM_GOLD, 5, 440);
}