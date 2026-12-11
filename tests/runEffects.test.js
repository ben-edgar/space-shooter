// M5 run upgrade effects (src/logic/runEffects.js) + card-screen layout
// (src/logic/cards.js) + draft determinism on the Game's rng channel layout.
// Pure logic only — no Phaser, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BASE_FIRE_COOLDOWN_MS, BASE_BULLET_SPEED, BASE_MOVE_SPEED,
  BASE_PICKUP_RADIUS, SPREAD_STEP_DEG,
  SHIP_AEGIS_BONUS,
  fireCooldownMs, bulletSpeed, moveSpeed, pickupRadius,
  bulletDamage, volleySize, volleyAngles, pierceExtra,
  aegisCharges, dropMods, deriveEffects, NO_EFFECTS,
  steerToward, normalizeAngle,
} from '../src/logic/runEffects.js';
import { shipById } from '../src/logic/ships.js';
import {
  UPGRADE_POOL, draftUpgrades, freshStacks, takeUpgrade, upgradeById,
  totalStackLevels,
} from '../src/logic/upgrades.js';
import { makeRngChannels } from '../src/logic/rng.js';
import { deriveFlipEffects } from '../src/logic/flipUpgrades.js';
import {
  upgradeCardRects, moveHighlight, CARD_WIDTH, CARD_HEIGHT, CARD_GAP,
} from '../src/logic/cards.js';
import { gainLife } from '../src/logic/lives.js';
import { baseRect } from '../src/logic/layout.js';

const s = (id, stacks) => ({ ...freshStacks(), [id]: stacks });

// --- v5-M3 build pressure: total levels a run holds -------------------------

test('totalStackLevels sums every run level and ignores the rest', () => {
  assert.equal(totalStackLevels(), 0);
  assert.equal(totalStackLevels(freshStacks()), 0);
  assert.equal(totalStackLevels(s('bulletSpeed', 2)), 2);
  // three levels of one id + one of another = 4
  const two = { ...s('bulletSpeed', 3), moveSpeed: 1 };
  assert.equal(totalStackLevels(two), 4);
  // garbage never counts
  assert.equal(totalStackLevels({ weird: 2.5, bad: 'x', ok: 1 }), 1);
});

// --- base behavior ------------------------------------------------------------

test('no stacks: every derived stat equals the v1 base behavior', () => {
  const eff = deriveEffects({});
  assert.equal(eff.fireCooldownMs, BASE_FIRE_COOLDOWN_MS);
  assert.equal(eff.bulletSpeed, BASE_BULLET_SPEED);
  assert.equal(eff.moveSpeed, BASE_MOVE_SPEED);
  assert.equal(eff.pickupRadius, BASE_PICKUP_RADIUS);
  assert.equal(eff.damage, 1);
  assert.equal(eff.volley, 1);
  assert.equal(eff.pierceExtra, 0);
  assert.equal(eff.aegis, 0);
  assert.equal(eff.phaseRounds, false);
  assert.equal(eff.homing, false);
  assert.equal(eff.novaFlip, false);
  assert.equal(eff.wingDrone, false);
  assert.deepEqual(eff.volleyAngles, [0]);
  assert.deepEqual({ dropBonus: eff.dropBonus, valueBonus: eff.valueBonus },
    { dropBonus: 0, valueBonus: 0 });
  // The frozen default matches a fresh empty derive.
  assert.deepEqual(NO_EFFECTS, eff);
});

test('missing/garbage stacks are tolerated (defensive zeros)', () => {
  assert.equal(fireCooldownMs(undefined), BASE_FIRE_COOLDOWN_MS);
  assert.equal(bulletSpeed({ rapidFire: -3 }), BASE_BULLET_SPEED);
  assert.equal(moveSpeed({ thrust: NaN }), BASE_MOVE_SPEED);
});

// --- rapidFire / bulletSpeed / thrust ------------------------------------------

test('rapidFire: cooldown divided by (1 + level value), levels I-III', () => {
  assert.ok(Math.abs(fireCooldownMs(s('rapidFire', 1))
    - BASE_FIRE_COOLDOWN_MS / 1.18) < 1e-9);
  assert.ok(Math.abs(fireCooldownMs(s('rapidFire', 2))
    - BASE_FIRE_COOLDOWN_MS / 1.40) < 1e-9);
  assert.ok(Math.abs(fireCooldownMs(s('rapidFire', 3))
    - BASE_FIRE_COOLDOWN_MS / 1.70) < 1e-9);
  // Levels shrink the cooldown monotonically but never to zero.
  let prev = BASE_FIRE_COOLDOWN_MS;
  for (let l = 1; l <= 3; l++) {
    const cd = fireCooldownMs(s('rapidFire', l));
    assert.ok(cd < prev);
    prev = cd;
  }
  assert.ok(fireCooldownMs(s('rapidFire', 3)) > 0);
});

test('bulletSpeed: base times (1 + level value)', () => {
  assert.ok(Math.abs(bulletSpeed(s('bulletSpeed', 1))
    - BASE_BULLET_SPEED * 1.15) < 1e-9);
  assert.ok(Math.abs(bulletSpeed(s('bulletSpeed', 2))
    - BASE_BULLET_SPEED * 1.32) < 1e-9);
  assert.ok(Math.abs(bulletSpeed(s('bulletSpeed', 3))
    - BASE_BULLET_SPEED * 1.50) < 1e-9);
});

test('thrust: move speed base times (1 + level value)', () => {
  assert.ok(Math.abs(moveSpeed(s('thrust', 3)) - BASE_MOVE_SPEED * 1.40) < 1e-9);
});

// --- magnet / drops (M6 seams) ---------------------------------------------------

test('magnet: pickup radius base times (1 + level value)', () => {
  assert.equal(pickupRadius(s('magnet', 1)), BASE_PICKUP_RADIUS * 1.6);
  assert.equal(pickupRadius(s('magnet', 3)), BASE_PICKUP_RADIUS * 2.8);
  assert.equal(deriveEffects(s('magnet', 2)).pickupRadius,
    BASE_PICKUP_RADIUS * 2.2);
});

test('scavenger/wealth feed economy dropMods (additive, per level)', () => {
  const scav = dropMods(s('scavengerRun', 3));
  assert.ok(Math.abs(scav.dropBonus - 0.3) < 1e-9);
  assert.equal(scav.valueBonus, 0);
  assert.deepEqual(dropMods(s('wealth', 2)),
    { dropBonus: 0, valueBonus: 2 });
  const eff = deriveEffects({ ...s('scavengerRun', 1), wealth: 1 });
  assert.equal(eff.dropBonus, 0.1);
  assert.equal(eff.valueBonus, 1);
  // The mods are exactly what economy.rollDrop consumes.
  assert.deepEqual(dropMods(freshStacks()), { dropBonus: 0, valueBonus: 0 });
});

// --- volley / damage / pierce / aegis flags -------------------------------------

test('spread: volley size and symmetric fan around straight up', () => {
  assert.equal(volleySize(s('spread', 1)), 2);
  assert.equal(volleySize(s('spread', 3)), 4);
  const two = volleyAngles(2);
  assert.equal(two.length, 2);
  assert.ok(Math.abs(two[0] + two[1]) < 1e-12); // symmetric
  assert.ok(Math.abs(two[1] - two[0] - (SPREAD_STEP_DEG * Math.PI) / 180) < 1e-12);
  const three = volleyAngles(3);
  assert.equal(three.length, 3);
  assert.ok(Math.abs(three[1]) < 1e-12); // middle bullet straight up
  assert.ok(three[0] < three[1] && three[1] < three[2]);
  assert.deepEqual(volleyAngles(1), [0]);
});

test('overcharge/piercing/aegis read straight off the levels', () => {
  assert.equal(bulletDamage(s('overcharge', 1)), 2);
  assert.equal(bulletDamage(s('overcharge', 3)), 4);
  assert.equal(pierceExtra(s('piercing', 2)), 2); // hits 1+2 enemies
  assert.equal(pierceExtra({}), 0);
  assert.equal(aegisCharges(s('aegis', 2)), 2);
  assert.equal(aegisCharges(s('aegis', 3)), 3);
  assert.equal(aegisCharges({}), 0);
});

test('boolean flags come from level presence only (v5-M4: phaseRounds is dead)', () => {
  const eff = deriveEffects({
    homing: 1, novaFlip: 1, wingDrone: 1,
  });
  assert.ok(eff.homing && eff.novaFlip && eff.wingDrone);
  // v5-M4: wrong-hue chips are gone. phaseRounds no longer exists in the
  // pool, so even a stale stack entry cannot revive them (the core rule:
  // wrong-hue shots NEVER damage). Marking lives in flipUpgrades.js.
  const stale = deriveEffects({ phaseRounds: 3 });
  assert.equal(stale.phaseRounds, false);
  assert.equal(stale.phaseChip, 0);
  assert.equal(stale.wrongHueChip, 0);
});

test('M3: every derived field for the new upgrades tracks its level', () => {
  const e0 = deriveEffects({});
  assert.equal(e0.twinEvery, 0);
  assert.equal(e0.hitboxScale, 1);
  assert.equal(e0.shardMul, 1);
  assert.equal(e0.scoreMul, 1);
  // heavyCaliber: damage up, and the cooldown penalty shrinks per level
  const hc1 = deriveEffects(s('heavyCaliber', 1));
  const hc3 = deriveEffects(s('heavyCaliber', 3));
  assert.equal(hc1.damage, 2);
  assert.ok(Math.abs(hc1.fireCooldownMs - BASE_FIRE_COOLDOWN_MS * 1.15) < 1e-9);
  assert.equal(hc3.damage, 3);
  assert.ok(Math.abs(hc3.fireCooldownMs - BASE_FIRE_COOLDOWN_MS) < 1e-9); // III: no penalty
  // bloodOath stacks with rapidFire in the same divisor
  const oath = deriveEffects(s('bloodOath', 1));
  assert.ok(Math.abs(oath.fireCooldownMs
    - BASE_FIRE_COOLDOWN_MS / 1.7) < 1e-9);
  assert.equal(oath.scoreMul, 1);
  // midasTouch: shard multiplier up, score halved (cursed)
  const midas = deriveEffects(s('midasTouch', 2));
  assert.equal(midas.shardMul, 2.5);
  assert.equal(midas.scoreMul, 0.5);
  // feverDream: slower enemy bullets, faster enemy fire (cursed)
  const fever = deriveEffects(s('feverDream', 1));
  assert.equal(fever.enemyBulletSlow, 0.3);
  assert.equal(fever.enemyFireRateUp, 0.4);
  // quickDraw shrinks the hitbox; frost/chill scales with level
  assert.equal(deriveEffects(s('quickDraw', 3)).hitboxScale, 0.78);
  assert.equal(deriveEffects(s('frostRounds', 2)).frostDuration, 1.2);
  // homing turn rate grows per level; nova radius grows per level
  assert.equal(deriveEffects(s('homing', 1)).homingTurnRate, 2.6);
  assert.equal(deriveEffects(s('homing', 3)).homingTurnRate, 5.0);
  assert.equal(deriveEffects(s('novaFlip', 3)).novaRadius, 230);
  // drones: level table drives count and damage
  const wd3 = deriveEffects(s('wingDrone', 3));
  assert.equal(wd3.droneCount, 3);
  assert.equal(wd3.droneDamage, 1);
});

test('M3: evolutions merge with their pair as maximums, never downgrades', () => {
  // Prism Lance on top of nothing: 3-bullet volley, pierce 3, +1/pierce
  const prism = deriveEffects(s('prismLance', 1));
  assert.equal(prism.volley, 3);
  assert.equal(prism.pierceExtra, 3);
  assert.equal(prism.pierceDamageBonus, 1);
  // ...on top of Spread III (4 bullets) it keeps the bigger volley
  const both = deriveEffects({ ...s('prismLance', 1), spread: 3, piercing: 3 });
  assert.equal(both.volley, 4);
  assert.equal(both.pierceExtra, 3);
  // Hue Storm (v5-M4): nova radius doubled and NO wrong-hue chips anymore —
  // flipping detonates the marks instead (the mark math lives in
  // src/logic/flipUpgrades.js and is pinned in tests/m4flip.test.js).
  const storm = deriveEffects(s('hueStorm', 1));
  assert.equal(storm.wrongHueChip, 0);
  assert.equal(storm.novaFlip, true);
  assert.equal(storm.novaRadius, 280);
  // A stale phaseRounds stack can't chip damage anymore, and Nova III under
  // Hue Storm still doubles (230 -> 460).
  const stormNova = deriveEffects({ ...s('hueStorm', 1), phaseRounds: 3, novaFlip: 3 });
  assert.equal(stormNova.wrongHueChip, 0);
  assert.equal(stormNova.novaRadius, 460);
  // Swarm Core: at least 2 drones, +1 drone damage
  const swarm = deriveEffects(s('swarmCore', 1));
  assert.equal(swarm.droneCount, 2);
  assert.equal(swarm.droneDamage, 1);
  const swarmFull = deriveEffects({ ...s('swarmCore', 1), wingDrone: 3 });
  assert.equal(swarmFull.droneCount, 3);
  assert.equal(swarmFull.droneDamage, 2);
  // Singularity: pickup x3, every enemy drops
  const sing = deriveEffects(s('singularity', 1));
  assert.equal(sing.pickupRadius, BASE_PICKUP_RADIUS * 3);
  assert.equal(sing.dropAll, true);
  const singMag = deriveEffects({ ...s('singularity', 1), magnet: 3 });
  assert.ok(Math.abs(singMag.pickupRadius - BASE_PICKUP_RADIUS * 2.8 * 3) < 1e-9);
});

// --- homing steer math ------------------------------------------------------------

test('steerToward keeps the speed constant', () => {
  const v = steerToward(0, -100, 0, 0, 50, -100, 0.5);
  assert.ok(Math.abs(Math.hypot(v.vx, v.vy) - 100) < 1e-9);
});

test('steerToward rotates toward the target but never more than maxTurn', () => {
  // Moving up, target to the right: heading must rotate clockwise (toward 0°).
  const v = steerToward(0, -100, 0, 0, 100, 0, 0.1);
  assert.ok(v.vx > 0 && v.vy < 0);
  const angle = Math.atan2(-v.vy, v.vx); // heading above horizontal
  assert.ok(Math.abs(angle - Math.PI / 2) <= 0.1 + 1e-9); // turned by <= 0.1 rad
  // A tiny maxTurn barely moves it.
  const tiny = steerToward(0, -100, 0, 0, 100, 0, 0.001);
  assert.ok(Math.abs(tiny.vx) < 0.2);
});

test('steerToward: zero velocity is a no-op; already-on-target keeps heading', () => {
  assert.deepEqual(steerToward(0, 0, 0, 0, 10, 10, 0.5), { vx: 0, vy: 0 });
  const v = steerToward(100, 0, 0, 0, 50, 0, 0.5); // target dead ahead
  assert.ok(Math.abs(v.vy) < 1e-9 && v.vx > 0);
});

test('normalizeAngle wraps into (-PI, PI]', () => {
  assert.ok(Math.abs(normalizeAngle(Math.PI * 3) - Math.PI) < 1e-12);
  assert.ok(Math.abs(normalizeAngle(-Math.PI * 3) - Math.PI) < 1e-12);
  assert.ok(Math.abs(normalizeAngle(0)) < 1e-12);
});

// --- draft determinism on the Game's channel layout --------------------------------

test('draft determinism: the 5th channel of ?seed= pins the card sequence', () => {
  // Game.js draws drafts from channels[4] of a 5-channel seed (M5). Same
  // seed + same picks → the same sequence, exactly like the roster channel.
  const draw = (seed, picks) => {
    const rng = makeRngChannels(seed, 5)[4];
    let stacks = freshStacks();
    const seq = [];
    for (const i of picks) {
      const offer = draftUpgrades({ count: 3, stacks, rng });
      seq.push(offer.map((c) => c.id).join(','));
      stacks = takeUpgrade(stacks, offer[i].id);
    }
    return seq;
  };
  // Same seed, same picks: identical sequences.
  assert.deepEqual(draw(1, [0, 0, 1]), draw(1, [0, 0, 1]));
  assert.deepEqual(draw(7, [2, 1, 0]), draw(7, [2, 1, 0]));
  // The seeded sequence differs across seeds (spot-checked seeds).
  assert.notDeepEqual(draw(1, [0]), draw(2, [0]));
  // Picks change the follow-up draft, deterministically: with levels the
  // pool only narrows once a card MAXES, so the divergence shows up a few
  // picks deep (once some card hits level 3 it leaves the pool).
  const longDraw = (picks) => {
    const rng = makeRngChannels(1, 5)[4];
    let stacks = freshStacks();
    const seq = [];
    for (const i of picks) {
      const offer = draftUpgrades({ count: 3, stacks, rng });
      seq.push(offer.map((c) => c.id).join(','));
      stacks = takeUpgrade(stacks, offer[i].id);
    }
    return seq;
  };
  const ten = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  assert.deepEqual(longDraw(ten), longDraw(ten));
  assert.notDeepEqual(longDraw(ten), longDraw([2, ...ten.slice(1)]));
  // The e2e specs pin the wave-1 draft for seed 1 (regression guard).
  // v5-M4 reshuffled the pool (phaseRounds -> chromaticMark + 7 new flip
  // upgrades), so the pinned sequence moved; it is re-pinned here.
  const first = draftUpgrades({
    count: 3, stacks: freshStacks(), rng: makeRngChannels(1, 5)[4],
  });
  assert.deepEqual(first.map((c) => c.id),
    ['shieldBattery', 'thrust', 'rapidFire']);
});

test('every pool id maps to a derived effect (no dead upgrades)', () => {
  // Each upgrade must actually change SOME derived stat or a documented
  // scene behavior; the mapping below is the contract the Game scene uses.
  // v5-M4: the flip upgrades derive through flipUpgrades.deriveFlipEffects
  // (the wiring task merges the two objects; this test checks the union).
  const statBearing = {
    rapidFire: (e) => e.fireCooldownMs,
    bulletSpeed: (e) => e.bulletSpeed,
    thrust: (e) => e.moveSpeed,
    magnet: (e) => e.pickupRadius,
    spread: (e) => e.volley,
    // v5-M4: chromaticMark replaced phaseRounds; its effect is the mark cap
    // (runEffects' legacy phaseChip field is dead, always 0 now).
    chromaticMark: (e) => e.flip.chromaticMarkMax,
    scavengerRun: (e) => e.dropBonus,
    wealth: (e) => e.valueBonus,
    aegis: (e) => e.aegis,
    homing: (e) => e.homing,
    piercing: (e) => e.pierceExtra,
    novaFlip: (e) => e.novaRadius,
    wingDrone: (e) => e.droneCount,
    overcharge: (e) => e.damage,
    // M3 additions
    twinCannon: (e) => e.twinEvery,
    ricochet: (e) => e.ricochetBounces,
    slowField: (e) => e.enemySlow,
    heavyCaliber: (e) => e.damage,
    greedy: (e) => e.waveShardBonus,
    frostRounds: (e) => e.frostDuration,
    berserk: (e) => e.berserkRate,
    thornBurst: (e) => e.thornRadius,
    luckyCharm: (e) => e.critChance,
    quickDraw: (e) => e.hitboxScale,
    stormBarrel: (e) => e.stormNovaChance,
    shieldBattery: (e) => e.shieldRegenMs,
    warpDrive: (e) => e.dodgeChance,
    bloodOath: (e) => e.fireCooldownMs,
    midasTouch: (e) => e.shardMul,
    feverDream: (e) => e.enemyBulletSlow,
    kineticLeap: (e) => e.ramDamage,
    executor: (e) => e.executorRate,
    // v5-M4 flip upgrades (flipUpgrades.deriveFlipEffects fields)
    rhythm: (e) => e.flip.rhythmCap,
    flipCharge: (e) => e.flip.flipChargeBonus,
    parry: (e) => e.flip.parryWindowMs,
    overflow: (e) => e.flip.overflowPct,
    chainArc: (e) => e.flip.chainArcTargets,
    secondWind: (e) => e.flip.secondWindInvulnMs,
    // evolutions
    prismLance: (e) => e.volley,
    hueStorm: (e) => e.novaRadius,
    swarmCore: (e) => e.droneCount,
    singularity: (e) => e.pickupRadius,
  };
  for (const u of UPGRADE_POOL) {
    if (u.id === 'extraLife') continue; // immediate effect (a life), not a stat
    const fn = statBearing[u.id];
    assert.ok(fn, `${u.id} has no derived-stat mapping`);
    const combined = (stacks) => ({
      ...deriveEffects(stacks), flip: deriveFlipEffects(stacks),
    });
    const before = fn(combined({}));
    const after = fn(combined({ [u.id]: 1 }));
    assert.notDeepEqual(after, before, `${u.id} changes nothing`);
  }
  // extraLife is immediate (lives), not a stat — check it at least exists.
  assert.ok(upgradeById('extraLife'));
});

test('gainLife adds a life without mutating (Extra Life pick)', () => {
  const before = { lives: 3 };
  const after = gainLife(before);
  assert.equal(after.lives, 4);
  assert.equal(before.lives, 3);
});

// --- card layout ------------------------------------------------------------------

test('card rects: three 460x150 cards stacked inside the 540x960 base', () => {
  const base = baseRect(1280, 800); // desktop canvas: base centred
  const rects = upgradeCardRects(base, 3);
  assert.equal(rects.length, 3);
  for (const r of rects) {
    assert.equal(r.width, CARD_WIDTH);
    assert.equal(r.height, CARD_HEIGHT);
    assert.ok(r.x >= base.x, 'card inside base on x');
    assert.ok(r.x + r.width <= base.right, 'card inside base on x');
    assert.ok(r.y >= base.y, 'card inside base on y');
    assert.ok(r.y + r.height <= base.bottom, 'card inside base on y');
  }
  // Even taps: consistent gap, centered column.
  assert.ok(Math.abs(rects[1].y - rects[0].y - (CARD_HEIGHT + CARD_GAP)) < 1e-9);
  assert.equal(rects[0].cx, base.cx);
  // Touch targets are huge (thumb-friendly).
  assert.ok(CARD_WIDTH >= 300 && CARD_HEIGHT >= 100);
});

test('moveHighlight wraps around both ways', () => {
  assert.equal(moveHighlight(0, 1, 3), 1);
  assert.equal(moveHighlight(2, 1, 3), 0); // wraps forward
  assert.equal(moveHighlight(0, -1, 3), 2); // wraps backward
  assert.equal(moveHighlight(1, -1, 3), 0);
  assert.equal(moveHighlight(1, 0, 3), 1);
});
// --- M7: ship-aware derivation --------------------------------------------------

test('deriveEffects with a ship replaces the base speed/cooldown/damage', () => {
  const wasp = shipById('wasp');
  const eff = deriveEffects({}, wasp);
  assert.equal(eff.moveSpeed, wasp.speed); // 350, not the 280 v1 base
  assert.equal(eff.fireCooldownMs, wasp.fireCooldownMs); // 160, not 220
  assert.equal(eff.damage, wasp.damage);
  // Bullet speed is not ship-dependent.
  assert.equal(eff.bulletSpeed, BASE_BULLET_SPEED);
  // And without a ship, the v1 bases are untouched.
  assert.equal(deriveEffects({}).moveSpeed, BASE_MOVE_SPEED);
});

test('ship stats combine multiplicatively with run levels', () => {
  const bulwark = shipById('bulwark');
  const stacks = { ...freshStacks(), thrust: 2, rapidFire: 1, overcharge: 1 };
  const eff = deriveEffects(stacks, bulwark);
  assert.ok(Math.abs(eff.moveSpeed - bulwark.speed * 1.26) < 1e-9); // Thrust II: +26%
  assert.ok(Math.abs(eff.fireCooldownMs
    - bulwark.fireCooldownMs / 1.18) < 1e-9); // Rapid Fire I: +18%
  assert.equal(eff.damage, bulwark.damage + 1); // ship damage + Overcharge
});

test("Bulwark's shieldStart special adds one Aegis charge on top of stacks", () => {
  const bulwark = shipById('bulwark');
  assert.equal(deriveEffects({}, bulwark).aegis, SHIP_AEGIS_BONUS);
  assert.equal(deriveEffects(s('aegis', 2), bulwark).aegis, 2 + SHIP_AEGIS_BONUS);
  // Other ships get no bonus; aegis stays stack-driven for them.
  assert.equal(deriveEffects({}, shipById('prism')).aegis, 0);
  assert.equal(deriveEffects(s('aegis', 1), shipById('wasp')).aegis, 1);
});

test('bulletDamage/aegisCharges accept their ship base parameters', () => {
  assert.equal(bulletDamage({}, 2), 2);
  assert.equal(bulletDamage(s('overcharge', 2), 1), 3);
  assert.equal(aegisCharges(s('aegis', 1), 1), 2);
  assert.equal(aegisCharges({}, 0), 0);
});
