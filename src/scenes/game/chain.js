// Hue-chain scene wiring (v3-M7): the bridge between the pure rules
// (src/logic/chain.js) and the live scene. Kills, wrong-hue touches,
// player hits and fizzles all funnel through here so the HUD, the kill
// pitch, the shimmer ring and the break flash stay consistent.
import {
  recordKill, recordWrongHueTouch, recordPlayerHit, recordFizzle,
  effectiveScoreMul, dropBonus, killPitchSemis, shouldFizzle,
  noteVolleyHit, noteVolleyMiss, CHAIN_HUD_AT, FIZZLE_COOLDOWN_MS,
} from '../../logic/chain.js';
import { updateChainHud } from './hud.js';
import { explodeCapped } from '../../logic/particleCap.js';

/**
 * The kill-sound pitch step for the scene's CURRENT chain (one semitone
 * per chain, cap +12). Enemies.kill reads this so every kill down the
 * real pipeline pitches up with the chain.
 * @param {import('../Game.js').default} scene
 * @returns {number} semitones (0 .. 12)
 */
export function killPitchSemisOf(scene) {
  return killPitchSemis(scene.chain ? scene.chain.chain : 0);
}

/** The chain's score multiplier right now (1 .. 3). */
export function chainScoreMul(scene) {
  return effectiveScoreMul(scene.chain ? scene.chain.chain : 0);
}

/** The chain's additive drop-chance bonus right now (0 .. 0.2). */
export function chainDropBonus(scene) {
  return dropBonus(scene.chain ? scene.chain.chain : 0);
}

/**
 * A kill landed (formation enemy, boss part — anything that goes through
 * the kill pipelines): chain +1, HUD refresh, and the shimmer ring from
 * CHAIN_HUD_AT up. Call BEFORE the kill sound so the pitch hears the
 * fresh chain.
 * @param {import('../Game.js').default} scene
 * @param {number} x kill x (shimmer centre)
 * @param {number} y kill y
 */
export function noteChainKill(scene, x, y) {
  if (!scene.chain) return;
  recordKill(scene.chain);
  updateChainHud(scene);
  if (scene.chain.chain >= CHAIN_HUD_AT) chainShimmer(scene, x, y);
}

/**
 * A bullet touched something (enemy, boss part or mine): the volley it
 * belongs to can never fizzle. Cheap map hit; safe to call every overlap
 * frame.
 * @param {import('../Game.js').default} scene
 * @param {Phaser.GameObjects.Sprite} bullet
 */
export function noteBulletTouched(scene, bullet) {
  if (!scene.chain || !bullet || bullet.volleyId == null) return;
  noteVolleyHit(scene.chain, bullet.volleyId);
}

/**
 * A player bullet TOUCHED an enemy whose hue does NOT match (the
 * pass-through spark path): break the chain unless the bullet is exempt
 * (drone shot / homing overshoot / Prism alternating gun — all folded
 * into bullet.chainSafe at fire time). The `chipped` flag is dead since
 * v5-M4 (Phase Rounds is gone — wrong-hue hits mark, never damage); it
 * stays for the pure rule's exemption shape. The break flash fires only
 * on a real break.
 * @param {import('../Game.js').default} scene
 * @param {Phaser.GameObjects.Sprite} bullet
 * @param {boolean} [chipped=false] dead since v5-M4: no chip can land
 */
export function noteWrongHueTouch(scene, bullet, chipped = false) {
  if (!scene.chain) return;
  noteBulletTouched(scene, bullet); // the volley touched something
  const broke = recordWrongHueTouch(scene.chain, {
    droneShot: bullet && bullet.chainSafe === true,
    chipped: chipped === true,
  });
  if (broke) {
    flashChainBreak(scene);
    updateChainHud(scene);
  }
}

/**
 * The player was hit: the chain breaks (the only other thing that does).
 * @param {import('../Game.js').default} scene
 */
export function notePlayerHit(scene) {
  if (!scene.chain) return;
  if (recordPlayerHit(scene.chain)) {
    flashChainBreak(scene);
    updateChainHud(scene);
  }
}

/**
 * A player bullet left the screen without touching anything (Bullets
 * despawn path): resolve its volley, and when the whole volley hit
 * nothing while a matching-hue enemy was on screen and the bullets passed
 * the enemy rows, the chain FIZZLES — minus 2, a grey puff at the volley's
 * average miss point, NO sound (DESIGN v3-M7).
 * @param {import('../Game.js').default} scene
 * @param {Phaser.GameObjects.Sprite} bullet
 */
export function noteBulletMiss(scene, bullet) {
  if (!scene.chain || !bullet || bullet.volleyId == null) return;
  const volley = noteVolleyMiss(scene.chain, bullet.volleyId, {
    passedRows: bullet.passedRows === true,
    x: bullet.x,
    y: bullet.y,
  });
  if (!volley) return; // volley still in flight or it touched something
  const matching = hasHueOnScreen(scene, volley.hue);
  if (!shouldFizzle(volley, matching)) return;
  // Tuning (DESIGN's "normal play never notices"): fizzles are throttled
  // to one per FIZZLE_COOLDOWN_MS, so a burst of aimed whiffs (a volley
  // whose target died mid-flight) can't stack — sustained spraying still
  // bleeds the chain, just at a readable rate. The clock is pause-shifted
  // like every other scene timestamp.
  const now = scene.time.now;
  if (now < (scene.chainFizzleUntil ?? 0)) return;
  const before = scene.chain.chain;
  recordFizzle(scene.chain);
  if (scene.chain.chain < before) {
    scene.chainFizzleUntil = now + FIZZLE_COOLDOWN_MS;
    // Grey puff where the volley died — deliberately silent.
    explodeCapped(scene, scene.missFx, 4, volley.x, volley.y);
    updateChainHud(scene);
  }
}

/** Is any ALIVE formation enemy of this hue on screen? (Boss parts don't
 *  count — the fizzle rule is about the formation rows.) */
function hasHueOnScreen(scene, hue) {
  if (!scene.enemies) return false;
  for (const e of scene.enemies.group.getChildren()) {
    if (e.active && e.hp > 0 && e.hue === hue) return true;
  }
  return false;
}

// --- feel ------------------------------------------------------------------

/**
 * The shimmer ring on kills at chain >= CHAIN_HUD_AT: a quick white ring
 * plus a short white spark burst at the kill point. Bounded (one ring
 * tween + a fixed particle count per kill).
 * @param {import('../Game.js').default} scene
 * @param {number} x
 * @param {number} y
 */
export function chainShimmer(scene, x, y) {
  const ring = scene.add.image(x, y, 'ring')
    .setTint(0xffffff).setDepth(6).setScale(0.3).setAlpha(0.85);
  scene.tweens.add({
    targets: ring,
    scale: 1.5,
    alpha: 0,
    duration: 240,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
  explodeCapped(scene, shimmerFx(scene), 6, x, y);
}

/** The lazy white shimmer emitter (one per scene run; 'spark' texture is
 *  built by the Enemies manager before any kill can happen). */
function shimmerFx(scene) {
  if (!scene.chainShimmerFx) {
    scene.chainShimmerFx = scene.add.particles(0, 0, 'spark', {
      speed: { min: 60, max: 150 },
      lifespan: 300,
      scale: { start: 1, end: 0 },
      alpha: { start: 0.9, end: 0 },
      tint: 0xffffff,
      blendMode: 'ADD',
      emitting: false,
    }).setDepth(6);
      // v3-M12: the global particle budget counts it too.
      scene.particleEmitters.push(scene.chainShimmerFx);
  }
  return scene.chainShimmerFx;
}

/**
 * The chain broke: a brief GREY FLASH of the HUD chain counter (it fades
 * out grey over ~350 ms, then hides). No-op when the counter is not
 * showing (chain < CHAIN_HUD_AT — there is nothing to flash).
 * @param {import('../Game.js').default} scene
 */
export function flashChainBreak(scene) {
  const text = scene.chainText;
  if (!text || !text.visible) return;
  scene.chainBreakFlash = true;
  text.setColor('#8a8f9c').setAlpha(1);
  scene.tweens.killTweensOf(text);
  scene.tweens.add({
    targets: text,
    alpha: 0,
    duration: 350,
    ease: 'Quad.easeOut',
    onComplete: () => {
      scene.chainBreakFlash = false;
      // v4-M2: hand the text back at FULL alpha — the fade is over and the
      // next chain must show it visible (updateChainHud also restores alpha,
      // but resetting here keeps the object's state honest while hidden).
      text.setAlpha(1);
      text.setColor('#ffffff');
      text.setVisible(false);
    },
  });
}