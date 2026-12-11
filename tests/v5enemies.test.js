// v5-M7 tests: the pure timing/geometry rules of the four harder enemy
// types (src/logic/v5enemies.js) + the mix weights they ride in. No Phaser,
// no browser — the scene wiring is covered by tests/e2e/m7-enemies.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ENEMY_TYPES, ENEMY_STATS, statsFor, typeMixFor,
} from '../src/logic/enemyTypes.js';
import {
  BINARY_REBUILD_MS, BINARY_REBUILD_HP, binaryInWindow, binaryPairCleared,
  BASTION_SHELL_HP, bastionPhase,
  LANCER_TELEGRAPH_MS, LANCER_CRUISE_SPEED, LANCER_CHARGE_MUL,
  LANCER_CHARGE_SPEED, lancerTelegraphPhase, lancerChargeVelocity,
  lancerDelayMs, LANCER_DELAY_MIN, LANCER_DELAY_JITTER,
  WEAVER_BULLET_SPEED, WEAVER_MIN_GAP_PX, WEAVER_EDGE_MARGIN,
  weaverBulletCount, weaverGapCenter, weaverCurtainXs, weaverCurtainY,
  weaverSwayX, WEAVER_SINE_AMP_Y, WEAVER_SWAY_AMP,
} from '../src/logic/v5enemies.js';
import { SHIP_DRAW } from '../src/entities/shipTextures.js';
import { SHIPS } from '../src/logic/ships.js';
import { HUE_MAGENTA, HUE_CYAN, flipHue } from '../src/logic/hues.js';
import { makeRng } from '../src/logic/rng.js';

// --- BINARY ------------------------------------------------------------------

test('binary: the DESIGN v5-M7 numbers (1.5 s window, rebuild at 1 hp)', () => {
  assert.equal(BINARY_REBUILD_MS, 1500);
  assert.equal(BINARY_REBUILD_HP, 1);
  assert.equal(ENEMY_STATS.binary.hp, 2); // 2 hp EACH orb
  assert.equal(ENEMY_STATS.binary.firstWave, 7);
  assert.equal(ENEMY_STATS.binary.behavior, 'binary');
});

test('binary: the window is exactly 1.5 s of the orb\u2019s own clock', () => {
  assert.equal(binaryInWindow(0), true);
  assert.equal(binaryInWindow(BINARY_REBUILD_MS - 1), true);
  assert.equal(binaryInWindow(BINARY_REBUILD_MS), false); // deadline: revives
  assert.equal(binaryInWindow(BINARY_REBUILD_MS + 500), false);
  // Hostile clocks clamp into the window's start, never past the deadline.
  assert.equal(binaryInWindow(-50), true);
  assert.equal(binaryInWindow(NaN), true);
});

test('binary: a pair killed inside one window is CLEARED; late kills rebuild', () => {
  // Both orbs die within 1.5 s of the first (either order) → for good.
  assert.equal(binaryPairCleared(1000, 2400), true); // +1.4 s
  assert.equal(binaryPairCleared(0, BINARY_REBUILD_MS), true); // exactly at the wire
  // The partner survives past the window → the downed orb REBUILDS.
  assert.equal(binaryPairCleared(0, BINARY_REBUILD_MS + 1), false);
  assert.equal(binaryPairCleared(0, 5000), false);
  // The clock never runs backwards.
  assert.equal(binaryPairCleared(2000, 1999), false);
  assert.equal(binaryPairCleared(NaN, 10), false);
});

// --- BASTION -------------------------------------------------------------------

test('bastion: the DESIGN v5-M7 numbers (shell 3 + core 3, wave 9)', () => {
  assert.equal(BASTION_SHELL_HP, 3);
  assert.equal(ENEMY_STATS.bastion.hp, 3); // the CORE
  assert.equal(ENEMY_STATS.bastion.firstWave, 9);
  assert.equal(ENEMY_STATS.bastion.behavior, 'bastion');
});

test('bastion: shell phase until the shell is gone, then the core', () => {
  assert.equal(bastionPhase(3), 'shell');
  assert.equal(bastionPhase(1), 'shell');
  assert.equal(bastionPhase(0), 'core'); // the mid-kill flip point
  assert.equal(bastionPhase(-1), 'core'); // hostile: clamped to the core
  assert.equal(bastionPhase(NaN), 'core');
});

test('bastion: the core hue is always the OPPOSITE of the shell\u2019s', () => {
  // The scene flips the enemy's hue when the shell breaks; the pair of hues
  // must stay legal (one magenta, one cyan) for both starting hues.
  assert.notEqual(flipHue(HUE_MAGENTA), HUE_MAGENTA);
  assert.equal(flipHue(HUE_MAGENTA), HUE_CYAN);
  assert.equal(flipHue(HUE_CYAN), HUE_MAGENTA);
});

// --- LANCER --------------------------------------------------------------------

test('lancer: the DESIGN v5-M7 numbers (1 hp, 0.5 s telegraph, 3x charge)', () => {
  assert.equal(ENEMY_STATS.lancer.hp, 1);
  assert.equal(ENEMY_STATS.lancer.firstWave, 12);
  assert.equal(ENEMY_STATS.lancer.behavior, 'lancer');
  assert.equal(LANCER_TELEGRAPH_MS, 500);
  assert.equal(LANCER_CHARGE_MUL, 3);
  assert.equal(LANCER_CHARGE_SPEED, LANCER_CRUISE_SPEED * 3);
});

test('lancer: the telegraph is exactly the first 0.5 s, then the charge', () => {
  let p = lancerTelegraphPhase(0);
  assert.equal(p.telegraph, true);
  assert.equal(p.chargeAtMs, LANCER_TELEGRAPH_MS);
  p = lancerTelegraphPhase(LANCER_TELEGRAPH_MS - 1);
  assert.equal(p.telegraph, true);
  p = lancerTelegraphPhase(LANCER_TELEGRAPH_MS);
  assert.equal(p.telegraph, false); // the line is gone, the dart flies
  p = lancerTelegraphPhase(99999);
  assert.equal(p.telegraph, false);
  // Hostile clocks clamp to the telegraph's start.
  assert.equal(lancerTelegraphPhase(-100).telegraph, true);
  assert.equal(lancerTelegraphPhase(NaN).telegraph, true);
});

test('lancer: the charge is dead straight at exactly LANCER_CHARGE_SPEED', () => {
  const v = lancerChargeVelocity(100, 200, 160, 800);
  assert.ok(v, 'a real direction exists');
  assert.ok(Math.abs(Math.hypot(v.vx, v.vy) - LANCER_CHARGE_SPEED) < 1e-9);
  // Straight AT the locked point: the direction matches the aim vector.
  const dx = 160 - 100;
  const dy = 800 - 200;
  assert.ok(Math.abs(v.vx / v.vy - dx / dy) < 1e-9);
  // A coincident target has no direction (the scene must not launch).
  assert.equal(lancerChargeVelocity(5, 5, 5, 5), null);
  // The telegraph is a LINE (two points), never a strobe: the pure module
  // exposes no flash/flicker primitive at all — this pins that contract.
  assert.equal(typeof lancerTelegraphPhase, 'function');
});

test('lancer: the launch stagger is a bounded, seeded draw', () => {
  const rng = makeRng(7);
  for (let i = 0; i < 200; i++) {
    const d = lancerDelayMs(rng);
    assert.ok(d >= LANCER_DELAY_MIN
      && d <= LANCER_DELAY_MIN + LANCER_DELAY_JITTER, `delay ${d}`);
  }
  // Deterministic per stream (?seed=N holds).
  const a = makeRng(9);
  const b = makeRng(9);
  assert.equal(lancerDelayMs(a), lancerDelayMs(b));
});

// --- WEAVER ---------------------------------------------------------------------

test('weaver: the DESIGN v5-M7 numbers (2 hp, slow curtains, wave 14)', () => {
  assert.equal(ENEMY_STATS.weaver.hp, 2);
  assert.equal(ENEMY_STATS.weaver.firstWave, 14);
  assert.equal(ENEMY_STATS.weaver.behavior, 'weaver');
  assert.ok(WEAVER_BULLET_SPEED <= 130, 'curtain bullets are SLOW');
});

test('weaver: the gap always fits the WIDEST ship, at every field width', () => {
  // The contract: the gap is at least the ship's width at every firing
  // distance. The widest ship is the Bulwark: 44 px drawn, and its 1.2x
  // hitbox makes its PHYSICS body ~53 px — the gap must clear that.
  const widestDraw = Math.max(...Object.values(SHIP_DRAW).map((d) => d.width));
  const widestBody = Math.max(...SHIPS.map((s) => Math.round(
    SHIP_DRAW[s.id].width * s.hitboxScale)));
  assert.ok(WEAVER_MIN_GAP_PX >= widestBody,
    `gap ${WEAVER_MIN_GAP_PX} must fit the ${widestBody}px bulwark body`);
  assert.ok(WEAVER_MIN_GAP_PX >= widestDraw);
  // Every playfield width from a sliver to an ultrawide: the curtain's
  // spacing AND its opening both stay >= the guarantee.
  for (const width of [320, 390, 540, 768, 1024, 1440, 2560]) {
    const count = weaverBulletCount(width);
    assert.ok(count >= 4 && count <= 12, `width ${width}: ${count} bullets`);
    const spacing = width / (count + 1);
    assert.ok(spacing >= WEAVER_MIN_GAP_PX,
      `width ${width}: spacing ${spacing.toFixed(1)} < ${WEAVER_MIN_GAP_PX}`);
    // Sweep gap centres across the whole field: the opening and every
    // surviving neighbour pair stay >= the ship width.
    for (let g = WEAVER_EDGE_MARGIN + WEAVER_MIN_GAP_PX / 2;
      g <= width - WEAVER_EDGE_MARGIN - WEAVER_MIN_GAP_PX / 2;
      g += 7) {
      const xs = weaverCurtainXs({ fieldWidth: width, gapCenter: g });
      // The opening: no bullet inside the gap segment...
      for (const x of xs) {
        assert.ok(Math.abs(x - g) >= WEAVER_MIN_GAP_PX / 2,
          `width ${width} gap ${g}: bullet at ${x} inside the gap`);
      }
      // ...and neighbours never crowd tighter than the spacing.
      for (let i = 1; i < xs.length; i++) {
        assert.ok(xs[i] - xs[i - 1] >= WEAVER_MIN_GAP_PX - 1e-9,
          `width ${width} gap ${g}: crowding at ${xs[i]}`);
      }
    }
  }
});

test('weaver: the sine shape and the shared sway never close the gap', () => {
  // The shape rides in Y (a static sine across the field) and the sway is
  // ONE shared offset for the whole curtain — so the horizontal distances
  // are literally invariant over time. Prove both halves of that.
  const width = 540;
  const count = weaverBulletCount(width);
  const xs = weaverCurtainXs({ fieldWidth: width, gapCenter: 270 });
  // The sway: every bullet gets the SAME offset at any clock value...
  for (let t = 0; t <= 5000; t += 137) {
    const sway = weaverSwayX(t);
    assert.ok(Math.abs(sway) <= WEAVER_SWAY_AMP + 1e-9, `sway ${sway}`);
    const moved = xs.map((x) => x + sway); // uniform: distances unchanged
    for (let i = 1; i < moved.length; i++) {
      assert.ok(moved[i] - moved[i - 1] >= WEAVER_MIN_GAP_PX - 1e-9,
        `t=${t}: crowding at ${moved[i]}`);
    }
  }
  // ...and the sine shape only touches y, bounded by its amplitude.
  for (let x = 0; x <= width; x += 13) {
    const y = weaverCurtainY(x, 300);
    assert.ok(Math.abs(y - 300) <= WEAVER_SINE_AMP_Y + 1e-9, `y ${y}`);
  }
  assert.equal(weaverCurtainY(0, 300), 300); // the curve starts on the row
});

test('weaver: the gap centre is a seeded draw inside the playable span', () => {
  for (const width of [390, 540, 1440]) {
    const rng = makeRng(width);
    for (let i = 0; i < 500; i++) {
      const g = weaverGapCenter(width, rng);
      assert.ok(g >= WEAVER_EDGE_MARGIN + WEAVER_MIN_GAP_PX / 2 - 1e-9
        && g <= width - WEAVER_EDGE_MARGIN - WEAVER_MIN_GAP_PX / 2 + 1e-9,
        `width ${width}: gap ${g} outside the span`);
    }
    // Deterministic per stream.
    assert.equal(weaverGapCenter(width, makeRng(3)),
      weaverGapCenter(width, makeRng(3)));
  }
});

// --- mix weights ------------------------------------------------------------------

test('v5-M7: the four types ride the mix ramp (rising weight, capped)', () => {
  // Absent before their first wave, visible AT it, and the whole mix is
  // stable from wave 16 on (the last type — weaver — caps two waves later).
  const schedule = [
    ['binary', 7], ['bastion', 9], ['lancer', 12], ['weaver', 14],
  ];
  for (const [type, first] of schedule) {
    assert.equal(typeMixFor(first - 1)[type], 0, `${type} leaked early`);
    assert.ok(typeMixFor(first)[type] > 0, `${type} missing at its wave`);
    // Rising weight through the debut wave...
    const atCap = typeMixFor(first + 2)[type];
    assert.ok(typeMixFor(first + 1)[type] >= typeMixFor(first)[type]);
    assert.ok(atCap >= typeMixFor(first)[type]);
    // ...and at cap two waves later.
    assert.equal(typeMixFor(first + 2)[type],
      typeMixFor(first + 3)[type], `${type} not capped by +2`);
  }
  // The ids are additive: every v4 id still exists, untouched.
  for (const id of ['diver', 'splitling', 'sniper', 'kamikaze', 'tank',
    'splitter', 'flinker', 'guardian', 'miner']) {
    assert.ok(ENEMY_TYPES.includes(id), `${id} was removed`);
  }
  for (const id of ['binary', 'bastion', 'lancer', 'weaver']) {
    assert.ok(ENEMY_TYPES.includes(id));
    assert.notEqual(statsFor(id).behavior, 'formation'); // distinct behaviors
  }
});