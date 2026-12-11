// v3-M11 first-run tutorial (src/logic/tutorial.js) + colorblind sigil keys
// (src/logic/sigils.js) — pure Node tests.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  TUTORIAL_HINTS, TUTORIAL_TIME_SCALE, MOVE_GATE_PX,
  ABILITY_HINT_SUBTEXT, ABILITY_HINT_LINES, abilityHintText,
  createTutorialState, beginTutorial, tutorialGateMet, tutorialAdvance,
  skipTutorial, isTutorialInputKey, abilityHintArmed,
  isPauseToggleKey, abilityHintChargingText,
} from '../src/logic/tutorial.js';
import {
  SIGIL_TRI, SIGIL_DOT, sigilForHue, sigilGlyphForHue,
  markedEnemyTextureKey, markedEnemyBulletTextureKey, shipSigilTextureKey,
} from '../src/logic/sigils.js';
import { HUE_MAGENTA, HUE_CYAN } from '../src/logic/hues.js';

// --- tutorial state machine ----------------------------------------------------

test('the tutorial has exactly four hints, in move/fire/hue/ability order', () => {
  assert.equal(TUTORIAL_HINTS.length, 4);
  assert.deepEqual(TUTORIAL_HINTS.map((h) => h.id),
    ['move', 'fire', 'hue', 'ability']);
  for (const hint of TUTORIAL_HINTS) {
    // The ability hint's text is resolved per ship/device (null in the
    // table); every other hint carries its static text.
    if (hint.id !== 'ability') assert.ok(hint.text.length > 0);
    assert.ok(Array.isArray(hint.keys) && hint.keys.length > 0);
  }
  // v4-M3: the ability hint's own input key is Z, and it has the second
  // line explaining the readiness ring.
  assert.deepEqual(TUTORIAL_HINTS[3].keys, ['Z']);
  assert.equal(TUTORIAL_HINTS[3].subtext, ABILITY_HINT_SUBTEXT);
  assert.equal(ABILITY_HINT_SUBTEXT,
    'THE RING FILLS AS IT RECHARGES \u2014 GOLD MEANS READY');
  assert.equal(TUTORIAL_TIME_SCALE, 0.4);
  assert.equal(MOVE_GATE_PX, 30);
});

test('abilityHintText resolves per ship and device (v4-M3)', () => {
  // Keyboard shows both tokens exactly as the DESIGN v4-M3 table does.
  assert.equal(abilityHintText('whisper', false),
    'Z / TAP \u2726 \u2014 DASH: A QUICK DODGE');
  assert.equal(abilityHintText('wasp', false),
    'Z / TAP \u2726 \u2014 HUE BURST: A 12-SHOT FAN');
  assert.equal(abilityHintText('bulwark', false),
    'Z / TAP \u2726 \u2014 AEGIS WALL: 4S OF SAFETY');
  assert.equal(abilityHintText('prism', false),
    'Z / TAP \u2726 \u2014 HUE PULSE: HITS EVERYTHING');
  // Touch shows the tap wording.
  assert.equal(abilityHintText('whisper', true),
    'TAP \u2726 \u2014 DASH: A QUICK DODGE');
  assert.equal(abilityHintText('prism', true),
    'TAP \u2726 \u2014 HUE PULSE: HITS EVERYTHING');
  // Every table ability has a hint line; unknown ships have none.
  for (const line of Object.values(ABILITY_HINT_LINES)) {
    assert.ok(line.length > 0);
  }
  assert.equal(abilityHintText('ghost-ship', false), null);
});

test('beginTutorial arms hint 0 against the observations', () => {
  const state = createTutorialState();
  assert.equal(state.active, false);
  beginTutorial(state, {
    x: 200, shotsFired: 5, hue: HUE_MAGENTA, abilityUses: 0,
  });
  assert.equal(state.active, true);
  assert.equal(state.hintIndex, 0);
  assert.equal(state.originX, 200);
  assert.equal(state.shotsAtHint, 5);
  assert.equal(state.hueAtHint, HUE_MAGENTA);
  assert.equal(state.abilityUsesAtHint, 0);
});

test('the MOVE gate waits for meaningful movement (|dx| > 30)', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 0, hue: HUE_MAGENTA });
  assert.equal(tutorialGateMet(state, { x: 229, shotsFired: 0, hue: 0 }), false);
  assert.equal(tutorialGateMet(state, { x: 170, shotsFired: 0, hue: 0 }), false);
  // Both directions count, strictly past the gate.
  assert.equal(tutorialGateMet(state, { x: 231, shotsFired: 0, hue: 0 }), true);
  assert.equal(tutorialGateMet(state, { x: 169, shotsFired: 0, hue: 0 }), true);
  // Firing and flipping do NOT satisfy the move hint.
  assert.equal(tutorialGateMet(state,
    { x: 200, shotsFired: 50, hue: HUE_CYAN }), false);
});

test('the FIRE gate waits for a shot; the HUE gate for a flip', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 3, hue: HUE_MAGENTA });
  state.hintIndex = 1;
  assert.equal(tutorialGateMet(state, { x: 999, shotsFired: 3, hue: 0 }), false);
  assert.equal(tutorialGateMet(state, { x: 999, shotsFired: 4, hue: 0 }), true);
  state.hintIndex = 2;
  assert.equal(tutorialGateMet(state, { x: 0, shotsFired: 99, hue: HUE_MAGENTA }), false);
  assert.equal(tutorialGateMet(state, { x: 0, shotsFired: 99, hue: HUE_CYAN }), true);
});

test('the ABILITY gate waits for the first USE of the ability (v4-M3)', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 0, hue: HUE_MAGENTA });
  state.hintIndex = 3;
  state.abilityUsesAtHint = 0;
  // Movement, shots and flips do NOT satisfy the ability gate.
  assert.equal(tutorialGateMet(state,
    { x: 999, shotsFired: 9, hue: HUE_CYAN, abilityUses: 0 }), false);
  // The FIRST use completes it; re-arms record the new origin.
  assert.equal(tutorialGateMet(state,
    { x: 0, shotsFired: 0, hue: 0, abilityUses: 1 }), true);
  // A tutorial that arms AFTER an ability use (edge: touched ✦ during an
  // earlier hint) waits for the NEXT use, not the past one.
  const late = createTutorialState();
  beginTutorial(late, { x: 0, shotsFired: 0, hue: 0, abilityUses: 1 });
  late.hintIndex = 3;
  assert.equal(late.abilityUsesAtHint, 1);
  assert.equal(tutorialGateMet(late,
    { x: 0, shotsFired: 0, hue: 0, abilityUses: 1 }), false);
  assert.equal(tutorialGateMet(late,
    { x: 0, shotsFired: 0, hue: 0, abilityUses: 2 }), true);
});

test('gates advance one hint at a time and re-arm at each step', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 0, hue: HUE_MAGENTA });
  // Move: 250 px right.
  assert.equal(tutorialAdvance(state, { x: 450, shotsFired: 0, hue: HUE_MAGENTA }), 1);
  assert.equal(state.originX, 450, 're-armed at the new x');
  // Fire one shot from there.
  assert.equal(tutorialAdvance(state, { x: 450, shotsFired: 1, hue: HUE_MAGENTA }), 2);
  assert.equal(state.shotsAtHint, 1);
  // Flip the hue: the third hint opens the fourth (v4-M3).
  assert.equal(tutorialAdvance(state, { x: 450, shotsFired: 1, hue: HUE_CYAN }), 3);
  assert.equal(state.hintIndex, 3);
  assert.equal(state.active, true);
  // Use the ability: the fourth hint completes the tutorial.
  assert.equal(tutorialAdvance(state,
    { x: 450, shotsFired: 1, hue: HUE_CYAN, abilityUses: 1 }), null);
  assert.equal(state.active, false);
  assert.equal(state.done, true);
  assert.equal(state.skipped, false);
  // A finished tutorial never advances again.
  assert.equal(tutorialAdvance(state, { x: 0, shotsFired: 0, hue: 0 }), null);
  assert.equal(tutorialGateMet(state, { x: 999, shotsFired: 9, hue: 0 }), false);
});

test('out-of-order inputs never advance (each gate is its own)', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 0, hue: HUE_MAGENTA });
  // Flipping and firing while the MOVE hint is up does nothing.
  assert.equal(tutorialAdvance(state, { x: 200, shotsFired: 30, hue: HUE_CYAN }), null);
  assert.equal(state.hintIndex, 0);
});

test('skipTutorial ends the run of hints without the done flag', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 0, hue: HUE_MAGENTA });
  skipTutorial(state);
  assert.equal(state.active, false);
  assert.equal(state.skipped, true);
  assert.equal(state.done, false);
});

test('the current hint\'s own input keys never trigger the skip rule', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 0, hue: HUE_MAGENTA });
  assert.equal(isTutorialInputKey(state, 'ArrowLeft'), true);
  assert.equal(isTutorialInputKey(state, 'A'), true);
  assert.equal(isTutorialInputKey(state, 'Space'), false, 'space skips hint 1');
  assert.equal(isTutorialInputKey(state, 'KeyQ'.slice(3)), false);
  state.hintIndex = 1;
  assert.equal(isTutorialInputKey(state, 'Space'), true);
  assert.equal(isTutorialInputKey(state, 'ArrowLeft'), false);
  state.hintIndex = 2;
  assert.equal(isTutorialInputKey(state, 'X'), true);
  assert.equal(isTutorialInputKey(state, 'Shift'), true);
  // v4-M3: Z is the ability hint's own key (it fires the ability) ...
  state.hintIndex = 3;
  assert.equal(isTutorialInputKey(state, 'Z'), true);
  // ... but NOT during the earlier hints (it skips those), and E is no
  // one's input key at all.
  state.hintIndex = 0;
  assert.equal(isTutorialInputKey(state, 'Z'), false);
  assert.equal(isTutorialInputKey(state, 'E'), false);
  // An inactive tutorial has no input keys at all.
  skipTutorial(state);
  assert.equal(isTutorialInputKey(state, 'Space'), false);
});

test('abilityHintArmed defers the ability hint until the ability is READY (v4-M3 reviewer fix)', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 0, hue: HUE_MAGENTA });
  // Hints 0–2 paint immediately, ready or not (only the ability hint gates).
  assert.equal(abilityHintArmed(state, false), true);
  assert.equal(abilityHintArmed(state, true), true);
  // The ability hint (index 3) DEFERS while the ability is on cooldown:
  // a ✦ tap during an earlier hint spends it (taps are not keys, so no
  // skip), and the hint must not point its pulses at a dead button.
  state.hintIndex = 3;
  assert.equal(abilityHintArmed(state, false), false, 'defers mid-cooldown');
  // ... and arms the moment the ability is ready again.
  assert.equal(abilityHintArmed(state, true), true, 'arms when READY');
  // The deferral never re-arms the GATE: the scene keeps abilityUsesAtHint
  // from the advance, and no use can land while the cooldown runs, so the
  // first use AT OR AFTER arming completes the hint (pure gate, unchanged).
  assert.equal(tutorialGateMet(state,
    { x: 0, shotsFired: 0, hue: 0, abilityUses: state.abilityUsesAtHint }), false);
  assert.equal(tutorialGateMet(state,
    { x: 0, shotsFired: 0, hue: 0, abilityUses: state.abilityUsesAtHint + 1 }), true);
  // An inactive/skipped tutorial arms nothing.
  skipTutorial(state);
  assert.equal(abilityHintArmed(state, true), false);
  assert.equal(abilityHintArmed(null, true), false);
});

// --- colorblind sigils ---------------------------------------------------------

test('one glyph per hue: magenta ▲ (tri), cyan ● (dot)', () => {
  assert.equal(sigilForHue(HUE_MAGENTA), SIGIL_TRI);
  assert.equal(sigilForHue(HUE_CYAN), SIGIL_DOT);
  // Hostile hues are never colour-only-ambiguous: anything not cyan is tri.
  assert.equal(sigilForHue(12345), SIGIL_TRI);
  assert.equal(sigilGlyphForHue(HUE_MAGENTA), '\u25B2');
  assert.equal(sigilGlyphForHue(HUE_CYAN), '\u25CF');
});

test('texture keys are per type/hue and stable', () => {
  assert.equal(markedEnemyTextureKey('diver', HUE_MAGENTA), 'mk_diver_m');
  assert.equal(markedEnemyTextureKey('tank', HUE_CYAN), 'mk_tank_c');
  assert.notEqual(markedEnemyTextureKey('diver', HUE_MAGENTA),
    markedEnemyTextureKey('diver', HUE_CYAN));
  assert.equal(markedEnemyBulletTextureKey(HUE_MAGENTA), 'enemyBulletSigil_tri');
  assert.equal(markedEnemyBulletTextureKey(HUE_CYAN), 'enemyBulletSigil_dot');
  assert.equal(shipSigilTextureKey(HUE_MAGENTA), 'shipSigil_tri');
  assert.equal(shipSigilTextureKey(HUE_CYAN), 'shipSigil_dot');
});
// --- v5-M1b: pause-toggle keys never skip the tutorial -------------------------

test('isPauseToggleKey covers P and Escape, nothing else (v5-M1b)', () => {
  assert.equal(isPauseToggleKey('KeyP'), true);
  assert.equal(isPauseToggleKey('Escape'), true);
  assert.equal(isPauseToggleKey('Space'), false);
  assert.equal(isPauseToggleKey('KeyX'), false);
  assert.equal(isPauseToggleKey(''), false);
  assert.equal(isPauseToggleKey(undefined), false);
});

// --- v5-M1d: the ability hint's charging caption --------------------------------

test('abilityHintChargingText shows the real caption while charging (v5-M1d)', () => {
  assert.equal(abilityHintChargingText('whisper', false),
    'Z / TAP \u2726 \u2014 DASH: CHARGING\u2026');
  assert.equal(abilityHintChargingText('bulwark', true),
    'TAP \u2726 \u2014 AEGIS WALL: CHARGING\u2026');
  // Unknown ship degrades gracefully (never "undefined").
  assert.ok(!abilityHintChargingText('nope', false).includes('undefined'));
});
