// v5-M8 Task 3: MIRROR SENTINEL (DESIGN "v5-M8" boss 3). A crystal shield
// in FRONT of the core REFLECTS wrong-hue shots back down at the player as
// SLOW, dodgeable bullets — the hue rule's one honest exception (wrong-hue
// normally passes through; this shield turns them into threats) — while
// MATCHING hits crack it (12 hp). The shield's hue changes on a 700 ms
// telegraph (the rim glows the NEXT hue for the whole window). The core
// (24 hp) is locked gray while the shield lives and exposed the moment the
// shield falls. Phases (pure rules in src/logic/v5bosses.js): 0 shielded
// → 1 CRACKED (the first crack: the hue cycle speeds up) → 2 core. Every
// attack telegraphs ≥ 400 ms; the reflected bullets run at
// MIRROR_REFLECT_SPEED (< 150), so a safe spot is reachable at 390×844.
import { clamp } from '../logic/layout.js';
import { playfieldOf } from '../ui/viewport.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { noteWrongHueTouch } from '../scenes/game/chain.js';
import { explodeCapped } from '../logic/particleCap.js';
import {
  radialAngles, radialOffsetDeg, volleyOffsetDeg, offsetAimVelocities,
  BOSS_TELEGRAPH_MS, partHpFor,
} from '../logic/bosses.js';
import {
  MIRROR_HUE_TELEGRAPH_MS, MIRROR_REFLECT_SPEED, MIRROR_MAX_REFLECTS,
  mirrorShieldHue, mirrorShieldCycleMs, mirrorReflectVelocity,
  mirrorHueTelegraph,
} from '../logic/v5bosses.js';

// The white the exposed core and the crystal shatter glow in (never a
// strobe — one smooth swell, Reduced-Flashing safe).
const CRYSTAL_WHITE = 0xeafcff;
// The locked-core gray (the same inert read every locked core uses).
const CORE_LOCKED_TINT = 0x9aa0b4;

/**
 * Build the mirror textures (white bases, tinted at runtime):
 * - bossMirrorShield: a faceted crystal plate — a wide hexagonal prism
 *   with facet ridges and a bright spine (clearly a shield, not a body).
 * - bossMirrorCore: a cut gem — an octagonal cabochon with a bright table
 *   facet and dark pavilion lines.
 * @param {Phaser.Scene} scene
 */
export function buildMirrorTextures(scene) {
  if (scene.textures.exists('bossMirrorShield')
      && scene.textures.exists('bossMirrorCore')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Shield: 190x72 — a faceted crystal plate.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(20, 36); // left point
  g.lineTo(52, 8);
  g.lineTo(138, 8);
  g.lineTo(170, 36); // right point
  g.lineTo(138, 64);
  g.lineTo(52, 64);
  g.closePath();
  g.fillPath();
  // Facet ridges (dark grooves the hue tint reads through).
  g.fillStyle(0x000000, 0.32);
  g.fillTriangle(20, 36, 52, 8, 66, 36);
  g.fillTriangle(170, 36, 138, 8, 124, 36);
  g.fillRect(66, 32, 58, 8); // the spine groove
  g.fillStyle(0xffffff, 1);
  g.fillRect(70, 20, 50, 4); // a bright facet band above the spine
  g.generateTexture('bossMirrorShield', 190, 72);
  // Core: 88x88 — a cut gem.
  g.clear();
  const c = 44;
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(c, 4);
  g.lineTo(c + 28, 16);
  g.lineTo(c + 40, c);
  g.lineTo(c + 28, c + 28);
  g.lineTo(c, c + 40);
  g.lineTo(c - 28, c + 28);
  g.lineTo(c - 40, c);
  g.lineTo(c - 28, 16);
  g.closePath();
  g.fillPath();
  // Pavilion lines from the table to the rim.
  g.lineStyle(4, 0x000000, 0.35);
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * 14, c + Math.sin(a) * 14);
    g.lineTo(c + Math.cos(a) * 36, c + Math.sin(a) * 36);
    g.strokePath();
  }
  g.fillStyle(0xffffff, 1);
  g.fillCircle(c, c, 12); // the bright table facet
  g.generateTexture('bossMirrorCore', 88, 88);
  g.destroy();
}

/**
 * Build the mirror's parts: the crystal shield (its CURRENT hue — only a
 * matching shot cracks it; wrong-hue shots REFLECT) + the gem core (locked
 * gray and hue-less while the shield lives, hue-less white when exposed —
 * any hue lands).
 * @param {import('./Boss.js').default} boss
 * @param {(role: string, texture: string, type: string) => Phaser.GameObjects.Sprite} makePart
 * @param {number} loopScale the full hp multiplier
 */
export function buildMirror(boss, makePart, loopScale) {
  const def = boss.def;
  boss.shield = makePart('shield', 'bossMirrorShield', 'bossShield');
  boss.shield.hue = mirrorShieldHue(0);
  boss.shield.baseTint = boss.shield.hue;
  boss.shield.setTint(boss.shield.hue);
  boss.shield.setAlpha(0.95);
  boss.shield.maxHp = boss.shield.hp = partHpFor(def.shield.hp, loopScale);
  boss.core = makePart('core', 'bossMirrorCore', 'bossCore');
  // The core has NO hue: locked gray while the shield lives, then white
  // and open to ANY hue (the shield's fall is the mechanic).
  boss.core.hue = null;
  boss.core.baseTint = CORE_LOCKED_TINT;
  boss.core.setTint(CORE_LOCKED_TINT);
  boss.core.maxHp = boss.core.hp = partHpFor(def.core.hp, loopScale);
  // Hue-cycle state (loop clocks, pause-shifted) + the telegraph read the
  // e2e specs assert on.
  boss.shieldCycle = 0;
  boss.shieldCycleAt = null; // armed in spawn()'s schedule
  boss.mirrorHueTel = { active: false, progress: 0, nextHue: null };
  boss.mirrorGfx = boss.scene.add.graphics().setDepth(1);
  boss.fanIndex = 0;
  boss.radialIndex = 0;
}

/**
 * The mirror's anchor positions: the core sways high in the field; the
 * crystal plate rides in FRONT of it (between the core and the player —
 * the shots the player fires meet the shield first). Resize-safe.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @returns {Object<string, {x: number, y: number}>}
 */
export function mirrorAnchors(boss, time) {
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
    core: { x: cx, y: coreY },
    shield: { x: cx, y: coreY + L.shieldOffsetY },
  };
}

/**
 * The mirror's per-frame logic (state 'fighting'): the shield hue cycle
 * (recolor on its deadline, cycle length from the phase — the cracked
 * phase runs faster) and the 700 ms NEXT-hue telegraph (a rim ring in the
 * incoming hue, swelling with the window). Held across a phase beat — the
 * beat defers the recolor deadline with every other clock. No rng: the
 * cycle is a pure deadline chain, ?seed=-deterministic by construction.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
export function runMirror(boss, time) {
  const sh = boss.shield;
  if (!sh.active || sh.hp <= 0) {
    boss.mirrorHueTel = { active: false, progress: 0, nextHue: null };
    if (boss.mirrorGfx && boss.mirrorGfx.active) boss.mirrorGfx.clear();
    return;
  }
  // The recolor clock: land every overdue change (a pause can only shift
  // the deadline, never skip a hue — the while loop steps one at a time).
  while (boss.shieldCycleAt !== null && time >= boss.shieldCycleAt) {
    boss.shieldCycle += 1;
    sh.hue = mirrorShieldHue(boss.shieldCycle);
    sh.baseTint = sh.hue;
    sh.setTint(sh.hue);
    boss.shieldCycleAt = time + mirrorShieldCycleMs(boss.phase);
  }
  // The telegraph: the whole 700 ms window draws a rim ring in the INCOMING
  // hue, swelling with the window (one steady growth — never a strobe).
  const tel = mirrorHueTelegraph(time, boss.shieldCycleAt,
    MIRROR_HUE_TELEGRAPH_MS);
  const nextHue = mirrorShieldHue(boss.shieldCycle + 1);
  boss.mirrorHueTel = { active: tel.active, progress: tel.progress,
    nextHue: tel.active ? nextHue : null };
  drawHueTelegraph(boss, time, nextHue, tel);
}

/**
 * The hue telegraph's visual: a stroked ring in the NEXT hue around the
 * shield plate, alpha swelling with the telegraph progress (steady, slow —
 * Reduced-Flashing safe), plus the plate's own alpha breathing a shade
 * brighter as the window closes.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @param {number} nextHue the incoming hue
 * @param {{active: boolean, progress: number}} tel
 */
function drawHueTelegraph(boss, time, nextHue, tel) {
  const g = boss.mirrorGfx;
  if (!g || !g.active) return;
  g.clear();
  const sh = boss.shield;
  if (!tel.active) {
    sh.setAlpha(0.95);
    return;
  }
  const p = clamp(tel.progress, 0, 1);
  g.lineStyle(3, nextHue, 0.35 + 0.5 * p);
  g.strokeRoundedRect(sh.x - 100, sh.y - 42, 200, 84, 18);
  // The plate breathes gently toward the incoming hue's brightness.
  sh.setAlpha(0.95 + 0.05 * Math.sin(time / 140) * p + 0.04 * p);
}

/**
 * THE REFLECT (DESIGN, the hue rule's one honest exception): a WRONG-hue
 * player shot that touches the living shield does not pass through — it
 * REFLECTS back down at the player as a SLOW bullet (MIRROR_REFLECT_SPEED,
 * under the fair ceiling) aimed through the fair-aim chokepoint. The
 * player shot is spent; the touch still counts against the hue chain
 * (unless the bullet is chain-exempt). Called from the bullet-vs-boss
 * wiring (scenes/game/boss.js). Pure-ish: the velocity math is
 * mirrorReflectVelocity in src/logic/v5bosses.js.
 * @param {import('./Boss.js').default} boss
 * @param {Phaser.GameObjects.Sprite} bullet the player's shot
 */
export function reflectMirrorShot(boss, bullet) {
  const sh = boss.shield;
  const player = boss.scene.player;
  // The chain: a bare wrong-hue touch breaks it (chain-exempt bullets —
  // the same exemptions as the pass-through rule — do not).
  if (!bullet.chainSafe && player) {
    noteWrongHueTouch(boss.scene, bullet, false);
  }
  // The crystal drinks the shot: a spark in the shield's hue.
  const en = boss.scene.enemies;
  en.fx.setParticleTint(sh.hue);
  explodeCapped(boss.scene, en.fx, 6, bullet.x, bullet.y);
  playSfxInScene(boss.scene, 'mirrorReflect');
  bullet.destroy();
  if (!player) return;
  // v5-M8 review fix: a COUNT cap on reflections — sustained wrong-hue
  // fire used to stack 15–20 slow aimed bullets at once. Past the cap the
  // shield still drinks the shot (spark above) but throws nothing back.
  let live = 0;
  for (const b of boss.enemyBullets.group.getChildren()) {
    if (b.active && b.mirrorReflect === true) live += 1;
  }
  if (live >= MIRROR_MAX_REFLECTS) return;
  // The reflected threat: slow, aimed at the player (the chokepoint keeps
  // it inside the fair-aim cone), tagged for the e2e fairness check.
  const vel = mirrorReflectVelocity(sh.x, sh.y + 30, player.x, player.y,
    MIRROR_REFLECT_SPEED);
  const rb = boss.enemyBullets.fire(sh.x, sh.y + 30, vel.vx, vel.vy,
    { aimed: true, sigilHue: sh.hue });
  if (rb) rb.mirrorReflect = true;
}

/**
 * The mirror's attacks (state 'fighting', not during a phase beat):
 * - the FAN: the front's (shield, then core's) aimed 3-shot — the
 *   fair-aim cone keeps it dodgeable at 390 wide; phase 1 (cracked)
 *   tightens its cadence;
 * - the RADIAL (phase 2, the core exposed): a slow 8-way ring off the
 *   core with a rotating offset — wide gaps, half the Twin Gate's speed.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @param {import('../entities/Player.js').default} player
 */
export function runMirrorAttacks(boss, time, player) {
  const a = boss.def.attacks;
  const shieldUp = boss.shield.active && boss.shield.hp > 0;
  const front = shieldUp ? boss.shield : boss.core;
  // --- the aimed fan --------------------------------------------------------
  const fanInterval = boss.phase >= 1
    ? Math.round(a.fan.intervalMs * 0.73) : a.fan.intervalMs;
  const telStart = boss.nextFanAt - BOSS_TELEGRAPH_MS;
  if (time >= telStart && time < boss.nextFanAt) {
    boss.setTelegraph(front, (time - telStart) / BOSS_TELEGRAPH_MS);
  }
  if (time >= boss.nextFanAt) {
    boss.clearTelegraph(front);
    boss.nextFanAt = boss.nextFanAt + fanInterval;
    const hue = shieldUp ? boss.shield.hue : null;
    const offDegs = [];
    for (let i = 0; i < a.fan.shots; i += 1) {
      offDegs.push(volleyOffsetDeg(i, a.fan.shots, a.fan.spreadDeg));
    }
    const vels = offsetAimVelocities(front.x, front.y + 26,
      player.x, player.y, offDegs, a.fan.speed);
    for (const vel of vels) {
      boss.enemyBullets.fire(front.x, front.y + 26, vel.vx, vel.vy,
        { aimed: true, sigilHue: hue });
    }
    playSfxInScene(boss.scene, 'shoot');
  }
  // --- the slow radial (phase 2: the exposed core) ---------------------------
  if (boss.phase >= 2 && boss.core.active && boss.core.hp > 0) {
    const rTel = boss.nextRadialAt - BOSS_TELEGRAPH_MS;
    if (time >= rTel && time < boss.nextRadialAt) {
      boss.setTelegraph(boss.core, (time - rTel) / BOSS_TELEGRAPH_MS);
    }
    if (time >= boss.nextRadialAt) {
      boss.clearTelegraph(boss.core);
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
 * The crystal shield FELL: it SHATTERS (a white crystal burst in the
 * shield's last hue) with the 'mirrorShatter' crash, and the gem core
 * wakes hue-less — bright white, any hue lands (the shield's fall is the
 * exposure mechanic; the phase never regresses).
 * @param {import('./Boss.js').default} boss
 * @param {Phaser.GameObjects.Sprite} shield
 */
export function shatterMirrorShield(boss, shield) {
  const en = boss.scene.enemies;
  en.fx.setParticleTint(shield.hue);
  explodeCapped(boss.scene, en.fx, 30, shield.x, shield.y);
  en.fx.setParticleTint(CRYSTAL_WHITE);
  explodeCapped(boss.scene, en.fx, 16, shield.x, shield.y);
  en.expandRing(shield.x, shield.y, shield.hue, 4.4, 380);
  playSfxInScene(boss.scene, 'mirrorShatter');
  boss.scene.shake(180, 0.007);
  boss.mirrorHueTel = { active: false, progress: 0, nextHue: null };
  boss.scene.tweens.killTweensOf(shield);
  shield.destroy();
  // The gem wakes: white and open to any hue.
  const core = boss.core;
  core.baseTint = 0xffffff;
  core.setTint(0xffffff);
  en.expandRing(core.x, core.y, 0xffffff, 2.4, 300);
}

/**
 * The mirror's death flourish (beginDeath): the whole crystal structure
 * collapses — a white implosion ring off the core and the deep
 * 'bossMirror' swell. The shared staged explosions run around it.
 * @param {import('./Boss.js').default} boss
 */
export function mirrorDeathFlourish(boss) {
  const en = boss.scene.enemies;
  const { x, y } = boss.core;
  en.fx.setParticleTint(CRYSTAL_WHITE);
  explodeCapped(boss.scene, en.fx, 24, x, y);
  en.expandRing(x, y, CRYSTAL_WHITE, 5, 440);
  boss.later(150, () => {
    if (boss.scene.sys.isActive()) {
      en.expandRing(x, y, boss.shield.hue, 3.8, 380);
    }
  });
  playSfxInScene(boss.scene, 'bossMirror');
}