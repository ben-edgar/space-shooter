// v3-M7 hue chain: the pure rules in src/logic/chain.js — build, the two
// break triggers, the four exemptions, the fizzle (with its three
// conditions), the reward caps and the volley bookkeeping.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createChainState, recordKill, recordWrongHueTouch, recordPlayerHit,
  recordFizzle, effectiveScoreMul, dropBonus, killPitchSemis,
  isExemptWrongHueTouch, openVolley, volleyBulletAdded, noteVolleyHit,
  noteVolleyMiss, shouldFizzle,
  CHAIN_SCORE_MUL_CAP, CHAIN_DROP_BONUS_CAP, FIZZLE_COST, CHAIN_PITCH_CAP,
  CHAIN_HUD_AT,
} from '../src/logic/chain.js';

test('recordKill builds +1 per kill and the best follows', () => {
  const s = createChainState();
  assert.equal(s.chain, 0);
  assert.equal(s.best, 0);
  assert.equal(recordKill(s), 1);
  recordKill(s);
  recordKill(s);
  assert.equal(s.chain, 3);
  assert.equal(s.best, 3);
  recordWrongHueTouch(s);
  assert.equal(s.chain, 0);
  assert.equal(s.best, 3, 'the best survives a break');
});

test('wrong-hue touch: a bare touch breaks, and only when the chain was > 0', () => {
  const s = createChainState();
  assert.equal(recordWrongHueTouch(s), false, 'chain 0: nothing to break');
  recordKill(s);
  recordKill(s);
  assert.equal(recordWrongHueTouch(s), true, 'a live chain breaks');
  assert.equal(s.chain, 0);
  assert.equal(recordWrongHueTouch(s), false, 'already broken: stays broken');
});

test('wrong-hue touch exemptions: drone shot, homing overshoot, purified Prism, chip', () => {
  // The scene folds drone shots, homing curve-overshoots and Prism's
  // alternating gun into bullet.chainSafe (opts.droneShot); Phase Rounds
  // chips arrive as opts.chipped. None of them may break the chain.
  for (const exempt of [{ droneShot: true }, { chipped: true }]) {
    const s = createChainState();
    recordKill(s);
    recordKill(s);
    assert.equal(recordWrongHueTouch(s, exempt), false);
    assert.equal(s.chain, 2, `${JSON.stringify(exempt)} keeps the chain`);
    assert.equal(isExemptWrongHueTouch(exempt), true);
  }
  // A NON-exempt touch (no flags) still breaks the same state.
  const s = createChainState();
  recordKill(s);
  assert.equal(recordWrongHueTouch(s, {}), true);
  assert.equal(isExemptWrongHueTouch({}), false);
  assert.equal(isExemptWrongHueTouch(), false, 'no opts: not exempt');
  // Truthy-but-not-true flags never exempt (defensive like the rest).
  assert.equal(isExemptWrongHueTouch({ droneShot: 'yes', chipped: 1 }), false);
});

test('player hit breaks the chain (and reports it)', () => {
  const s = createChainState();
  assert.equal(recordPlayerHit(s), false);
  recordKill(s);
  recordKill(s);
  recordKill(s);
  assert.equal(recordPlayerHit(s), true);
  assert.equal(s.chain, 0);
  assert.equal(s.best, 3);
});

test('fizzle costs 2, never below 0, and never builds', () => {
  const s = createChainState();
  assert.equal(recordFizzle(s), 0, 'chain 0 stays 0');
  recordKill(s);
  recordKill(s);
  recordKill(s);
  recordKill(s);
  assert.equal(recordFizzle(s), 2, 'chain 4 loses 2');
  recordFizzle(s);
  assert.equal(s.chain, 0, 'chain 2 loses 2 → 0, never negative');
  recordFizzle(s);
  assert.equal(s.chain, 0);
  assert.equal(FIZZLE_COST, 2);
});

test('score multiplier: 1 + 0.1 per chain, cap x3 at chain 20', () => {
  assert.equal(effectiveScoreMul(0), 1);
  assert.equal(effectiveScoreMul(1), 1.1);
  assert.equal(effectiveScoreMul(5), 1.5);
  assert.equal(effectiveScoreMul(19), 2.9);
  assert.equal(effectiveScoreMul(20), 3);
  assert.equal(effectiveScoreMul(21), CHAIN_SCORE_MUL_CAP);
  assert.equal(effectiveScoreMul(999), CHAIN_SCORE_MUL_CAP, 'cap holds');
  assert.equal(effectiveScoreMul(-3), 1, 'negative clamps to 1');
  assert.equal(effectiveScoreMul(NaN), 1, 'hostile clamps to 1');
  assert.equal(CHAIN_SCORE_MUL_CAP, 3);
});

test('drop bonus: +1% per chain, cap +20%', () => {
  assert.equal(dropBonus(0), 0);
  assert.equal(dropBonus(5), 0.05);
  assert.equal(dropBonus(20), 0.2);
  assert.equal(dropBonus(50), CHAIN_DROP_BONUS_CAP, 'cap holds');
  assert.equal(dropBonus(-1), 0);
  assert.equal(dropBonus('x'), 0);
  assert.equal(CHAIN_DROP_BONUS_CAP, 0.2);
});

test('kill pitch: one semitone per chain, cap +12', () => {
  assert.equal(killPitchSemis(0), 0);
  assert.equal(killPitchSemis(7), 7);
  assert.equal(killPitchSemis(12), 12);
  assert.equal(killPitchSemis(13), CHAIN_PITCH_CAP);
  assert.equal(killPitchSemis(100), CHAIN_PITCH_CAP);
  assert.equal(killPitchSemis(-2), 0);
  assert.equal(CHAIN_PITCH_CAP, 12);
  assert.equal(CHAIN_HUD_AT, 5);
});

// --- the fizzle rule: a volley hits NOTHING while a matching-hue enemy is
// on screen AND the volley passed the enemy rows --------------------------

test('fizzle predicate: all three conditions must hold', () => {
  const hitNothingPassed = { hit: false, passedRows: true };
  assert.equal(shouldFizzle(hitNothingPassed, true), true);
  assert.equal(shouldFizzle(hitNothingPassed, false),
    false, 'no matching-hue enemy on screen: never a fizzle');
  assert.equal(shouldFizzle({ hit: false, passedRows: false }, true),
    false, 'never passed the enemy rows: no fizzle');
  assert.equal(shouldFizzle({ hit: true, passedRows: true }, true),
    false, 'the volley hit something: no fizzle');
  assert.equal(shouldFizzle(null, true), false, 'defensive');
});

test('a fully-missed volley that passed the rows resolves as a fizzle candidate', () => {
  const s = createChainState();
  const id = openVolley(s, 0xff2bd6);
  volleyBulletAdded(s, id);
  const v = noteVolleyMiss(s, id, { passedRows: true, x: 10, y: 20 });
  assert.ok(v, 'the last bullet resolves the volley');
  assert.equal(v.hit, false);
  assert.equal(v.passedRows, true);
  assert.equal(v.hue, 0xff2bd6);
  assert.equal(v.x, 10);
  assert.equal(v.y, 20);
  assert.equal(s.volleys.size, 0, 'the resolved volley leaves the map');
  assert.equal(shouldFizzle(v, true), true);
});

test('a volley still in flight does not resolve early; side exits do not count as passed', () => {
  const s = createChainState();
  const id = openVolley(s, 0x22e6ff);
  volleyBulletAdded(s, id);
  volleyBulletAdded(s, id);
  // First bullet leaves via the SIDE (never passed the rows): still flying.
  assert.equal(noteVolleyMiss(s, id, { passedRows: false, x: 0, y: 0 }), null);
  assert.equal(s.volleys.has(id), true);
  // Second leaves via the top: resolved, and passedRows latched.
  const v = noteVolleyMiss(s, id, { passedRows: true, x: 40, y: 80 });
  assert.ok(v);
  assert.equal(v.passedRows, true);
  assert.equal(v.x, 20, 'average miss position');
  assert.equal(v.y, 40);
});

test('a volley that touched anything never fizzles (and drops out at once)', () => {
  const s = createChainState();
  const id = openVolley(s, 0xff2bd6);
  volleyBulletAdded(s, id);
  volleyBulletAdded(s, id);
  noteVolleyHit(s, id); // one bullet hit: the question is closed
  assert.equal(s.volleys.has(id), false);
  // The sibling's late despawn finds no volley: no fizzle, no crash.
  assert.equal(noteVolleyMiss(s, id, { passedRows: true, x: 0, y: 0 }), null);
});

test('volley ids are unique per fire and openVolley is defensive', () => {
  const s = createChainState();
  const a = openVolley(s, 1);
  const b = openVolley(s, 2);
  assert.notEqual(a, b);
  assert.equal(openVolley(null, 1), null, 'no state: no volley');
  noteVolleyHit(null, a); // never throws
  noteVolleyMiss(null, a);
  volleyBulletAdded(s, null);
});

test('the volley map stays bounded (stale volleys drop)', () => {
  const s = createChainState();
  const ids = [];
  for (let i = 0; i < 80; i++) ids.push(openVolley(s, 1));
  assert.ok(s.volleys.size <= 64, `bounded, got ${s.volleys.size}`);
  // The OLDEST tracked volley is gone; the newest resolves normally.
  const last = ids[ids.length - 1];
  volleyBulletAdded(s, last);
  const v = noteVolleyMiss(s, last, { passedRows: true, x: 0, y: 0 });
  assert.ok(v);
});

test('a full run story: build, exempt touches, fizzle, break, best', () => {
  const s = createChainState();
  for (let i = 0; i < 5; i++) recordKill(s);
  assert.equal(s.chain, 5);
  assert.equal(recordWrongHueTouch(s, { droneShot: true }), false);
  assert.equal(recordWrongHueTouch(s, { chipped: true }), false);
  assert.equal(s.chain, 5);
  recordFizzle(s);
  assert.equal(s.chain, 3);
  assert.equal(recordPlayerHit(s), true);
  assert.equal(s.chain, 0);
  recordKill(s);
  assert.equal(s.best, 5, 'best is the peak, not the current');
});