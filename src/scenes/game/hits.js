// Player-side hits: enemy bullet / diver contact, the Aegis shield, the
// death/respawn flow and the run-end debug seam (extracted from
// src/scenes/Game.js unchanged — M2 split).
import { isGameOver, loseLife } from '../../logic/lives.js';
import { rollDodge } from '../../logic/dodge.js';
import { isParry, secondWindAvailable, secondWindTrigger } from '../../logic/flipUpgrades.js';
import { playSfx } from '../../audio/Sfx.js';
import { AEGIS_RING_SCALE } from './setup.js';
import { refreshFireRate } from './fire.js';
import { damageEnemy, shockwave, isGuardianShielded } from './combat.js';
import { notePlayerHit } from './chain.js';
import { surviveSecondWind } from './flipRewards.js';
import { haptic } from './haptics.js';
import { explodeCapped } from '../../logic/particleCap.js';
import { setLivesHud } from './hud.js';
import { buildShimmerTexture } from '../../entities/Player.js';
import { shimmerAlpha } from '../../logic/shipFeel.js';

// Hit/respawn tuning (ms).
const SHIP_RESPAWN_DELAY_MS = 1200; // wreck pause before the ship is back
const INVULN_MS = 2000; // shield-shimmer invulnerability after respawn
/** Shimmer tick (ms): the alpha wave is a pure function of elapsed time. */
const SHIMMER_TICK_MS = 33;
const GAME_OVER_DELAY_MS = 1000; // freeze before the GameOver screen
const SHAKE_HIT_MS = 200; // player hit: medium shake
const SHAKE_HIT_INTENSITY = 0.015;

/** Enemy bullet vs ship: the bullet is eaten, then the ship is hit —
 * unless an Aegis charge blocks it (consumed, ship unharmed).
 * (overlap(group, sprite) delivers the sprite as the first argument.)
 * @param {import('../Game.js').default} scene */
export function onEnemyBulletHitPlayer(scene, _sprite, bullet) {
  if (!bullet || !bullet.active) return;
  if (scene.player.dead || scene.stoppingAt !== null) return;
  if (scene.god || scene.time.now < scene.invulnUntil) return; // pass through
  // v5-M4 Parry: flipping within 120/160/200 ms BEFORE this bullet would
  // hit absorbs it — a pure time-window check against the scene's last
  // flip timestamp (isParry is chain-safe: a parry is not a hit, so the
  // chain is never touched here).
  const fx = scene.runEffects.flip;
  if (fx && fx.parryWindowMs > 0 && scene.lastFlipAt !== null
    && isParry(scene.runStacks?.parry ?? 0, scene.time.now, scene.lastFlipAt)) {
    const px = bullet.x;
    const py = bullet.y;
    bullet.destroy();
    explodeCapped(scene, scene.missFx, 5, px, py);
    return;
  }
  // Warp Drive (v3 M3): each enemy bullet rolls ONCE on first contact —
  // a dodged shot flickers translucent and passes harmlessly through,
  // forever (the roll is cached so overlapping frames can't re-roll or
  // destroy it). fire() clears the flags on every (re)spawn, so a pooled
  // sprite can never carry a stale roll into its next life.
  if (!bullet.dodgeRolled
    && (scene.runEffects.dodgeChance ?? 0) > 0) {
    bullet.dodgeRolled = true;
    bullet.dodged = rollDodge(scene.runEffects.dodgeChance ?? 0);
    if (bullet.dodged) {
      scene.tweens.add({
        targets: bullet, alpha: 0.25, duration: 120, yoyo: true,
      });
    }
  }
  // A dodged bullet passes through on EVERY overlap frame — it is never
  // destroyed here and never reaches the Aegis/lives path.
  if (bullet.dodged === true) return;
  bullet.destroy();
  if (consumeAegis(scene)) return;
  hitPlayer(scene);
}

/** Diving enemy vs ship: the enemy pops and the ship is hit — unless an
 * Aegis charge blocks it. (overlap(group, sprite) → sprite first.)
 * @param {import('../Game.js').default} scene */
export function onDivingEnemyHitPlayer(scene, _sprite, enemy) {
  if (!enemy || !enemy.active) return;
  if (scene.player.dead || scene.stoppingAt !== null) return;
  if (scene.god || scene.time.now < scene.invulnUntil) return;
  if (enemy.state !== 'diving') return;
  // Kinetic Leap (v3 M3): ramming now DEALS damage through the real kill
  // pipeline (score, drops, Executor all behave like a shot kill) — an
  // armored diver can even survive the low levels. Without the upgrade the
  // collision is still "not a kill-by-shot": the enemy pops silently and
  // reaches the player (reaching you is the enemy's win, not your reward).
  // Guardian link (v3 M5, documented choice): a body slam STILL hits the
  // PLAYER (the link never protects the ship), but a shielded LINKED ALLY
  // is not killed by the contact either — the link is absolute, so the
  // ally survives unharmed with a gray spark pop at the impact point and
  // keeps flying its dive. Non-linked enemies keep the v2 kill-on-contact
  // behavior; the Kinetic Leap path needs no special case (damageEnemy
  // already gates every damage source behind the link).
  if ((scene.runEffects.ramDamage ?? 0) > 0) {
    damageEnemy(scene, enemy, scene.runEffects.ramDamage);
  } else if (isGuardianShielded(enemy)) {
    explodeCapped(scene, scene.missFx, 6, enemy.x, enemy.y);
  } else {
    scene.enemies.kill(enemy);
  }
  if (consumeAegis(scene)) return;
  hitPlayer(scene);
}

/**
 * Aegis (M5): consume one charge to block the hit the caller just checked
 * for. Returns whether a charge was spent. Charges refill to the Aegis
 * stack count at every wave boundary (startWave).
 * @param {import('../Game.js').default} scene
 */
export function consumeAegis(scene) {
  if (scene.aegisCharges <= 0) return false;
  scene.aegisCharges -= 1;
  updateAegisVisual(scene);
  // Cyan pop + the ring itself flashing outward: the shield ate it.
  explodeCapped(scene, scene.playerFx, 12, scene.player.sprite.x, scene.player.sprite.y);
  const ring = scene.add.image(
    scene.player.sprite.x, scene.player.sprite.y, 'ring')
    .setTint(0xffffff).setDepth(6).setScale(1).setAlpha(0.9);
  scene.tweens.add({
    targets: ring,
    scale: AEGIS_RING_SCALE * 1.4,
    alpha: 0,
    duration: 240,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
  return true;
}

/** Show/hide the Aegis ring around the ship from the charge count. */
export function updateAegisVisual(scene) {
  if (!scene.aegisRing) return;
  scene.aegisRing.setVisible(scene.aegisCharges > 0 && !scene.player.dead);
}

/** Lose a life: explode the ship, shake, flash, then respawn or end.
 * @param {import('../Game.js').default} scene */
export function hitPlayer(scene) {
  // v5-M4 Second Wind (once per run, ONLY when the upgrade is owned —
  // the state exists from run start, the ownership gate is the effect
  // flag): a LETHAL hit — the last life — is survived instead: the use is
  // consumed, every enemy bullet clears and the ship lives with 2 s of
  // invulnerability. Anything less lethal (or the use already spent) falls
  // through to the normal life-lost path.
  const flipFx = scene.runEffects.flip;
  if (flipFx && flipFx.secondWind === true
    && scene.lives.lives <= 1
    && secondWindAvailable(scene.secondWindState)) {
    const grant = secondWindTrigger(scene.secondWindState);
    if (grant) {
      scene.secondWindState = grant.state;
      // The run took a hit (missions/stats still see it) but no life went.
      if (scene.runStats && scene.waveIsBoss) {
        scene.runStats.bossHitThisFight = true;
      }
      scene.invulnUntil = scene.time.now + grant.invulnMs;
      // v5-M4 review: surviving is still BEING HIT — the hue chain breaks
      // exactly as it does on the normal life-lost path.
      notePlayerHit(scene);
      surviveSecondWind(scene);
      // v5-M10/M11 review: the 2 s of invulnerability get the same shield
      // shimmer as a respawn (its tick stops when invulnUntil lapses).
      startRespawnShimmer(scene, scene.reducedFlash === true);
      return;
    }
  }
  // v3-M10 run stats: a lost life breaks this wave's clean clock and marks
  // the CURRENT boss fight as touched (the beat-a-boss-untouched mission).
  if (scene.runStats) {
    scene.runStats.livesLostThisWave += 1;
    // v5-M13: the run-wide damage tally (the recap's damage line).
    scene.runStats.livesLost += 1;
    if (scene.waveIsBoss) scene.runStats.bossHitThisFight = true;
  }
  // v3-M7 hue chain: being hit is the one other thing that breaks it
  // (Aegis/dodge blocks never reach here — they return before hitPlayer).
  notePlayerHit(scene);
  scene.lives = loseLife(scene.lives);
  // v4-M9: the double buzz for a lost life (pure gate: never in
  // demo/attract, never hidden, never with the setting off — an Aegis block
  // never reaches here, so a shielded hit stays silent).
  haptic(scene, 'lifeLost');
  // v3-M12: livesText repaint + the 1-life red pulse / vignette ride
  // through setLivesHud (hud.js) so every life change stays in sync.
  setLivesHud(scene);
  // M5 juice: bigger white + cyan burst, a medium camera shake and a brief
  // red flash (the ship itself vanishes under the explosion, so the flash
  // carries the "you got hit" tint cue).
  explodeCapped(scene, scene.playerFx, 24, scene.player.sprite.x, scene.player.sprite.y);
  explodeCapped(scene, scene.deathFx, 22, scene.player.sprite.x, scene.player.sprite.y);
  scene.shake(SHAKE_HIT_MS, SHAKE_HIT_INTENSITY);
  // v3-M11: the ONE flashing door — Reduced Flashing suppresses it (the
  // shake above still applies, scaled by the shake-strength slider).
  scene.flash(150, 255, 70, 90);
  if (!scene.attract) playSfx('playerDeath');
  // Thorn Burst (v3 M3): the hit itself bursts a shockwave that damages
  // everything around the wreck — a last-word trade, fired after the
  // death fx so the visuals stack readably.
  if ((scene.runEffects.thornRadius ?? 0) > 0) {
    shockwave(scene, scene.player.sprite.x, scene.player.sprite.y,
      scene.runEffects.thornRadius, 1, 0xff2bd6);
  }
  // Berserk (v3 M3): a life lost is exactly when its fire-rate bonus moves.
  refreshFireRate(scene);
  // Kill any leftover invuln-blink tween so it can't write alpha back onto
  // the wrecked ship later.
  scene.tweens.killTweensOf(scene.player.sprite);
  scene.player.die();
  if (isGameOver(scene.lives)) {
    // Freeze the action briefly, then GameOver (or an attract-mode loop).
    // Pausing physics guarantees no overlap callbacks can fire during the
    // freeze, so this.score stays equal to the displayed score.
    scene.physicsPausedByGameOver = true;
    scene.syncPhysicsPause();
    scene.stoppingAt = scene.time.now + GAME_OVER_DELAY_MS;
  } else {
    scene.respawnAt = scene.time.now + SHIP_RESPAWN_DELAY_MS;
  }
}

/** Bring the ship back and shimmer it invulnerable for a couple of seconds
 * (v5-M11: a soft shield shimmer instead of the old hard alpha blink).
 * @param {import('../Game.js').default} scene */
export function respawnPlayer(scene, time) {
  scene.player.respawn();
  scene.invulnUntil = time + INVULN_MS;
  startRespawnShimmer(scene, scene.reducedFlash === true);
}

/**
 * v5-M11: the respawn SHIELD SHIMMER — during the invulnerability window
 * the ship breathes softly (shimmerAlpha in src/logic/shipFeel.js: never
 * below 0.55) inside a slowly turning twin-arc shield ring, instead of the
 * old hard 0.2-alpha blink. With Reduced Flashing the wave is slower and
 * shallower (floor 0.85) and the ring barely turns — nothing flashes.
 * `scene.respawnShimmer` holds the live state (e2e seam); it is null when
 * no shimmer is running.
 * @param {import('../Game.js').default} scene
 * @param {boolean} reduced Reduced Flashing on
 */
export function startRespawnShimmer(scene, reduced) {
  stopRespawnShimmer(scene);
  if (scene.player.dead || !scene.player.sprite.active) return;
  buildShimmerTexture(scene);
  const sprite = scene.player.sprite;
  const ring = scene.add.image(sprite.x, sprite.y, 'shieldShimmer')
    .setDepth(5)
    .setTint(scene.player.hue)
    .setAlpha(reduced ? 0.35 : 0.5)
    .setScale(0.9);
  const state = {
    ring, reduced, start: scene.time.now, timer: null, endCall: null,
  };
  const stop = () => stopRespawnShimmer(scene);
  state.timer = scene.time.addEvent({
    delay: SHIMMER_TICK_MS,
    loop: true,
    callback: () => {
      // End cleanly if the window lapsed or the ship went away (run end,
      // scene teardown): the ship must never be left mid-dip.
      if (scene.player.dead || !sprite.active
        || scene.time.now >= scene.invulnUntil) {
        stop();
        return;
      }
      const elapsed = scene.time.now - state.start;
      sprite.setAlpha(shimmerAlpha(elapsed, reduced));
      ring.setPosition(sprite.x, sprite.y);
      // The ring turns slowly (a full turn per ~2.4 s normal, half that
      // with Reduced Flashing) and breathes with the same wave.
      const speed = reduced ? 0.0013 : 0.0026;
      ring.setRotation(elapsed * speed);
      ring.setAlpha((reduced ? 0.3 : 0.42)
        * (0.6 + 0.4 * shimmerAlpha(elapsed, reduced)));
    },
  });
  // Hard backstop: whatever the tick saw, restore alpha exactly at the end.
  state.endCall = scene.time.delayedCall(INVULN_MS + 40, stop);
  scene.respawnShimmer = state;
  // v5-M10/M11 review: remember the listener so stopRespawnShimmer can
  // remove it — once() only self-removes when it FIRES, and respawns don't
  // shut the scene down, so un-removed ones piled up per respawn.
  state.stopListener = stop;
  scene.events.once('shutdown', stop);
}

/**
 * End the respawn shimmer: kill its timer, free the ring and restore the
 * ship to full alpha (unless it is wrecked — respawn() owns that case).
 * Idempotent; clears `scene.respawnShimmer`.
 * @param {import('../Game.js').default} scene
 */
export function stopRespawnShimmer(scene) {
  const state = scene.respawnShimmer;
  scene.respawnShimmer = null;
  if (!state) return;
  if (state.timer) state.timer.remove(false);
  if (state.endCall) state.endCall.remove(false);
  // v5-M10/M11 review: drop this state's shutdown listener too.
  if (state.stopListener) {
    scene.events.off('shutdown', state.stopListener);
    state.stopListener = null;
  }
  if (state.ring && !state.ring.destroyed) state.ring.destroy();
  const sprite = scene.player && scene.player.sprite;
  if (sprite && sprite.active && !scene.player.dead) sprite.setAlpha(1);
}

/**
 * Debug seam for the e2e shard tests: end the run immediately (bypasses
 * lives and ?god=1) so a spec can reach GameOver deterministically and
 * check the save was written. Returns false in attract/demo (those never
 * reach GameOver) or while the run is already ending / a card is up.
 * @param {import('../Game.js').default} scene
 * @returns {boolean} whether the run was ended
 */
export function debugEndRun(scene) {
  if (scene.demo || scene.attract) return false;
  if (scene.stoppingAt !== null || scene.upgradeScreen || scene.player.dead) {
    return false;
  }
  scene.lives = { lives: 1 };
  scene.invulnUntil = 0;
  hitPlayer(scene);
  return true;
}