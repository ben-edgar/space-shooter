// The upgrade card screen (M5, v3 M3): draft, show, keyboard routing, the
// pick, and the card-shop reroll/lock layer (src/logic/cardShop.js). The
// scene owns the run stacks / derived effects / shard balance and the
// card-freeze flag; this module owns the screen lifecycle.
//
// Keys (also on the How-to screen): 1/2/3 pick, arrows+Enter pick the
// highlight, R rerolls all non-locked cards (price rises per use within the
// run), L locks the highlighted card — the locked card is carried to the
// NEXT pick screen pinned in the first slot. On touch: tap a card to pick;
// the LOCK button arms "tap a card to lock" mode, the REROLL button shows
// its live price. Both spend the run's shards (the HUD counter), which are
// banked at run end minus what was spent.
import { forcedUpgrades, offeredCardIds } from '../../urlOptions.js';
import {
  draftUpgrades, takeUpgrade, upgradeById, cardFor,
} from '../../logic/upgrades.js';
import {
  applyReroll, applyLock, applyPick, carryLockedCard, LOCK_COST, rerollCost,
} from '../../logic/cardShop.js';
import { deriveEffects } from '../../logic/runEffects.js';
import { deriveFlipEffects } from '../../logic/flipUpgrades.js';
import { gainLife } from '../../logic/lives.js';
import { playSfx } from '../../audio/Sfx.js';
import { showUpgradeCards } from '../../ui/upgradeCards.js';
import { runShardBalance, setLivesHud } from './hud.js';
import { refreshFireRate } from './fire.js';
import { refreshDrones } from './drone.js';
import { startWave, refreshEnemyBulletSpeed } from './wave.js';

// Demo/attract autopilot picks a card this long after the screen appears,
// so attract mode never stalls.
const DEMO_PICK_DELAY_MS = 900;

/**
 * Seed the run's stacks from the ?upgrade=id:level debug entries (v3 M3):
 * `?upgrade=spread:3,piercing:3` starts the run owning both halves at III,
 * which opens the Prism Lance evolution on the very first card screen.
 * Bare ?upgrade=id entries force a card instead (see buildInitialCards).
 * @param {import('../Game.js').default} scene
 */
export function applyForcedStacks(scene) {
  let changed = false;
  for (const entry of forcedUpgrades()) {
    if (entry.level === null) continue;
    const def = upgradeById(entry.id);
    if (!def) continue;
    const level = Math.min(entry.level, def.maxLevel);
    if ((scene.runStacks[entry.id] ?? 0) !== level) {
      scene.runStacks = { ...scene.runStacks, [entry.id]: level };
      changed = true;
    }
  }
  if (changed) applyRunEffects(scene);
}

/**
 * The cards the FIRST pick screen of a wave shows:
 * - ?offer=a,b,c (debug): those cards verbatim (cardFor at the seeded
 *   levels), topped up from a normal draft — screenshots of level-up /
 *   cursed / evolved cards on demand;
 * - a carried lock (v3 M3): the locked card pinned first, rest refilled;
 * - a normal seeded draft on the card-rng channel (?seed= pins it);
 * - bare ?upgrade=id entries: forced into the first slots (v2 behavior,
 *   now as full cardFor cards with levels).
 * @param {import('../Game.js').default} scene
 * @returns {object[]} up to 3 cards
 */
function buildInitialCards(scene) {
  const draft = () => draftUpgrades({
    count: 3, stacks: scene.runStacks,
    wave: scene.waveNumber, rng: scene.cardRng,
    // v5-M4: touch runs never draft speedOnly cards (draftFilter).
    touch: scene.touchRun === true,
  });
  const offerIds = offeredCardIds();
  if (offerIds.length > 0) {
    const fixed = [];
    for (const id of offerIds) {
      const c = cardFor(id, scene.runStacks);
      if (c && !fixed.some((x) => x.id === c.id)) fixed.push(c);
    }
    if (fixed.length > 0) {
      const rest = draft()
        .filter((c) => !fixed.some((x) => x.id === c.id));
      return [...fixed, ...rest].slice(0, 3);
    }
  }
  if (scene.lockedCardId) {
    return carryLockedCard({
      lockedId: scene.lockedCardId, stacks: scene.runStacks,
      wave: scene.waveNumber, rng: scene.cardRng,
      touch: scene.touchRun === true,
    });
  }
  let cards = draft();
  if (cards.length === 0) return cards;
  const forced = forcedUpgrades()
    .filter((e) => e.level === null)
    .map((e) => upgradeById(e.id))
    .filter(Boolean);
  if (forced.length > 0) {
    const forcedCards = forced.slice(0, 3)
      .map((def) => cardFor(def.id, scene.runStacks));
    const rest = cards.filter(
      (c) => !forcedCards.some((f) => f.id === c.id));
    cards = [...forcedCards, ...rest].slice(0, 3);
  }
  return cards;
}

/**
 * Wave cleared: freeze the world and offer 3 drafted cards (src/logic/
 * upgrades.js, drawn on the dedicated card-rng channel so ?seed=N pins the
 * sequence; wave-aware rarity via scene.waveNumber). ?upgrade=<list> forces
 * cards / seeds stacks (see applyForcedStacks); ?offer=<ids> overrides the
 * offer verbatim. The Title's attract backdrop SKIPS the screen entirely;
 * ?demo=1 shows it and the autopilot picks by itself after
 * DEMO_PICK_DELAY_MS so attract mode never stalls.
 * @param {import('../Game.js').default} scene
 */
export function showUpgradeScreen(scene) {
  if (scene.attract) {
    // Backdrop: no cards behind the Title — straight to the next wave.
    startWave(scene, scene.waveNumber + 1, scene.time.now);
    return;
  }
  applyForcedStacks(scene);
  const cards = buildInitialCards(scene);
  if (cards.length === 0) {
    // Pool exhausted (every base upgrade at max level — 99 picks in, M3):
    // the game is endless, so just continue instead of freezing on an empty
    // screen.
    startWave(scene, scene.waveNumber + 1, scene.time.now);
    return;
  }
  raiseCardScreen(scene, cards);
  if (!scene.cardKeyHandler) {
    scene.cardKeyHandler = (event) => onCardKey(scene, event);
    scene.input.keyboard.on('keydown', scene.cardKeyHandler);
  }
  if (scene.demo) {
    // Attract autopilot: pick a card by itself (rng-drawn index, so a
    // seeded demo stays deterministic) and never stall. The seq guard makes
    // a stale timer (screen replaced by a reroll) pick nothing.
    const seq = scene.cardScreenSeq;
    scene.time.delayedCall(DEMO_PICK_DELAY_MS, () => {
      if (!scene.upgradeScreen || scene.cardScreenSeq !== seq) return;
      const index = Math.min(
        scene.upgradeScreen.cards.length - 1,
        Math.floor(scene.cardRng() * scene.upgradeScreen.cards.length));
      pickUpgrade(scene, index);
    });
  }
}

/**
 * Freeze the world and put the card screen up with the shop layer wired:
 * REROLL (price from rerollCost(usesInRun)) and LOCK (flat LOCK_COST) both
 * spend the run's shards; the locked card id lives on the scene until a
 * pick consumes it. Re-entry safe: a reroll rebuilds through here.
 * @param {import('../Game.js').default} scene
 * @param {object[]} cards
 */
function raiseCardScreen(scene, cards) {
  scene.cardScreenSeq = (scene.cardScreenSeq ?? 0) + 1;
  scene.physicsPausedByCard = true; // the world stays frozen while picking
  scene.syncPhysicsPause();
  scene.upgradeScreen = showUpgradeCards(scene, cards, {
    onPick: (index) => pickUpgrade(scene, index),
    onReroll: () => rerollCards(scene),
    onLock: (index) => lockCard(scene, index),
    getBalance: () => runShardBalance(scene),
    // Live REROLL price (v3 M3 review fix): without this the button fell
    // back to a stale flat ◆10 for the whole run.
    getRerollCost: () => rerollCost(scene.rerollsUsed),
    lockedId: scene.lockedCardId,
  });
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
  if (k === 82) { // R: reroll the (non-locked) cards for shards
    event.preventDefault?.();
    rerollCards(scene);
    return;
  }
  if (k === 76) { // L: lock the highlighted card for the next screen
    event.preventDefault?.();
    lockCard(scene, scene.upgradeScreen.highlight);
    return;
  }
  // Arrows / A / D move the highlight (left/up/a back, right/down fwd).
  if (k === 37 || k === 38 || k === 39 || k === 40 || k === 65 || k === 68) {
    event.preventDefault?.();
    scene.upgradeScreen.move(k === 39 || k === 40 || k === 68 ? 1 : -1);
  }
}

/**
 * REROLL (v3 M3): pay rerollCost(scene.rerollsUsed) shards and redraw all
 * non-locked cards (fresh draft on the card-rng channel — ?seed= pins it).
 * A carried/locked card is pinned in the first slot and the rest refill
 * around it. Returns whether the reroll happened (no-op when unaffordable).
 * @param {import('../Game.js').default} scene
 * @returns {boolean}
 */
export function rerollCards(scene) {
  if (!scene.upgradeScreen) return false;
  const result = applyReroll({
    shards: runShardBalance(scene),
    usesInRun: scene.rerollsUsed,
    stacks: scene.runStacks,
    wave: scene.waveNumber,
    rng: scene.cardRng,
    touch: scene.touchRun === true,
  });
  if (!result) return false;
  if (!scene.spendRunShards(result.cost)) return false;
  scene.rerollsUsed = result.usesInRun;
  let cards = result.cards;
  if (scene.lockedCardId) {
    const locked = cardFor(scene.lockedCardId, scene.runStacks);
    if (locked) {
      let rest = cards.filter((c) => c.id !== locked.id);
      while (rest.length < 2) {
        // Refill around the pinned card (rare: the draft deduped it out).
        const more = draftUpgrades({
          count: 3, stacks: scene.runStacks,
          wave: scene.waveNumber, rng: scene.cardRng,
          touch: scene.touchRun === true,
        }).filter((c) => c.id !== locked.id && !rest.some((r) => r.id === c.id));
        if (more.length === 0) break;
        rest = [...rest, ...more];
      }
      cards = [locked, ...rest].slice(0, 3);
    }
  }
  scene.upgradeScreen.destroy();
  scene.upgradeScreen = null;
  raiseCardScreen(scene, cards);
  if (!scene.attract) playSfx('purchase');
  return true;
}

/**
 * LOCK (v3 M3): pay LOCK_COST shards and pin offered card `index` — it is
 * carried to the NEXT pick screen in the first slot (carryLockedCard) and
 * stays on this one, badged. One lock at a time; it survives every pick
 * EXCEPT the locked card itself (picking anything else keeps the lock —
 * see pickUpgrade). Returns whether the lock happened.
 * @param {import('../Game.js').default} scene
 * @param {number} index offered card to lock
 * @returns {boolean}
 */
export function lockCard(scene, index) {
  const screen = scene.upgradeScreen;
  if (!screen || scene.lockedCardId) return false;
  const result = applyLock({
    cards: screen.cards, index, shards: runShardBalance(scene),
  });
  if (!result) return false;
  if (!scene.spendRunShards(LOCK_COST)) return false;
  scene.lockedCardId = result.lockedId;
  screen.markLocked(index);
  screen.refreshShop();
  if (!scene.attract) playSfx('purchase');
  return true;
}

/**
 * The pick: apply the card to the run stacks (applyPick), recompute the
 * derived effects, fire any immediate ones (Extra Life, Wing Drone, the
 * Blood Oath life cap), consume any lock, tear the screen down and start
 * the next wave — whose WAVE card then runs on its normal timing.
 * @param {import('../Game.js').default} scene
 * @param {number} index 0-based card index
 */
export function pickUpgrade(scene, index) {
  const screen = scene.upgradeScreen;
  if (!screen) return;
  const card = screen.cards[index];
  if (!card) return;
  // v3-M10 run stats: card picks tally per rarity (the pick-3-rare
  // mission); evolutions carry their own rarity on the card.
  if (card.rarity && scene.runStats) {
    scene.runStats.picksByRarity[card.rarity]
      = (scene.runStats.picksByRarity[card.rarity] ?? 0) + 1;
  }
  // v5-M13: the recap's upgrades-taken icons tally the card IDS.
  if (scene.runStats) {
    scene.runStats.picks[card.id]
      = (scene.runStats.picks[card.id] ?? 0) + 1;
  }
  scene.runStacks = applyPick(scene.runStacks, card.id);
  // The carried lock rides screens until the LOCKED card itself is picked
  // (picking anything else keeps the lock — that is what "carries to the
  // next pick screen" means).
  if (card.id === scene.lockedCardId) scene.lockedCardId = null;
  applyRunEffects(scene);
  if (card.id === 'extraLife') {
    scene.lives = gainLife(scene.lives);
    // v3-M12: the lives HUD repaint (incl. clearing the 1-life pulse)
    // rides through setLivesHud like every other life change.
    setLivesHud(scene);
  }
  if ((scene.runStacks.bloodOath ?? 0) > 0 && scene.lives.lives > 1) {
    // Cursed downside: maximum lives are 1 for the rest of the run. Re-checked
    // after EVERY pick — a later Extra Life must not lift the cap.
    scene.lives = { lives: 1 };
    setLivesHud(scene); // v3-M12: the 1-life red pulse + vignette light up
    refreshFireRate(scene); // Berserk counts the (now larger) loss pool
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
 * ship speed/cooldown, hitbox (Quick Draw), bullets, enemy bullet speed
 * (Fever Dream), drones (Wing Drone / Swarm Core). Called on pick and
 * after the ?upgrade=id:level debug seeding.
 * @param {import('../Game.js').default} scene
 */
export function applyRunEffects(scene) {
  scene.runEffects = {
    ...deriveEffects(scene.runStacks, scene.ship, scene.permStats),
    flip: deriveFlipEffects(scene.runStacks),
  };
  scene.player.speed = scene.runEffects.moveSpeed;
  // Berserk / Executor fold into the live cooldown here (fire.js).
  refreshFireRate(scene);
  scene.player.applyHitboxScale(scene.runEffects.hitboxScale);
  scene.bullets.effects = scene.runEffects;
  // Fever Dream: enemy shots travel slower (the fire-rate half of the trade
  // is read off the run effects by the enemy schedules). The v3-M8 wave
  // growth curve (waveCfg.bulletSpeedMul) multiplies in via the shared
  // refresh, so both factors stay live whatever lands first.
  refreshEnemyBulletSpeed(scene);
  refreshDrones(scene);
}