// v5-M8 Task 4: THE CONDUCTOR (DESIGN "v5-M8" boss 5). Its volleys LAND
// ON THE SOUNDTRACK'S BAR LINES: the fight runs on the music engine's
// scheduler clock (getBarBeat in src/audio/Music.js — the grid, never the
// audible output, so the fight is fair with the music MUTED or the slider
// at 0) with an internal musical clock as fallback when no scheduler runs
// at all. A visible METRONOME GLOW (a ring + pointer sweeping one bar,
// brightening through the tell) carries the timing; the shield's hue
// changes every 2 bars ON THE GRID with a 600 ms rim telegraph in the
// incoming hue. Phases (pure rules in src/logic/v5bosses.js): 0 shielded
// (a fan every 2 bars) → 1 ENRAGED, the first crack (a volley EVERY bar)
// → 2 the core (every bar + a slow radial every 4th). Every volley
// telegraphs ≥ 400 ms (a whole beat) with a reachable safe spot at
// 390×844, and the fan's aim is drawn as an explicit line from the tell
// start. No rng anywhere — the grid is musical time, ?seed=-deterministic.
import { clamp } from '../logic/layout.js';
import { playfieldOf } from '../ui/viewport.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { getBarBeat } from '../audio/Music.js';
import { explodeCapped } from '../logic/particleCap.js';
import {
  sweepGapCenter, sweepWallXs, radialAngles, radialOffsetDeg,
  volleyOffsetDeg, offsetAimVelocities, partHpFor,
} from '../logic/bosses.js';
import {
  CONDUCTOR_STEPS_PER_BAR, CONDUCTOR_HUE_TELL_MS,
  conductorShieldHue, conductorHueStepForBar, conductorGridFromSteps,
  conductorMsToLine, conductorMsToHueChange, conductorTellMs,
  conductorVolleyPattern, conductorBarPulse,
} from '../logic/v5bosses.js';

// The metronome ring's resting white (tinted toward the shield hue as it
// sweeps — a glow, never a strobe, Reduced-Flashing safe).
const METRO_WHITE = 0xeafcff;
// The locked-core gray (the same inert read every locked core uses).
const CORE_LOCKED_TINT = 0x9aa0b4;

/**
 * Build the conductor textures (white bases, tinted at runtime):
 * - bossConductorBaton: a conductor's BATON — a long tapered white stick
 *   with a cork grip and a bright bead at the tip (the core part; it
 *   tilts as it conducts).
 * - bossConductorShield: a score shield — a wide ribbon banner carrying
 *   three staff lines and bar-line ticks (the cycling-hue shield).
 * @param {Phaser.Scene} scene
 */
export function buildConductorTextures(scene) {
  if (scene.textures.exists('bossConductorBaton')
      && scene.textures.exists('bossConductorShield')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Baton: 132x36 — a slim tapered stick, tip bead on the left.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.fillCircle(12, 18, 10); // the bead tip
  g.beginPath(); // the tapered shaft (thick at the grip, thin at the tip)
  g.moveTo(20, 12);
  g.lineTo(120, 16);
  g.lineTo(120, 20);
  g.lineTo(20, 24);
  g.closePath();
  g.fillPath();
  g.fillStyle(0x000000, 0.4);
  g.fillRect(104, 15, 20, 6); // the cork grip band (dark groove)
  g.fillRect(112, 15, 4, 6);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(12, 18, 4); // the bead's bright center
  g.generateTexture('bossConductorBaton', 132, 36);
  // Score shield: 208x64 — a ribbon banner with a 3-line staff.
  g.clear();
  g.fillStyle(0xffffff, 1);
  g.beginPath();
  g.moveTo(6, 32); // left swallowtail notch
  g.lineTo(30, 8);
  g.lineTo(178, 8);
  g.lineTo(202, 32);
  g.lineTo(178, 56);
  g.lineTo(30, 56);
  g.closePath();
  g.fillPath();
  g.fillStyle(0x000000, 0.38);
  g.fillTriangle(6, 32, 30, 20, 30, 44); // the notch shadow
  g.fillRect(38, 22, 132, 3); // staff line 1
  g.fillRect(38, 31, 132, 3); // staff line 2
  g.fillRect(38, 40, 132, 3); // staff line 3
  for (let i = 0; i < 4; i += 1) { // bar-line ticks across the staff
    g.fillRect(52 + i * 36, 20, 3, 24);
  }
  g.generateTexture('bossConductorShield', 208, 64);
  g.destroy();
}

/**
 * Build the conductor's parts: the score shield (its CURRENT hue — only a
 * matching shot cracks it) + the baton core (locked gray and hue-less
 * while the shield lives, hue-less white when exposed — any hue lands).
 * The grid state starts null; runConductor fills it on the first fighting
 * frame (from the scheduler's clock, or the internal fallback clock).
 * @param {import('./Boss.js').default} boss
 * @param {(role: string, texture: string, type: string) => Phaser.GameObjects.Sprite} makePart
 * @param {number} loopScale the full hp multiplier
 */
export function buildConductor(boss, makePart, loopScale) {
  const def = boss.def;
  boss.shield = makePart('shield', 'bossConductorShield', 'bossShield');
  boss.shield.hue = conductorShieldHue(0);
  boss.shield.baseTint = boss.shield.hue;
  boss.shield.setTint(boss.shield.hue);
  boss.shield.setAlpha(0.95);
  boss.shield.maxHp = boss.shield.hp = partHpFor(def.shield.hp, loopScale);
  boss.core = makePart('core', 'bossConductorBaton', 'bossCore');
  // The core has NO hue: locked gray while the shield lives, then white
  // and open to ANY hue (the shield's fall is the mechanic).
  boss.core.hue = null;
  boss.core.baseTint = CORE_LOCKED_TINT;
  boss.core.setTint(CORE_LOCKED_TINT);
  boss.core.maxHp = boss.core.hp = partHpFor(def.core.hp, loopScale);
  // The grid state: {bar, stepInBar, stepsPerBar, barMs, source} filled
  // every frame by runConductor ('scheduler' = Music.getBarBeat(), the
  // primary and MUTE-SAFE source; 'internal' = the def's bpm fallback).
  boss.conductorGrid = null;
  boss.conductorSource = null; // the last grid source seen (switch-safe)
  boss.hueStep = 0; // the shield's current hue step (floor(bar / 2))
  boss.hueStepAt = null; // the scene time the current step landed
  boss.conductorHueTel = { active: false, progress: 0, nextHue: null };
  boss.conductorVolleys = []; // the e2e seam: volley log (capped)
  boss.conductorHueChanges = []; // the e2e seam: recolor log (capped)
  boss.conductorHandledBar = null; // last bar the attack pass saw
  boss.conductorRadialIndex = 0;
  boss.conductorWallIndex = 0;
  boss.conductorAim = null; // the fan's telegraphed aim point
  boss.conductorMetronome = { pulse: 0, tellActive: false, tellProgress: 0 };
  boss.conductorTelActive = false;
  boss.conductorGfx = boss.scene.add.graphics().setDepth(1);
}

/**
 * The conductor's anchor positions: the baton core sways high in the
 * field (it tilts as it conducts); the score shield rides in FRONT of it
 * (between the core and the player — the player's shots meet the shield
 * first). Resize-safe.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @returns {Object<string, {x: number, y: number}>}
 */
export function conductorAnchors(boss, time) {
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
 * The conductor's CURRENT grid position (pure math on top of a time
 * source): the scheduler's clock when it runs — getBarBeat(), which is
 * MUTE-SAFE (mute only zeroes the bus gain; the scheduler keeps ticking)
 * — else the internal musical clock at the def's bpm anchored at the
 * fight start (the fallback for no-gesture / no-audio environments).
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @returns {?{bar: number, stepInBar: number, stepsPerBar: number,
 *   barMs: number, source: string}}
 */
export function conductorGridOf(boss, time) {
  const beat = getBarBeat();
  if (beat && Number.isFinite(beat.barMs) && beat.barMs > 0) {
    return { ...beat, source: 'scheduler' };
  }
  const bpm = boss.def?.grid?.bpm || 132;
  const barMs = (CONDUCTOR_STEPS_PER_BAR * 60 / bpm / 4) * 1000;
  const posMs = Math.max(0, time - (boss.fightStartAt ?? time));
  const grid = conductorGridFromSteps(posMs / (barMs / CONDUCTOR_STEPS_PER_BAR));
  return { ...grid, stepsPerBar: CONDUCTOR_STEPS_PER_BAR, barMs,
    source: 'internal' };
}

/**
 * The conductor's per-frame logic (state 'fighting'): read the grid, run
 * the shield's 2-bar hue cycle ON THE GRID (recolor exactly on the bar
 * the hue step changes, with the 600 ms rim telegraph in the incoming
 * hue), and draw the METRONOME GLOW — a ring that resets on every bar
 * line with a pointer sweeping it, brightening through the volley tell.
 * The glow carries the timing with the music MUTED (it reads the grid,
 * not the audio). No rng: ?seed=-deterministic by construction.
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 */
export function runConductor(boss, time) {
  const grid = conductorGridOf(boss, time);
  // A grid SOURCE switch (e.g. a keypress unlocks the audio mid-fight and
  // the scheduler's clock takes over from the internal one): the two
  // clocks count bars from different anchors, so re-anchor the handled
  // bar and the hue step — the fight continues on the new grid without a
  // catch-up burst of volleys or a hue flood.
  if (boss.conductorSource !== grid.source) {
    boss.conductorSource = grid.source;
    boss.conductorHandledBar = grid.bar;
    boss.hueStep = conductorHueStepForBar(grid.bar);
    // The shield silently syncs to the new grid's step (a clock handoff,
    // not a musical recolor — it never rides the hue-change log).
    const hue = conductorShieldHue(boss.hueStep);
    if (boss.shield.active && boss.shield.hue !== hue) {
      boss.shield.hue = hue;
      boss.shield.baseTint = hue;
      boss.shield.setTint(hue);
    }
    boss.conductorHueTel = { active: false, progress: 0, nextHue: null };
  }
  boss.conductorGrid = grid;
  const shieldUp = boss.shield.active && boss.shield.hp > 0;
  // The first fighting frame anchors the handled bar (the volley for the
  // bar combat STARTS on waits for the next patterned bar — a breather).
  if (boss.conductorHandledBar === null) boss.conductorHandledBar = grid.bar;
  if (!shieldUp) {
    boss.conductorHueTel = { active: false, progress: 0, nextHue: null };
    drawMetronome(boss, grid, null);
    return;
  }
  // The 2-bar hue cycle, ON the grid: when the bar's hue step differs
  // from the shield's, the recolor lands (the change is bar-locked by
  // conductorHueStepForBar — never off-grid, never rng).
  const step = conductorHueStepForBar(grid.bar);
  if (step !== boss.hueStep) {
    boss.hueStep = step;
    boss.hueStepAt = time;
    boss.shield.hue = conductorShieldHue(step);
    boss.shield.baseTint = boss.shield.hue;
    boss.shield.setTint(boss.shield.hue);
    boss.conductorHueChanges.push({
      bar: grid.bar,
      hue: boss.shield.hue,
      telProgress: boss.conductorHueTel.progress,
    });
    if (boss.conductorHueChanges.length > 12) boss.conductorHueChanges.shift();
    boss.scene.enemies.expandRing(boss.shield.x, boss.shield.y,
      boss.shield.hue, 2.2, 260);
  }
  // The hue telegraph: the last 600 ms before the recolor downbeat draw
  // a rim ring in the INCOMING hue, swelling with the window (one steady
  // growth — never a strobe).
  const msToHue = conductorMsToHueChange(grid, grid.barMs);
  const telActive = msToHue <= CONDUCTOR_HUE_TELL_MS;
  const nextHue = conductorShieldHue(step + 1);
  boss.conductorHueTel = {
    active: telActive,
    progress: telActive ? clamp(1 - msToHue / CONDUCTOR_HUE_TELL_MS, 0, 1) : 0,
    nextHue: telActive ? nextHue : null,
  };
  drawMetronome(boss, grid, boss.conductorHueTel);
}

/**
 * The METRONOME GLOW (the DESIGN's visible tell): a ring around the baton
 * that RESETS on every bar line, a pointer sweeping it once per bar, four
 * beat ticks lighting as the bar crosses them, and — while the next bar
 * carries a volley or the hue recolors — a white swell through the tell.
 * It reads the GRID (scheduler clock or internal fallback), so it pulses
 * on the beat with the music muted. Smooth curves only: Reduced-Flashing
 * safe.
 * @param {import('./Boss.js').default} boss
 * @param {object} grid the current grid position
 * @param {?{active: boolean, progress: number, nextHue: ?number}} hueTel
 */
function drawMetronome(boss, grid, hueTel) {
  const g = boss.conductorGfx;
  if (!g || !g.active) return;
  g.clear();
  const core = boss.core;
  if (!core || !core.active) return;
  const frac = grid.stepInBar / grid.stepsPerBar; // 0 on the bar line
  const pulse = conductorBarPulse(grid);
  // The next bar's volley tell widens the window (the ring IS the tell).
  const msToLine = conductorMsToLine(grid, grid.barMs);
  const tellMs = conductorTellMs(grid.barMs,
    boss.def.attacks.tellMs ?? 0);
  const nextPattern = conductorVolleyPattern(grid.bar + 1, boss.phase);
  const volleyTel = Boolean(nextPattern) && msToLine <= tellMs;
  const telP = volleyTel ? clamp(1 - msToLine / tellMs, 0, 1) : 0;
  boss.conductorMetronome = {
    pulse,
    tellActive: volleyTel,
    tellProgress: telP,
  };
  const r = 44 + 40 * frac;
  const alpha = 0.08 + 0.30 * pulse + 0.28 * telP;
  const tint = telP > 0 ? METRO_WHITE
    : (boss.shield && boss.shield.active ? boss.shield.hue : METRO_WHITE);
  g.lineStyle(2 + 2 * telP, tint, alpha);
  g.strokeCircle(core.x, core.y, r);
  // The pointer: one bead sweeping the ring once per bar (the metronome).
  const a = -Math.PI / 2 + frac * Math.PI * 2;
  g.fillStyle(METRO_WHITE, 0.5 + 0.4 * pulse);
  g.fillCircle(core.x + Math.cos(a) * r, core.y + Math.sin(a) * r,
    3.4 + 1.6 * telP);
  // The four beat ticks (quarter notes): the tick for the current beat
  // lights with the bar pulse.
  for (let b = 0; b < 4; b += 1) {
    const ta = -Math.PI / 2 + (b / 4) * Math.PI * 2;
    const lit = Math.floor(frac * 4) === b;
    g.fillStyle(lit ? METRO_WHITE : 0x9aa0b4, lit ? 0.4 + 0.4 * pulse : 0.25);
    g.fillCircle(core.x + Math.cos(ta) * (r + 12),
      core.y + Math.sin(ta) * (r + 12), lit ? 3 : 2);
  }
  // The hue telegraph's rim around the shield (the incoming hue) — it
  // rides the same graphics pass (cleared every frame above).
  if (hueTel && hueTel.active && boss.shield && boss.shield.active) {
    const sh = boss.shield;
    g.lineStyle(3, hueTel.nextHue, 0.30 + 0.5 * hueTel.progress);
    g.strokeRoundedRect(sh.x - 110, sh.y - 38, 220, 76, 16);
  }
}

/**
 * The conductor's attacks — ALL of them land on bar lines (the grid IS
 * the clock; there are no intervals):
 * - the FAN: the baton's aimed 3-shot, its aim drawn as an explicit line
 *   from the tell start (the fan's telegraph is the tell family made
 *   explicit — a readable line, ≥ 400 ms / a whole beat before the line);
 * - the CURTAIN (phase 1+): a wall of slow straight-down shots with one
 *   moving gap (the Warden's sweep geometry, slower and wider — the gap
 *   is the dodge);
 * - the RADIAL (phase 2): a slow 8-way ring with a rotating offset.
 * Volleys fire ON the bar change, logged with their on-grid error for the
 * e2e specs. Called only outside a phase beat (runAttacks holds it).
 * @param {import('./Boss.js').default} boss
 * @param {number} time scene time in ms
 * @param {import('../entities/Player.js').default} player
 */
export function runConductorAttacks(boss, time, player) {
  const grid = boss.conductorGrid;
  if (!grid || boss.conductorHandledBar === null) return;
  const def = boss.def;
  const a = def.attacks;
  const shieldUp = boss.shield.active && boss.shield.hp > 0;
  const front = shieldUp ? boss.shield : boss.core;
  // --- the bar change FIRST: the volley lands ON the line --------------
  // (ahead of the tell block so the fan's aim flag is still up when the
  // volley is logged — the tell below then re-arms for the NEXT bar)
  if (grid.bar > boss.conductorHandledBar) {
    const bar = grid.bar;
    boss.conductorHandledBar = bar;
    const pattern = conductorVolleyPattern(bar, boss.phase);
    if (!pattern) return;
    const errMs = (grid.stepInBar / grid.stepsPerBar) * grid.barMs;
    boss.conductorVolleys.push({
      t: time, bar, pattern, errMs,
      // The fan's aim was telegraphed explicitly (the sampled tell line):
      // the e2e specs assert every fan volley fired AT its telegraph.
      aimed: Boolean(boss.conductorAim),
    });
    if (boss.conductorVolleys.length > 24) boss.conductorVolleys.shift();
    const sigilHue = shieldUp ? boss.shield.hue : null;
    if (pattern === 'fan') {
      fireConductorFan(boss, player, sigilHue);
    } else if (pattern === 'curtain') {
      fireConductorCurtain(boss, sigilHue);
    } else {
      fireConductorRadial(boss, sigilHue);
    }
    playSfxInScene(boss.scene, 'conductorCue');
  }
  // --- the tell: the next bar's pattern, one beat (≥ 400 ms) out ---------
  const msToLine = conductorMsToLine(grid, grid.barMs);
  const tellMs = conductorTellMs(grid.barMs, a.tellMs ?? 0);
  const nextBar = grid.bar + 1;
  const nextPattern = conductorVolleyPattern(nextBar, boss.phase);
  if (nextPattern && msToLine <= tellMs) {
    const p = clamp(1 - msToLine / tellMs, 0, 1);
    boss.setTelegraph(front, p);
    boss.conductorTelActive = true;
    if (nextPattern === 'fan' && !boss.conductorAim && player) {
      // The EXPLICIT aim telegraph: sample the player's spot ONCE at the
      // tell start and draw the line to it — the fan fires where the line
      // points (the fair-aim chokepoint still clamps it).
      boss.conductorAim = { x: player.x, y: player.y };
    }
    // v5-M8 review fix: the curtain's tell — mark the lane its gap will
    // open in (the SAME deterministic index fireConductorCurtain will
    // consume), so the safe spot is visible a whole beat out.
    if (nextPattern === 'curtain') {
      const fld = playfieldOf(boss.scene);
      boss.conductorGapTell = {
        x: sweepGapCenter(boss.conductorWallIndex,
          fld.x + 26, fld.right - 26, 4),
        half: a.curtain.gapHalfWidth,
      };
    } else {
      boss.conductorGapTell = null;
    }
    drawAimLine(boss, boss.conductorAim, p);
  } else {
    // Out of the window (or nothing queued): rest the part ONCE (not
    // every frame — the damage white-flash owns the tint between tells).
    if (boss.conductorTelActive) {
      boss.conductorTelActive = false;
      boss.clearTelegraph(front);
    }
    boss.conductorAim = null;
    boss.conductorGapTell = null;
  }
}

/**
 * Draw (or clear) the fan's explicit aim line and the curtain's gap lane
 * (the tell family, made visible). `p` is the tell's 0→1 progress.
 * @param {import('./Boss.js').default} boss
 * @param {?{x: number, y: number}} aim
 * @param {number} [p=1]
 */
function drawAimLine(boss, aim, p = 1) {
  const g = boss.conductorGfx;
  if (!g || !g.active) return;
  if (aim && boss.core.active) {
    g.lineStyle(1.5, METRO_WHITE, 0.30);
    g.lineBetween(boss.core.x, boss.core.y + 20, aim.x, aim.y);
  }
  // v5-M8 review fix: the curtain's gap lane — a soft vertical band, one
  // beat out, brightening as the line approaches (no strobe).
  const tell = boss.conductorGapTell;
  if (tell && boss.core.active) {
    const field = playfieldOf(boss.scene);
    g.fillStyle(METRO_WHITE, 0.08 + 0.14 * clamp(p, 0, 1));
    g.fillRect(tell.x - tell.half, boss.core.y + 26,
      tell.half * 2, field.bottom - (boss.core.y + 26));
  }
}

/** The fan: the baton's aimed 3-shot toward the telegraphed aim point. */
function fireConductorFan(boss, player, sigilHue) {
  const a = boss.def.attacks.fan;
  const aim = boss.conductorAim
    ?? { x: player.x, y: player.y };
  const front = boss.shield.active && boss.shield.hp > 0
    ? boss.shield : boss.core;
  const offDegs = [];
  for (let i = 0; i < a.shots; i += 1) {
    offDegs.push(volleyOffsetDeg(i, a.shots, a.spreadDeg));
  }
  const vels = offsetAimVelocities(front.x, front.y + 24, aim.x, aim.y,
    offDegs, a.speed);
  for (const vel of vels) {
    boss.enemyBullets.fire(front.x, front.y + 24, vel.vx, vel.vy,
      { aimed: true, sigilHue });
  }
  boss.clearTelegraph(front);
  boss.conductorAim = null;
}

/** The curtain: a slow wall of straight-down shots with one moving gap. */
function fireConductorCurtain(boss, sigilHue) {
  const a = boss.def.attacks.curtain;
  const field = playfieldOf(boss.scene);
  const x0 = field.x + 26;
  const x1 = field.right - 26;
  const center = sweepGapCenter(boss.conductorWallIndex, x0, x1, 4);
  boss.conductorWallIndex += 1;
  const xs = sweepWallXs(x0, x1, a.spacing, center, a.gapHalfWidth);
  for (const x of xs) {
    boss.enemyBullets.fire(x, boss.core.y + 26, 0, a.speed,
      { sigilHue });
  }
  boss.conductorGapTell = null;
}

/** The radial (phase 2): a slow 8-way ring with a rotating offset. */
function fireConductorRadial(boss, sigilHue) {
  const a = boss.def.attacks.radial;
  const angles = radialAngles(a.count,
    radialOffsetDeg(boss.conductorRadialIndex, a.count));
  boss.conductorRadialIndex += 1;
  for (const deg of angles) {
    const rad = (deg * Math.PI) / 180;
    boss.enemyBullets.fire(boss.core.x, boss.core.y,
      Math.sin(rad) * a.speed, Math.cos(rad) * a.speed,
      { sigilHue });
  }
}

/**
 * The score shield FELL: it SNAPS (a wood-toned burst in the shield's
 * last hue + the 'conductorCrack' crack) and the baton core wakes
 * hue-less — bright white, any hue lands (the shield's fall is the
 * exposure mechanic; the phase never regresses).
 * @param {import('./Boss.js').default} boss
 * @param {Phaser.GameObjects.Sprite} shield
 */
export function shatterConductorShield(boss, shield) {
  const en = boss.scene.enemies;
  en.fx.setParticleTint(shield.hue);
  explodeCapped(boss.scene, en.fx, 30, shield.x, shield.y);
  en.fx.setParticleTint(METRO_WHITE);
  explodeCapped(boss.scene, en.fx, 14, shield.x, shield.y);
  en.expandRing(shield.x, shield.y, shield.hue, 4.4, 380);
  playSfxInScene(boss.scene, 'conductorCrack');
  boss.scene.shake(180, 0.007);
  boss.conductorHueTel = { active: false, progress: 0, nextHue: null };
  boss.scene.tweens.killTweensOf(shield);
  shield.destroy();
  // The baton wakes: white and open to any hue.
  const core = boss.core;
  core.baseTint = 0xffffff;
  core.setTint(0xffffff);
  en.expandRing(core.x, core.y, 0xffffff, 2.4, 300);
}

/**
 * The conductor's death flourish (beginDeath): the baton SNAPS on the
 * final downbeat — a white implosion ring off the core, two expanding
 * arcs where the shield rode, and the deep 'bossConductor' swell. The
 * shared staged explosions run around it.
 * @param {import('./Boss.js').default} boss
 */
export function conductorDeathFlourish(boss) {
  const en = boss.scene.enemies;
  const { x, y } = boss.core;
  en.fx.setParticleTint(METRO_WHITE);
  explodeCapped(boss.scene, en.fx, 24, x, y);
  en.expandRing(x, y, METRO_WHITE, 5, 440);
  boss.later(160, () => {
    if (boss.scene.sys.isActive()) {
      en.expandRing(x - 60, y + 40, 0xffffff, 3.2, 340);
      en.expandRing(x + 60, y + 40, boss.shield?.hue ?? 0xffffff, 3.2, 340);
    }
  });
  playSfxInScene(boss.scene, 'bossConductor');
}