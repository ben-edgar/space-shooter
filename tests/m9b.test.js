// v5-M9 Task B: ECHO + HALO — the last two ships. Pins the DESIGN.md v5-M9
// contract rows (echo 1300/260/200/1/3 with the every-4th-volley ghost,
// halo 1600/250/210/1/3 with two block-one satellites), the pure ghost /
// rewind / nova / satellite math behind them, and the save rules: the two
// new ids ride the current format additively (a v4-style save keeps every
// count, the new ids default to 0).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SHIPS, shipById, isShipId, normalizeUnlocked } from '../src/logic/ships.js';
import {
  ABILITIES, abilityFor, abilityOneLiner, abilityLineText,
  REWIND_WINDOW_MS, REWIND_TOLERANCE_MS, REWIND_RING_CAP,
  HUE_NOVA_RADIUS_PX, createRewindRing, pushRewindSample, rewindTarget,
  hueNovaSelect,
} from '../src/logic/abilities.js';
import {
  ECHO_GHOST_EVERY, ECHO_GHOST_DELAY_MS, isEchoShip, echoFiresGhost,
  SATELLITE_COUNT, SATELLITE_RECHARGE_MS, SATELLITE_CONTACT_PX,
  SATELLITE_ORBIT_PERIOD_MS, isSatelliteShip, satelliteAngle,
  satellitePos, satelliteUp, satelliteDownUntil,
} from '../src/logic/shipGuns.js';
import { MENU_PAGE_SIZE, pageCount } from '../src/logic/pagination.js';
import { ABILITY_HINT_LINES } from '../src/logic/tutorial.js';
import { loadSave, SAVE_KEY, SAVE_VERSION } from '../src/logic/save.js';

// --- the contract table (DESIGN.md v5-M9) ------------------------------------

test('echo/halo: every stat pinned to the DESIGN contract', () => {
  const echo = shipById('echo');
  assert.equal(echo.name, 'Echo');
  assert.equal(echo.price, 1300);
  assert.equal(echo.lives, 3);
  assert.equal(echo.speed, 260);
  assert.equal(echo.fireCooldownMs, 200);
  assert.equal(echo.damage, 1);
  assert.equal(echo.special, 'echoVolley');
  assert.equal(echo.pierce, undefined, 'echo pierces nothing');
  assert.ok(isShipId('echo'));

  const halo = shipById('halo');
  assert.equal(halo.name, 'Halo');
  assert.equal(halo.price, 1600);
  assert.equal(halo.lives, 3);
  assert.equal(halo.speed, 250);
  assert.equal(halo.fireCooldownMs, 210);
  assert.equal(halo.damage, 1);
  assert.equal(halo.special, 'satellites');
  assert.ok(isShipId('halo'));

  // The full roster: nine, the old four untouched at the front.
  assert.equal(SHIPS.length, 9);
  assert.equal(SHIPS.slice(0, 4).map((s) => s.id).join(','),
    'whisper,wasp,bulwark,prism');
  assert.equal(SHIPS.slice(4).map((s) => s.id).join(','),
    'lancet,moth,anvil,echo,halo', 'prices ascend through the whole roster');
  // Nine ships page four-across: three pages.
  assert.equal(pageCount(SHIPS.length, MENU_PAGE_SIZE), 3);
});

test('echo/halo abilities: REWIND 14s / HUE NOVA 18s, one-liners and hints', () => {
  const rw = abilityFor('echo');
  assert.equal(rw.id, 'rewind');
  assert.equal(rw.name, 'REWIND');
  assert.equal(rw.key, 'Z');
  assert.equal(rw.cdMs, 14000);
  assert.equal(rw.rewindMs, REWIND_WINDOW_MS);
  assert.equal(rw.rewindMs, 2000, 'the snap reaches 2 s back');

  const nova = abilityFor('halo');
  assert.equal(nova.id, 'hueNova');
  assert.equal(nova.name, 'HUE NOVA');
  assert.equal(nova.key, 'Z');
  assert.equal(nova.cdMs, 18000);
  assert.equal(nova.radiusPx, HUE_NOVA_RADIUS_PX);

  for (const def of [rw, nova]) {
    assert.ok(abilityOneLiner(def).length > 0, `${def.id} one-liner`);
    assert.equal(abilityLineText(def), `${def.name} — CD ${def.cdMs / 1000}s`);
    assert.ok(ABILITY_HINT_LINES[def.id], `${def.id} tutorial hint`);
  }
  assert.equal(ABILITIES.length, 9, 'every hull has an ability');
});

// --- echo ghost volley (pure cadence) ------------------------------------------

test('echo ghost: every 4th volley repeats 150 ms later', () => {
  assert.equal(ECHO_GHOST_EVERY, 4);
  assert.equal(ECHO_GHOST_DELAY_MS, 150);
  for (let v = 1; v <= 40; v++) {
    assert.equal(echoFiresGhost(v), v % 4 === 0, `volley ${v}`);
  }
  assert.equal(echoFiresGhost(0), false, 'hostile counts never echo');
  assert.equal(echoFiresGhost(NaN), false);
  assert.equal(echoFiresGhost(-4), false);
  // Only Echo carries the ghost cadence.
  assert.ok(isEchoShip(shipById('echo')));
  for (const id of ['whisper', 'wasp', 'bulwark', 'prism', 'lancet',
    'moth', 'anvil', 'halo']) {
    assert.ok(!isEchoShip(shipById(id)), `${id} does not echo`);
  }
  assert.ok(!isEchoShip(null));
});

// --- echo rewind (pure ring buffer) ---------------------------------------------

test('rewind ring: samples push, cap-evict, hostile inputs skip', () => {
  const ring = createRewindRing();
  assert.deepEqual(ring, []);
  pushRewindSample(ring, 10, 900, 100);
  pushRewindSample(ring, 20, 900, 200);
  assert.deepEqual(ring, [
    { t: 100, x: 10, y: 900 },
    { t: 200, x: 20, y: 900 },
  ]);
  // Hostile samples never poison the ring.
  pushRewindSample(ring, NaN, 0, 300);
  pushRewindSample(ring, 0, 0, 'x');
  pushRewindSample(null, 0, 0, 0);
  assert.equal(ring.length, 2);
  // The cap evicts the OLDEST (the buffer only ever needs ~2.5 s of path).
  const small = createRewindRing();
  for (let i = 0; i < 10; i++) pushRewindSample(small, i, 0, i * 10, 4);
  assert.equal(small.length, 4);
  assert.deepEqual(small.map((s) => s.t), [60, 70, 80, 90]);
  assert.equal(REWIND_RING_CAP, 240);
});

test('rewind target: the sample closest to 2 s ago, or null when too fresh', () => {
  const ring = createRewindRing();
  for (let t = 0; t <= 3000; t += 20) pushRewindSample(ring, t / 10, 900, t);
  // At t=2600 the target is the sample nearest t=600.
  const target = rewindTarget(ring, 2600);
  assert.ok(target, 'there IS history 2 s old');
  assert.ok(Math.abs(target.t - 600) <= 20, `nearest sample: ${target.t}`);
  assert.equal(target.x, target.t / 10, 'the ring carries the position');
  // A run younger than the window: the closest sample is still too fresh.
  const young = createRewindRing();
  pushRewindSample(young, 5, 900, 2500); // last sample only 100 ms old
  assert.equal(rewindTarget(young, 2600), null,
    'no history 2 s old: the ship stays put');
  // Just inside the tolerance still counts.
  const edgy = createRewindRing();
  pushRewindSample(edgy, 7, 900, 650); // 50 ms off the 2-s-ago mark
  const got = rewindTarget(edgy, 2600);
  assert.ok(got && got.x === 7, 'within tolerance: snap to it');
  // Empty / hostile rings never throw.
  assert.equal(rewindTarget(createRewindRing(), 5000), null);
  assert.equal(rewindTarget(null, 5000), null);
  assert.equal(rewindTarget(ring, NaN), null);
  // Hostile window/tolerance degrade to the contract values.
  assert.ok(rewindTarget(ring, 2600, 0, -1), 'hostile params: defaults');
});

// --- halo hue nova (pure selection) ----------------------------------------------

test('hue nova: bullets within the radius convert, hostile inputs do not', () => {
  assert.equal(HUE_NOVA_RADIUS_PX, 150);
  const ship = { x: 270, y: 900 };
  const bullets = [
    { x: 270, y: 800 },            // 100 px: in
    { x: 270 + 150, y: 900 },      // exactly on the edge: in
    { x: 270 + 151, y: 900 },      // 1 px past: out
    { x: 10, y: 10 },              // far away: out
    { x: NaN, y: 0 },              // hostile: never converts
  ];
  const picks = hueNovaSelect(bullets, ship.x, ship.y);
  assert.equal(picks.length, 2);
  assert.deepEqual(picks.map((b) => b.y), [800, 900]);
  // A big radius grabs everything sane; hostile ship/inputs grab nothing.
  assert.equal(hueNovaSelect(bullets, ship.x, ship.y, 5000).length, 4);
  assert.deepEqual(hueNovaSelect(bullets, NaN, 0), []);
  assert.deepEqual(hueNovaSelect(null, 0, 0), []);
  assert.equal(hueNovaSelect(bullets, 270, 900, -5).length, 2,
    'hostile radius degrades to the contract default');
});

// --- halo satellites (pure math) -------------------------------------------------

test('satellites: two dots, each blocks ONE bullet, individual 6s recharge', () => {
  assert.equal(SATELLITE_COUNT, 2);
  assert.equal(SATELLITE_RECHARGE_MS, 6000, 'the recharge is 6 s');
  assert.ok(SATELLITE_CONTACT_PX > 0);
  assert.ok(isSatelliteShip(shipById('halo')));
  for (const id of ['whisper', 'wasp', 'bulwark', 'prism', 'lancet',
    'moth', 'anvil', 'echo']) {
    assert.ok(!isSatelliteShip(shipById(id)), `${id} has no satellites`);
  }
  assert.ok(!isSatelliteShip(null));
  // Up semantics: a fresh satellite (no stamp) blocks; a downed one blocks
  // until its stamp.
  assert.equal(satelliteUp({}, 0), true, 'no stamp yet: up');
  assert.equal(satelliteUp({ downUntil: 5000 }, 4999), false);
  assert.equal(satelliteUp({ downUntil: 5000 }, 5000), true,
    'the recharge lands AT the stamp');
  assert.equal(satelliteUp({ downUntil: NaN }, 0), true,
    'hostile stamp: up (a fresh pair always blocks)');
  assert.equal(satelliteUp(null, 0), false);
  // The recharge stamp is INDIVIDUAL: one satellite going down says nothing
  // about the other (the scene keeps separate downUntil stamps per dot).
  assert.equal(satelliteDownUntil(1000), 7000);
  const sats = [{ downUntil: -Infinity }, { downUntil: -Infinity }];
  sats[0].downUntil = satelliteDownUntil(1000); // sat 0 eats a bullet at t=1000
  assert.equal(satelliteUp(sats[0], 3000), false, 'sat 0 is down');
  assert.equal(satelliteUp(sats[1], 3000), true,
    'sat 1 KEEPS BLOCKING through sat 0 recharge window');
  assert.equal(satelliteUp(sats[0], 7000), true, 'sat 0 is back at 6 s');
  assert.equal(satelliteDownUntil(NaN), SATELLITE_RECHARGE_MS,
    'hostile now degrades to 0 + recharge');
});

test('satellite orbit: the two dots ride opposite sides, one lap per period', () => {
  assert.ok(SATELLITE_ORBIT_PERIOD_MS > 0);
  // Opposite: the angle gap between the two satellites is always π.
  for (const t of [0, 137, 1000, 9999]) {
    const gap = Math.abs(satelliteAngle(1, t) - satelliteAngle(0, t));
    assert.ok(Math.abs(gap - Math.PI) < 1e-9, `t ${t}`);
  }
  // One lap per period: the position returns to the start.
  const a = satellitePos(0, 270, 900, 0);
  const b = satellitePos(0, 270, 900, SATELLITE_ORBIT_PERIOD_MS);
  assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6);
  // Both dots sit exactly the orbit radius from the ship.
  for (const i of [0, 1]) {
    const p = satellitePos(i, 270, 900, 777);
    const d = Math.hypot(p.x - 270, p.y - 900);
    assert.ok(Math.abs(d - 38) < 1e-6, `dot ${i} radius ${d}`);
  }
  // Hostile time degrades to the base angle instead of throwing.
  const h = satellitePos(0, 0, 0, NaN);
  assert.ok(Math.abs(Math.hypot(h.x, h.y) - 38) < 1e-6);
});

// --- saves ------------------------------------------------------------------------

function storageWith(obj) {
  const text = JSON.stringify(obj);
  return {
    getItem: (k) => (k === SAVE_KEY ? text : null),
    setItem: () => {},
  };
}

test('saves: a v4-style save keeps its four ships; echo/halo ride at 0', () => {
  const fixture = JSON.parse(readFileSync(
    new URL('./fixtures/save-v4.json', import.meta.url), 'utf8'));
  const save = loadSave(storageWith(fixture));
  for (const id of fixture.unlockedShips) {
    assert.ok(save.unlockedShips.includes(id), `lost ${id}`);
  }
  assert.equal(save.equippedShip, fixture.equippedShip);
  for (const [id, count] of Object.entries(fixture.stats.ships)) {
    assert.equal(save.stats.ships[id], count, `count for ${id}`);
  }
  // The Task B ids default to 0 (additive, never a reset) and every roster
  // id has a count slot.
  assert.equal(save.stats.ships.echo, 0);
  assert.equal(save.stats.ships.halo, 0);
  assert.equal(Object.keys(save.stats.ships).length, SHIPS.length);
});

test('saves: echo/halo unlock, equip and count like the old four', () => {
  assert.deepEqual(normalizeUnlocked(['whisper', 'echo', 'halo', 'bogus']),
    ['whisper', 'echo', 'halo']);
  const save = loadSave(storageWith({
    version: SAVE_VERSION,
    unlockedShips: ['echo', 'halo'], equippedShip: 'halo',
  }));
  assert.deepEqual(save.unlockedShips, ['whisper', 'echo', 'halo']);
  assert.equal(save.equippedShip, 'halo', 'halo is a real id now');
});