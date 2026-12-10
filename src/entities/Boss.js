// The bosses (v3-M6): multi-part enemies drawn in code — the Twin Gate
// (two pylons flanking a locked core), the Warden (a hue-CYCLING shield
// around a ringed core that is exposed for a 2 s window after each shield
// break) and the Hive Queen (four alternating-hue armour segments orbiting
// a hue-SWAPPING core that spawns splitlings) — with their own physics
// group, a health bar pinned under the HUD, telegraphed attacks and a
// staged death. The DEFINITIONS and pure math (rotation, loop scaling,
// radial/volley geometry, shield cycle, hue swap, sweep wall, payout) live
// in src/logic/bosses.js; the scene wiring (WARNING card, bullet overlap,
// debug seams) lives in src/scenes/game/boss.js.
//
// Parts live in scene.bossParts (NOT scene.enemies.group): they have their
// own damage rules (per-boss core locks and hue rules), their own kill
// pipeline and their own payout, so they stay out of the formation combat
// paths. All attack deadlines are raw loop-clock timestamps (pause-shifted
// via timeBookkeeping in src/scenes/game/pause.js) — never Phaser timers.
import { playfieldOf } from '../ui/viewport.js';
import { HUE_MAGENTA, HUE_CYAN } from '../logic/hues.js';
import { clamp } from '../logic/layout.js';
import { SIGIL_GLYPH, SIGIL_TRI } from '../logic/sigils.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { playSting } from '../audio/Music.js';
import { noteChainKill, killPitchSemisOf } from '../scenes/game/chain.js';
import { haptic } from '../scenes/game/haptics.js';
import { explodeCapped } from '../logic/particleCap.js';
import { startHitStop, spawnDamageNumber } from '../scenes/game/feel.js';
import {
  BOSS_FLYIN_MS, BOSS_TELEGRAPH_MS, BOSS_SLOWMO_MS, BOSS_SLOWMO_SCALE,
  BOSS_DEATH_MS, BOSS_PHASE_BEAT_MS, BOSS_PHASE_RESUME_MS,
  bossNameForWave, partHpFor,
  phaseIndexForFrac, phasePipFractions, phaseThresholdsRescaled,
  radialAngles, radialOffsetDeg,
  volleyOffsetDeg, offsetAimVelocities, alternateHue, segmentHuesFor,
  shieldCycleHue, sweepGapCenter, sweepWallXs, sweepGapSpan,
  columnXsForEvent,
} from '../logic/bosses.js';
import {
  eclipsePhaseForFrac, ECLIPSE_SWAP_INTERVAL_MS, MIRROR_SHIELD_CYCLE_MS,
  coilPhaseIndex, conductorPhaseThresholds,
} from '../logic/v5bosses.js';
import {
  buildEclipseTextures, buildEclipse, eclipseAnchors, eclipseFrontOrb,
  runEclipse, runEclipseAttacks, killEclipseOrb, mergeEclipse,
  eclipseDeathFlourish, eclipseThresholdsFor,
} from './bossEclipse.js';
import {
  buildLoomTextures, buildLoom, loomAnchors, runLoom, runLoomAttacks,
  shatterLoomFrame, loomDeathFlourish,
} from './bossLoom.js';
import {
  buildMirrorTextures, buildMirror, mirrorAnchors, runMirror,
  runMirrorAttacks, shatterMirrorShield, mirrorDeathFlourish,
} from './bossMirror.js';
import {
  buildCoilTextures, buildCoil, coilAnchors, coilLiveSegments,
  coilSpeed, runCoil, runCoilAttacks, killCoilSegment,
  coilDeathFlourish,
} from './bossCoil.js';
import {
  buildConductorTextures, buildConductor, conductorAnchors,
  runConductor, runConductorAttacks, shatterConductorShield,
  conductorDeathFlourish,
} from './bossConductor.js';

// The neutral tint of the LOCKED core (invulnerable = reads as inert).
const CORE_LOCKED_TINT = 0x9aa0b4;
// The telegraph swell: parts scale up to this much during the 400 ms flash.
const TELEGRAPH_SWELL = 0.22;
// The Queen swap-warning flash strobes this fast (ms per half-cycle).
const WARN_FLASH_MS = 110;
// v4-M11 sweep-gap telegraph: the gold lane / notch outline and the gold
// itself (DESIGN: 3 px outline, #ffd75e, translucent fill at 0.12).
const LANE_GOLD = 0xffd75e;
const LANE_FILL_ALPHA = 0.12;
const LANE_OUTLINE_PX = 3;
// The notch bobs this far, at most one slow cycle per sweep period — a
// telegraph, never a strobe (Reduced Flashing keeps everything steady).
const NOTCH_BOB_PX = 3;
// The drawn notch's vertical thickness (px).
const NOTCH_H = 16;

/**
 * Build every boss texture (white bases — each part is tinted with its hue
 * at runtime, the flash telegraph with white):
 * - bossPylon: the Twin Gate's elongated pylon (crown, flare, channel).
 * - bossCore: the Twin Gate's octagonal core with an inner ring.
 * - bossWardenCore: the Warden's ringed core — disc, hub and outer ring
 *   joined by four spokes.
 * - bossWardenShield: the Warden's big broken arc (recolors with the
 *   shield cycle; a notch marks its top so the rotation reads).
 * - bossQueenCore: the Hive Queen's bulky hexagonal body with an inner
 *   hex and four dark spawn ports on the rim.
 * - bossQueenSegment: one armour segment — a chunky plated wedge.
 * @param {Phaser.Scene} scene
 */
export function buildBossTextures(scene) {
  if (scene.textures.exists('bossPylon') && scene.textures.exists('bossCore')
      && scene.textures.exists('bossWardenShield')
      && scene.textures.exists('bossQueenSegment')) {
    return;
  }
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Pylon: 44x108. Silhouette: pointed crown, straight shoulders, flared
  // base, notched sides — distinct from every drone shape in the roster.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(22, 0); // crown tip
  g.lineTo(34, 18);
  g.lineTo(34, 30);
  g.lineTo(40, 44); // shoulder flare
  g.lineTo(34, 44);
  g.lineTo(34, 74);
  g.lineTo(42, 96); // base flare
  g.lineTo(34, 108);
  g.lineTo(10, 108);
  g.lineTo(2, 96);
  g.lineTo(10, 74);
  g.lineTo(10, 44);
  g.lineTo(4, 44);
  g.lineTo(10, 30);
  g.lineTo(10, 18);
  g.closePath();
  g.fillPath();
  // Inner energy channel (drawn as a translucent dark slot; the hue tint
  // shows through the solid frame around it).
  g.fillStyle(0x000000, 0.35);
  g.fillRect(19, 26, 6, 64);
  g.generateTexture('bossPylon', 44, 108);
  // Core: 88x88 octagon with an inner ring and hub.
  g.clear();
  const c = 44;
  const r = 40;
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = c + Math.cos(a) * r;
    const y = c + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fillPath();
  g.lineStyle(5, 0x000000, 0.35);
  g.strokeCircle(c, c, 22);
  g.fillStyle(0x000000, 0.3);
  g.fillCircle(c, c, 9);
  g.generateTexture('bossCore', 88, 88);
  // Warden core: 96x96 — solid disc, dark gap, bright hub, an outer ring
  // joined by four spokes (a "ringed core", clearly not the octagon).
  g.clear();
  const w = 48;
  g.fillStyle(0xffffff, 1);
  g.fillCircle(w, w, 32);
  g.fillStyle(0x000000, 0.45);
  g.fillCircle(w, w, 20);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(w, w, 10);
  g.lineStyle(5, 0xffffff, 1);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.beginPath();
    g.moveTo(w + Math.cos(a) * 30, w + Math.sin(a) * 30);
    g.lineTo(w + Math.cos(a) * 44, w + Math.sin(a) * 44);
    g.strokePath();
  }
  g.lineStyle(6, 0xffffff, 1);
  g.strokeCircle(w, w, 44);
  g.generateTexture('bossWardenCore', 96, 96);
  // Warden shield: 176x176 broken arc (a ~330 deg stroke) with three
  // inner tick marks and a notch gap at the top. The tint follows the
  // shield's CURRENT cycled hue; the sprite spins slowly in flight.
  g.clear();
  const s = 88;
  const arcR = 78;
  g.lineStyle(13, 0xffffff, 1);
  g.beginPath();
  g.arc(s, s, arcR, -Math.PI / 2 + 0.28, Math.PI * 1.5 - 0.28, false);
  g.strokePath();
  g.lineStyle(4, 0xffffff, 0.9);
  for (const deg of [30, 150, 270]) {
    const a = (deg * Math.PI) / 180;
    g.beginPath();
    g.moveTo(s + Math.cos(a) * (arcR - 12), s + Math.sin(a) * (arcR - 12));
    g.lineTo(s + Math.cos(a) * (arcR - 22), s + Math.sin(a) * (arcR - 22));
    g.strokePath();
  }
  g.generateTexture('bossWardenShield', 176, 176);
  // Hive Queen core: 120x120 bulky hexagon with a dark inner hex, a hub
  // and four dark spawn ports cut into the rim (the splitling ports).
  g.clear();
  const q = 60;
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    const x = q + Math.cos(a) * 56;
    const y = q + Math.sin(a) * 56;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fillPath();
  g.fillStyle(0x000000, 0.4);
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2 + Math.PI / 6;
    const x = q + Math.cos(a) * 30;
    const y = q + Math.sin(a) * 30;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fillPath();
  g.fillStyle(0x000000, 0.35);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.fillCircle(q + Math.cos(a) * 43, q + Math.sin(a) * 43, 7);
  }
  g.fillStyle(0xffffff, 1);
  g.fillCircle(q, q, 11);
  g.generateTexture('bossQueenCore', 120, 120);
  // Queen segment: 48x52 armour plate — a chunky plated wedge with a
  // dark inner slot, one per orbiting armour hue.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(24, 0);
  g.lineTo(44, 14);
  g.lineTo(38, 46);
  g.lineTo(24, 52);
  g.lineTo(10, 46);
  g.lineTo(4, 14);
  g.closePath();
  g.fillPath();
  g.fillStyle(0x000000, 0.35);
  g.fillRect(20, 12, 8, 28);
  g.generateTexture('bossQueenSegment', 48, 52);
  g.destroy();
}

export default class Boss {
  /**
   * @param {import('../scenes/Game.js').default} scene
   * @param {import('../entities/EnemyBullets.js').default} enemyBullets
   */
  constructor(scene, enemyBullets) {
    buildBossTextures(scene);
    // v5-M8 task 2: the two new bosses' own textures (code-drawn, guarded).
    buildEclipseTextures(scene);
    buildLoomTextures(scene);
    // v5-M8 task 3: MIRROR SENTINEL and COIL SERPENT's own textures.
    buildMirrorTextures(scene);
    buildCoilTextures(scene);
    // v5-M8 task 4: THE CONDUCTOR's own textures.
    buildConductorTextures(scene);
    this.scene = scene;
    this.enemyBullets = enemyBullets;
    /** 'entering' (fly-in) | 'fighting' | 'dying' | 'cleared'. */
    this.state = 'entering';
    /** True once the death sequence finished (wave-clear may proceed). */
    this.cleared = false;
    /** The BOSS_DEFS id this instance runs ('twinGate' … 'conductor', or
     * the TEMPLATE's id for a v5-M8 placeholder boss). */
    this.kind = null;
    /** v5-M8: the current phase index (MONOTONIC — never regresses). */
    this.phase = 0;
    /** v5-M8: the def's descending phase thresholds (fractions). */
    this.phaseThresholds = [];
    /** v5-M8: the bar pip fractions (ascending, from phasePipFractions). */
    this.phasePips = [];
    /** v5-M8: scene-time deadline of the phase-change beat (0 = none). */
    this.phaseBeatUntilAt = 0;
    /** v5-M8: scene-time the beat's glow started (null outside a beat). */
    this.phaseGlowAt = null;
    /** v5-M8: how many phase beats this boss has run (roar counter; the
     * e2e specs assert the roar fired through it). */
    this.phaseRoars = 0;
    /** Queued pylon volley shots: {side, part, shotIndex, nextAt}. */
    this.volleyQueue = [];
    /** Pending delayedCalls (death sequence) — cancelled by destroy(). */
    this.timers = [];
    this.left = null;
    this.right = null;
    this.core = null;
    /** The Warden's shield part (null on other bosses). */
    this.shield = null;
    /** The Hive Queen's four armour segments (empty on other bosses). */
    this.segments = [];
    /** v5-M8 t2: ECLIPSE's two orbs (empty on other bosses). */
    this.orbs = [];
    /** v5-M8 t2: THE LOOM's frame part (null on other bosses). */
    this.frame = null;
    /** v5-M8 t2: THE LOOM's thread records (empty on other bosses). */
    this.threads = [];
    /** v5-M8 t2: the loom's thread-cut clock (ms, null before the fight). */
    this.lastLoomTime = null;
    /** Warden: true while the core is exposed (the 2 s post-break gap). */
    this.exposed = false;
    /** Warden: the pending column event {at, xs} during its telegraph. */
    this.columnEvent = null;
    /** Warden: the live sweep-gap lanes (v4-M11) — one per fired/telegraphed wall. */
    this.sweepLanes = [];
    /** Queen: true during the 700 ms colour-warning flash before a swap. */
    this.coreWarnActive = false;
  }

  /**
   * Create the parts, the health bar and the attack schedule, then start
   * the fly-in (state 'entering').
   * @param {object} def a BOSS_DEFS entry (src/logic/bosses.js)
   * @param {number} loopScale the FULL hp multiplier for the fight —
   *   bossHpMul(bossesPassed, loop) since v5-M3 (the scene composes the
   *   bossesPassed term in); every part hp runs through partHpFor
   * @param {number} wave the wave number (label/telemetry only)
   * @param {number} now scene time in ms
   */
  spawn(def, loopScale, wave, now) {
    this.def = def;
    this.loopScale = loopScale;
    this.wave = wave;
    // v5-M8: a placeholder boss (the five new ones, until their own
    // behaviors land) runs its TEMPLATE's pattern — the part building,
    // attack schedules, hue rules and bar below all key off the pattern.
    this.kind = def.pattern ?? def.id;
    this.phase = 0;
    // The def DECLARES its phase thresholds (fractions of the unscaled
    // hp); the fight runs on ROUNDED part hp, so rescale them to the
    // actual part maxes — the beat then fires exactly when the armour
    // falls (phaseThresholdsRescaled, pure in src/logic/bosses.js).
    this.phaseThresholds = [];
    this.phasePips = phasePipFractions(def);
    this.phaseBeatUntilAt = 0;
    this.phaseGlowAt = null;
    this.phaseRoars = 0;
    const makePart = (role, texture, type) => {
      const s = this.scene.bossParts.create(0, 0, texture);
      s.setDepth(4);
      s.isBossPart = true;
      s.role = role;
      s.type = type;
      s.side = role;
      s.hp = 1;
      s.maxHp = 1;
      s.baseTint = 0xffffff;
      return s;
    };
    if (this.kind === 'warden') this.buildWarden(makePart, loopScale);
    else if (this.kind === 'hiveQueen') {
      this.buildHiveQueen(makePart, loopScale);
    } else if (this.kind === 'eclipse') {
      buildEclipse(this, makePart, loopScale);
    } else if (this.kind === 'loom') {
      buildLoom(this, makePart, loopScale);
    } else if (this.kind === 'mirror') {
      buildMirror(this, makePart, loopScale);
    } else if (this.kind === 'coil') {
      buildCoil(this, makePart, loopScale);
    } else if (this.kind === 'conductor') {
      buildConductor(this, makePart, loopScale);
    } else this.buildTwinGate(makePart, loopScale);
    // v5-M8: the effective (rescaled) phase thresholds, from the parts'
    // real max hp now that every part exists. ECLIPSE's are count-gated
    // (eclipsePhaseThresholds — the merge opens on the first orb's fall,
    // not on a fraction), MIRROR's are crack-gated (mirrorPhaseThresholds
    // — the first spent shield hp opens the cracked phase), COIL's are
    // count-gated in checkPhase (coilPhaseIndex), the rest follow the
    // armour/core rule.
    this.phaseThresholds = def.phases?.rule === 'eclipse'
      ? eclipseThresholdsFor(this.orbs[0].maxHp, this.core.maxHp)
      : def.phases?.rule === 'mirror' || def.phases?.rule === 'conductor'
        ? conductorPhaseThresholds(this.shield.maxHp, this.core.maxHp)
        : phaseThresholdsRescaled(def,
          this.core ? this.core.maxHp : 0,
          this.allParts().reduce((sum, p) => sum + p.maxHp, 0));
    // Glow sprites (one per part) ride along under each silhouette.
    this.glows = this.allParts().map((part) => {
      const glow = this.scene.add.image(0, 0, 'spark')
        .setDepth(3).setAlpha(0.28).setScale(2.4)
        .setTint(part.baseTint).setBlendMode(Phaser.BlendModes.ADD);
      glow.bossGlowFor = part;
      return glow;
    });
    this.buildBar();
    // Attack schedule (all loop-clock timestamps, pause-shifted).
    this.enterStartAt = now;
    this.fightStartAt = now + BOSS_FLYIN_MS;
    if (this.kind === 'twinGate') {
      const v = def.attacks.pylonVolley;
      this.nextVolleyLeftAt = this.fightStartAt + v.firstDelayMs;
      this.nextVolleyRightAt = this.nextVolleyLeftAt + v.staggerMs;
      this.nextRadialAt = this.fightStartAt + def.attacks.coreRadial.firstDelayMs;
      this.ringIndex = 0;
    } else if (this.kind === 'warden') {
      const a = def.attacks;
      this.nextSweepAt = this.fightStartAt + a.sweep.firstDelayMs;
      this.nextColumnsAt = this.fightStartAt + a.columns.firstDelayMs;
      this.sweepIndex = 0;
      this.columnIndex = 0;
      // The shield's recolor clock: cycle 0 (magenta) runs from the fight
      // start, then flips every cycleMs while the shield is up.
      this.shieldCycle = 0;
      this.shieldCycleAt = this.fightStartAt + def.shield.cycleMs;
      this.exposureEndsAt = null;
      this.columnGfx = this.scene.add.graphics().setDepth(1);
      this.sweepLanes = [];
    } else if (this.kind === 'eclipse') {
      // The duel clock + the swap cadence (phase 1: the slow 6 s duel).
      this.nextDuelAt = this.fightStartAt + def.attacks.duel.firstDelayMs;
      this.nextSwapAt = this.fightStartAt + ECLIPSE_SWAP_INTERVAL_MS[0];
      this.nextBurstAt = this.fightStartAt + def.attacks.burst.firstDelayMs;
      this.nextPulseAt = this.fightStartAt + def.attacks.pulse.firstDelayMs;
    } else if (this.kind === 'loom') {
      const a = def.attacks;
      this.nextPulseAt = this.fightStartAt + a.pulse.firstDelayMs;
      this.nextShuttleAt = this.fightStartAt + a.shuttles.firstDelayMs;
      this.nextRadialAt = this.fightStartAt + a.radial.firstDelayMs;
      this.lastLoomTime = null;
    } else if (this.kind === 'mirror') {
      const a = def.attacks;
      this.nextFanAt = this.fightStartAt + a.fan.firstDelayMs;
      this.nextRadialAt = this.fightStartAt + a.radial.firstDelayMs;
      // The shield's recolor clock: cycle 0 (magenta) runs from the fight
      // start; the cycle length follows the phase (mirrorShieldCycleMs).
      this.shieldCycleAt = this.fightStartAt
        + MIRROR_SHIELD_CYCLE_MS[0];
    } else if (this.kind === 'coil') {
      const a = def.attacks;
      this.nextFanAt = this.fightStartAt + a.fan.firstDelayMs;
      this.nextSpitAt = this.fightStartAt + a.spit.firstDelayMs;
      this.lastCoilTime = null;
    } else if (this.kind === 'conductor') {
      // The grid IS the clock — no interval deadlines; the bar tracking
      // anchors on the first fighting frame (runConductor).
      this.conductorHandledBar = null;
    } else {
      const a = def.attacks;
      this.nextSplitAt = this.fightStartAt + a.splitlings.firstDelayMs;
      this.nextSpreadAt = this.fightStartAt + a.spread.firstDelayMs;
      this.nextSwapAt = this.fightStartAt + a.hueSwap.intervalMs;
      this.coreSwapCount = 0;
      this.splitIndex = 0;
    }
    // Park the parts above the field; the fly-in eases them to their anchors.
    const field = playfieldOf(this.scene);
    const anchors = this.anchorPositions(now);
    for (const part of this.allParts()) {
      const a = anchors[part.role];
      part.setPosition(a.x, field.y - 90);
    }
  }

  // --- per-boss part construction ----------------------------------------

  /** Twin Gate: left pylon MAGENTA, right pylon CYAN, hue-less locked core. */
  buildTwinGate(makePart, loopScale) {
    const def = this.def;
    this.left = makePart('pylonLeft', 'bossPylon', 'bossPylon');
    this.right = makePart('pylonRight', 'bossPylon', 'bossPylon');
    this.core = makePart('core', 'bossCore', 'bossCore');
    // DESIGN: left pylon MAGENTA, right pylon CYAN. The core stays
    // hue-less (neutral, inert-looking) until it unlocks, then inherits
    // the hue of the LAST pylon killed (killPylon).
    this.left.hue = HUE_MAGENTA;
    this.left.baseTint = HUE_MAGENTA;
    this.left.setTint(HUE_MAGENTA);
    this.right.hue = HUE_CYAN;
    this.right.baseTint = HUE_CYAN;
    this.right.setTint(HUE_CYAN);
    this.core.hue = null;
    this.core.baseTint = CORE_LOCKED_TINT;
    this.core.setTint(CORE_LOCKED_TINT);
    this.lastPylonHue = null;
    this.left.maxHp = this.left.hp = partHpFor(def.pylons.hp, loopScale);
    this.right.maxHp = this.right.hp = partHpFor(def.pylons.hp, loopScale);
    this.core.maxHp = this.core.hp = partHpFor(def.core.hp, loopScale);
  }

  /** Warden: a ringed core wrapped in the big cycling-hue shield arc. */
  buildWarden(makePart, loopScale) {
    const def = this.def;
    this.core = makePart('core', 'bossWardenCore', 'bossCore');
    // The core has NO hue: while the shield is up it is locked (gray),
    // and while exposed it takes ANY hue (the window is the mechanic).
    this.core.hue = null;
    this.core.baseTint = CORE_LOCKED_TINT;
    this.core.setTint(CORE_LOCKED_TINT);
    this.core.maxHp = this.core.hp = partHpFor(def.core.hp, loopScale);
    this.shield = makePart('shield', 'bossWardenShield', 'bossShield');
    this.shield.hue = shieldCycleHue(0);
    this.shield.baseTint = this.shield.hue;
    this.shield.setTint(this.shield.hue);
    this.shield.setAlpha(0.92);
    this.shield.maxHp = this.shield.hp = partHpFor(def.shield.hp, loopScale);
    // A circular body matching the drawn arc (the sprite is a square
    // texture with the arc inside it).
    const r = def.shield.radius;
    if (this.shield.body) {
      this.shield.body.setCircle(r, this.shield.width / 2 - r,
        this.shield.height / 2 - r);
    }
  }

  /** Hive Queen: bulky hex core + four orbiting alternating-hue segments. */
  buildHiveQueen(makePart, loopScale) {
    const def = this.def;
    this.core = makePart('core', 'bossQueenCore', 'bossCore');
    // The swap schedule starts at cycle 0 (magenta); the hue flips every
    // intervalMs with the 700 ms warning flash. Visually inert (gray)
    // while the armour lives.
    this.core.hue = alternateHue(0);
    this.core.baseTint = CORE_LOCKED_TINT;
    this.core.setTint(CORE_LOCKED_TINT);
    this.core.maxHp = this.core.hp = partHpFor(def.core.hp, loopScale);
    this.segments = [];
    const hues = segmentHuesFor(def.segments.count); // M, C, M, C
    for (let i = 0; i < def.segments.count; i++) {
      const seg = makePart(`seg${i}`, 'bossQueenSegment', 'bossSegment');
      seg.hue = hues[i];
      seg.baseTint = hues[i];
      seg.setTint(hues[i]);
      seg.maxHp = seg.hp = partHpFor(def.segments.hp, loopScale);
      this.segments.push(seg);
    }
  }

  /** Every part of this boss, in a stable order. */
  allParts() {
    if (this.kind === 'warden') return [this.core, this.shield].filter(Boolean);
    if (this.kind === 'hiveQueen') return [this.core, ...this.segments];
    if (this.kind === 'eclipse') return [...this.orbs, this.core];
    if (this.kind === 'loom') return [this.core, this.frame].filter(Boolean);
    if (this.kind === 'mirror') return [this.shield, this.core].filter(Boolean);
    if (this.kind === 'coil') return [this.core, ...this.segments];
    if (this.kind === 'conductor') {
      return [this.shield, this.core].filter(Boolean);
    }
    return [this.left, this.right, this.core];
  }

  /** The parts that are still on screen. */
  liveParts() {
    return this.allParts().filter((p) => p && p.active);
  }

  /**
   * The COIL SERPENT's current speed-ramp multiplier (v5-M8 t3: the pure
   * coilSpeedMul rule — the serpent speeds up as it shortens). 1 on every
   * other boss. Exposed for the e2e speed-up check.
   * @returns {number} ≥ 1
   */
  coilSpeed() {
    return this.kind === 'coil' ? coilSpeed(this) : 1;
  }

  /**
   * True while the core is INVULNERABLE — attacks on it spark gray:
   * - Twin Gate: while EITHER pylon lives.
   * - Warden: while the shield is up (exposed = the 2 s post-break gap).
   * - Hive Queen: while ANY armour segment lives.
   * @returns {boolean}
   */
  coreLocked() {
    if (this.kind === 'warden') return !this.exposed;
    if (this.kind === 'hiveQueen') {
      return this.segments.some((s) => s.active && s.hp > 0);
    }
    if (this.kind === 'eclipse') {
      // The shared core stays locked while EITHER orb lives; the merge
      // (both orbs down) wakes it hue-less — any hue lands.
      return this.orbs.some((o) => o.active && o.hp > 0);
    }
    if (this.kind === 'loom') return !this.exposed; // ≥ 3 threads cut
    if (this.kind === 'mirror') {
      // The gem core is locked while the crystal shield lives; its fall
      // (shatterMirrorShield) exposes it — any hue lands from then on.
      return this.shield.active && this.shield.hp > 0;
    }
    if (this.kind === 'coil') {
      // The head (the core part) is locked until the segment DIRECTLY
      // BEHIND it breaks — the pure coilHeadVulnerable rule's read.
      const behind = this.segments[0];
      return !!behind && behind.active && behind.hp > 0;
    }
    if (this.kind === 'conductor') {
      // The baton core is locked while the score shield lives; its fall
      // (shatterConductorShield) exposes it — any hue lands from then on.
      return this.shield.active && this.shield.hp > 0;
    }
    return (this.left.active && this.left.hp > 0)
      || (this.right.active && this.right.hp > 0);
  }

  /**
   * The boss anchor positions for this instant: the core sits high in the
   * playfield (top third) and sways slowly side-to-side with a subtle bob;
   * the Hive Queen's segments additionally orbit on a squashed ellipse.
   * Computed from the CURRENT field rect every frame, so a mid-fight resize
   * re-anchors the whole boss (resize-safe by construction).
   * @param {number} time scene time in ms
   */
  anchorPositions(time) {
    const field = playfieldOf(this.scene);
    if (this.kind === 'eclipse') return eclipseAnchors(this, time);
    if (this.kind === 'loom') return loomAnchors(this, time);
    if (this.kind === 'mirror') return mirrorAnchors(this, time);
    if (this.kind === 'coil') return coilAnchors(this, time);
    if (this.kind === 'conductor') return conductorAnchors(this, time);
    const L = this.def.layout;
    const swayAmp = Math.min(field.width * L.swayRatio, L.swayMax);
    const coreY = field.y + field.height * L.topRatio
      + Math.sin((time / L.bobPeriodMs) * Math.PI * 2) * L.bobAmp;
    if (this.kind === 'hiveQueen') {
      const cx = clamp(
        field.cx + Math.sin((time / L.swayPeriodMs) * Math.PI * 2) * swayAmp,
        field.x + L.orbitRadius + 18, field.right - L.orbitRadius - 18);
      const out = { core: { x: cx, y: coreY } };
      for (let i = 0; i < this.segments.length; i++) {
        const a = (time / L.orbitPeriodMs) * Math.PI * 2
          + (i * Math.PI * 2) / this.segments.length;
        out[`seg${i}`] = {
          x: clamp(cx + Math.cos(a) * L.orbitRadius,
            field.x + 20, field.right - 20),
          y: coreY + Math.sin(a) * L.orbitRadius * L.orbitSquash,
        };
      }
      return out;
    }
    const margin = this.kind === 'warden' ? L.swayMax * 0.4 + 20
      : L.pylonOffsetX + 26;
    const cx = clamp(
      field.cx + Math.sin((time / L.swayPeriodMs) * Math.PI * 2) * swayAmp,
      field.x + margin, field.right - margin);
    const out = { core: { x: cx, y: coreY } };
    if (this.kind === 'warden') {
      out.shield = { x: cx, y: coreY };
    } else {
      out.pylonLeft = { x: cx - L.pylonOffsetX, y: coreY + L.pylonOffsetY };
      out.pylonRight = { x: cx + L.pylonOffsetX, y: coreY + L.pylonOffsetY };
    }
    return out;
  }

  /** One frame: fly-in, sway, per-boss logic, attacks, glow and health bar. */
  update(time, player) {
    if (this.state === 'cleared') return;
    const anchors = this.anchorPositions(time);
    if (this.state === 'entering') {
      const p = clamp((time - this.enterStartAt) / BOSS_FLYIN_MS, 0, 1);
      const e = 1 - Math.pow(1 - p, 3); // easeOutCubic
      const field = playfieldOf(this.scene);
      for (const part of this.liveParts()) {
        const a = anchors[part.role];
        part.setPosition(a.x, field.y - 90 + (a.y - (field.y - 90)) * e);
      }
      if (p >= 1) this.state = 'fighting';
    } else if (this.state === 'fighting') {
      for (const part of this.liveParts()) {
        const a = anchors[part.role];
        part.setPosition(a.x, a.y);
      }
      this.runBossLogic(time);
      this.checkPhase(time);
      this.runAttacks(time, player);
    }
    this.updateGlow(time);
    this.drawBar();
  }

  /**
   * The per-boss state machine that is NOT an attack: the Warden's shield
   * recolor cycle + exposure countdown, the Hive Queen's orbiting spin.
   */
  runBossLogic(time) {
    if (this.kind === 'warden') this.updateWardenShield(time);
    if (this.kind === 'eclipse') {
      runEclipse(this, time);
      // The frame after phase 2 opens, the orbs collapse into the core.
      mergeEclipse(this, time);
    }
    if (this.kind === 'loom') runLoom(this, time);
    if (this.kind === 'mirror') runMirror(this, time);
    if (this.kind === 'coil') runCoil(this, time);
    if (this.kind === 'conductor') runConductor(this, time);
  }

  // --- v5-M8 phases and the phase-change beat ---------------------------

  /**
   * The phase check (pure thresholds in src/logic/bosses.js): compute the
   * TOTAL remaining part hp as a fraction of the max and, when it drops
   * through the next threshold, advance the phase (never backwards — a
   * Warden shield restore pushes the fraction back up, the phase does
   * not) and run the beat.
   * @param {number} time scene time in ms
   */
  checkPhase(time) {
    if (!this.phaseThresholds.length) return;
    let cur = 0;
    let max = 0;
    for (const part of this.allParts()) {
      if (!part) continue;
      max += part.maxHp;
      if (part.active && part.hp > 0) cur += Math.max(0, part.hp);
    }
    if (max <= 0) return;
    // v5-M8 t2: ECLIPSE's phase 3 is COUNT-gated — the merge opens the
    // moment the first orb falls, whatever the fraction says (the pure
    // rule is eclipsePhaseForFrac; a spread chip can never fake it).
    const idx = this.kind === 'eclipse'
      ? eclipsePhaseForFrac(cur / max,
        this.orbs.filter((o) => o.active && o.hp > 0).length,
        this.phaseThresholds[0])
      : this.kind === 'coil'
        ? coilPhaseIndex(
          coilLiveSegments(this).length,
          !this.segments.length
            || !(this.segments[0].active && this.segments[0].hp > 0))
        : phaseIndexForFrac(cur / max, this.phaseThresholds);
    if (idx > this.phase) {
      this.phase = idx;
      this.startPhaseBeat(time);
    }
  }

  /**
   * The PHASE-CHANGE beat (DESIGN v5-M8, ~600 ms): the boss glows (a slow
   * swell on the glow sprites — never a strobe, Reduced-Flashing safe),
   * roars (the fixed 'bossRoar' sfx), clears its own bullets on screen and
   * the bar's next section lights up (drawBar reads this.phase). No
   * bullets spawn during the beat: runAttacks skips its whole scheduling
   * while the beat is up and defers every deadline past its end — the
   * Warden's sweep LANE survives (its wall simply fires after the beat).
   * @param {number} time scene time in ms
   */
  startPhaseBeat(time) {
    this.phaseBeatUntilAt = time + BOSS_PHASE_BEAT_MS;
    this.phaseGlowAt = time;
    this.phaseRoars += 1;
    this.coreWarnActive = false;
    this.volleyQueue.length = 0;
    // The fair beat: every enemy bullet on screen clears with the roar.
    for (const b of [...this.scene.enemyBullets.group.getChildren()]) {
      if (b.active) b.destroy();
    }
    playSfxInScene(this.scene, 'bossRoar');
    if (this.core && this.core.active) {
      // A slow white ring off the core marks the moment visually even
      // with the glow suppressed (and it is ONE smooth expansion, not a
      // flash — Reduced Flashing keeps it).
      this.scene.enemies.expandRing(
        this.core.x, this.core.y, 0xffffff, 3.2, 380);
    }
  }

  /** True while a phase-change beat holds every attack (v5-M8). */
  phaseBeatActive(time) {
    return time < this.phaseBeatUntilAt;
  }

  /**
   * Hold every attack deadline until AFTER the beat ends (+ a small
   * buffer, BOSS_PHASE_RESUME_MS) so nothing fires during the beat. A
   * pending sweep lane keeps its object (the gap telegraph works across
   * beats) — only its deadline moves.
   * @param {number} time scene time in ms
   */
  deferForPhaseBeat(time) {
    const hold = this.phaseBeatUntilAt + BOSS_PHASE_RESUME_MS;
    const keys = [
      'nextVolleyLeftAt', 'nextVolleyRightAt', 'nextRadialAt',
      'nextSweepAt', 'nextColumnsAt', 'nextSplitAt', 'nextSpreadAt',
      'nextSwapAt', 'exposureEndsAt',
      'nextFanAt', 'nextSpitAt', 'shieldCycleAt',
      // v5-M8 review fix: eclipse/loom clocks too — a deadline landing
      // inside the beat used to fire the instant it ended, with no
      // 400 ms telegraph (the fair-fire contract).
      'nextDuelAt', 'nextBurstAt', 'nextPulseAt', 'nextShuttleAt',
    ];
    for (const key of keys) {
      if (Number.isFinite(this[key]) && this[key] < hold) {
        this[key] = hold;
      }
    }
    if (this.columnEvent && this.columnEvent.at < hold) {
      this.columnEvent.at = hold;
    }
    // v5-M8 t2: the loom's shuttle knots and thread re-grow clocks hold
    // past the beat too (no re-weave spawns bullets during it).
    if (this.shuttleEvent && this.shuttleEvent.at < hold) {
      this.shuttleEvent.at = hold;
    }
    for (const th of this.threads) {
      if (th.regrowAt !== null && th.regrowAt < hold) th.regrowAt = hold;
      if (th.reweaveAt !== null && th.reweaveAt < hold) th.reweaveAt = hold;
    }
    for (const lane of this.sweepLanes) {
      if (lane.fired) {
        lane.clearAt = Math.min(lane.clearAt ?? Infinity, hold);
      } else if (lane.at < hold) {
        lane.at = hold;
      }
    }
  }

  /**
   * The Warden shield: recolor every cycleMs while it is up (only the
   * matching hue hurts it), spin slowly, and end the exposure window —
   * after BOSS_SHIELD_EXPOSURE_MS the shield recolors and resumes at full
   * hp (DESIGN v3-M6: the fight is a rhythm of break → expose → repeat).
   */
  updateWardenShield(time) {
    const sh = this.shield;
    if (sh.active && sh.hp > 0) {
      const cycleMs = this.def.shield.cycleMs;
      while (time >= this.shieldCycleAt) {
        this.shieldCycle += 1;
        sh.hue = shieldCycleHue(this.shieldCycle);
        sh.baseTint = sh.hue;
        sh.setTint(sh.hue);
        this.shieldCycleAt += cycleMs;
      }
      sh.rotation = time / 1600; // slow spin: the arc reads as machinery
    }
    if (this.exposed && this.exposureEndsAt !== null
        && time >= this.exposureEndsAt) {
      this.restoreShield(time);
    }
  }

  /** Push every attack deadline forward while the ship is wrecked, so a
   * respawn never eats a burst of stale shots. */
  deferAttacks(time) {
    this.volleyQueue.length = 0;
    const keys = [
      'nextVolleyLeftAt', 'nextVolleyRightAt', 'nextRadialAt',
      'nextSweepAt', 'nextColumnsAt', 'nextSplitAt', 'nextSpreadAt',
      'nextSwapAt', 'exposureEndsAt',
      'nextFanAt', 'nextSpitAt', 'shieldCycleAt',
      // v5-M8 review fix: eclipse/loom clocks too — a deadline landing
      // inside the beat used to fire the instant it ended, with no
      // 400 ms telegraph (the fair-fire contract).
      'nextDuelAt', 'nextBurstAt', 'nextPulseAt', 'nextShuttleAt',
    ];
    for (const key of keys) {
      if (Number.isFinite(this[key]) && this[key] < time + 700) {
        this[key] = time + 900;
      }
    }
    if (this.columnEvent && this.columnEvent.at < time + 700) {
      this.columnEvent.at = time + 900;
    }
    // v5-M8 t2: the loom's knots and re-grow clocks defer with it.
    if (this.shuttleEvent && this.shuttleEvent.at < time + 700) {
      this.shuttleEvent.at = time + 900;
    }
    for (const th of this.threads) {
      if (th.regrowAt !== null && th.regrowAt < time + 700) {
        th.regrowAt = time + 900;
      }
      if (th.reweaveAt !== null && th.reweaveAt < time + 700) {
        th.reweaveAt = time + 900;
      }
    }
    // A pending sweep lane would fire into a respawn: hold it too, and
    // drop any lane still tracking a wall the player never had to dodge.
    // (Math.min, not assign: this runs EVERY frame of the death, and a
    // plain assign would keep pushing the deadline forward forever.)
    for (const lane of this.sweepLanes) {
      if (lane.fired) {
        lane.clearAt = Math.min(lane.clearAt ?? Infinity, time + 900);
      } else if (lane.at < time + 700) {
        lane.at = time + 900;
      }
    }
  }

  /** Telegraphed attacks per boss kind (each obeys the fair-fire rules). */
  runAttacks(time, player) {
    // v4-M11: retire lanes whose wall has left the field, first thing —
    // and keep doing so while the ship is wrecked (review fix), so a
    // pending lane never freezes mid-telegraph through a death and the
    // deadlines deferAttacks sets are actually honoured.
    this.retireSweepLanes(time);
    this.drawSweepLanes(time);
    // v5-M8: the phase-change beat holds EVERY attack — no new bullets,
    // no new telegraphs, and every deadline defers past the beat (the
    // lanes above still draw, so the Warden's gap telegraph survives).
    if (this.phaseBeatActive(time)) {
      this.deferForPhaseBeat(time);
      return;
    }
    if (!player || player.dead) {
      this.deferAttacks(time);
      return;
    }
    if (this.kind === 'warden') this.runWardenAttacks(time);
    else if (this.kind === 'hiveQueen') this.runHiveQueenAttacks(time, player);
    else if (this.kind === 'eclipse') runEclipseAttacks(this, time, player);
    else if (this.kind === 'loom') runLoomAttacks(this, time, player);
    else if (this.kind === 'mirror') runMirrorAttacks(this, time, player);
    else if (this.kind === 'coil') runCoilAttacks(this, time, player);
    else if (this.kind === 'conductor') {
      runConductorAttacks(this, time, player);
    } else this.runTwinGateAttacks(time, player);
  }

  /** Twin Gate: staggered pylon volleys + the core's radial 12-ring. */
  runTwinGateAttacks(time, player) {
    const a = this.def.attacks;
    // --- pylon volleys (staggered halves of the interval) ---------------
    const sides = [
      ['left', this.nextVolleyLeftAt],
      ['right', this.nextVolleyRightAt],
    ];
    for (const [side, at] of sides) {
      const part = side === 'left' ? this.left : this.right;
      if (!part.active || part.hp <= 0) continue;
      const telegraphStart = at - BOSS_TELEGRAPH_MS;
      if (time >= telegraphStart && time < at) {
        this.setTelegraph(part, (time - telegraphStart) / BOSS_TELEGRAPH_MS);
      }
      if (time >= at) {
        this.clearTelegraph(part);
        this.volleyQueue.push({
          side, part, shotIndex: 0, nextAt: time + BOSS_TELEGRAPH_MS / 2,
        });
        if (side === 'left') this.nextVolleyLeftAt = at + a.pylonVolley.intervalMs;
        else this.nextVolleyRightAt = at + a.pylonVolley.intervalMs;
      }
    }
    // Fire any queued volley shot that is due (one per tick of its gap).
    for (let i = this.volleyQueue.length - 1; i >= 0; i--) {
      const v = this.volleyQueue[i];
      if (!v.part.active || v.part.hp <= 0) {
        this.volleyQueue.splice(i, 1);
        continue;
      }
      if (time < v.nextAt) continue;
      v.nextAt = time + a.pylonVolley.shotGapMs;
      const off = volleyOffsetDeg(v.shotIndex, a.pylonVolley.shots,
        a.pylonVolley.spreadDeg);
      const [vel] = offsetAimVelocities(
        v.part.x, v.part.y + 26, player.x, player.y, [off],
        a.pylonVolley.speed);
      // Aimed shot: the EnemyBullets chokepoint clamps it into the fair-aim
      // cone; the boss sits far above the fire line, so the origin is legal.
      this.enemyBullets.fire(v.part.x, v.part.y + 26, vel.vx, vel.vy,
        { aimed: true, sigilHue: v.part.hue ?? this.core.hue });
      v.shotIndex += 1;
      if (v.shotIndex >= a.pylonVolley.shots) this.volleyQueue.splice(i, 1);
    }
    // --- core radial ring ------------------------------------------------
    if (this.core.active && this.core.hp > 0) {
      const rAt = this.nextRadialAt;
      const telegraphStart = rAt - BOSS_TELEGRAPH_MS;
      if (time >= telegraphStart && time < rAt) {
        this.setTelegraph(this.core, (time - telegraphStart) / BOSS_TELEGRAPH_MS);
      }
      if (time >= rAt) {
        this.clearTelegraph(this.core);
        this.nextRadialAt = rAt + a.coreRadial.intervalMs;
        const count = a.coreRadial.count;
        const angles = radialAngles(count,
          radialOffsetDeg(this.ringIndex, count));
        this.ringIndex += 1;
        for (const deg of angles) {
          const rad = (deg * Math.PI) / 180;
          // 0° = straight down; the ring passes `aimed: false` (radial
          // patterns are exempt from the aim cone — only their origin obeys
          // the fire line, and the core sits high above it). When the Warden
          // core is hue-less (its opening phase, core.hue === null) the
          // radials keep the plain dot even with colorblind marks ON — those
          // shots are not hue-critical; in later phases the core gains a
          // hue and sigilHue carries the sigil onto these bullets.
          this.enemyBullets.fire(this.core.x, this.core.y + 10,
            Math.sin(rad) * a.coreRadial.speed,
            Math.cos(rad) * a.coreRadial.speed,
            { sigilHue: this.core.hue });
        }
        playSfxInScene(this.scene, 'explosion');
      }
    }
  }

  /**
   * Warden: horizontal sweep WALLS with one moving gap (telegraphed by a
   * core swell) + falling columns from fixed x positions (telegraphed for
   * the full 400 ms by faint warning strips). Both patterns fire straight
   * down from above the fire line — the fair-fire chokepoint passes them
   * untouched, and the gap / strip telegraph IS the dodge window.
   */
  runWardenAttacks(time) {
    const a = this.def.attacks;
    // --- sweep wall --------------------------------------------------------
    const sAt = this.nextSweepAt;
    const telStart = sAt - BOSS_TELEGRAPH_MS;
    if (time >= telStart && time < sAt) {
      this.setTelegraph(this.core, (time - telStart) / BOSS_TELEGRAPH_MS);
      // v4-M11: the LANE appears with the 400 ms telegraph — before a
      // single bullet exists — and keeps tracking until its wall lands.
      this.openSweepLane(this.sweepIndex, telStart);
    }
    if (time >= sAt) {
      this.clearTelegraph(this.core);
      const field = playfieldOf(this.scene);
      const x0 = field.x + 26;
      const x1 = field.right - 26;
      const center = sweepGapCenter(this.sweepIndex, x0, x1,
        a.sweep.volleysPerSweep);
      const xs = sweepWallXs(x0, x1, a.sweep.spacing, center,
        a.sweep.gapHalfWidth);
      const lane = this.openSweepLane(this.sweepIndex, sAt);
      if (lane) {
        // The wall is airborne: the lane stays, and the notch now rides
        // the bullets down the field (linear — the wall is unaccelerated).
        lane.fired = true;
        // The drop/bob clock starts at the FIRE instant: the pending lane
        // carries at = telegraph START, and reusing it here would jump
        // the notch 400 ms x bulletSpeed (~74 px) down the field.
        lane.at = sAt;
        lane.spawnY = this.core.y + 30;
        const fieldH = field.bottom - lane.spawnY;
        const ms = (fieldH / a.sweep.bulletSpeed) * 1000 + 250;
        lane.clearAt = Math.max(lane.clearAt ?? Infinity, time + ms);
      }
      for (const x of xs) {
        // Straight down, unaimed: the wall is a pattern, and its gap is
        // the fair-fire contract (stand in it, or step out of the wall).
        this.enemyBullets.fire(x, this.core.y + 30, 0, a.sweep.bulletSpeed,
          { sigilHue: this.core.hue });
      }
      this.sweepIndex += 1;
      this.nextSweepAt = sAt + a.sweep.intervalMs;
      playSfxInScene(this.scene, 'shoot');
    }
    // --- falling columns ----------------------------------------------------
    const c = a.columns;
    if (!this.columnEvent
        && time >= this.nextColumnsAt - BOSS_TELEGRAPH_MS) {
      const field = playfieldOf(this.scene);
      this.columnEvent = {
        at: this.nextColumnsAt,
        xs: columnXsForEvent(this.columnIndex, field.x, field.width,
          c.fractions),
      };
    }
    this.drawColumnStrips(time);
    if (this.columnEvent && time >= this.columnEvent.at) {
      const field = playfieldOf(this.scene);
      for (const x of this.columnEvent.xs) {
        // Spawned above the field: the columns rain in from off-screen at
        // the telegraphed x positions.
        this.enemyBullets.fire(x, field.y - 12, 0, c.bulletSpeed,
          { sigilHue: this.core.hue });
      }
      this.columnEvent = null;
      this.columnIndex += 1;
      this.nextColumnsAt += c.intervalMs;
      playSfxInScene(this.scene, 'shoot');
    }
  }

  /**
   * v4-M11: open (or reuse) the telegraph lane for volley `volleyIndex`.
   * The lane shows the ACTUAL open span of the wall (sweepGapSpan — the
   * interval between the real bullets around the gap centre), so the gold
   * marker always matches the dodge. Idempotent: called every frame of
   * the telegraph window, it only builds the lane once.
   * @param {number} volleyIndex the volley being telegraphed/fired
   * @param {number} telStart the telegraph deadline (the fire time)
   * @returns {?object} the lane record
   */
  openSweepLane(volleyIndex, telStart) {
    const existing = this.sweepLanes.find(
      (l) => l.volleyIndex === volleyIndex && !l.fired);
    if (existing) return existing;
    // Review fix: the previous wall's lane can still be tracking when the
    // NEXT telegraph opens (flight tail ~0.5 s past the cadence). Clear
    // the stale fired lane so two gold lanes never stack their fills.
    for (let i = this.sweepLanes.length - 1; i >= 0; i--) {
      const old = this.sweepLanes[i];
      if (!old.fired) continue;
      if (old.gfx && old.gfx.active) old.gfx.destroy();
      if (old.glyph && old.glyph.active) old.glyph.destroy();
      this.sweepLanes.splice(i, 1);
    }
    const field = playfieldOf(this.scene);
    const x0 = field.x + 26;
    const x1 = field.right - 26;
    const s = this.def.attacks.sweep;
    const center = sweepGapCenter(volleyIndex, x0, x1,
      s.volleysPerSweep);
    const span = sweepGapSpan(x0, x1, s.spacing, center,
      s.gapHalfWidth);
    const lane = {
      volleyIndex, center, left: span.left, right: span.right,
      width: span.width, at: telStart, fired: false,
      spawnY: null, clearAt: telStart + 200,
      gfx: this.scene.add.graphics().setDepth(1),
      glyph: this.scene.add.text(0, 0, SIGIL_GLYPH[SIGIL_TRI], {
        fontFamily: 'monospace', fontSize: '18px',
        color: '#ffd75e',
      }).setOrigin(0.5).setDepth(2),
    };
    // Colorblind Marks (v3-M11): the lane carries the ▲ sigil so it is
    // readable without relying on color; marks-off keeps the plain lane.
    lane.glyph.setVisible(Boolean(this.scene.colorblind));
    this.sweepLanes.push(lane);
    return lane;
  }

  /**
   * v4-M11: draw every live sweep lane — the floor lane (steady gold
   * outline + 0.12 fill) plus the notch, which sits at the wall's spawn
   * line during the telegraph and rides the descending bullets once the
   * wall is fired, bobbing ±3 px over ONE slow cycle per sweep period
   * (a telegraph, never a strobe — nothing blinks, Reduced Flashing
   * included).
   * @param {number} time scene time in ms
   */
  drawSweepLanes(time) {
    for (const lane of this.sweepLanes) {
      const g = lane.gfx;
      if (!g || !g.active) continue;
      g.clear();
      const field = playfieldOf(this.scene);
      if (!lane.fired) {
        // Review fix: re-project PENDING lanes from the live field every
        // frame — a mid-telegraph resize (M1 re-projection) must not let
        // the lane lie about the dodge. Fired lanes keep their cached
        // span: their wall is already in flight at the x it fired at.
        const s = this.def.attacks.sweep;
        const x0 = field.x + 26;
        const x1 = field.right - 26;
        lane.center = sweepGapCenter(lane.volleyIndex, x0, x1,
          s.volleysPerSweep);
        const span = sweepGapSpan(x0, x1, s.spacing, lane.center,
          s.gapHalfWidth);
        lane.left = span.left;
        lane.right = span.right;
        lane.width = span.width;
      }
      const w = lane.width;
      // The floor lane: from the field top to the bottom, steady.
      g.fillStyle(LANE_GOLD, LANE_FILL_ALPHA);
      g.fillRect(lane.left, field.y, w, field.height);
      g.lineStyle(LANE_OUTLINE_PX, LANE_GOLD, 0.9);
      g.strokeRect(lane.left, field.y, w, field.height);
      // The notch: the same width, on the wall itself.
      let notchY;
      if (lane.fired && lane.spawnY !== null) {
        const a = this.def.attacks.sweep;
        const drop = ((time - lane.at) / 1000) * a.bulletSpeed;
        // ±3 px, ONE slow cycle per sweep period — steady by construction.
        const bob = NOTCH_BOB_PX
          * Math.sin(((time - lane.at) / a.intervalMs) * Math.PI * 2);
        notchY = lane.spawnY + drop + bob;
      } else {
        notchY = this.core.y + 30;
      }
      g.strokeRect(lane.left, notchY - NOTCH_H / 2, w, NOTCH_H);
      // The ▲ glyph rides the lane well clear of the HUD: below the boss
      // bar AND below the left control column (SCORE / dash button), so
      // an edge-hugging lane never hides its own marker. The wall flies
      // over it once fired — the glyph matters during the wind-up.
      if (lane.glyph && lane.glyph.active) {
        // Keep the glyph INSIDE the lane even when the gap hugs a wall
        // bound (volley 0 centres the span on the bound itself) — on the
        // outline it would vanish into the gold stroke.
        const gx = clamp(lane.center, lane.left + 14, lane.right - 14);
        lane.glyph.setPosition(gx, field.y + 260);
      }
    }
  }

  /** Retire lanes whose wall has left the field (no orphan graphics). */
  retireSweepLanes(time) {
    for (let i = this.sweepLanes.length - 1; i >= 0; i--) {
      const lane = this.sweepLanes[i];
      // Review fix: ONLY fired lanes retire. A pending lane's clearAt
      // (telegraph start + 200 ms) predates its own fire time — retiring
      // it destroyed + rebuilt the lane every frame through the back half
      // of the telegraph. Pending lanes live until their wall fires.
      if (!lane.fired) continue;
      if (lane.clearAt === null || time < lane.clearAt) continue;
      if (lane.gfx && lane.gfx.active) lane.gfx.destroy();
      if (lane.glyph && lane.glyph.active) lane.glyph.destroy();
      this.sweepLanes.splice(i, 1);
    }
  }

  /** The faint 400 ms warning strips under a pending column event. */
  drawColumnStrips(time) {
    const g = this.columnGfx;
    if (!g || !g.active) return;
    g.clear();
    if (!this.columnEvent) return;
    const field = playfieldOf(this.scene);
    // Faint, pulsing strips — a telegraph, never a wall of its own.
    const alpha = 0.10 + 0.07 * (0.5 + 0.5 * Math.sin(time / 55));
    for (const x of this.columnEvent.xs) {
      g.fillStyle(0xffffff, alpha);
      g.fillRect(x - 8, field.y, 16, field.height);
      g.lineStyle(1, 0xffffff, alpha + 0.12);
      g.strokeRect(x - 8, field.y, 16, field.height);
    }
  }

  /**
   * Hive Queen: aimed spreads from the core, splitling broods every 6 s
   * from the orbit ports (the EXISTING splitling pipeline), and the core
   * hue swap every 3 s with the 700 ms colour-warning flash.
   */
  runHiveQueenAttacks(time, player) {
    const a = this.def.attacks;
    // --- aimed spread ----------------------------------------------------
    const spAt = this.nextSpreadAt;
    const telStart = spAt - BOSS_TELEGRAPH_MS;
    if (time >= telStart && time < spAt) {
      this.setTelegraph(this.core, (time - telStart) / BOSS_TELEGRAPH_MS);
    }
    if (time >= spAt) {
      this.clearTelegraph(this.core);
      this.nextSpreadAt = spAt + a.spread.intervalMs;
      const offDegs = [];
      for (let i = 0; i < a.spread.shots; i++) {
        offDegs.push(volleyOffsetDeg(i, a.spread.shots, a.spread.spreadDeg));
      }
      const vels = offsetAimVelocities(
        this.core.x, this.core.y + 20, player.x, player.y, offDegs,
        a.spread.speed);
      for (const vel of vels) {
        // Aimed: the chokepoint clamps the fan into the 60° fair-aim cone.
        this.enemyBullets.fire(this.core.x, this.core.y + 20, vel.vx, vel.vy,
          { aimed: true, sigilHue: this.core.hue });
      }
      playSfxInScene(this.scene, 'shoot');
    }
    // --- splitling brood (the existing splitling pipeline) -----------------
    const slAt = this.nextSplitAt;
    if (time >= slAt - BOSS_TELEGRAPH_MS && time < slAt) {
      this.setTelegraph(this.core,
        (time - (slAt - BOSS_TELEGRAPH_MS)) / BOSS_TELEGRAPH_MS);
    }
    if (time >= slAt) {
      this.clearTelegraph(this.core);
      const anchors = this.anchorPositions(time);
      const hue = alternateHue(this.splitIndex);
      for (let i = 0; i < a.splitlings.count; i++) {
        // Each brood launches from two orbit ports, alternating hue per
        // brood so the player must re-check the match every time.
        const port = anchors[`seg${(this.splitIndex * 2 + i)
          % this.segments.length}`];
        this.scene.enemies.spawnSplitlings(port.x, port.y, hue);
      }
      this.splitIndex += 1;
      this.nextSplitAt = slAt + a.splitlings.intervalMs;
      playSfxInScene(this.scene, 'explosion');
    }
    // --- core hue swap with the colour-warning flash ------------------------
    const sw = a.hueSwap;
    this.coreWarnActive = time >= this.nextSwapAt - sw.warningMs;
    if (time >= this.nextSwapAt) {
      this.coreSwapCount += 1;
      this.core.hue = alternateHue(this.coreSwapCount);
      this.core.baseTint = this.coreLocked()
        ? CORE_LOCKED_TINT
        : this.core.hue;
      this.nextSwapAt += sw.intervalMs;
      this.coreWarnActive = false;
      if (!this.coreLocked()) {
        this.core.setTint(this.core.hue);
        this.scene.enemies.expandRing(
          this.core.x, this.core.y, this.core.hue, 1.8, 240);
        playSfxInScene(this.scene, 'hueFlip');
      }
    } else if (this.coreWarnActive && !this.coreLocked()) {
      // The visible warning: the core strobes white while the player has
      // 700 ms to plan the re-flip (the swap lands when the window ends).
      const on = Math.floor(time / WARN_FLASH_MS) % 2 === 0;
      this.core.setTint(on ? 0xffffff : this.core.hue);
    }
  }

  /** The 400 ms pre-attack flash: a scale swell that snaps white at the end. */
  setTelegraph(part, progress) {
    const p = clamp(progress, 0, 1);
    part.setScale(1 + TELEGRAPH_SWELL * Math.sin(p * Math.PI));
    if (p > 0.7) part.setTintFill(0xffffff);
    else part.setTint(part.baseTint);
  }

  /** Reset a telegraphed part to its resting look. */
  clearTelegraph(part) {
    if (!part.active) return;
    part.setScale(1);
    part.setTint(part.baseTint);
  }

  /**
   * Apply `dmg` to a part (the hue/lock checks live in the caller —
   * scenes/game/boss.js — this is the damage pipeline itself). Fatal pylon
   * hits pop the pylon, the fatal shield hit breaks the shield open, fatal
   * Queen segments pop, and the fatal core hit starts the staged death.
   * @param {Phaser.GameObjects.Sprite} part
   * @param {number} dmg
   * @returns {boolean} whether the damage landed (false = blocked core)
   */
  damagePart(part, dmg) {
    if (!part.active || part.hp <= 0) return false;
    if (this.state === 'dying' || this.state === 'cleared') return false;
    if (part.role === 'core' && this.coreLocked()) return false;
    part.hp -= dmg;
    // v3-M12 damage numbers on every landed boss-part hit (capped, white).
    spawnDamageNumber(this.scene, part.x, part.y, dmg);
    if (part.hp > 0) {
      part.setTintFill(0xffffff);
      this.later(60, () => this.clearTelegraph(part));
      return true;
    }
    if (part.role === 'core') {
      this.beginDeath();
      return true;
    }
    if (this.kind === 'warden') {
      // The shield FALLING is the exposure mechanic, not a kill: no chain.
      this.breakShield();
      return true;
    }
    // v3-M7 hue chain: a boss part kill (pylon or Queen segment) builds
    // the chain like any other kill — the pops below pitch up with the
    // fresh chain (killPylon/killSegment read killPitchSemisOf).
    noteChainKill(this.scene, part.x, part.y);
    // v3-M12: boss-part kills land the same 60 ms hit-stop as tanks.
    startHitStop(this.scene);
    if (this.kind === 'hiveQueen') {
      this.killSegment(part);
      return true;
    }
    if (this.kind === 'eclipse') {
      // An orb's fall: its own hue burst (the merge takes over once the
      // phase check opens phase 2 — runEclipse/mergeEclipse).
      killEclipseOrb(this, part);
      return true;
    }
    if (this.kind === 'loom') {
      // The frame only ever falls to cuts (direct shots spark off it in
      // scenes/game/boss.js); when it does, it SHATTERS (the enrage).
      shatterLoomFrame(this, part);
      return true;
    }
    if (this.kind === 'mirror') {
      // The shield FALLING is the exposure mechanic, not a kill: it
      // SHATTERS and the gem core wakes (no chain, the Warden's rule).
      shatterMirrorShield(this, part);
      return true;
    }
    if (this.kind === 'coil') {
      // A body segment pops; when the one behind the head falls, the
      // head's lock breaks with it (killCoilSegment → unlockCoilHead).
      killCoilSegment(this, part);
      return true;
    }
    if (this.kind === 'conductor') {
      // The score shield FALLING is the exposure mechanic, not a kill: it
      // SNAPS and the baton core wakes (no chain, the Warden's rule).
      shatterConductorShield(this, part);
      return true;
    }
    this.killPylon(part);
    return true;
  }

  /** Pop a Twin Gate pylon: hue-tinted burst + ring + shake, core unlock. */
  killPylon(part) {
    const en = this.scene.enemies;
    en.fx.setParticleTint(part.hue);
    explodeCapped(this.scene, en.fx, 28, part.x, part.y);
    en.embers.setParticleTint(part.hue);
    explodeCapped(this.scene, en.embers, 8, part.x, part.y);
    en.expandRing(part.x, part.y, part.hue, 3.6, 320);
    playSfxInScene(this.scene, 'explosion', killPitchSemisOf(this.scene));
    this.scene.shake(140, 0.006);
    this.scene.tweens.killTweensOf(part);
    part.destroy();
    this.lastPylonHue = part.hue;
    if (!this.coreLocked()) this.unlockCore();
  }

  /**
   * The Warden's shield fell: the hue-less core is EXPOSED for
   * BOSS_SHIELD_EXPOSURE_MS (any hue hurts it), the arc goes dark, and
   * restoreShield() brings it back recolored at full hp.
   */
  breakShield() {
    const sh = this.shield;
    this.exposed = true;
    this.exposureEndsAt = this.scene.time.now + this.def.shield.exposureMs;
    const en = this.scene.enemies;
    en.fx.setParticleTint(sh.hue);
    explodeCapped(this.scene, en.fx, 26, sh.x, sh.y);
    en.expandRing(sh.x, sh.y, sh.hue, 4.2, 360);
    playSfxInScene(this.scene, 'explosion');
    this.scene.shake(160, 0.007);
    sh.setVisible(false);
    sh.rotation = 0;
    // The core wakes: bright white reads as "hit me, any hue".
    this.core.baseTint = 0xffffff;
    this.core.setTint(0xffffff);
    en.expandRing(this.core.x, this.core.y, 0xffffff, 2.2, 280);
  }

  /**
   * The exposure window ended: the shield recolors (cycle 0 again) and
   * resumes at FULL hp — DESIGN's break → expose → repeat rhythm.
   * @param {number} time scene time in ms
   */
  restoreShield(time) {
    this.exposed = false;
    this.exposureEndsAt = null;
    const sh = this.shield;
    sh.hp = sh.maxHp;
    sh.setVisible(true);
    this.shieldCycle = 0;
    sh.hue = shieldCycleHue(0);
    sh.baseTint = sh.hue;
    sh.setTint(sh.hue);
    this.shieldCycleAt = time + this.def.shield.cycleMs;
    this.core.baseTint = CORE_LOCKED_TINT;
    this.core.setTint(CORE_LOCKED_TINT);
    const en = this.scene.enemies;
    en.expandRing(sh.x, sh.y, sh.hue, 3.0, 300);
  }

  /** Pop a Hive Queen armour segment; the last one weak-points the core. */
  killSegment(part) {
    const en = this.scene.enemies;
    en.fx.setParticleTint(part.hue);
    explodeCapped(this.scene, en.fx, 16, part.x, part.y);
    en.embers.setParticleTint(part.hue);
    explodeCapped(this.scene, en.embers, 5, part.x, part.y);
    // The destroyed segment opens a weak point: a bright ring where the
    // port was, in the segment's own hue.
    en.expandRing(part.x, part.y, part.hue, 2.6, 260);
    playSfxInScene(this.scene, 'explosion', killPitchSemisOf(this.scene));
    this.scene.shake(90, 0.004);
    this.scene.tweens.killTweensOf(part);
    part.destroy();
    if (!this.coreLocked()) this.unlockQueenCore();
  }

  /**
   * Both... every armour piece down: the Queen's core wakes in its current
   * swapped hue — only shots of that hue can now hurt it, and the swap
   * clock keeps turning (re-flip or stop damaging).
   */
  unlockQueenCore() {
    this.core.baseTint = this.core.hue;
    this.core.setTint(this.core.hue);
    const en = this.scene.enemies;
    en.expandRing(this.core.x, this.core.y, this.core.hue, 3.2, 320);
  }

  /**
   * Twin Gate: both pylons down — the core wakes up and INHERITS the hue
   * of the last pylon killed; only shots of that hue can now hurt it.
   */
  unlockCore() {
    this.core.hue = this.lastPylonHue ?? HUE_MAGENTA;
    this.core.baseTint = this.core.hue;
    this.core.clearTint();
    this.core.setTint(this.core.hue);
    const en = this.scene.enemies;
    en.expandRing(this.core.x, this.core.y, this.core.hue, 2.4, 300);
  }

  /**
   * The core died: sweep the screen of enemy bullets (fair — the fight is
   * over), send any Hive Queen splitlings home, run the 500 ms slow-mo
   * beat, the staged ~800 ms explosions, then the payout (shard shower +
   * score) and finally mark the wave clearable.
   */
  beginDeath() {
    this.state = 'dying';
    // v4-M12: the victory sting lands the moment the core dies — in the
    // key of the boss theme still playing; the sector music returns at the
    // next bar line once the wave clears (syncMusic's bossDown path).
    // Attract/demo backdrops stay silent.
    if (!this.scene.attract) playSting('victory');
    this.coreWarnActive = false;
    this.volleyQueue.length = 0;
    // v5-M8 t2: each boss dies with its OWN effect on top of the staged
    // explosions — the eclipse's dual implosion, the loom's whole weave
    // snapping at once.
    if (this.kind === 'eclipse') eclipseDeathFlourish(this);
    if (this.kind === 'loom') loomDeathFlourish(this);
    if (this.kind === 'mirror') mirrorDeathFlourish(this);
    if (this.kind === 'coil') coilDeathFlourish(this);
    if (this.kind === 'conductor') conductorDeathFlourish(this);
    // v4-M11: the fight is over — every telegraph lane goes with it.
    for (const lane of this.sweepLanes) {
      if (lane.gfx && lane.gfx.active) lane.gfx.destroy();
      if (lane.glyph && lane.glyph.active) lane.glyph.destroy();
    }
    this.sweepLanes = [];
    for (const b of [...this.scene.enemyBullets.group.getChildren()]) {
      if (b.active) b.destroy();
    }
    if (this.kind === 'hiveQueen') {
      // The brood is done the moment the Queen is: fly them off so the
      // wave-clear gate (formation empty) is not held by stragglers.
      for (const e of [...this.scene.enemies.group.getChildren()]) {
        if (e.active && e.type === 'splitling') this.scene.enemies.beginReturn(e);
      }
    }
    // Slow-mo beat: physics time scale only — the loop clock (and every
    // timestamp) keeps normal time, so nothing else shifts. Arcade's
    // world.timeScale is INVERTED (1 normal, 2 half speed) and
    // BOSS_SLOWMO_SCALE is a fraction of normal speed, so apply 1/fraction.
    this.scene.physics.world.timeScale = 1 / BOSS_SLOWMO_SCALE;
    this.later(BOSS_SLOWMO_MS, () => {
      if (this.scene.sys.isActive()) this.scene.physics.world.timeScale = 1;
    });
    // Staged explosions across BOSS_DEATH_MS around the core.
    const cx = this.core.x;
    const cy = this.core.y;
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      this.later((BOSS_DEATH_MS / steps) * i, () => {
        if (!this.scene.sys.isActive()) return;
        // Cosmetic randomness only (like camera shake): stays off the seeded
        // determinism channels.
        const ox = cx + (Math.random() * 2 - 1) * 52;
        const oy = cy + (Math.random() * 2 - 1) * 44;
        const hue = i % 2 === 0 ? HUE_MAGENTA : HUE_CYAN;
        const en = this.scene.enemies;
        en.fx.setParticleTint(hue);
        explodeCapped(this.scene, en.fx, 16, ox, oy);
        en.expandRing(ox, oy, hue, 2.2, 260);
        playSfxInScene(this.scene, 'explosion');
        this.scene.shake(110, 0.005);
      });
    }
    // The final detonation + payout, then the wave-clear handoff.
    this.later(BOSS_DEATH_MS + 100, () => this.payOut());
    this.later(BOSS_DEATH_MS + 600, () => this.finish());
  }

  /** The payout (DESIGN v3-M6): a shower of shards + the score bonus. */
  payOut() {
    if (!this.scene.sys.isActive()) return;
    // v3-M12: the FINAL blast gets its own 500 ms slow-mo beat (DESIGN
    // v3-M12 "boss death = staged explosions + 500 ms slow-mo") — the
    // opening impact already played one in beginDeath; finish() (500 ms
    // later) restores timeScale, so the two beats never overlap. A live
    // hit-stop composes fine: hit-stop pauses the physics world, this only
    // scales its time, and no hit-stop can arm while 'dying' (damagePart
    // refuses hits in that state). world.timeScale is INVERTED (1 normal,
    // 2 half speed): apply 1 / BOSS_SLOWMO_SCALE.
    this.scene.physics.world.timeScale = 1 / BOSS_SLOWMO_SCALE;
    const { shards, score } = this.def.payout;
    const cx = this.core.x;
    const cy = this.core.y;
    for (let i = 0; i < shards; i++) {
      const a = (i / shards) * Math.PI * 2;
      const r = 24 + (i % 4) * 18;
      this.scene.shardPickups.spawn(
        cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7, 1);
    }
    this.scene.score += score;
    this.scene.scoreText.setText(`SCORE ${this.scene.score}`);
    // A white flash rings the dying core as the last beat lands.
    const ring = this.scene.add.image(cx, cy, 'ring')
      .setTint(0xffffff).setDepth(6).setScale(1).setAlpha(1);
    this.scene.tweens.add({
      targets: ring, scale: 9, alpha: 0, duration: 420,
      ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
    });
    // v3-M11: the ONE flashing door — Reduced Flashing suppresses it.
    this.scene.flash(180, 255, 255, 255);
    // v4-M9: the long celebratory buzz lands with the final blast — the
    // moment the boss defeat completes (pure gate: demo/hidden/setting).
    haptic(this.scene, 'bossKill');
    if (this.core.active) this.core.destroy();
    // Any part still standing (an unbroken Warden shield, leftover Queen
    // segments, the loom's frame, the eclipse's merged-orb sockets) falls
    // with the boss.
    for (const part of this.allParts()) {
      if (part && part !== this.core && part.active) part.destroy();
    }
    for (const glow of this.glows) {
      if (glow.bossGlowFor && !glow.bossGlowFor.active) glow.destroy();
    }
    this.glows = this.glows.filter((g) => g.active);
    this.hideBar();
  }

  /** The death sequence is over: the wave-clear flow may proceed. */
  finish() {
    if (!this.scene.sys.isActive()) return;
    this.scene.physics.world.timeScale = 1;
    this.state = 'cleared';
    this.cleared = true;
    this.destroy();
  }

  /** Schedule a delayedCall and remember it (destroy() cancels the rest). */
  later(ms, fn) {
    const t = this.scene.time.delayedCall(ms, fn);
    this.timers.push(t);
    return t;
  }

  /**
   * Autopilot targets: the damageable parts. Warden: the shield with its
   * CURRENT hue, or the hue-less exposed core (hue-blind firing allowed).
   * Queen: the living segments in their hues, plus the core once exposed.
   * Twin Gate: the pylons, core excluded while locked.
   */
  targets() {
    const out = [];
    if (this.kind === 'warden') {
      if (this.exposed) {
        out.push({ x: this.core.x, hue: null, shielded: false });
      } else if (this.shield.active && this.shield.hp > 0) {
        out.push({ x: this.core.x, hue: this.shield.hue, shielded: false });
      }
      return out;
    }
    if (this.kind === 'eclipse') {
      // The FRONT orb is the only damageable part (the pass-through rule
      // is the mechanic); the merged core joins once it wakes.
      const front = eclipseFrontOrb(this);
      if (front) out.push({ x: front.x, hue: front.hue, shielded: false });
      if (!this.coreLocked()) {
        out.push({ x: this.core.x, hue: this.core.hue, shielded: false });
      }
      return out;
    }
    if (this.kind === 'loom') {
      // The exposed core is the target; while it is locked the autopilot
      // aims at the thread hues — matching shots are what CUT threads,
      // so demo mode weaves its way to the core on its own.
      if (this.exposed) {
        out.push({ x: this.core.x, hue: null, shielded: false });
      } else {
        const field = playfieldOf(this.scene);
        for (const th of this.threads) {
          if (!th.cut) out.push({ x: field.cx, hue: th.hue, shielded: false });
        }
      }
      return out;
    }
    if (this.kind === 'mirror' || this.kind === 'conductor') {
      // The shield with its CURRENT hue; once it falls, the hue-less
      // core (the baton) is the target and any hue lands. (Mirror's
      // wrong-hue REFLECTION is the mirror's own exception.)
      if (this.shield.active && this.shield.hp > 0) {
        out.push({ x: this.shield.x, hue: this.shield.hue, shielded: false });
      } else if (this.core.active && this.core.hp > 0) {
        out.push({ x: this.core.x, hue: null, shielded: false });
      }
      return out;
    }
    if (this.kind === 'coil') {
      // The body's segments in their hues; the head joins once its lock
      // breaks (hue-less — any hue lands).
      for (const seg of this.segments) {
        if (seg.active && seg.hp > 0) {
          out.push({ x: seg.x, hue: seg.hue, shielded: false });
        }
      }
      if (!this.coreLocked()) {
        out.push({ x: this.core.x, hue: null, shielded: false });
      }
      return out;
    }
    if (this.kind === 'hiveQueen') {
      for (const seg of this.segments) {
        if (seg.active && seg.hp > 0) {
          out.push({ x: seg.x, hue: seg.hue, shielded: false });
        }
      }
      if (!this.coreLocked()) {
        out.push({ x: this.core.x, hue: this.core.hue, shielded: false });
      }
      return out;
    }
    for (const part of [this.left, this.right, this.core]) {
      if (!part || !part.active || part.hp <= 0) continue;
      if (part.role === 'core' && this.coreLocked()) continue;
      out.push({ x: part.x, hue: part.hue, shielded: false });
    }
    return out;
  }

  // --- health bar (pinned under the HUD, resized by layoutViewport) -----

  /** Build the bar graphics + label; positioned by layoutBar(). */
  buildBar() {
    this.barGfx = this.scene.add.graphics().setDepth(10);
    // v5-M8: the NAME above the bar carries the loop suffix from wave 45
    // on ("HIVE QUEEN II") — the SAME pure rule (bossNameForWave) as the
    // WARNING card, so name and hp always agree. (v5-M3's "+60%" loop
    // marker is superseded by the Roman suffix; the hp math is unchanged.)
    const name = bossNameForWave(this.wave ?? 0) ?? this.def.name;
    this.barLabel = this.scene.add.text(0, 0, name, {
      fontFamily: 'monospace',
      fontSize: '12px',
      fontStyle: 'bold',
      color: '#eafeff',
    }).setOrigin(0.5, 1).setDepth(10);
    this.layoutBar();
  }

  /** The bar's rect for the current playfield (shared by draw + layout). */
  barRect() {
    const field = playfieldOf(this.scene);
    const width = Math.min(340, field.width - 80);
    return { x: field.cx - width / 2, y: field.y + 48, width, height: 10 };
  }

  /** Re-anchor the bar + label against the current playfield (resize). */
  layoutBar() {
    if (!this.barGfx) return;
    const r = this.barRect();
    this.barLabel.setPosition(r.x + r.width / 2, r.y - 4);
    this.drawBar();
  }

  /**
   * The bar's segments per boss, PHASE-GROUPED so each phase's section is
   * one contiguous stretch of the bar (v5-M8 pips sit on the section
   * boundaries): Twin Gate pylons then core, Warden shield then core,
   * Queen 4 segment pips then core (DESIGN: the segments show in the bar).
   * Each entry sizes by max hp and colors by part.
   */
  barSegments() {
    if (this.kind === 'warden') {
      return [
        { part: this.shield, color: this.shield.hue ?? HUE_MAGENTA },
        { part: this.core, color: 0xffffff },
      ];
    }
    if (this.kind === 'hiveQueen') {
      return [
        ...this.segments.map((seg) => ({ part: seg, color: seg.hue })),
        { part: this.core, color: this.core.hue ?? 0xffffff },
      ];
    }
    if (this.kind === 'eclipse') {
      return [
        { part: this.orbs[0], color: HUE_MAGENTA },
        { part: this.orbs[1], color: HUE_CYAN },
        { part: this.core, color: this.core.hue ?? 0xffffff },
      ];
    }
    if (this.kind === 'loom') {
      return [
        { part: this.frame, color: 0xd9b45c },
        { part: this.core, color: 0xffffff },
      ];
    }
    if (this.kind === 'mirror' || this.kind === 'conductor') {
      return [
        { part: this.shield, color: this.shield.hue ?? HUE_MAGENTA },
        { part: this.core, color: 0xffffff },
      ];
    }
    if (this.kind === 'coil') {
      return [
        ...this.segments.map((seg) => ({ part: seg, color: seg.hue })),
        { part: this.core, color: 0xffffff },
      ];
    }
    return [
      { part: this.left, color: HUE_MAGENTA },
      { part: this.right, color: HUE_CYAN },
      { part: this.core, color: this.core.hue ?? 0xffffff },
    ];
  }

  /**
   * v5-M8: the phase pip positions in SCREEN x — where each pip is drawn
   * on the bar (one per phase boundary). Exposed for the e2e specs.
   * @returns {number[]} ascending x positions, empty without pips
   */
  phasePipXs() {
    const r = this.barRect();
    return this.phasePips.map((b) => r.x + r.width * b);
  }

  /**
   * Redraw the segmented health bar: total boss hp across the parts, each
   * segment sized by its max hp and filled by its current hp — pylons and
   * segments in their hues, the core in its own (dim gray while it is
   * still locked). Dead segments stay as empty sockets so the bar's total
   * width never jumps mid-fight. v5-M8 layers the PHASE system on top: a
   * PIP at each phase boundary (lit once its phase opens), and the current
   * phase's SECTION underlined + swelling during the beat — "the bar's
   * next section lights up".
   */
  drawBar() {
    if (!this.barGfx || this.state === 'cleared') return;
    const r = this.barRect();
    const g = this.barGfx;
    g.clear();
    // Socket.
    g.fillStyle(0x05010f, 0.7);
    g.fillRect(r.x - 2, r.y - 2, r.width + 4, r.height + 4);
    g.lineStyle(1, 0x9aa0b4, 0.6);
    g.strokeRect(r.x - 2, r.y - 2, r.width + 4, r.height + 4);
    const segments = this.barSegments();
    const totalMax = segments.reduce((sum, s) => sum + s.part.maxHp, 0);
    let x = r.x;
    for (const seg of segments) {
      const part = seg.part;
      const segW = (r.width * part.maxHp) / totalMax;
      const alive = part.active && part.hp > 0;
      const locked = part.role === 'core' && this.coreLocked();
      const frac = alive ? Math.max(0, part.hp) / part.maxHp : 0;
      g.fillStyle(seg.color, alive ? (locked ? 0.25 : 0.9) : 0.12);
      if (frac > 0) {
        g.fillRect(x, r.y, segW * frac, r.height);
      }
      x += segW;
    }
    this.drawPhaseOverlay(g, r, x);
  }

  /**
   * v5-M8: the phase overlay on top of the segments — the pip ticks at
   * each boundary (bright once the phase opened, dim gray before it) and
   * the CURRENT phase's section: a steady underline plus, during the beat,
   * a smooth alpha swell over the section (a light-up, never a strobe).
   * @param {Phaser.GameObjects.Graphics} g the bar graphics
   * @param {object} r the bar rect
   * @param {number} endX the bar's right edge (accumulated segment width)
   */
  drawPhaseOverlay(g, r, endX) {
    const pips = this.phasePips;
    if (!pips.length) return;
    // The current phase's section: between its bounding pips (phase 0 runs
    // from the left end; the last phase ends at the bar's right edge).
    const left = this.phase === 0
      ? r.x
      : r.x + r.width * pips[Math.min(this.phase, pips.length) - 1];
    const right = this.phase < pips.length
      ? r.x + r.width * pips[this.phase]
      : endX;
    // Beat swell: one slow sine rise-and-fall over BOSS_PHASE_BEAT_MS —
    // the section "lights up" as the phase lands (smooth, Reduced safe).
    let swell = 0;
    if (this.phaseGlowAt !== null) {
      const p = (this.scene.time.now - this.phaseGlowAt) / BOSS_PHASE_BEAT_MS;
      swell = p >= 0 && p < 1 ? Math.sin(p * Math.PI) : 0;
    }
    if (this.phase > 0 && right > left) {
      g.fillStyle(0xffffff, 0.10 + 0.30 * swell);
      g.fillRect(left, r.y, right - left, r.height);
      g.lineStyle(2, 0xffffff, 0.55 + 0.45 * swell);
      g.lineBetween(left, r.y + r.height + 3, right, r.y + r.height + 3);
    }
    // The pips: one tick per phase boundary, lit once its phase opened.
    pips.forEach((b, i) => {
      const px = r.x + r.width * b;
      const lit = this.phase >= i + 1;
      g.fillStyle(lit ? 0xffffff : 0x9aa0b4, lit ? 0.95 : 0.5);
      g.fillRect(px - 1, r.y - 4, 2, r.height + 8);
    });
  }

  /** Fade the bar out of existence at the end of the death sequence. */
  hideBar() {
    if (!this.barGfx) return;
    this.scene.tweens.add({
      targets: [this.barGfx, this.barLabel],
      alpha: 0,
      duration: 250,
      onComplete: () => {
        if (this.barGfx) { this.barGfx.destroy(); this.barGfx = null; }
        if (this.barLabel) { this.barLabel.destroy(); this.barLabel = null; }
      },
    });
  }

  /** Keep the glows riding their parts (pulsing, additive; the phase beat
   * swells them with ONE slow sine — a glow, never a strobe). */
  updateGlow(time) {
    // v5-M8: the beat's glow swell (0 → 1 → 0 over BOSS_PHASE_BEAT_MS).
    let beat = 0;
    if (this.phaseGlowAt !== null) {
      const p = (time - this.phaseGlowAt) / BOSS_PHASE_BEAT_MS;
      if (p < 0 || p >= 1) this.phaseGlowAt = null;
      else beat = Math.sin(p * Math.PI);
    }
    for (const glow of this.glows) {
      const part = glow.bossGlowFor;
      if (!part || !part.active) {
        glow.setVisible(false);
        continue;
      }
      glow.setVisible(true);
      glow.setPosition(part.x, part.y);
      glow.setAlpha(0.22 + 0.1 * Math.sin(time / 320 + part.x * 0.01)
        + 0.45 * beat);
      glow.setScale(2.4 + 1.2 * beat);
      if (glow.tintTopLeft !== part.baseTint) glow.setTint(part.baseTint);
    }
  }

  /** Resize safety: re-anchor the bar (parts re-anchor every frame anyway). */
  relayout() {
    this.layoutBar();
  }

  /** Tear everything down (called by finish(); safe to call twice). */
  destroy() {
    this.phaseGlowAt = null;
    for (const t of this.timers) {
      if (t && !t.removed) t.remove(false);
    }
    this.timers = [];
    if (this.columnGfx && this.columnGfx.active) this.columnGfx.destroy();
    this.columnGfx = null;
    // v5-M8 t2: the loom's shuttle telegraph dies with the boss; its
    // threads ride the enemy-bullet pool (beginDeath already swept it).
    if (this.shuttleGfx && this.shuttleGfx.active) this.shuttleGfx.destroy();
    this.shuttleGfx = null;
    this.shuttleEvent = null;
    this.threads = [];
    // v5-M8 t3: the mirror's hue telegraph ring dies with the boss.
    if (this.mirrorGfx && this.mirrorGfx.active) this.mirrorGfx.destroy();
    this.mirrorGfx = null;
    this.mirrorHueTel = { active: false, progress: 0, nextHue: null };
    // v5-M8 t4: the conductor's metronome ring dies with the boss.
    if (this.conductorGfx && this.conductorGfx.active) {
      this.conductorGfx.destroy();
    }
    this.conductorGfx = null;
    // v4-M11: the sweep lanes (graphics + glyphs) die with the boss.
    for (const lane of this.sweepLanes) {
      if (lane.gfx && lane.gfx.active) lane.gfx.destroy();
      if (lane.glyph && lane.glyph.active) lane.glyph.destroy();
    }
    this.sweepLanes = [];
    for (const glow of this.glows) {
      if (glow.active) glow.destroy();
    }
    this.glows = [];
    if (this.barGfx && this.barGfx.active) this.barGfx.destroy();
    if (this.barLabel && this.barLabel.active) this.barLabel.destroy();
    this.barGfx = null;
    this.barLabel = null;
  }
}
