// First-run tutorial scene wiring (v3-M11): the caption bar, the 0.4× world
// time scale, the skip rule and the persistence. The DECISIONS (which gate
// is met, when to advance, which keys are the hint's own inputs) are the
// pure state machine in src/logic/tutorial.js — this file only touches
// Phaser.
//
// Time scaling, the safe way (documented decision): while a hint is ACTIVE
// the PHYSICS world runs at 0.4× — Arcade's world.timeScale is INVERTED
// (1 normal, 2 half speed), so the applied value is 1 / 0.4 = 2.5 — every
// physics-driven body (player shots, enemy shots, the ship's velocity moves)
// slows with it — and the DIVE SCHEDULER is gated entirely (maybeStartDive
// returns early), so no new threat starts during slow-mo. Timers/deadlines
// elsewhere keep the normal loop clock (a scaled clock would fight the
// pause timestamp-shifting in game/pause.js and the dive scheduler's
// seed-pure draw order); the visible effect — bullets crawling, no new
// dives, the ship easy to steer — is the tutorial's slow-mo. The formation
// sway is cosmetic and stays on the real clock; fairness seams (diveLog,
// ?seed= streams) are untouched because the scheduler draws NOTHING while
// gated and resumes its normal schedule after.
//
// e2e seams: scene.tutorial ({active, done, skipped, hintIndex}), the bar
// texts (scene.tutorialBar), and scene.tutorialSaved (the save write landed).
/* global Phaser */
import {
  TUTORIAL_HINTS, TUTORIAL_TIME_SCALE,
  createTutorialState, beginTutorial, tutorialAdvance, skipTutorial,
  isTutorialInputKey, abilityHintText, abilityHintArmed,
  isPauseToggleKey, abilityHintChargingText,
} from '../../logic/tutorial.js';
import { abilityReady } from '../../logic/abilities.js';
import { tutorialDisabled } from '../../urlOptions.js';
import { loadSave, saveGame } from '../../logic/save.js';
import { setTutorialDoneInSave } from '../../logic/settings.js';
import { isTouchDevice } from '../../ui/touch.js';
import { playfieldOf, onViewportResize } from '../../ui/viewport.js';
import { browserStorage } from './storage.js';

/** Map a DOM KeyboardEvent.code to the tutorial's key names. */
function keyNameOf(code) {
  if (typeof code !== 'string') return '';
  if (code.startsWith('Key')) return code.slice(3);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  return code; // ArrowLeft, Space, ...
}

/** The current observations the gates read. */
function observe(scene) {
  return {
    x: scene.player ? scene.player.sprite.x : 0,
    shotsFired: scene.runStats ? scene.runStats.shotsFired : 0,
    hue: scene.player ? scene.player.hue : 0,
    // v4-M3: the ability hint's gate — the first USE of the ability.
    abilityUses: scene.abilityUses ?? 0,
  };
}

/**
 * v4-M2: wipe ALL tutorial leftovers from the (reused) Game scene object —
 * the state, the caption bar and the keydown handler. Called at the TOP of
 * every Game.create, BEFORE maybeStartTutorial decides whether to show the
 * tutorial: a run that ended or was quit mid-hint (finishTutorial never ran)
 * must not leak its active state into the next run or into the Title's
 * attract backdrop (a stale active state blocks the dive scheduler and the
 * bar's text objects were destroyed with the previous run's shutdown).
 * @param {import('../Game.js').default} scene
 */
export function resetTutorial(scene) {
  if (scene.onTutorialKey && scene.input?.keyboard) {
    scene.input.keyboard.off('keydown', scene.onTutorialKey);
  }
  scene.onTutorialKey = null;
  // The e2e seam "the save write landed" must not survive into the next
  // run either, or a spec's waitFor could pass on a stale value.
  scene.tutorialSaved = false;
  scene.tutorialShownHint = -1;
  // v5-M1d: the charging-caption marker dies with the run too.
  scene.tutorialChargingShown = false;
  stopAbilityPulses(scene);
  if (scene.tutorialBar) {
    // The objects usually died with the previous run's shutdown already;
    // destroy() only what is somehow still alive. The bar holds DISPLAY
    // OBJECTS ONLY (v4-M3 reviewer fix: the paint-index marker lives on
    // scene.tutorialShownHint now — it used to ride along as a plain
    // number and `(-1/1).destroy()` threw a TypeError here, bricking the
    // next run / the Title backdrop whenever the player quit with hint 1+
    // painted).
    for (const obj of Object.values(scene.tutorialBar)) {
      if (obj && !obj.destroyed) obj.destroy();
    }
    scene.tutorialBar = null;
  }
  scene.tutorial = null;
}

/**
 * Start the first-run tutorial when this run qualifies: not the attract
 * backdrop, not the demo, ?tutorial=0 absent and the save's tutorialDone
 * false. Called once from Game.create (after the first wave starts).
 * @param {import('../Game.js').default} scene
 * @param {object} runSave the run's loaded save
 */
export function maybeStartTutorial(scene, runSave) {
  if (scene.attract || scene.demo || tutorialDisabled()) return;
  if (runSave && runSave.tutorialDone === true) return;
  // The hints teach WAVE 1: a run launched straight into a later wave
  // (?wave=N) skips the tutorial without burning the flag.
  if (scene.waveNumber !== 1) return;
  const state = createTutorialState();
  beginTutorial(state, observe(scene));
  /** @type {?object} e2e seam: the live tutorial state (see header). */
  scene.tutorial = state;
  buildTutorialBar(scene);
  // Slow-mo: physics bodies crawl while the hint waits for its input.
  // Arcade's world.timeScale is INVERTED: 1 is normal, 2 is HALF speed.
  // TUTORIAL_TIME_SCALE is a fraction of normal speed (0.4 = 40%), so the
  // applied value is 1 / fraction (0.4 -> 2.5).
  scene.physics.world.timeScale = 1 / TUTORIAL_TIME_SCALE;
  // Skip rule: ANY key that is not the current hint's own input skips ALL
  // hints (the hint's inputs advance their own gates instead — see the
  // pure module). The SKIP affordance under the caption is tappable too;
  // taps elsewhere belong to the tutorial's own inputs (drag/fire/flip).
  scene.onTutorialKey = (event) => onTutorialKeyDown(scene, event);
  scene.input.keyboard.on('keydown', scene.onTutorialKey);
  scene.events.once('shutdown', () => {
    // Guarded: off() without a handler removes ALL keydown listeners.
    if (scene.onTutorialKey) {
      scene.input.keyboard.off('keydown', scene.onTutorialKey);
    }
  });
  refreshTutorialBar(scene);
}

/** Build the caption bar: dimmed panel + hint text + second line + SKIP. */
function buildTutorialBar(scene) {
  const field = playfieldOf(scene);
  // ABOVE the ship's row (the ship sits at field.bottom - 50): the caption
  // never covers the ship or the HUD.
  const y = field.bottom - 132;
  const width = Math.min(430, scene.scale.width - 32);
  scene.tutorialBar = {
    panel: scene.add.rectangle(field.cx, y, width, 64, 0x05010f, 0.85)
      .setStrokeStyle(1, 0x22e6ff, 0.8).setDepth(12),
    text: scene.add.text(field.cx, y - 14, '', {
      fontFamily: 'monospace',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#eafeff',
    }).setOrigin(0.5).setDepth(13),
    // v4-M3 second line (the ability hint's readiness-ring explainer);
    // empty text on the other hints.
    sub: scene.add.text(field.cx, y + 6, '', {
      fontFamily: 'monospace',
      fontSize: '11px',
      color: '#ffd75e',
    }).setOrigin(0.5).setDepth(13),
    skip: scene.add.text(field.cx, y + 22,
      'SKIP — ANY OTHER KEY  ·  TAP HERE', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(13).setInteractive({ useHandCursor: true }),
  };
  scene.tutorialBar.skip.on('pointerdown', () => {
    finishTutorial(scene, true);
  });
  layoutTutorialBar(scene);
  // Hint index this bar was last painted for (v4-M3: the ability hint
  // paints once, then starts its pulses — refreshTutorialBar guards).
  // Kept OFF the bar object on purpose: resetTutorial destroys every
  // tutorialBar value and the marker is a plain number, not a display
  // object (reviewer fix).
  scene.tutorialShownHint = -1;
  onViewportResize(scene, () => layoutTutorialBar(scene));
}

/** Re-place the bar against the current playfield (resize-safe). */
export function layoutTutorialBar(scene) {
  if (!scene.tutorialBar) return;
  const field = playfieldOf(scene);
  const y = field.bottom - 132;
  const width = Math.min(430, scene.scale.width - 32);
  const { panel, text, sub, skip } = scene.tutorialBar;
  panel.setPosition(field.cx, y).setSize(width, 64);
  text.setPosition(field.cx, y - 14);
  sub.setPosition(field.cx, y + 6);
  skip.setPosition(field.cx, y + 22);
}

/** Paint the current hint's text onto the bar (once per hint). */
function refreshTutorialBar(scene) {
  if (!scene.tutorial || !scene.tutorialBar) return;
  const bar = scene.tutorialBar;
  const index = scene.tutorial.hintIndex;
  if (scene.tutorialShownHint === index) return;
  const hint = TUTORIAL_HINTS[index];
  if (!hint) return;
  scene.tutorialShownHint = index;
  if (hint.id === 'ability') {
    // v4-M3: per-ship / per-device text, the second line, and the point-
    // at-the-controls pulses. This only runs once the ability is READY
    // (tutorialTick defers the paint via abilityHintArmed — a ✦ tap
    // during an earlier hint spends it on cooldown).
    scene.tutorialChargingShown = false; // the charging line is replaced
    bar.text.setText(abilityHintText(scene.shipId, isTouchDevice()));
    bar.sub.setText(hint.subtext || '');
    startAbilityPulses(scene);
  } else {
    bar.text.setText(hint.text);
    bar.sub.setText('');
  }
}

/**
 * v4-M3 point-at-the-controls cues while the ability hint is up:
 *  - TOUCH: a pulsing gold ring around the ✦ button (radius 40→52 px,
 *    alpha 0.4→1.0, 700 ms per pulse, looping; removed when the hint ends).
 *  - every device: the top-left ability readout gets a gold scale pulse
 *    every 900 ms — a tint/scale cue, never a flash (Reduced Flashing safe).
 * e2e seam: scene.tutorialPulses (array of owned graphics objects).
 */
function startAbilityPulses(scene) {
  stopAbilityPulses(scene);
  /** @type {?Array<Phaser.GameObjects.Graphics>} e2e seam: the pulsing
   *  rings this hint owns (null on keyboard — the ring is a TOUCH cue). */
  scene.tutorialPulses = null;
  if (isTouchDevice() && scene.abilityButton && !scene.abilityButton.destroyed) {
    scene.tutorialPulses = [];
    const ring = scene.add.graphics().setDepth(14);
    const pulse = { r: 40, a: 0.4 };
    const draw = () => {
      if (ring.destroyed) return;
      ring.clear();
      ring.lineStyle(3, 0xffd23f, pulse.a);
      ring.strokeCircle(scene.abilityButton.x, scene.abilityButton.y, pulse.r);
    };
    draw();
    scene.tutorialRingTween = scene.tweens.add({
      targets: pulse, r: 52, a: 1.0,
      duration: 350, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
      onUpdate: draw,
    });
    scene.tutorialPulses.push(ring);
  }
  // The readout: a steady scale pulse (1 → 1.18 → 1, period 900 ms). The
  // text is already GOLD while the ability is ready (updateAbilityHud), so
  // the pulse reads as a glow on the gold readout without any flash.
  if (scene.abilityText && !scene.abilityText.destroyed) {
    scene.tweens.add({
      targets: scene.abilityText, scale: 1.18,
      duration: 300, yoyo: true, repeat: -1, repeatDelay: 300,
      ease: 'Sine.easeInOut',
    });
  }
}

/** Tear down the ability hint's pulses (hint ended, or scene reset). */
function stopAbilityPulses(scene) {
  if (scene.tutorialRingTween) {
    scene.tutorialRingTween.stop();
    scene.tutorialRingTween = null;
  }
  if (scene.tutorialPulses) {
    for (const obj of scene.tutorialPulses) {
      if (obj && !obj.destroyed) obj.destroy();
    }
    scene.tutorialPulses = null;
  }
  if (scene.abilityText && !scene.abilityText.destroyed) {
    scene.tweens.killTweensOf(scene.abilityText);
    scene.abilityText.setScale(1);
  }
}

/**
 * v5-M1d: paint the ability hint's CHARGING caption once, while the
 * ability recharges (see abilityHintChargingText). Idempotent per hint —
 * refreshTutorialBar replaces it (and clears the marker) when the ability
 * comes off cooldown.
 * @param {import('../Game.js').default} scene
 */
function paintChargingAbilityHint(scene) {
  if (!scene.tutorialBar || scene.tutorialChargingShown) return;
  scene.tutorialChargingShown = true;
  scene.tutorialBar.text.setText(
    abilityHintChargingText(scene.shipId, isTouchDevice()));
  scene.tutorialBar.sub.setText('');
}

/** The keydown skip rule (see maybeStartTutorial). */
function onTutorialKeyDown(scene, event) {
  const state = scene.tutorial;
  if (!state || !state.active) return;
  // Reviewer fix: keys that belong to an overlay (pause menu arrows,
  // Settings opened from pause, card screen) must NOT count as "skip the
  // tutorial" — that would silently consume the first-run hints.
  if (scene.gamePaused || scene.upgradeScreen) return;
  // v5-M1b: the pause toggle's handler runs BEFORE this one, so a P press
  // that RESUMES arrives here with gamePaused already false — without this
  // guard the resume P looks like "any other key" and skips every hint.
  // Pause-menu keys (P, Escape) never skip, whichever direction they flip.
  if (isPauseToggleKey(event.code)) return;
  const key = keyNameOf(event.code);
  if (isTutorialInputKey(state, key)) return; // the hint's own input
  finishTutorial(scene, true);
}

/**
 * Advance the tutorial one frame: check the current hint's gate against the
 * ship's live state, repaint on an advance, and finish when the last hint
 * completes. Called every frame from Game.update.
 * @param {import('../Game.js').default} scene
 */
export function tutorialTick(scene) {
  const state = scene.tutorial;
  if (!state || !state.active || !scene.player) return;
  // Reviewer fix: a hint never outlives wave 1 — if the player somehow
  // cleared the wave without doing the input (or is stuck on touch),
  // end it silently instead of running the world at 0.4× into wave 2.
  if (scene.waveNumber > 1) {
    finishTutorial(scene, true);
    return;
  }
  tutorialAdvance(state, observe(scene));
  if (state.active) {
    // v4-M3 reviewer fix: the ABILITY hint does not paint (and its pulses
    // do not start) until the ability is READY — a ✦ tap during hints 1–3
    // is not a key, so it spends the ability instead of skipping, and
    // DESIGN v4-M3 requires the readiness cues to point at a LIVE button.
    // The gate itself still arms on the advance (abilityUsesAtHint), so it
    // completes on the first use AT OR AFTER arming — and no use can land
    // while the cooldown runs, so the arming stays honest through a deferral.
    const hint = TUTORIAL_HINTS[state.hintIndex];
    const ready = hint && hint.id === 'ability'
      ? abilityReady(scene, scene.time.now)
      : true;
    if (hint && hint.id === 'ability' && !ready) {
      // v5-M1d: the ability hint is up but its ability is still charging
      // (a ✦ tap during hints 1–3 spent it) — paint the REAL caption with
      // a charging line straight away, instead of leaving the previous
      // hint's "MATCH THE HUE!" up for the whole cooldown.
      paintChargingAbilityHint(scene);
    }
    if (abilityHintArmed(state, ready)) {
      refreshTutorialBar(scene);
    }
  } else if (state.done) {
    // All four hints taught: persist and hand the world back at 1×.
    finishTutorial(scene, false);
  }
}

/**
 * End the tutorial (skipped OR finished): remove the bar, restore the 1×
 * physics clock and persist tutorialDone so it never runs again. Idempotent.
 * @param {import('../Game.js').default} scene
 * @param {boolean} skipped true when the player skipped (any other key/tap)
 */
function finishTutorial(scene, skipped) {
  const state = scene.tutorial;
  // Latched, not active-gated: the LAST gate sets active=false itself inside
  // tutorialAdvance (see src/logic/tutorial.js), so the teardown must key off
  // its own `finished` latch to run exactly once for BOTH end paths.
  if (!state || state.finished) return;
  state.finished = true;
  if (skipped) skipTutorial(state);
  state.active = false;
  if (scene.onTutorialKey && scene.input?.keyboard) {
    scene.input.keyboard.off('keydown', scene.onTutorialKey);
  }
  scene.onTutorialKey = null;
  stopAbilityPulses(scene);
  if (scene.tutorialBar) {
    scene.tutorialBar.panel.destroy();
    scene.tutorialBar.text.destroy();
    scene.tutorialBar.sub.destroy();
    scene.tutorialBar.skip.destroy();
    scene.tutorialBar = null;
  }
  scene.physics.world.timeScale = 1;
  // Persist: tutorialDone rides the v3 save like every other flag. A run
  // that never reaches this (quit before hint one) leaves it false and the
  // tutorial waits for the next run.
  if (!scene.attract && !scene.demo) {
    const storage = browserStorage();
    const updated = setTutorialDoneInSave(loadSave(storage), true);
    saveGame(storage, updated);
    /** e2e seam: the tutorial's save write landed. */
    scene.tutorialSaved = true;
  }
}