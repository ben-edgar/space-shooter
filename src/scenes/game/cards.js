// The upgrade card screen (M5): draft, show, keyboard routing and the pick
// (extracted from src/scenes/Game.js unchanged — M2 split). The scene owns
// the run stacks / derived effects and the card-freeze flag; this module
// owns the screen lifecycle.
import { forcedUpgrade } from '../../urlOptions.js';
import {
  draftUpgrades, takeUpgrade, upgradeById,
} from '../../logic/upgrades.js';
import { deriveEffects } from '../../logic/runEffects.js';
import { gainLife } from '../../logic/lives.js';
import { playSfx } from '../../audio/Sfx.js';
import { showUpgradeCards } from '../../ui/upgradeCards.js';
import { ensureDrone } from './drone.js';
import { startWave } from './wave.js';

// Upgrade card screen (M5): demo/attract autopilot picks a card this long
// after the screen appears, so attract mode never stalls.
const DEMO_PICK_DELAY_MS = 900;

/**
 * Wave cleared: freeze the world and offer 3 drafted cards (src/logic/
 * upgrades.js, drawn on the dedicated card-rng channel so ?seed=N pins the
 * sequence). ?upgrade=<id> forces that upgrade into the first card for
 * tests. The Title's attract backdrop SKIPS the screen entirely (the dimmed
 * backdrop shows action, not menus); ?demo=1 shows it and the autopilot
 * picks by itself after DEMO_PICK_DELAY_MS so attract mode never stalls.
 * @param {import('../Game.js').default} scene
 */
export function showUpgradeScreen(scene) {
  if (scene.attract) {
    // Backdrop: no cards behind the Title — straight to the next wave.
    startWave(scene, scene.waveNumber + 1, scene.time.now);
    return;
  }
  let cards = draftUpgrades({
    count: 3, stacks: scene.runStacks, rng: scene.cardRng,
  });
  if (cards.length === 0) {
    // Pool exhausted (every upgrade at max stacks — 33 picks in): the game
    // is endless, so just continue instead of freezing on an empty screen.
    startWave(scene, scene.waveNumber + 1, scene.time.now);
    return;
  }
  const forcedId = forcedUpgrade();
  if (forcedId) {
    const def = upgradeById(forcedId);
    if (def) {
      // First card is the forced upgrade; the rest are a normal draft
      // (deduped). The draft draw still happens, so ?seed= stays
      // deterministic either way.
      const rest = draftUpgrades({
        count: 3, stacks: scene.runStacks, rng: scene.cardRng,
      }).filter((c) => c.id !== def.id);
      cards = [
        { id: def.id, name: def.name, rarity: def.rarity, desc: def.desc },
        ...rest,
      ].slice(0, 3);
    }
  }
  scene.physicsPausedByCard = true; // the world stays frozen while picking
  scene.syncPhysicsPause();
  scene.upgradeScreen = showUpgradeCards(scene, cards, {
    onPick: (index) => pickUpgrade(scene, index),
  });
  scene.cardKeyHandler = (event) => onCardKey(scene, event);
  scene.input.keyboard.on('keydown', scene.cardKeyHandler);
  if (scene.demo) {
    // Attract autopilot: pick a card by itself (rng-drawn index, so a
    // seeded demo stays deterministic) and never stall.
    scene.time.delayedCall(DEMO_PICK_DELAY_MS, () => {
      if (!scene.upgradeScreen) return;
      const index = Math.min(
        cards.length - 1,
        Math.floor(scene.cardRng() * cards.length));
      pickUpgrade(scene, index);
    });
  }
}

/** Keyboard routing while the card screen is up (Game owns the keys). */
export function onCardKey(scene, event) {
  if (!scene.upgradeScreen) return;
  const k = event.keyCode;
  if (k === 49 || k === 50 || k === 51) { // 1 / 2 / 3: direct pick
    pickUpgrade(scene, k - 49);
    return;
  }
  if (k === 32 || k === 13) { // Space / Enter: confirm the highlight
    event.preventDefault?.();
    pickUpgrade(scene, scene.upgradeScreen.highlight);
    return;
  }
  // Arrows / A / D move the highlight (left/up/a back, right/down fwd).
  if (k === 37 || k === 38 || k === 39 || k === 40 || k === 65 || k === 68) {
    event.preventDefault?.();
    scene.upgradeScreen.move(k === 39 || k === 40 || k === 68 ? 1 : -1);
  }
}

/**
 * The pick: apply the card to the run stacks (takeUpgrade), recompute the
 * derived effects, fire any immediate ones (Extra Life, Wing Drone), tear
 * the screen down and start the next wave — whose WAVE card then runs on
 * its normal timing.
 * @param {import('../Game.js').default} scene
 * @param {number} index 0-based card index
 */
export function pickUpgrade(scene, index) {
  const screen = scene.upgradeScreen;
  if (!screen) return;
  const card = screen.cards[index];
  if (!card) return;
  scene.runStacks = takeUpgrade(scene.runStacks, card.id);
  applyRunEffects(scene);
  if (card.id === 'extraLife') {
    scene.lives = gainLife(scene.lives);
    scene.livesText.setText(`LIVES ${scene.lives.lives}`);
  }
  // Tear down before unfreezing: the screen must not outlive the pick.
  // M9: the pick flash + fade-out outro plays as a cosmetic tail while the
  // world is ALREADY unfrozen — input and the next wave never wait on it.
  scene.input.keyboard.off('keydown', scene.cardKeyHandler);
  scene.cardKeyHandler = null;
  screen.playOutro(index);
  scene.upgradeScreen = null;
  scene.physicsPausedByCard = false;
  scene.syncPhysicsPause();
  if (!scene.attract) playSfx('upgradePick');
  startWave(scene, scene.waveNumber + 1, scene.time.now);
}

/**
 * Re-derive every stat from the stacks and push them into the consumers:
 * ship speed/cooldown, bullet effects, drone existence. Called on pick and
 * never again during a run (stacks only grow here).
 */
export function applyRunEffects(scene) {
  scene.runEffects = deriveEffects(scene.runStacks, scene.ship, scene.permStats);
  scene.player.speed = scene.runEffects.moveSpeed;
  scene.player.fireDelayMs = scene.runEffects.fireCooldownMs;
  scene.bullets.effects = scene.runEffects;
  if (scene.runEffects.wingDrone) ensureDrone(scene);
}