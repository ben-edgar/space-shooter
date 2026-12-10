// v5-M4 "Upgrades that reward flipping": the THIN scene wiring over the
// pure state machines in src/logic/flipUpgrades.js. The scene owns the
// clocks (`scene.time.now`) and the sprites; every rule (windows, caps,
// fractions) lives in the pure module. Damage application stays in
// combat.js — this module never imports it (no cycle): it hands out the
// numbers, states and pip sprites.
import {
  createMarks, marksOn, addMark, matchingHit,
  createFlipCharge, flipChargeOnKill, markFlipChargeBonus,
  createRhythm, rhythmOnKill,
  createSecondWind, secondWindAvailable,
} from '../../logic/flipUpgrades.js';
import { playSfx } from '../../audio/Sfx.js';
import { explodeCapped } from '../../logic/particleCap.js';
import { refreshFireRate } from './fire.js';

// Pip visuals: small filled dots in the SHOT's hue, one per mark, riding
// above the enemy. 8px texture at 1.9x stays readable at the 390px phone
// width (about 11 device px); the dark ring keeps it off bright hulls.
const PIP_SCALE = 1.9;
const PIP_GAP = 14; // px between pip centres
const PIP_RISE = 10; // px above the enemy's top edge

/** The run's derived M4 flip effects ({} shape before the first derive). */
export function flipFx(scene) {
  return scene.runEffects?.flip ?? {};
}

/**
 * Every plain v5-M4 field the run starts with (setup.js initRunState):
 * the mark state machine, the flipCharge kill clock, the rhythm streak,
 * the secondWind use and the parry flip timestamp.
 * @param {import('../Game.js').default} scene
 */
export function initFlipRewards(scene) {
  /** enemy uid -> mark count (src/logic/flipUpgrades.js createMarks). */
  scene.marks = createMarks();
  /** Per-run counter backing the lazily-assigned enemy.markId. */
  scene.markSeq = 0;
  /** flipCharge kill clock (createFlipCharge shape). */
  scene.flipChargeState = createFlipCharge();
  /** flipCharge bonus armed for the NEXT volley (0 = nothing armed). */
  scene.flipChargeArmed = 0;
  /** rhythm streak (createRhythm shape). */
  scene.rhythmState = createRhythm();
  /** secondWind once-per-run use (createSecondWind shape). */
  scene.secondWindState = createSecondWind();
  /** Scene time of the player's last hue flip (parry window origin). */
  scene.lastFlipAt = null;
}

/**
 * A hue flip landed (Game.update hue-delta seam AND the touch flip button
 * route here): record the parry timestamp and arm flipCharge when the flip
 * lands inside the window after a kill. Hue Storm's mark detonation rides
 * the nova (combat.js tryNovaFlip), not here.
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function onPlayerFlip(scene, time) {
  scene.lastFlipAt = time;
  const fx = flipFx(scene);
  if (!(fx.flipCharge === true)) return;
  const bonus = markFlipChargeBonus(
    scene.flipChargeState, time, scene.runStacks?.flipCharge ?? 0);
  // v5-M4 review: an armed bonus lasts until the next volley SPENDS it —
  // a later flip outside the 1 s window must not disarm it.
  if (bonus > 0) scene.flipChargeArmed = bonus;
}

/**
 * The enemy's mark-state id: lazily assigned from scene.markSeq on the
 * first mark (fresh per spawn — setupEnemy resets it to null), or null
 * when the enemy was never marked.
 * @param {import('../Game.js').default} scene
 * @param {object} enemy
 * @param {boolean} [assign=false] allocate the id when missing
 * @returns {number|null}
 */
function markIdOf(scene, enemy, assign = false) {
  if (Number.isFinite(enemy.markId)) return enemy.markId;
  if (!assign) return null;
  scene.markSeq = (scene.markSeq ?? 0) + 1;
  enemy.markId = scene.markSeq;
  return enemy.markId;
}

/**
 * A WRONG-hue bullet touched an enemy (combat.js spark gate): the hit adds
 * one mark (capped at the chromaticMark level) in the SHOT's hue and deals
 * NO damage. Returns whether the marks state changed.
 * @param {import('../Game.js').default} scene
 * @param {object} enemy the enemy touched
 * @param {number} hue the bullet's hue (the pip colour)
 * @returns {boolean} whether a mark was added
 */
export function addWrongHueMark(scene, enemy, hue) {
  const fx = flipFx(scene);
  if (!(fx.chromaticMark === true) || fx.chromaticMarkMax < 1) return false;
  const id = markIdOf(scene, enemy, true);
  const before = marksOn(scene.marks, id);
  const next = addMark(scene.marks, id, scene.runStacks?.chromaticMark ?? 0);
  if (next === scene.marks) return false; // capped: no change
  scene.marks = next;
  enemy.markHue = hue;
  return before < fx.chromaticMarkMax;
}

/**
 * A MATCHING hit resolves against the enemy: the hit deals +1 damage per
 * mark and the marks are cleared (the caller adds `bonus` to its damage).
 * @param {import('../Game.js').default} scene
 * @param {object} enemy
 * @returns {number} the bonus damage the hit earns
 */
export function resolveMatchingHit(scene, enemy) {
  const id = markIdOf(scene, enemy);
  if (id === null) return 0;
  const pay = matchingHit(scene.marks, id);
  if (pay.bonus === 0) return 0;
  scene.marks = pay.marks;
  return pay.bonus;
}

/**
 * The enemy's marks are gone without a payout (it died, or the wave moved
 * on): drop the state entry and its pip sprites.
 * @param {import('../Game.js').default} scene
 * @param {object} enemy
 */
export function dropMarks(scene, enemy) {
  const id = markIdOf(scene, enemy);
  if (id !== null
    && Object.prototype.hasOwnProperty.call(scene.marks ?? {}, id)) {
    const next = { ...scene.marks };
    delete next[id];
    scene.marks = next;
  }
  destroyPips(enemy);
}

/** A kill landed: feed the flipCharge window and the rhythm streak (and
 * repaint the fire rate — rhythm is a fire-rate bonus). Hue = the kill's
 * enemy hue (the matching bullet's hue equals it). */
export function noteFlipKill(scene, enemy) {
  scene.flipChargeState = flipChargeOnKill(
    scene.flipChargeState, scene.time.now);
  scene.rhythmState = rhythmOnKill(scene.rhythmState, enemy.hue);
  // Rhythm is a fire-rate bonus: repaint the cooldown (a no-op stat change
  // when the streak sits at 0 — refreshFireRate is cheap and every kill
  // path already calls it for Executor).
  refreshFireRate(scene);
}

/**
 * The armed flipCharge volley has fired (Bullets.fire consumed it): the
 * bonus is spent — ONE volley only, until the next kill re-opens the
 * window.
 * @param {import('../Game.js').default} scene
 */
export function spendFlipCharge(scene) {
  scene.flipChargeArmed = 0;
}

/**
 * The nearest ALIVE enemy of `hue` to (x, y) (chainArc / overflow targets),
 * excluding `exclude`. null when none is on screen.
 */
export function nearestSameHue(scene, x, y, hue, exclude = null) {
  let best = null;
  let bestD = Infinity;
  for (const e of scene.enemies.group.getChildren()) {
    if (!e.active || e.hp <= 0 || e === exclude) continue;
    if (e.hue !== hue) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/**
 * SECOND WIND (once per run): the lethal hit is survived — every enemy
 * bullet clears, the ship lives with 2 s of invulnerability. The caller
 * (hits.js hitPlayer) already checked the use is available and consumed
 * it; the bullet that landed is destroyed by the caller.
 * @param {import('../Game.js').default} scene
 */
export function surviveSecondWind(scene) {
  for (const b of [...scene.enemyBullets.group.getChildren()]) {
    if (b.active) b.destroy();
  }
  const px = scene.player.sprite.x;
  const py = scene.player.sprite.y;
  // A big white ring burst + a cyan inner ring: clearly NOT the death fx.
  const ring = scene.add.image(px, py, 'ring')
    .setTint(0xffffff).setDepth(6).setScale(0.6).setAlpha(0.95);
  scene.tweens.add({
    targets: ring, scale: 4.2, alpha: 0, duration: 380,
    ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
  });
  const inner = scene.add.image(px, py, 'ring')
    .setTint(0x22e6ff).setDepth(6).setScale(0.3).setAlpha(0.9);
  scene.tweens.add({
    targets: inner, scale: 2.6, alpha: 0, duration: 300, delay: 60,
    ease: 'Cubic.easeOut', onComplete: () => inner.destroy(),
  });
  explodeCapped(scene, scene.playerFx, 14, px, py);
  scene.flash(150, 200, 240, 255);
  if (!scene.attract) playSfx('upgradePick');
}

/** True while the run's one Second Wind save is still banked (e2e seam). */
export function secondWindBanked(scene) {
  return secondWindAvailable(scene.secondWindState);
}

// --- mark pips -----------------------------------------------------------------

/** The 8x8 white pip texture (tinted per shot hue at draw time). */
function buildPipTexture(scene) {
  if (scene.textures.exists('markPip')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillCircle(4, 4, 3);
  g.lineStyle(1, 0x05010f, 0.9);
  g.strokeCircle(4, 4, 3.5);
  g.generateTexture('markPip', 8, 8);
  g.destroy();
}

/** Destroy one enemy's pip sprites (kept off the pooled/reused hull). */
function destroyPips(enemy) {
  for (const pip of enemy.markPips ?? []) {
    if (pip && pip.active) pip.destroy();
  }
  enemy.markPips = [];
}

/**
 * Per-frame pip sync (Game.update): every alive enemy shows exactly
 * `marksOn` small pips in the shot's hue, riding above its hull. Dead
 * enemies are cleaned defensively (the kill path already drops marks).
 * @param {import('../Game.js').default} scene
 */
export function syncMarkPips(scene) {
  if (!scene.marks || Object.keys(scene.marks).length === 0) {
    // Fast path: nothing marked — but stray pips (a kill this frame) still
    // need their cleanup, which the kill path owns. Nothing to do.
    return;
  }
  buildPipTexture(scene);
  for (const e of [...scene.enemies.group.getChildren()]) {
    const id = markIdOf(scene, e);
    const n = id === null ? 0 : marksOn(scene.marks, id);
    if (!e.active || e.hp <= 0) {
      if (e.markPips?.length) destroyPips(e);
      continue;
    }
    const pips = e.markPips ?? (e.markPips = []);
    while (pips.length < n) {
      pips.push(scene.add.image(e.x, e.y, 'markPip')
        .setDepth(6).setScale(PIP_SCALE));
    }
    while (pips.length > n) pips.pop().destroy();
    if (n === 0) continue;
    const hue = Number.isFinite(e.markHue) ? e.markHue : 0xffffff;
    const topY = e.y - e.displayHeight / 2 - PIP_RISE;
    const startX = e.x - ((n - 1) * PIP_GAP) / 2;
    for (let i = 0; i < n; i++) {
      pips[i].setPosition(startX + i * PIP_GAP, topY).setTint(hue);
    }
  }
}