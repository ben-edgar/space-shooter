// v3-M11 first-run tutorial (src/logic/tutorial.js) + colorblind sigil keys
// (src/logic/sigils.js) — pure Node tests.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  TUTORIAL_HINTS, TUTORIAL_TIME_SCALE, MOVE_GATE_PX,
  createTutorialState, beginTutorial, tutorialGateMet, tutorialAdvance,
  skipTutorial, isTutorialInputKey,
} from '../src/logic/tutorial.js';
import {
  SIGIL_TRI, SIGIL_DOT, sigilForHue, sigilGlyphForHue,
  markedEnemyTextureKey, markedEnemyBulletTextureKey, shipSigilTextureKey,
} from '../src/logic/sigils.js';
import { HUE_MAGENTA, HUE_CYAN } from '../src/logic/hues.js';

// --- tutorial state machine ----------------------------------------------------

test('the tutorial has exactly three hints, in move/fire/hue order', () => {
  assert.equal(TUTORIAL_HINTS.length, 3);
  assert.deepEqual(TUTORIAL_HINTS.map((h) => h.id), ['move', 'fire', 'hue']);
  for (const hint of TUTORIAL_HINTS) {
    assert.ok(hint.text.length > 0);
    assert.ok(Array.isArray(hint.keys) && hint.keys.length > 0);
  }
  assert.equal(TUTORIAL_TIME_SCALE, 0.4);
  assert.equal(MOVE_GATE_PX, 30);
});

test('beginTutorial arms hint 0 against the observations', () => {
  const state = createTutorialState();
  assert.equal(state.active, false);
  beginTutorial(state, { x: 200, shotsFired: 5, hue: HUE_MAGENTA });
  assert.equal(state.active, true);
  assert.equal(state.hintIndex, 0);
  assert.equal(state.originX, 200);
  assert.equal(state.shotsAtHint, 5);
  assert.equal(state.hueAtHint, HUE_MAGENTA);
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

test('gates advance one hint at a time and re-arm at each step', () => {
  const state = createTutorialState();
  beginTutorial(state, { x: 200, shotsFired: 0, hue: HUE_MAGENTA });
  // Move: 250 px right.
  assert.equal(tutorialAdvance(state, { x: 450, shotsFired: 0, hue: HUE_MAGENTA }), 1);
  assert.equal(state.originX, 450, 're-armed at the new x');
  // Fire one shot from there.
  assert.equal(tutorialAdvance(state, { x: 450, shotsFired: 1, hue: HUE_MAGENTA }), 2);
  assert.equal(state.shotsAtHint, 1);
  // Flip the hue: the third hint completes the tutorial.
  assert.equal(tutorialAdvance(state, { x: 450, shotsFired: 1, hue: HUE_CYAN }), null);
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
  // An inactive tutorial has no input keys at all.
  skipTutorial(state);
  assert.equal(isTutorialInputKey(state, 'Space'), false);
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