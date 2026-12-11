// v5-M8 Task 2: ECLIPSE (DESIGN "v5-M8" boss 1). Two orbs — MAGENTA and
// CYAN — orbit a shared center; ONLY the orb in FRONT takes damage (any-
// hue shots pass through the dimmed back orb — scenes/game/boss.js owns
// that pass-through rule) and they swap front/back on a telegraphed
// clock (ECLIPSE_SWAP_TELEGRAPH_MS of wind-up shimmer + the incoming
// orb's brightening, ≥ 400 ms). Phases (pure rules in
// src/logic/v5bosses.js): 1 a slow single-orb duel, 2 faster swaps +
// radial bursts, 3 the orbs MERGE into one flickering core (hp = the sum
// of the remaining part hp) firing alternating-hue pulses. Every attack
// telegraphs ≥ 400 ms and its geometry leaves a reachable safe spot at
// 390×844 (the duel/pulse shots ride the fair-aim chokepoint; the 8-way
// bursts run at half the Twin Gate ring's speed). The pure math lives in
// src/logic/v5bosses.js; this file is the Phaser side.
import { HUE_MAGENTA, HUE_CYAN } from '../logic/hues.js';
import { clamp } from '../logic/layout.js';
import { playfieldOf } from '../ui/viewport.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { killPitchSemisOf } from '../scenes/game/chain.js';
import { explodeCapped } from '../logic/particleCap.js';
import {
  radialAngles, radialOffsetDeg, volleyOffsetDeg, offsetAimVelocities,
  alternateHue, BOSS_TELEGRAPH_MS, partHpFor,
} from '../logic/bosses.js';
import {
  ECLIPSE_SWAP_TELEGRAPH_MS, ECLIPSE_SWAP_INTERVAL_MS, ECLIPSE_SWAP_CROSS_MS,
  eclipseSwapTelegraph, eclipseMergeHp, eclipsePhaseThresholds,
} from '../logic/v5bosses.js';

// Front/back depth cue: the front orb leans this far toward the player...
const FRONT_Y_BOOST = 16;
// ...the back orb lifts this far away (the occluder reads as BEHIND).
const BACK_Y_LIFT = 12;
// The front orb's scale/alpha vs the back orb's dimmed look.
const FRONT_SCALE = 1.08;
const FRONT_ALPHA = 1;
const BACK_SCALE = 0.8;
const BACK_ALPHA = 0.5;
// The merged core's flicker: one slow alpha wave (never a strobe —
// Reduced Flashing keeps it) between these bounds.
const MERGE_FLICKER_MIN = 0.72;
const MERGE_FLICKER_MAX = 1;

/**
 * Build the eclipse textures (white bases, tinted at runtime):
 * - bossEclipseOrb: a layered orb — solid disc, dark inner ring, bright
 *   core dot and four rim notches (an eclipse corona read, clearly not
 *   the Warden's ringed core or the Queen's hex).
 * - bossEclipseCore: the merged core — a crescent-bitten disc: a solid
 *   circle with a dark offset bite and a thin bright rim.
 * @param {Phaser.Scene} scene
 */
export function buildEclipseTextures(scene) {
  if (scene.textures.exists('bossEclipseOrb')
      && scene.textures.exists('bossEclipseCore')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Orb: 76x76.
  g.clear();
  const o = 38;
  g.fillStyle(0xffffff, 1);
  g.fillCircle(o, o, 30);
  g.lineStyle(5, 0x000000, 0.4);
  g.strokeCircle(o, o, 21);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(o, o, 10);
  g.lineStyle(4, 0xffffff, 1);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.beginPath();
    g.moveTo(o + Math.cos(a) * 28, o + Math.sin(a) * 28);
    g.lineTo(o + Math.cos(a) * 36, o + Math.sin(a) * 36);
    g.strokePath();
  }
  g.generateTexture('bossEclipseOrb', 76, 76);
  // Merged core: 104x104 — disc with a dark crescent bite + bright rim.
  g.clear();
  const c = 52;
  g.fillStyle(0xffffff, 1);
  g.fillCircle(c, c, 42);
  g.fillStyle(0x000000, 0.45);
  g.fillCircle(c + 14, c - 8, 34);
  g.lineStyle(5, 0xffffff, 1);
  g.strokeCircle(c, c, 42);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(c - 12, c + 10, 8);
  g.generateTexture('bossEclipseCore', 104, 104);
  g.destroy();
}

/**
 * Build the eclipse's parts: orbM (magenta) and orbC (cyan) + the shared
 * core (hue-less, locked while either orb lives). Orbs run 14 hp, the
 * core 22 (DESIGN, pre-M3 base — partHpFor scales them).
 * @param {import('./Boss.js').default} boss
 * @param {(role: string, texture: string, type: string) => Phaser.GameObjects.Sprite} makePart
 * @param {number} loopScale the full hp multiplier
 */
export function buildEclipse(boss, makePart, loopScale) {
  const def = boss.def;
  boss.orbs = [
    makePart('orbA', 'bossEclipseOrb', 'bossOrb'),
    makePart('orbB', 'bossEclipseOrb', 'bossOrb'),
  ];
  const hues = [HUE_MAGENTA, HUE_CYAN];
  boss.orbs.forEach((orb, i) => {
    orb.hue = hues[i];
    orb.baseTint = hues[i];
    orb.setTint(hues[i]);
    orb.maxHp = orb.hp = partHpFor(def.orbs.hp, loopScale);
  });
  boss.core = makePart('core', 'bossEclipseCore', 'bossCore');
  boss.core.hue = null;
  boss.core.baseTint = 0x9aa0b4;
  boss.core.setTint(0x9aa0b4);
  boss.core.maxHp = boss.core.hp = partHpFor(def.core.hp, loopScale);
  // Swap state: orbA leads (is the FRONT orb) at the fight's start; the
  // pure clock in runEclipse flips it on the telegraphed cadence. The
  // orbit's phase offset ramps π across each swap so the two orbs slide
  // THROUGH each other (each lands on the other's old point).
  boss.orbALead = true;
  boss.swapCount = 0;
  boss.orbitFrom = 0; // the smoothed phase-offset ramp state
  boss.orbitTo = 0;
  boss.flipAt = -Infinity;
  boss.eclipseMerged = false;
  boss.eclipseSwapTelegraphActive = false;
  boss.eclipseSwapProgress = 0;
  boss.pulseIndex = 0;
  boss.burstIndex = 0;
}

/**
 * The eclipse anchor positions: the core sways high in the field; the two
 * orbs ride antipodal points of an ellipse around it, the phase offset
 * ramping π across each swap (the orbs slide THROUGH each other — the
 * eclipse crossing). Front/back is the LEAD flag (the damage rule), the
 * ellipse + the depth cues sell it visually. Pure geometry, resize-safe.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @returns {Object<string, {x: number, y: number}>}
 */
export function eclipseAnchors(boss, time) {
  const field = playfieldOf(boss.scene);
  const L = boss.def.layout;
  const swayAmp = Math.min(field.width * L.swayRatio, L.swayMax);
  const coreY = field.y + field.height * L.topRatio
    + Math.sin((time / L.bobPeriodMs) * Math.PI * 2) * L.bobAmp;
  const margin = boss.def.orbs.radiusX + 34;
  const cx = clamp(
    field.cx + Math.sin((time / L.swayPeriodMs) * Math.PI * 2) * swayAmp,
    field.x + margin, field.right - margin);
  const out = { core: { x: cx, y: coreY } };
  // The swap ramp: the phase offset eases from orbitFrom to orbitTo over
  // ECLIPSE_SWAP_CROSS_MS after each swap (an ease-in-out slide through
  // each other). The SLOT offsets (which orb rides +0 vs +π) are fixed —
  // the ramp moves both orbs π along the ellipse, landing each on the
  // other's old point while the lead flag (the damage rule) has flipped.
  const p = clamp((time - boss.flipAt) / ECLIPSE_SWAP_CROSS_MS, 0, 1);
  const eased = p * p * (3 - 2 * p);
  const base = (time / boss.def.orbs.orbitPeriodMs) * Math.PI * 2
    + boss.orbitFrom + (boss.orbitTo - boss.orbitFrom) * eased;
  const R = boss.def.orbs.radiusX;
  boss.orbs.forEach((orb, i) => {
    const lead = i === 0 ? boss.orbALead : !boss.orbALead;
    const ang = base + (i === 0 ? 0 : Math.PI);
    const x = cx + Math.cos(ang) * R;
    const y = coreY + Math.sin(ang) * R * boss.def.orbs.squash
      + (lead ? FRONT_Y_BOOST : -BACK_Y_LIFT);
    out[orb.role] = { x, y };
  });
  return out;
}

/**
 * The front orb (the ONLY one that takes damage) or null when both orbs
 * are gone (the merged phase). Front = the lead flag; deterministic.
 * @param {import('./Boss.js').default} boss
 * @returns {?Phaser.GameObjects.Sprite}
 */
export function eclipseFrontOrb(boss) {
  if (boss.eclipseMerged) return null;
  const lead = boss.orbALead ? boss.orbs[0] : boss.orbs[1];
  const back = boss.orbALead ? boss.orbs[1] : boss.orbs[0];
  if (lead.active && lead.hp > 0) return lead;
  if (back.active && back.hp > 0) return back; // the lead fell this frame
  return null;
}

/**
 * The eclipse's per-frame logic (state 'fighting' only): the swap clock
 * (telegraph → swap → cross ramp), the front/back depth rendering, the
 * telegraph shimmer, and the phase-3 merge. No rng anywhere — the whole
 * fight is rhythmic and ?seed=-deterministic by construction.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
export function runEclipse(boss, time) {
  if (boss.eclipseMerged) {
    runMergedCore(boss, time);
    return;
  }
  // --- the swap clock -----------------------------------------------------
  const interval = ECLIPSE_SWAP_INTERVAL_MS[
    Math.min(boss.phase, ECLIPSE_SWAP_INTERVAL_MS.length - 1)];
  if (time >= boss.nextSwapAt) {
    // The swap lands: the lead flips AND the orbit's phase offset ramps
    // π across ECLIPSE_SWAP_CROSS_MS — the orbs slide through each other
    // and each lands on the other's old point.
    boss.orbALead = !boss.orbALead;
    boss.swapCount += 1;
    boss.orbitFrom = boss.orbitTo;
    boss.orbitTo = boss.orbitFrom + Math.PI;
    boss.flipAt = time;
    boss.nextSwapAt = time + interval;
    playSfxInScene(boss.scene, 'eclipseSwap');
  }
  const tel = eclipseSwapTelegraph(time, boss.nextSwapAt,
    ECLIPSE_SWAP_TELEGRAPH_MS);
  boss.eclipseSwapTelegraphActive = tel.active;
  boss.eclipseSwapProgress = tel.progress;
  // --- front/back rendering + the wind-up shimmer --------------------------
  const incoming = boss.orbALead ? boss.orbs[1] : boss.orbs[0];
  boss.orbs.forEach((orb) => {
    if (!orb.active || orb.hp <= 0) return;
    const isFront = orb === eclipseFrontOrb(boss);
    let alpha = isFront ? FRONT_ALPHA : BACK_ALPHA;
    let scale = isFront ? FRONT_SCALE : BACK_SCALE;
    if (tel.active) {
      // The wind-up: a gentle shimmer on both orbs (one slow sine — never
      // a strobe) and the INCOMING orb brightening toward the front look.
      const shimmer = 0.06 * Math.sin(time / 55);
      alpha += shimmer;
      if (orb === incoming) {
        alpha = alpha + (FRONT_ALPHA - alpha) * tel.progress;
        scale = scale + (FRONT_SCALE - scale) * tel.progress;
      }
    }
    orb.setAlpha(alpha);
    orb.setScale(scale);
    orb.setDepth(isFront ? 6 : 3);
  });
  // The core rests dim while an orb lives (the lock reads as inert).
  boss.core.setAlpha(0.85);
}

/**
 * The phase-3 MERGE: the standing orb's remaining hp joins the core
 * (eclipseMergeHp — the sum of the remaining part hp), both orb sprites
 * fly into the core and go dark, and the core wakes as the flickering
 * dual-hue threat (runMergedCore renders + fires it). Called the frame
 * after phase 2 opens (the beat has the floor before it).
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
export function mergeEclipse(boss, time) {
  if (boss.eclipseMerged || boss.phase < 2) return;
  boss.eclipseMerged = true;
  const standing = boss.orbs.find((o) => o.active && o.hp > 0) ?? null;
  const fallen = boss.orbs.find((o) => o !== standing) ?? null;
  const merged = eclipseMergeHp(
    standing ? standing.hp : 0,
    fallen ? fallen.hp : 0,
    boss.core.hp);
  // The merged core carries the sum: its max grows by the absorbed orb's
  // max so the fill never overflows its bar segment; the absorbed orb
  // part stays an empty socket (hp 0) so the bar's width never jumps.
  if (standing) {
    boss.core.hp = merged;
    boss.core.maxHp += standing.maxHp;
    standing.hp = 0;
  }
  for (const orb of boss.orbs) {
    if (!orb.active) continue;
    orb.hp = 0;
    orb.setVisible(false);
    boss.scene.tweens.add({
      targets: orb, x: boss.core.x, y: boss.core.y, alpha: 0,
      scale: 0.3, duration: ECLIPSE_SWAP_CROSS_MS,
      onComplete: () => { if (orb.active) orb.setVisible(false); },
    });
  }
  // The core wakes: hue-less (any hue lands), bright white, bigger glow.
  boss.core.hue = null;
  boss.core.baseTint = 0xffffff;
  boss.core.setTint(0xffffff);
  boss.core.setAlpha(1);
  const en = boss.scene.enemies;
  en.expandRing(boss.core.x, boss.core.y, HUE_MAGENTA, 4.5, 420);
  boss.later(140, () => {
    if (boss.scene.sys.isActive()) {
      en.expandRing(boss.core.x, boss.core.y, HUE_CYAN, 3.6, 380);
    }
  });
  playSfxInScene(boss.scene, 'bossEclipse');
  boss.scene.shake(200, 0.008);
}

/**
 * The merged core's rendering + the alternating-hue pulse clock: a slow
 * alpha flicker between magenta and cyan tints (one sine wave, never a
 * strobe — Reduced Flashing safe) and the phase-3 pulse schedule.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
function runMergedCore(boss, time) {
  // The flicker: ONE slow wave blending the two hues' brightness — the
  // tint stays white; the alpha + glow carry the flicker (safe by design).
  const w = 0.5 + 0.5 * Math.sin((time / 900) * Math.PI * 2);
  boss.core.setAlpha(MERGE_FLICKER_MIN
    + (MERGE_FLICKER_MAX - MERGE_FLICKER_MIN) * w);
  boss.core.setScale(1 + 0.05 * w);
}

/**
 * The alternating pulse hue for pulse `index` (M, C, M, C ...). Pure
 * re-export shim so the attacks and the tests read one rule.
 * @param {number} index
 * @returns {number} hue
 */
export function eclipsePulseHue(index) {
  return alternateHue(index);
}

/**
 * The eclipse's attacks (state 'fighting', not during a phase beat — the
 * shared runAttacks gate holds them). Every shot telegraphs ≥ 400 ms:
 * - the DUEL: the front orb's aimed pair (the fair-aim chokepoint keeps
 *   it dodgeable at 390 wide);
 * - the BURST (phase ≥ 1): a slow 8-way radial off the shared center with
 *   a rotating offset — gaps ≈ 200 px at phone width, half the Twin
 *   Gate ring's speed, so a safe spot is always reachable;
 * - the PULSE (phase 2/3): the merged core's alternating-hue aimed fan.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @param {import('../entities/Player.js').default} player
 */
export function runEclipseAttacks(boss, time, player) {
  const a = boss.def.attacks;
  const front = eclipseFrontOrb(boss);
  // --- the duel (the front orb's aimed pair) -------------------------------
  if (front) {
    const telStart = boss.nextDuelAt - BOSS_TELEGRAPH_MS;
    if (time >= telStart && time < boss.nextDuelAt) {
      boss.setTelegraph(front, (time - telStart) / BOSS_TELEGRAPH_MS);
    }
    if (time >= boss.nextDuelAt) {
      boss.clearTelegraph(front);
      boss.nextDuelAt = boss.nextDuelAt + a.duel.intervalMs;
      const offDegs = [];
      for (let i = 0; i < a.duel.shots; i += 1) {
        offDegs.push(volleyOffsetDeg(i, a.duel.shots, a.duel.spreadDeg));
      }
      const vels = offsetAimVelocities(front.x, front.y + 20,
        player.x, player.y, offDegs, a.duel.speed);
      for (const vel of vels) {
        boss.enemyBullets.fire(front.x, front.y + 20, vel.vx, vel.vy,
          { aimed: true, sigilHue: front.hue });
      }
      playSfxInScene(boss.scene, 'shoot');
    }
  }
  // --- the burst (phase ≥ 1): the slow 8-way radial off the center --------
  if (boss.phase >= 1) {
    const telStart = boss.nextBurstAt - BOSS_TELEGRAPH_MS;
    if (time >= telStart && time < boss.nextBurstAt) {
      boss.setTelegraph(boss.core,
        (time - telStart) / BOSS_TELEGRAPH_MS);
    }
    if (time >= boss.nextBurstAt) {
      boss.clearTelegraph(boss.core);
      boss.nextBurstAt = boss.nextBurstAt + a.burst.intervalMs;
      const angles = radialAngles(a.burst.count,
        radialOffsetDeg(boss.burstIndex, a.burst.count));
      boss.burstIndex += 1;
      for (const deg of angles) {
        const rad = (deg * Math.PI) / 180;
        boss.enemyBullets.fire(boss.core.x, boss.core.y + 8,
          Math.sin(rad) * a.burst.speed, Math.cos(rad) * a.burst.speed,
          { sigilHue: boss.core.hue });
      }
      playSfxInScene(boss.scene, 'explosion');
    }
  }
  // --- the merged pulse (phase 2): alternating-hue aimed fan ---------------
  if (boss.eclipseMerged) {
    const telStart = boss.nextPulseAt - BOSS_TELEGRAPH_MS;
    if (time >= telStart && time < boss.nextPulseAt) {
      boss.setTelegraph(boss.core, (time - telStart) / BOSS_TELEGRAPH_MS);
    }
    if (time >= boss.nextPulseAt) {
      boss.clearTelegraph(boss.core);
      boss.nextPulseAt = boss.nextPulseAt + a.pulse.intervalMs;
      const hue = eclipsePulseHue(boss.pulseIndex);
      boss.pulseIndex += 1;
      const offDegs = [];
      for (let i = 0; i < a.pulse.shots; i += 1) {
        offDegs.push(volleyOffsetDeg(i, a.pulse.shots, a.pulse.spreadDeg));
      }
      const vels = offsetAimVelocities(boss.core.x, boss.core.y + 16,
        player.x, player.y, offDegs, a.pulse.speed);
      for (const vel of vels) {
        boss.enemyBullets.fire(boss.core.x, boss.core.y + 16, vel.vx, vel.vy,
          { aimed: true, sigilHue: hue });
      }
      // The pulse's hue rings the core as it fires (the alternating read).
      boss.scene.enemies.expandRing(boss.core.x, boss.core.y, hue, 1.8, 240);
      playSfxInScene(boss.scene, 'shoot');
    }
  }
}

/**
 * An eclipse orb's hp hit 0: it pops in its own hue (ring + burst), the
 * chain and the hit-stop land like every other boss-part kill (the
 * caller, Boss.damagePart, ran noteChainKill/startHitStop already), and
 * the merge takes over once the phase check opens phase 2.
 * @param {import('./Boss.js').default} boss
 * @param {Phaser.GameObjects.Sprite} orb
 */
export function killEclipseOrb(boss, orb) {
  const en = boss.scene.enemies;
  en.fx.setParticleTint(orb.hue);
  explodeCapped(boss.scene, en.fx, 26, orb.x, orb.y);
  en.embers.setParticleTint(orb.hue);
  explodeCapped(boss.scene, en.embers, 8, orb.x, orb.y);
  en.expandRing(orb.x, orb.y, orb.hue, 3.6, 320);
  playSfxInScene(boss.scene, 'explosion', killPitchSemisOf(boss.scene));
  boss.scene.shake(140, 0.006);
  boss.scene.tweens.killTweensOf(orb);
  orb.destroy();
}

/**
 * The eclipse's death flourish (beginDeath): the dual implosion — a
 * magenta ring, then a cyan ring, off the merged core, with the deep
 * 'bossEclipse' swell. The shared staged explosions run around it.
 * @param {import('./Boss.js').default} boss
 */
export function eclipseDeathFlourish(boss) {
  const en = boss.scene.enemies;
  const { x, y } = boss.core;
  en.expandRing(x, y, HUE_MAGENTA, 5.2, 460);
  boss.later(160, () => {
    if (boss.scene.sys.isActive()) en.expandRing(x, y, HUE_CYAN, 4.2, 420);
  });
  playSfxInScene(boss.scene, 'bossEclipse');
}

/**
 * The eclipse's rescaled phase thresholds from the fight's REAL part hp
 * (the def's fractions are ratios; per-part rounding shifts them). Pure
 * re-export shim — the math is eclipsePhaseThresholds in v5bosses.js.
 * @param {number} orbMaxHp one orb's scaled max hp
 * @param {number} coreMaxHp the core's scaled max hp
 * @returns {number[]} descending thresholds
 */
export function eclipseThresholdsFor(orbMaxHp, coreMaxHp) {
  return eclipsePhaseThresholds(orbMaxHp, coreMaxHp);
}