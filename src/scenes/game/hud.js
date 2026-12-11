// HUD construction, layout and updates (extracted from src/scenes/Game.js
// unchanged — M2 split). v3 M1a: score pinned to the LEFT canvas edge,
// lives/wave to the RIGHT canvas edge, hue swatch top-center — all with 16px
// margins and a 960-tall full-width playfield. Positions are re-applied on
// every resize (layoutHud, called from Game.layoutViewport).
import { buildShardTexture } from '../../entities/ShardPickups.js';
import { abilityFor, abilityReadoutLabel } from '../../logic/abilities.js';
import { CHAIN_HUD_AT } from '../../logic/chain.js';
import { sigilGlyphForHue } from '../../logic/sigils.js';
import { isTouchDevice } from '../../ui/touch.js';

/**
 * Create every HUD object (score, shard counter, lives, wave, hue swatch)
 * and hide them all for the Title's attract backdrop. Must be called with
 * scene.lives, scene.ship and scene.attract already set.
 * @param {import('../Game.js').default} scene the Game scene
 * @param {{x: number, y: number, cx: number, right: number}} field playfield
 */
export function buildHud(scene, field) {
  // The shard icon below needs its texture: build it FIRST (idempotent) —
  // buildHud runs before setupWorld constructs the ShardPickups manager that
  // used to build it, so without this the icon is a missing-texture box.
  buildShardTexture(scene);
  scene.scoreText = scene.add.text(field.x + 16, field.y + 8, 'SCORE 0', {
    fontFamily: 'monospace',
    fontSize: '16px',
    color: '#ffffff',
  }).setOrigin(0, 0).setDepth(10);

  // Shard counter under WAVE on the right: a small gold diamond + the run
  // count. Right side, not the left: the fullscreen button lives top-left
  // inside the field (src/ui/fullscreen.js).
  scene.shardIcon = scene.add.image(field.right - 60, field.y + 67, 'shard')
    .setDepth(10);
  scene.shardText = scene.add.text(field.right - 16, field.y + 60, '0', {
    fontFamily: 'monospace',
    fontSize: '14px',
    color: '#ffd23f',
  }).setOrigin(1, 0).setDepth(10);

  scene.livesText = scene.add.text(field.right - 16, field.y + 8, `LIVES ${scene.lives.lives}`, {
    fontFamily: 'monospace',
    fontSize: '16px',
    color: '#ffffff',
  }).setOrigin(1, 0).setDepth(10);

  // v3-M12 low-life feedback: a large soft red vignette (radial gradient
  // drawn ONCE into a canvas texture) that fades in around the edges while
  // the ship has exactly 1 life left, alongside the red pulse on the LIVES
  // text (setLivesHud). Hidden unless lives === 1.
  buildLowLifeVignette(scene);

  // Small persistent wave readout under LIVES (the WAVE N card is transient).
  scene.waveText = scene.add.text(field.right - 16, field.y + 34, 'WAVE 1', {
    fontFamily: 'monospace',
    fontSize: '14px',
    color: '#9aa0b4',
  }).setOrigin(1, 0).setDepth(10);

  // Hue chain counter (v3-M7): under the score on the LEFT edge, shown
  // only from CHAIN_HUD_AT up (updateChainHud); a break flashes it grey
  // (scenes/game/chain.js flashChainBreak) before it hides.
  scene.chainBreakFlash = false;
  scene.chainText = scene.add.text(field.x + 16, field.y + 32, 'CHAIN ×0', {
    fontFamily: 'monospace',
    fontSize: '14px',
    color: '#ffffff',
  }).setOrigin(0, 0).setDepth(10).setVisible(false);

  // HUD hue indicator: a "HUE" swatch top-center of the CANVAS, filled
  // with the player's current hue (readable at a glance during the twist).
  const hudY = field.y + 16;
  scene.hueLabel = scene.add.text(field.cx - 22, hudY, 'HUE', {
    fontFamily: 'monospace',
    fontSize: '14px',
    color: '#ffffff',
  }).setOrigin(1, 0.5).setDepth(10);
  scene.hueSwatch = scene.add.rectangle(
    field.cx - 10, hudY, 18, 18, 0xffffff)
    .setStrokeStyle(1, 0xffffff, 0.7)
    .setDepth(10);
  // v3-M11 colorblind marks: the SAME ▲/● glyph system as the enemy sigils
  // rides the swatch — with marks on, the player's hue is never colour-only.
  // Off (the default) the swatch stays exactly as it was.
  scene.hueMarkText = scene.colorblind === true && !scene.attract
    ? scene.add.text(field.cx - 10, hudY,
        scene.player ? sigilGlyphForHue(scene.player.hue) : '', {
      fontFamily: 'monospace',
      fontSize: '13px',
      color: '#05010f',
    }).setOrigin(0.5).setDepth(11)
    : null;
  // Prism's HUD marker (M7): a small "ALT" tag next to the swatch says
  // the gun alternates hues on its own, whatever the swatch shows.
  scene.altHueTag = scene.ship.special === 'altHue'
    ? scene.add.text(field.cx + 8, hudY, 'ALT', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#ffffff',
    }).setOrigin(0, 0.5).setDepth(10)
    : null;
  // Ability indicator (v3 M4, v4-M4): a cooldown ring on the LEFT edge under
  // the fullscreen button (which owns y+40..y+88) with the trigger key and
  // ability name beside it (`Z DASH` on keyboard / `✦ DASH` on touch), and a
  // small sub-line under the name: the seconds left while charging, or the
  // word READY in gold at full charge (repainted every frame by
  // updateAbilityHud, src/scenes/game/ability.js). Only the objects live
  // here so layoutHud can re-place them on resize; the tap target that makes
  // the readout fire the ability on TOUCH is wired in scenes/game/input.js.
  const abilityDef = abilityFor(scene.shipId);
  scene.abilityRingGfx = scene.add.graphics().setDepth(10);
  // Ready-pulse driver (v4-M4): fireReadyPulse tweens this 1 -> 1.15 -> 1
  // and updateAbilityHud scales both cooldown rings by it (scale/tint cue,
  // never a flash — Reduced Flashing safe).
  scene.abilityRingScale = 1;
  scene.abilityText = abilityDef
    ? scene.add.text(field.x + 62, field.y + 122,
        abilityReadoutLabel(abilityDef, isTouchDevice()), {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#9aa0b4',
    }).setOrigin(0, 0.5).setDepth(10)
    : null;
  scene.abilitySubText = abilityDef
    ? scene.add.text(field.x + 62, field.y + 135, 'READY', {
      fontFamily: 'monospace',
      fontSize: '11px',
      color: '#ffd75e',
    }).setOrigin(0, 0).setDepth(10)
    : null;
  scene.abilityHudPos = { x: field.x + 40, y: field.y + 124 };
  // QA fix: a subtle dark back-plate behind the readout so the gold key /
  // name / READY text stays readable when dense waves fly through the upper
  // third of a phone screen. Sized and placed by layoutAbilityHud (below),
  // under the HUD texts (depth 9 vs 10) but above the world (enemies sit at
  // depth 0, effects <= 6). Same 0x05010f family as the enemy-callout panel
  // (callouts.js), just softer.
  scene.abilityBackplate = abilityDef
    ? scene.add.rectangle(0, 0, 10, 10, 0x05010f, 0.55)
        .setOrigin(0).setDepth(9)
    : null;
  layoutAbilityHud(scene, field);
  if (scene.attract) {
    // Backdrop for the Title: the dimmed attract game shows action, not
    // chrome. The Title layered on top owns the visible state.
    scene.scoreText.setVisible(false);
    scene.livesText.setVisible(false);
    if (scene.lowLifeVignette) scene.lowLifeVignette.setVisible(false);
    scene.waveText.setVisible(false);
    scene.chainText.setVisible(false);
    scene.hueLabel.setVisible(false);
    scene.hueSwatch.setVisible(false);
    if (scene.altHueTag) scene.altHueTag.setVisible(false);
    scene.shardIcon.setVisible(false);
    scene.shardText.setVisible(false);
    scene.abilityRingGfx.setVisible(false);
    if (scene.abilityText) scene.abilityText.setVisible(false);
    if (scene.abilitySubText) scene.abilitySubText.setVisible(false);
    if (scene.abilityBackplate) scene.abilityBackplate.setVisible(false);
  }
}

/**
 * Place the ability readout's dark back-plate around the ring + texts. The
 * ring is centred on abilityHudPos with a 13px radius scaled up to 1.15 by
 * the ready pulse (plus its 3px stroke); the texts start 22px right of the
 * ring centre. A 4px padding keeps the plate clear of both. The main label
 * ("Z DASH" / "✦ DASH", 16px) is always wider than the sub-line ("READY" /
 * "6.4s", 11px), so its measured width sets the right edge.
 * @param {import('../Game.js').default} scene
 * @param {{x: number, y: number}} field
 */
export function layoutAbilityHud(scene, field) {
  const plate = scene.abilityBackplate;
  if (!plate) return;
  const { x, y } = scene.abilityHudPos;
  const left = x - 13 * 1.15 - 1.5 - 4;   // ring outer edge + padding
  const top = y - 13 * 1.15 - 1.5 - 4;
  const right = x + 22
    + (scene.abilityText ? scene.abilityText.width : 0) + 4;
  const bottom = field.y + 135 + 13 + 4;  // 11px sub-line + padding
  plate.setPosition(left, top);
  plate.setSize(right - left, bottom - top);
}

/**
 * Re-place every HUD element against the current playfield rect: 16px
 * margins inside the canvas edges — score pinned LEFT, lives and wave
 * pinned RIGHT, hue swatch top-center. The fullscreen button lives far
 * below all of these.
 */
export function layoutHud(scene, field) {
  scene.scoreText.setPosition(field.x + 16, field.y + 8);
  // Shard counter sits BELOW the touch pause button (y+64..y+112 on touch
  // devices — see pauseButtonRect) so it never overlaps it on phones.
  scene.shardIcon.setPosition(field.right - 38, field.y + 128);
  scene.shardText.setPosition(field.right - 16, field.y + 121);
  scene.livesText.setPosition(field.right - 16, field.y + 8);
  // The low-life vignette covers the WHOLE canvas (soft edges, so a
  // non-uniform scale from the 256px master is invisible).
  if (scene.lowLifeVignette) {
    scene.lowLifeVignette
      .setPosition(scene.scale.width / 2, scene.scale.height / 2)
      .setScale(scene.scale.width / 256, scene.scale.height / 256);
  }
  scene.waveText.setPosition(field.right - 16, field.y + 34);
  scene.chainText.setPosition(field.x + 16, field.y + 32);
  scene.hueLabel.setPosition(field.cx - 22, field.y + 16);
  scene.hueSwatch.setPosition(field.cx - 10, field.y + 16);
  if (scene.hueMarkText) {
    scene.hueMarkText.setPosition(field.cx - 10, field.y + 16);
  }
  if (scene.altHueTag) scene.altHueTag.setPosition(field.cx + 8, field.y + 16);
  // Ability indicator under the fullscreen button (v3 M4, v4-M4); the ring's
  // centre is redrawn around abilityHudPos every frame by updateAbilityHud.
  scene.abilityHudPos = { x: field.x + 40, y: field.y + 124 };
  if (scene.abilityText) {
    scene.abilityText.setPosition(field.x + 62, field.y + 122);
  }
  if (scene.abilitySubText) {
    scene.abilitySubText.setPosition(field.x + 62, field.y + 135);
  }
  layoutAbilityHud(scene, field);
}

/** Repaint the HUD hue swatch from the player's current hue (and the
 * colorblind ▲/● mark when marks are on). */
export function updateHueHud(scene) {
  scene.hueSwatch.setFillStyle(scene.player.hue);
  if (scene.hueMarkText) {
    scene.hueMarkText.setText(sigilGlyphForHue(scene.player.hue));
  }
}

/**
 * Hue-chain HUD (v3-M7): show "CHAIN ×N" from CHAIN_HUD_AT up, hide below
 * it. A break flash in flight (flashChainBreak, grey fade) owns the text
 * until it completes — this never fights it.
 * @param {import('../Game.js').default} scene
 */
export function updateChainHud(scene) {
  const text = scene.chainText;
  if (!text || scene.attract) return;
  const chain = scene.chain ? scene.chain.chain : 0;
  if (chain >= CHAIN_HUD_AT) {
    // v4-M2: a break flash fades the text to alpha 0; whenever the chain is
    // at/above the threshold again the text must be FULLY visible — kill any
    // break tween still in flight and restore alpha 1 (otherwise a rebuilt
    // chain shows an invisible counter for good).
    // v5-M1c: killing the tween also SKIPS its onComplete (the color and
    // visibility reset), so a chain that recrosses the threshold INSIDE the
    // 350 ms break fade stayed grey forever. Restore the white color here
    // too — whenever the counter is shown it is white at alpha 1.
    scene.tweens.killTweensOf(text);
    scene.chainBreakFlash = false;
    text.setText(`CHAIN ×${chain}`);
    text.setVisible(true);
    text.setColor('#ffffff');
    text.setAlpha(1);
  } else if (!scene.chainBreakFlash) {
    text.setVisible(false);
  }
}

/**
 * Repaint the HUD shard count from the run counter: collected pickups, plus
 * any ?runShards=N debug grant, minus what the run SPENT on card-screen
 * rerolls/locks (v3 M3 — spent shards never reach the bank).
 */
export function updateShardHud(scene) {
  scene.shardsEarned = Math.max(0,
    scene.shardPickups.collected
    + (scene.shardBonus ?? 0)
    - (scene.shardsSpent ?? 0));
  scene.shardText.setText(String(scene.shardsEarned));
}

/**
 * The run's spendable shard balance (v3 M3 card-screen shop): same math as
 * the HUD counter, computed fresh (the HUD only repaints on collect/spend).
 * @param {import('../Game.js').default} scene
 * @returns {number}
 */
export function runShardBalance(scene) {
  return Math.max(0,
    scene.shardPickups.collected
    + (scene.shardBonus ?? 0)
    - (scene.shardsSpent ?? 0));
}

/**
 * M9 juice: pulse the HUD shard counter (icon + text) when a shard is
 * collected. Restart-safe: a rapid collection chain re-fires the pop
 * instead of stacking tweens.
 */
export function pulseShardHud(scene) {
  scene.tweens.killTweensOf([scene.shardText, scene.shardIcon]);
  scene.shardText.setScale(1);
  scene.shardIcon.setScale(1);
  scene.tweens.add({
    targets: [scene.shardText, scene.shardIcon],
    scale: 1.35,
    duration: 90,
    yoyo: true,
    ease: 'Quad.easeOut',
  });
}

// --- v3-M12 low-life feedback ------------------------------------------------

/** Build the one-time vignette texture + the (hidden) overlay image. */
function buildLowLifeVignette(scene) {
  if (!scene.textures.exists('lowLifeVignette')) {
    const tex = scene.textures.createCanvas('lowLifeVignette', 256, 256);
    const ctx = tex.getContext();
    // Transparent centre, deep red edges: a soft radial "heartbeat" frame.
    const grad = ctx.createRadialGradient(128, 128, 70, 128, 128, 182);
    grad.addColorStop(0, 'rgba(140, 12, 34, 0)');
    grad.addColorStop(0.65, 'rgba(140, 12, 34, 0.30)');
    grad.addColorStop(1, 'rgba(90, 4, 20, 0.72)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    tex.refresh();
  }
  // Under the HUD (depth 10), over the world.
  scene.lowLifeVignette = scene.add.image(0, 0, 'lowLifeVignette')
    .setDepth(9).setVisible(false).setAlpha(0);
}

/**
 * v3-M12: repaint the LIVES readout AND drive the low-life feedback. With
 * exactly 1 life left the text turns red and pulses slowly, and the vignette
 * fades in around the screen edges. Reduced Flashing (M11) replaces BOTH
 * pulses with a static dim — no motion, no pulse, same information. Any
 * other life count resets everything to the plain white readout. Called on
 * every life change (hits.js hitPlayer, cards.js Extra Life / Blood Oath,
 * the debugLowLife seam).
 * @param {import('../Game.js').default} scene
 */
export function setLivesHud(scene) {
  const lives = scene.lives.lives;
  const text = scene.livesText;
  const vig = scene.lowLifeVignette ?? null;
  text.setText(`LIVES ${lives}`);
  scene.tweens.killTweensOf(text);
  if (vig) scene.tweens.killTweensOf(vig);
  text.setAlpha(1).setScale(1);
  const lowLife = lives === 1 && !scene.attract;
  if (!lowLife) {
    text.setColor('#ffffff');
    if (vig) { vig.setVisible(false).setAlpha(0); }
    return;
  }
  text.setColor('#ff5566');
  if (scene.reducedFlash) {
    // Static dim: the cue stays, the motion goes.
    text.setAlpha(0.85);
    if (vig) vig.setVisible(true).setAlpha(0.5);
    return;
  }
  // Subtle red pulse on the text; a slow "heartbeat" vignette around it.
  scene.tweens.add({
    targets: text,
    alpha: 0.55,
    duration: 650,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.easeInOut',
  });
  if (vig) {
    vig.setVisible(true).setAlpha(0.25);
    scene.tweens.add({
      targets: vig,
      alpha: 0.6,
      duration: 1300,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}
