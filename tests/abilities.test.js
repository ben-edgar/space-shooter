// v3 M4 ship abilities (src/logic/abilities.js): the DESIGN.md contract —
// one ability per ship, the exact cooldowns, Coolant shortening, the HUD
// progress curve, the Hue Burst fan shape and the demo autopilot's
// "use it when a diver is close" rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ABILITIES, abilityFor, coolantReduction, abilityCooldownMs,
  abilityReady, nextReadyAt, cooldownProgress,
  hueBurstAngles, hueBurstHues, closestDiverDistance, autoUseAbility,
  abilityReadoutLabel, abilityCountdownText, abilityReadoutSub,
  abilityReadyPulseDue,
  abilityOneLiner, abilityCooldownLabel, abilityLineText,
  ABILITY_ONE_LINERS,
  COOLANT_REDUCTION_PER_TIER, COOLANT_MAX_TIER, HUE_BURST_SPREAD_DEG,
} from '../src/logic/abilities.js';
import { HUE_MAGENTA, HUE_CYAN } from '../src/logic/hues.js';

const state = (shipId, readyAt = 0) => ({ shipId, abilityReadyAt: readyAt });

test('ability table: one ability per ship with the DESIGN cooldowns', () => {
  // v5-M9: all nine ships have abilities (lancet/moth/anvil in Task A,
  // echo/rewind and halo/hueNova close the roster in Task B).
  assert.equal(ABILITIES.length, 9);
  const expected = {
    whisper: { id: 'dash', cdMs: 8000 },
    wasp: { id: 'hueBurst', cdMs: 10000 },
    bulwark: { id: 'aegisWall', cdMs: 12000 },
    prism: { id: 'huePulse', cdMs: 9000 },
  };
  for (const shipId of Object.keys(expected)) {
    const def = abilityFor(shipId);
    assert.ok(def, `${shipId} has an ability`);
    assert.equal(def.id, expected[shipId].id);
    assert.equal(def.cdMs, expected[shipId].cdMs);
    assert.equal(def.key, 'Z', 'the ability key is Z for every ship');
  }
  assert.equal(abilityFor('ghost-ship'), null);
  // Effect params straight from DESIGN.md.
  assert.equal(abilityFor('whisper').distancePx, 240);
  assert.equal(abilityFor('whisper').iFramesMs, 250);
  assert.equal(abilityFor('wasp').shots, 12);
  assert.equal(abilityFor('bulwark').invulnMs, 4000);
  assert.equal(abilityFor('prism').damage, 2);
  // v5-M9 Task B: Echo's rewind window and Halo's nova radius from DESIGN.
  assert.equal(abilityFor('echo').id, 'rewind');
  assert.equal(abilityFor('echo').cdMs, 14000);
  assert.equal(abilityFor('echo').rewindMs, 2000);
  assert.equal(abilityFor('halo').id, 'hueNova');
  assert.equal(abilityFor('halo').cdMs, 18000);
  assert.ok(abilityFor('halo').radiusPx > 0);
});

test('coolant: -15% per tier, capped at tier 2, hostile levels are 0', () => {
  assert.equal(COOLANT_REDUCTION_PER_TIER, 0.15);
  assert.equal(coolantReduction(0), 0);
  assert.equal(coolantReduction(1), 0.15);
  assert.equal(coolantReduction(2), 0.3);
  assert.equal(coolantReduction(9), 0.3, 'capped at max tier');
  assert.equal(coolantReduction(-2), 0);
  assert.equal(coolantReduction(NaN), 0);
  assert.equal(coolantReduction(1.9), 0.15, 'floored to a tier');
});

test('cooldown math: ready, next-ready and progress with and without coolant', () => {
  const dash = state('whisper');
  assert.equal(abilityReady(dash, 0), true, 'a fresh run starts ready');
  const s = { ...dash, abilityReadyAt: 5000 };
  assert.equal(abilityReady(s, 4999), false);
  assert.equal(abilityReady(s, 5000), true, 'boundary counts as ready');
  assert.equal(abilityReady({ shipId: 'whisper' }, 100), true,
    'missing timestamp counts as ready');

  // nextReadyAt: 8000 base, 6800 at Coolant I, 5600 at Coolant II.
  assert.equal(nextReadyAt(dash, 1000), 9000);
  assert.equal(nextReadyAt(dash, 1000, 1), 1000 + 6800);
  assert.equal(nextReadyAt(dash, 1000, 2), 1000 + 5600);
  assert.equal(nextReadyAt(state('ghost-ship'), 500), 500,
    'a ship without an ability never goes on cooldown');
  assert.equal(abilityCooldownMs(abilityFor('bulwark'), 2), 8400);

  // Progress: 0 right after a use, 1 when ready, clamped in between.
  const used = state('whisper', 9000);
  assert.equal(cooldownProgress(used, 1000), 0);
  assert.equal(cooldownProgress(used, 5000), 0.5);
  assert.equal(cooldownProgress(used, 9000), 1);
  assert.equal(cooldownProgress(used, 12000), 1, 'past ready stays 1');
  assert.equal(cooldownProgress(state('whisper', -Infinity), 0), 1);
  assert.equal(cooldownProgress(state('ghost-ship', 99999), 0), 1);
  // Coolant shortens the window the progress maps over.
  assert.equal(cooldownProgress(state('whisper', 3800), 1000, 2), 0.5,
    '5600ms window: half gone at 2800ms elapsed');
  assert.equal(cooldownProgress(state('whisper', 8200), 1000, 2), 0,
    'beyond the shortened window reads as 0 (still cooling)');
});

test('hue burst fan: 12 angles symmetric around up, alternating hues', () => {
  const angles = hueBurstAngles(12);
  assert.equal(angles.length, 12);
  assert.ok(Math.abs(angles[0] + angles[11]) < 1e-9, 'symmetric');
  assert.ok(Math.abs(angles[5] + angles[6]) < 1e-9, 'centred pair');
  const spread = (HUE_BURST_SPREAD_DEG * Math.PI) / 180;
  assert.ok(Math.abs(angles[11] - angles[0] - spread) < 1e-9,
    'spans the DESIGN fan');
  for (let i = 1; i < 12; i++) {
    assert.ok(angles[i] > angles[i - 1], 'ordered left to right');
  }
  assert.deepEqual(hueBurstAngles(1), [0]);

  const hues = hueBurstHues(12, HUE_MAGENTA);
  assert.equal(hues.length, 12);
  for (let i = 0; i < 12; i++) {
    assert.equal(hues[i], i % 2 === 0 ? HUE_MAGENTA : HUE_CYAN);
  }
  // BOTH hues exist in the fan, whichever hue the ship currently has.
  assert.ok(hues.includes(HUE_MAGENTA) && hues.includes(HUE_CYAN));
  const fromCyan = hueBurstHues(12, HUE_CYAN);
  assert.equal(fromCyan[0], HUE_CYAN, 'starts with the ship hue');
  assert.ok(fromCyan.includes(HUE_MAGENTA));
});

test('closest diver distance: null without divers, nearest otherwise', () => {
  assert.equal(closestDiverDistance(270, 900, []), null);
  assert.equal(closestDiverDistance(270, 900, null), null);
  assert.equal(closestDiverDistance(0, 0, [{ x: 30, y: 40 }]), 50);
  const d = closestDiverDistance(270, 900, [
    { x: 270, y: 700 }, { x: 100, y: 100 }, { x: 270, y: 820 },
  ]);
  assert.equal(d, 80);
});

test('autopilot rule: fire when ready AND a diver is close', () => {
  const dash = abilityFor('whisper');
  const ready = state('whisper', 0);
  const cooling = state('whisper', 5000);
  assert.equal(autoUseAbility(dash, ready, 1000, 0, 150), true);
  assert.equal(autoUseAbility(dash, ready, 1000, 0, 200), true, 'boundary');
  assert.equal(autoUseAbility(dash, ready, 1000, 0, 201), false);
  assert.equal(autoUseAbility(dash, ready, 1000, 0, null), false,
    'no diver, no ability');
  assert.equal(autoUseAbility(dash, cooling, 1000, 0, 10), false,
    'cooldown blocks even a diving enemy');
  assert.equal(autoUseAbility(null, ready, 0, 0, 0), false,
    'a ship without an ability never fires');
  // Coolant does not change the trigger, only the cadence.
  assert.equal(autoUseAbility(dash, state('whisper', 5600), 5600, 2, 50), true);
});
test('v4-M4 readout label: key + name on keyboard, ✦ + name on touch', () => {
  const dash = abilityFor('whisper');
  assert.equal(abilityReadoutLabel(dash, false), 'Z DASH');
  assert.equal(abilityReadoutLabel(dash, true), '✦ DASH');
  assert.equal(abilityReadoutLabel(abilityFor('bulwark'), false), 'Z AEGIS WALL');
  assert.equal(abilityReadoutLabel(null, false), '');
});

test('v4-M4 countdown text: seconds left with one decimal', () => {
  assert.equal(abilityCountdownText(6400), '6.4s');
  assert.equal(abilityCountdownText(8000), '8.0s');
  assert.equal(abilityCountdownText(1234), '1.2s');
  assert.equal(abilityCountdownText(0), '0.0s');
  assert.equal(abilityCountdownText(-500), '0.0s', 'negative clamps to 0.0s');
});

test('v4-M4 sub-line: countdown while charging, READY at full charge', () => {
  assert.equal(abilityReadoutSub(6400), '6.4s');
  assert.equal(abilityReadoutSub(1), '0.0s');
  assert.equal(abilityReadoutSub(0), 'READY');
  assert.equal(abilityReadoutSub(-10), 'READY', 'past the deadline reads ready');
  assert.equal(abilityReadoutSub(NaN), 'READY');
  assert.equal(abilityReadoutSub(undefined), 'READY');
});

test('v4-M4 ready pulse: once per use, never at run start', () => {
  // Run start: never charged, so nothing fires even though the ability is ready.
  assert.equal(abilityReadyPulseDue({ abilityChargeArmed: false }, true), false);
  assert.equal(abilityReadyPulseDue({}, true), false);
  assert.equal(abilityReadyPulseDue(null, true), false);
  // Charging (used, not yet ready): still nothing.
  assert.equal(abilityReadyPulseDue({ abilityChargeArmed: true }, false), false);
  // A used ability turning ready mid-run: exactly the cue frame.
  assert.equal(abilityReadyPulseDue({ abilityChargeArmed: true }, true), true);
  // The scene disarms after firing (the flag is its own one-shot latch).
  assert.equal(abilityReadyPulseDue({ abilityChargeArmed: false }, true), false);
});

// v4-M5: Ship Select shows each ship's ability, from the table only.

test('v4-M5 one-liner table: the DESIGN v4-M5 copy for every ship', () => {
  const expected = {
    whisper: 'A QUICK DODGE WITH BRIEF INVULNERABILITY',
    wasp: 'A 12-SHOT FAN OF ALTERNATING HUES',
    bulwark: '4 SECONDS OF INVULNERABILITY',
    prism: 'DAMAGES EVERY ENEMY OF YOUR HUE',
  };
  for (const [shipId, line] of Object.entries(expected)) {
    assert.equal(abilityOneLiner(abilityFor(shipId)), line, `${shipId} one-liner`);
  }
  // Every ability id has a one-liner; no orphans either way.
  for (const def of ABILITIES) {
    assert.ok(ABILITY_ONE_LINERS[def.id], `${def.id} has a one-liner`);
  }
  assert.equal(Object.keys(ABILITY_ONE_LINERS).length, ABILITIES.length);
  assert.equal(abilityOneLiner(null), '');
  assert.equal(abilityOneLiner({ id: 'nope' }), '');
});

test('v4-M5 ability line: NAME — CD <seconds>s, the number from cdMs', () => {
  const expected = {
    whisper: 'DASH — CD 8s',
    wasp: 'HUE BURST — CD 10s',
    bulwark: 'AEGIS WALL — CD 12s',
    prism: 'HUE PULSE — CD 9s',
  };
  for (const [shipId, line] of Object.entries(expected)) {
    const def = abilityFor(shipId);
    assert.equal(abilityLineText(def), line, `${shipId} ability line`);
    // The cooldown number is derived, never hardcoded.
    assert.equal(abilityCooldownLabel(def), `CD ${def.cdMs / 1000}s`);
  }
  assert.equal(abilityLineText(null), '');
  assert.equal(abilityCooldownLabel(null), '');
});
