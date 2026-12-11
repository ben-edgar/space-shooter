// Ship abilities wiring (v3 M4): the Z key (v4-M3, was E) and the touch
// ability button call tryUseAbility, which checks eligibility (pure, src/logic/abilities.js)
// and runs the ship's effect here. The demo autopilot's "ability when a
// diver is close" rule lives in maybeAutoUseAbility (same pure gate).
// Everything visual — the HUD cooldown ring, the touch-button ring, the
// dash trail, the Aegis Wall ring, the Hue Pulse nova — is drawn from this
// module; Game.update calls updateAbilityHud every frame.
import { playSfx, playSfxInScene } from '../../audio/Sfx.js';
import { playfieldOf } from '../../ui/viewport.js';
import { clamp } from '../../logic/layout.js';
import { PLAYFIELD_MARGIN } from '../../logic/playfield.js';
import { ABILITY_BUTTON_RADIUS } from '../../logic/touch.js';
import {
  abilityFor, abilityReady, nextReadyAt, cooldownProgress,
  hueBurstAngles, hueBurstHues, closestDiverDistance, autoUseAbility,
  abilityReadoutSub, abilityReadyPulseDue,
  rewindTarget, pushRewindSample, hueNovaSelect,
} from '../../logic/abilities.js';
import { damageEnemy } from './combat.js';
import { haptic } from './haptics.js';
import { explodeCapped } from '../../logic/particleCap.js';

// Dash tuning: the 240px burst plays out over this many ms (fast, but the
// trail is visible); the i-frames come from the ability def (250ms).
const DASH_RING_COUNT = 5;
// Hue Pulse nova ring: expands well past the screen diagonal's half so it
// reads as covering the WHOLE screen (damage is hue-filtered, not radial).
const HUE_PULSE_RING_MS = 420;
const HUE_PULSE_RING_SCALE = 34; // 28px texture * 34 ≈ 950px across

/** The ship's Coolant tier (0 when the save predates the track). */
function coolantLevel(scene) {
  return scene.permStats?.coolant ?? 0;
}

/**
 * May the ability fire RIGHT NOW? Pure-ish scene gate shared by the Z key,
 * the touch button: never in attract/demo (the autopilot has its own path),
 * never while wrecked, paused, on the upgrade-card screen, showing a WAVE
 * card, or during the game-over freeze — and never off cooldown.
 * @param {import('../Game.js').default} scene
 * @param {number} [time] scene time in ms (defaults to scene.time.now)
 * @returns {boolean}
 */
export function canUseAbility(scene, time = scene.time.now) {
  if (!scene || !scene.player) return false;
  if (scene.attract || scene.demo) return false;
  if (scene.player.dead) return false;
  if (scene.gamePaused || scene.upgradeScreen) return false;
  if (scene.stoppingAt !== null) return false;
  if (scene.waveCardStart !== null) return false;
  const def = abilityFor(scene.shipId);
  if (!def) return false;
  return abilityReady(scene, time);
}

/**
 * Use the ship's ability if it is ready (the Z key / touch button path).
 * False when anything blocks it — including the cooldown, so a second Z
 * within the window does nothing at all.
 * @param {import('../Game.js').default} scene
 * @param {number} [time] scene time in ms
 * @returns {boolean} whether the ability fired
 */
export function tryUseAbility(scene, time = scene.time.now) {
  if (!canUseAbility(scene, time)) return false;
  useAbility(scene, time);
  scene.abilityReadyAt = nextReadyAt(scene, time, coolantLevel(scene));
  // v4-M4: arm the one-shot ready pulse + chime — it fires when the charge
  // turns ready again (updateAbilityHud), never at run start.
  scene.abilityChargeArmed = true;
  scene.abilityUses = (scene.abilityUses ?? 0) + 1;
  playSfx('upgradePick');
  // v4-M9: a 30 ms buzz on the ability firing (pure gate: never in
  // demo/attract, never on a hidden page, never with the setting off).
  haptic(scene, 'abilityUsed');
  return true;
}

/**
 * ?demo=1: the autopilot uses its ability whenever a diver closes in (the
 * pure autoUseAbility rule). Runs after the autopilot's own decisions.
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 * @param {Array<{x: number, y: number}>} divers diver positions
 */
export function maybeAutoUseAbility(scene, time, divers) {
  const def = abilityFor(scene.shipId);
  if (!def || !abilityReady(scene, time) || scene.player.dead) return false;
  const dist = closestDiverDistance(
    scene.player.sprite.x, scene.player.sprite.y, divers);
  if (!autoUseAbility(def, scene, time, coolantLevel(scene), dist)) {
    return false;
  }
  useAbility(scene, time);
  scene.abilityReadyAt = nextReadyAt(scene, time, coolantLevel(scene));
  scene.abilityUses = (scene.abilityUses ?? 0) + 1;
  return true;
}

/** Run the ship's ability effect (eligibility already checked). */
function useAbility(scene, time) {
  const def = abilityFor(scene.shipId);
  switch (def.id) {
    case 'dash': doDash(scene, time, def); break;
    case 'hueBurst': doHueBurst(scene, def); break;
    case 'aegisWall': doAegisWall(scene, time, def); break;
    case 'huePulse': doHuePulse(scene, def); break;
    case 'overcharge': doOvercharge(scene, time, def); break;
    case 'flare': doFlare(scene, time, def); break;
    case 'quake': doQuake(scene, time, def); break;
    case 'rewind': doRewind(scene, time, def); break;
    case 'hueNova': doHueNova(scene, time, def); break;
    default: break; // unreachable: abilityFor only returns table entries
  }
}

/**
 * Whisper — Dash: a 240px burst toward the ship's facing (its last movement
 * direction, defaulting to right), clamped into the playfield, with a short
 * ring trail and 250ms of i-frames. The i-frames ride the EXISTING
 * invulnUntil mechanism WITHOUT the respawn blink tween — the hit handlers
 * already pass shots/divers through while invulnUntil is in the future, and
 * nothing here touches the respawn flow.
 */
function doDash(scene, time, def) {
  const dir = scene.player.facing === -1 ? -1 : 1;
  const field = playfieldOf(scene);
  const sprite = scene.player.sprite;
  const from = sprite.x;
  const to = clamp(from + dir * def.distancePx,
    field.x + PLAYFIELD_MARGIN, field.right - PLAYFIELD_MARGIN);
  // Particle trail: a puff at the start, the end and the midpoint.
  if (scene.playerFx) {
    for (let i = 0; i < DASH_RING_COUNT; i++) {
      const t = i / (DASH_RING_COUNT - 1);
      explodeCapped(scene, scene.playerFx, 3, from + (to - from) * t, sprite.y);
    }
  }
  scene.tweens.add({
    targets: sprite,
    x: to,
    duration: def.dashMs,
    ease: 'Cubic.easeOut',
  });
  scene.invulnUntil = Math.max(scene.invulnUntil, time + def.iFramesMs);
}

/**
 * Wasp — Hue Burst: 12 bullets in a symmetric fan, alternating magenta/
 * cyan starting with the ship's current hue. Each bullet goes through the
 * REAL bullet pipeline (spawnOne stamps the run's speed/damage/pierce/
 * homing), so a matching-hue bullet damages as usual and the off-hue ones
 * simply pass through enemies — no hue-rule bypass, both hues exist.
 */
function doHueBurst(scene, def) {
  const angles = hueBurstAngles(def.shots);
  const hues = hueBurstHues(def.shots, scene.player.hue);
  const x = scene.player.sprite.x;
  const y = scene.player.sprite.y - scene.player.muzzleOffset;
  const eff = scene.bullets.effects;
  let first = null;
  for (let i = 0; i < angles.length; i++) {
    const bullet = scene.bullets.spawnOne(x, y, hues[i], eff, angles[i]);
    if (bullet && !first) first = bullet;
  }
  if (first) playSfx('shoot');
}

/**
 * Bulwark — Aegis Wall: 4s of invulnerability via the existing invulnUntil
 * mechanism, with the Aegis ring (Bulwark's shield visual) shown for the
 * whole window — Game.update keeps the ring visible while aegisWallUntil
 * is in the future, even with zero charges.
 */
function doAegisWall(scene, time, def) {
  scene.aegisWallUntil = time + def.invulnMs;
  scene.invulnUntil = Math.max(scene.invulnUntil, scene.aegisWallUntil);
  // The ring is shown/hidden by Game.update's per-frame aegis rule (which
  // knows about aegisWallUntil) — no direct visual call here, or a
  // zero-charge Bulwark would flicker the ring off for one frame.
}

/**
 * Prism — Hue Pulse: a nova that deals `damage` (2) to EVERY alive enemy
 * whose hue matches the ship's current hue, anywhere on screen, with a big
 * hue-tinted expanding ring. Damage goes through the real kill pipeline
 * (damageEnemy: score, drops, Executor, kill juice all behave like shots).
 */
function doHuePulse(scene, def) {
  const hue = scene.player.hue;
  const x = scene.player.sprite.x;
  const y = scene.player.sprite.y;
  const ring = scene.add.image(x, y, 'ring')
    .setTint(hue).setDepth(6).setScale(0.5).setAlpha(0.95);
  scene.tweens.add({
    targets: ring,
    scale: HUE_PULSE_RING_SCALE,
    alpha: 0,
    duration: HUE_PULSE_RING_MS,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
  for (const e of [...scene.enemies.group.getChildren()]) {
    if (!e.active || e.hue !== hue) continue;
    damageEnemy(scene, e, def.damage);
  }
}

/**
 * Lancet — Overcharge (v5-M9): 3 s of DOUBLE damage. The window is one
 * pause-shifted timestamp (`overchargeUntil`, read by Bullets.fire through
 * the pure overchargeActive gate); bullets fired inside it carry the
 * doubled damage, bullets already in flight do not.
 */
function doOvercharge(scene, time, def) {
  scene.overchargeUntil = time + def.durationMs;
  // A quick hue-tinted pulse around the ship reads as "charged up".
  const ring = scene.add.image(scene.player.sprite.x, scene.player.sprite.y,
    'ring').setTint(scene.player.hue).setDepth(6).setScale(0.5).setAlpha(0.9);
  scene.tweens.add({
    targets: ring, scale: 3, alpha: 0, duration: 380,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
}

/**
 * Moth — Flare (v5-M9): a decoy burned at the ship's position. While the
 * window is up (3 s), every dive the scheduler launches converges on the
 * flare's x instead of the ship's (the pure flareTargetX predicate in
 * src/logic/abilities.js, wired in scenes/game/dive.js). The decoy itself
 * is a small pulsing ring that dies with the window.
 */
function doFlare(scene, time, def) {
  const x = scene.player.sprite.x;
  const y = scene.player.sprite.y - 34; // lit ABOVE the ship: a target, not a trail
  scene.flareUntil = time + def.durationMs;
  scene.flareX = x;
  scene.flareY = y;
  const fx = scene.add.image(x, y, 'ring')
    .setTint(scene.player.hue).setDepth(6).setScale(0.6).setAlpha(0.9);
  scene.flareFx = fx;
  scene.tweens.add({
    targets: fx, scale: 1.6, duration: 320, yoyo: true, repeat: -1,
    ease: 'Sine.inOut',
  });
  scene.time.delayedCall(def.durationMs, () => {
    if (!fx.destroyed) {
      scene.tweens.killTweensOf(fx);
      fx.destroy();
    }
    if (scene.flareFx === fx) scene.flareFx = null;
  });
}

/**
 * Anvil — Quake (v5-M9): a shockwave from the ship. Every DIVER on screen
 * is stunned for 1.5 s (stunUntil freezes its dive clock — see
 * src/entities/enemies/behavior.js), and the formation is knocked UP by
 * the pure quakePushOffsetPx curve for QUAKE_PUSH_MS. The visual is an
 * expanding ring from the ship's row.
 */
function doQuake(scene, time, def) {
  scene.quakeStartedAt = time;
  let stunned = 0;
  for (const e of scene.enemies.group.getChildren()) {
    if (!e.active || e.state !== 'diving') continue;
    e.stunUntil = time + def.stunMs;
    stunned += 1;
  }
  const ring = scene.add.image(scene.player.sprite.x,
    scene.player.sprite.y, 'ring')
    .setTint(0xffffff).setDepth(6).setScale(0.5).setAlpha(0.9);
  scene.tweens.add({
    targets: ring, scale: 22, alpha: 0, duration: 500,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
  // e2e seam: how many divers the last quake caught.
  scene.quakeStunned = stunned;
}

/**
 * Record ONE rewind position sample (v5-M9 Echo). Called from Game.update
 * every frame while the Echo flies and lives; the ring is a plain array of
 * {t, x, y} on the pause-shifted clock, and resumeFromPause shifts every
 * sample's `t` through timeBookkeeping — so "2 s ago" never reaches into a
 * paused stretch of the run.
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function recordRewindSample(scene, time) {
  if (scene.shipId !== 'echo') return;
  if (!scene.player || scene.player.dead) return;
  pushRewindSample(scene.rewindRing,
    scene.player.sprite.x, scene.player.sprite.y, time);
}

/**
 * Echo — REWIND (v5-M9): snap back to where the ship was 2 s ago (the pure
 * rewindTarget lookup over the position ring buffer; the ability def carries
 * the window and tolerance). A translucent hull ghost is left at the old
 * spot so the snap reads. With no history that old yet (a run younger than
 * the window) the ability still fires but the ship stays put. The snap is a
 * teleport — it CAN land inside a bullet's path; that is the player's call
 * (DESIGN: the snap must not pass through bullets unfairly, and a teleport
 * passes through nothing).
 */
function doRewind(scene, time, def) {
  const sprite = scene.player.sprite;
  const from = { x: sprite.x, y: sprite.y };
  const target = rewindTarget(scene.rewindRing, time,
    def.rewindMs, def.toleranceMs);
  scene.rewindSnapped = Boolean(target);
  if (target) {
    // Hull ghost at the spot we left (decor only, fades fast).
    const ghost = scene.add.image(from.x, from.y, scene.player.textureKey)
      .setTint(scene.player.hue).setDepth(5).setAlpha(0.6);
    scene.tweens.add({
      targets: ghost, alpha: 0, scale: 1.3, duration: 320,
      ease: 'Quad.easeOut', onComplete: () => ghost.destroy(),
    });
    // Teleport: clamp like every other placement so a resize can never have
    // left a stale ring sample outside the current playfield.
    const field = playfieldOf(scene);
    const x = clamp(target.x, field.x + PLAYFIELD_MARGIN,
      field.right - PLAYFIELD_MARGIN);
    const y = clamp(target.y, field.y + PLAYFIELD_MARGIN,
      field.bottom - PLAYFIELD_MARGIN);
    sprite.setPosition(x, y);
    sprite.body.reset(x, y);
    scene.player.placeAccent();
    scene.rewindTo = { x, y };
  }
  // The snap cue: a ring at the old spot and one at the new one.
  for (const p of target ? [from, { x: sprite.x, y: sprite.y }] : [from]) {
    const ring = scene.add.image(p.x, p.y, 'ring')
      .setTint(scene.player.hue).setDepth(6).setScale(0.4).setAlpha(0.9);
    scene.tweens.add({
      targets: ring, scale: 2, alpha: 0, duration: 300,
      ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
    });
  }
}

/**
 * Halo — HUE NOVA (v5-M9): every ENEMY bullet within `radiusPx` of the ship
 * BECOMES A SHARD — the bullet dies and a gold shard flings from its spot to
 * the player, collecting there (ShardPickups.fling). The pure selection is
 * hueNovaSelect (src/logic/abilities.js); bullets outside the ring are
 * untouched. A hue-tinted nova ring reads the radius.
 */
function doHueNova(scene, time, def) {
  const x = scene.player.sprite.x;
  const y = scene.player.sprite.y;
  const live = scene.enemyBullets.group.getChildren()
    .filter((b) => b.active);
  const picks = hueNovaSelect(live, x, y, def.radiusPx);
  for (const b of picks) {
    const bx = b.x;
    const by = b.y;
    b.destroy();
    scene.shardPickups.fling(bx, by, x, y);
  }
  // e2e seam: how many bullets the last nova converted.
  scene.hueNovaConverted = picks.length;
  const ring = scene.add.image(x, y, 'ring')
    .setTint(scene.player.hue).setDepth(6).setScale(0.5).setAlpha(0.95);
  // 28px texture * scale ≈ the conversion radius across.
  const scale = (def.radiusPx * 2) / 28;
  scene.tweens.add({
    targets: ring, scale, alpha: 0, duration: 420,
    ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
  });
}

/**
 * The debug seam behind the e2e cooldown checks: fast-forward the ability
 * cooldown by stamping it ready at the current scene time (honest — it just
 * moves the timestamp; everything downstream reads the same field).
 * @param {import('../Game.js').default} scene
 */
export function debugAbilityRecharge(scene) {
  scene.abilityReadyAt = scene.time.now;
}

/**
 * v4-M4: the off-cooldown cue — a soft jsfxr chime (`abilityReady`, volume
 * rides the master SFX setting) plus a 300 ms gold pulse: both cooldown
 * rings and the ✦ button scale 1.0 → 1.15 → 1.0 and the button tints gold.
 * Scale/tint only, never a flash, so Reduced Flashing keeps the full cue.
 * Fired only when a USED ability turns ready mid-run (the pure
 * abilityReadyPulseDue gate), never at run start or in the attract backdrop.
 * @param {import('../Game.js').default} scene
 */
function fireReadyPulse(scene) {
  playSfxInScene(scene, 'abilityReady');
  // v4-M9: a 12 ms tick alongside the chime — the same door, so the pure
  // gate (demo/hidden/setting) decides for both.
  haptic(scene, 'abilityReady');
  if (scene.attract || !scene.tweens) return;
  // Ring pulse: a proxy tween drives scene.abilityRingScale, which
  // updateAbilityHud (next frame, and every frame after) applies to the
  // radii of both cooldown-ring graphics.
  if (scene.abilityPulseTween) scene.abilityPulseTween.stop();
  const proxy = { s: 1 };
  scene.abilityRingScale = 1;
  scene.abilityPulseTween = scene.tweens.add({
    targets: proxy, s: 1.15, duration: 150, yoyo: true,
    ease: 'Sine.easeInOut',
    onUpdate: () => { scene.abilityRingScale = proxy.s; },
    onComplete: () => {
      scene.abilityRingScale = 1;
      scene.abilityPulseTween = null;
    },
  });
  // Button pulse: the ✦ image itself scales and tints gold, then resets.
  const btn = scene.abilityButton;
  if (btn && btn.visible && !btn.destroyed) {
    scene.tweens.killTweensOf(btn);
    btn.setScale(1).setTint(0xffd75e);
    scene.tweens.add({
      targets: btn, scale: 1.15, duration: 150, yoyo: true,
      ease: 'Sine.easeInOut',
      onComplete: () => {
        if (btn.destroyed) return;
        btn.setScale(1).clearTint();
      },
    });
  }
}

/**
 * Repaint the ability HUD indicator + the touch button's cooldown ring.
 * Called from Game.update every frame (the overlays that cover the HUD stop
 * it for free). Draws: a 14px-radius ring under SCORE on the left (background
 * circle + progress arc, gold when ready) with the trigger key + ability name
 * and the v4-M4 sub-line (countdown / gold READY) beside it, and — on touch
 * devices — the same arc around the bottom-left ability button. Also fires
 * the one-shot off-cooldown pulse + chime when a USED ability turns ready
 * mid-run (abilityReadyPulseDue).
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function updateAbilityHud(scene, time) {
  const def = abilityFor(scene.shipId);
  if (!def) return;
  const progress = cooldownProgress(scene, time, coolantLevel(scene));
  const ready = progress >= 1;
  if (abilityReadyPulseDue(scene, ready)) {
    scene.abilityChargeArmed = false;
    fireReadyPulse(scene);
  }
  // v4-M4 ready pulse: the rings redraw around this scale every frame.
  const ringScale = Number.isFinite(scene.abilityRingScale)
    ? scene.abilityRingScale : 1;
  const drawArc = (g, cx, cy, r) => {
    g.clear();
    const rr = r * ringScale;
    g.lineStyle(3, 0x3a3a52, 0.9);
    g.strokeCircle(cx, cy, rr);
    if (progress > 0.001) {
      g.lineStyle(3, ready ? 0xffd75e : 0x22e6ff, ready ? 1 : 0.85);
      g.beginPath();
      g.arc(cx, cy, rr, -Math.PI / 2,
        -Math.PI / 2 + progress * Math.PI * 2, false);
      g.strokePath();
    }
  };
  if (scene.abilityRingGfx && scene.abilityHudPos) {
    const { x, y } = scene.abilityHudPos;
    drawArc(scene.abilityRingGfx, x, y, 13);
    if (scene.abilityText) {
      scene.abilityText.setColor(ready ? '#ffd75e' : '#9aa0b4');
    }
    // v4-M4 sub-line: the seconds left while charging ("6.4s"), or the word
    // READY in gold at full charge (both from the pure abilityReadoutSub).
    if (scene.abilitySubText) {
      scene.abilitySubText.setText(
        abilityReadoutSub(scene.abilityReadyAt - time));
      scene.abilitySubText.setColor(ready ? '#ffd75e' : '#9aa0b4');
    }
  }
  if (scene.abilityButtonRing && scene.abilityButton?.visible) {
    drawArc(scene.abilityButtonRing, scene.abilityButton.x,
      scene.abilityButton.y, ABILITY_BUTTON_RADIUS + 4);
  }
}