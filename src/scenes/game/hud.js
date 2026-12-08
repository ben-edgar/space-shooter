// HUD construction, layout and updates (extracted from src/scenes/Game.js
// unchanged — M2 split). v3 M1a: score pinned to the LEFT canvas edge,
// lives/wave to the RIGHT canvas edge, hue swatch top-center — all with 16px
// margins and a 960-tall full-width playfield. Positions are re-applied on
// every resize (layoutHud, called from Game.layoutViewport).
import { buildShardTexture } from '../../entities/ShardPickups.js';
import { abilityFor } from '../../logic/abilities.js';
import { CHAIN_HUD_AT } from '../../logic/chain.js';
import { sigilGlyphForHue } from '../../logic/sigils.js';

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
  // Ability indicator (v3 M4): a cooldown ring on the LEFT edge under the
  // fullscreen button (which owns y+40..y+88) with the ability's name
  // beside it. The arc itself is redrawn every frame by updateAbilityHud
  // (src/scenes/game/ability.js); only the objects live here so layoutHud
  // can re-place them on resize.
  const abilityDef = abilityFor(scene.shipId);
  scene.abilityRingGfx = scene.add.graphics().setDepth(10);
  scene.abilityText = abilityDef
    ? scene.add.text(field.x + 62, field.y + 124, abilityDef.name, {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#9aa0b4',
    }).setOrigin(0, 0.5).setDepth(10)
    : null;
  scene.abilityHudPos = { x: field.x + 40, y: field.y + 124 };
  if (scene.attract) {
    // Backdrop for the Title: the dimmed attract game shows action, not
    // chrome. The Title layered on top owns the visible state.
    scene.scoreText.setVisible(false);
    scene.livesText.setVisible(false);
    scene.waveText.setVisible(false);
    scene.chainText.setVisible(false);
    scene.hueLabel.setVisible(false);
    scene.hueSwatch.setVisible(false);
    if (scene.altHueTag) scene.altHueTag.setVisible(false);
    scene.shardIcon.setVisible(false);
    scene.shardText.setVisible(false);
    scene.abilityRingGfx.setVisible(false);
    if (scene.abilityText) scene.abilityText.setVisible(false);
  }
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
  scene.waveText.setPosition(field.right - 16, field.y + 34);
  scene.chainText.setPosition(field.x + 16, field.y + 32);
  scene.hueLabel.setPosition(field.cx - 22, field.y + 16);
  scene.hueSwatch.setPosition(field.cx - 10, field.y + 16);
  if (scene.hueMarkText) {
    scene.hueMarkText.setPosition(field.cx - 10, field.y + 16);
  }
  if (scene.altHueTag) scene.altHueTag.setPosition(field.cx + 8, field.y + 16);
  // Ability indicator under the fullscreen button (v3 M4); the ring's
  // centre is redrawn around abilityHudPos every frame by updateAbilityHud.
  scene.abilityHudPos = { x: field.x + 40, y: field.y + 124 };
  if (scene.abilityText) {
    scene.abilityText.setPosition(field.x + 62, field.y + 124);
  }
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
    text.setText(`CHAIN ×${chain}`);
    text.setVisible(true);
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