// v5-M9 Task A: the five-new-ships milestone, part one — LANCET, MOTH and
// ANVIL. Pins the DESIGN.md v5-M9 contract table (stats, abilities), the
// pure gun/pierce/quake/flare/overcharge math, the menu pagination that
// fits the roster, and the save rules: the new ids ride the current format
// additively and an old v4-style save keeps every ship, count and stat.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SHIPS, shipById, isShipId, normalizeUnlocked } from '../src/logic/ships.js';
import {
  ABILITIES, abilityFor, abilityOneLiner, abilityLineText,
  OVERCHARGE_DAMAGE_MUL, overchargeActive, overchargeDamage,
  flareActive, flareTargetX, diveStunActive,
  quakePushOffsetPx, QUAKE_STUN_MS, QUAKE_PUSH_PX, QUAKE_PUSH_MS,
  abilityCooldownMs,
} from '../src/logic/abilities.js';
import {
  MOTH_SIDE_GUN_DEG, MOTH_FORWARD_EVERY, mothSideGunAngles,
  mothFiresForward, gunPlanFor, isShellShip, SHELL_SPEED_MUL,
} from '../src/logic/shipGuns.js';
import { deriveEffects } from '../src/logic/runEffects.js';
import {
  MENU_PAGE_SIZE, pageCount, pageOfIndex, followPage, pageRange,
  onVisiblePage,
} from '../src/logic/pagination.js';
import { ABILITY_HINT_LINES, abilityHintText } from '../src/logic/tutorial.js';
import { loadSave, SAVE_KEY, SAVE_VERSION } from '../src/logic/save.js';

// --- the contract table (DESIGN.md v5-M9) ------------------------------------

test('lancet/moth/anvil: every stat pinned to the DESIGN contract', () => {
  const lancet = shipById('lancet');
  assert.equal(lancet.name, 'Lancet');
  assert.equal(lancet.price, 600);
  assert.equal(lancet.lives, 3);
  assert.equal(lancet.speed, 200);
  assert.equal(lancet.fireCooldownMs, 300);
  assert.equal(lancet.damage, 2);
  assert.equal(lancet.pierce, 1, 'a shot pierces ONE enemy');
  assert.ok(isShipId('lancet'));

  const moth = shipById('moth');
  assert.equal(moth.name, 'Moth');
  assert.equal(moth.price, 800);
  assert.equal(moth.lives, 3);
  assert.equal(moth.speed, 280);
  assert.equal(moth.fireCooldownMs, 190);
  assert.equal(moth.damage, 1);
  assert.equal(moth.special, 'twinDiagonal');
  assert.equal(moth.pierce, undefined, 'the moth pierces nothing');

  const anvil = shipById('anvil');
  assert.equal(anvil.name, 'Anvil');
  assert.equal(anvil.price, 1000);
  assert.equal(anvil.lives, 4);
  assert.equal(anvil.speed, 170);
  assert.equal(anvil.fireCooldownMs, 420);
  assert.equal(anvil.damage, 2);
  assert.equal(anvil.special, 'shells');

  // The old four never change (AGENTS.md: saves are sacred).
  assert.equal(SHIPS.slice(0, 4).map((s) => s.id).join(','),
    'whisper,wasp,bulwark,prism');
  assert.equal(shipById('whisper').price, 0);
  assert.equal(shipById('prism').special, 'altHue');
  // Task B landed ECHO and HALO: the roster is nine, unknown ids stay
  // unknown (never silently unlocked).
  assert.ok(isShipId('echo'));
  assert.ok(isShipId('halo'));
  assert.ok(!isShipId('nexus'), 'a bogus id is still a bogus id');
  assert.deepEqual(normalizeUnlocked(['echo', 'bogus']),
    ['whisper', 'echo'], 'real ids unlock, unknown ones drop');
});

test('the new abilities: cooldowns, windows and stuns pinned', () => {
  const oc = abilityFor('lancet');
  assert.equal(oc.id, 'overcharge');
  assert.equal(oc.name, 'OVERCHARGE');
  assert.equal(oc.cdMs, 18000);
  assert.equal(oc.durationMs, 3000);

  const fl = abilityFor('moth');
  assert.equal(fl.id, 'flare');
  assert.equal(fl.cdMs, 16000);
  assert.equal(fl.durationMs, 3000);

  const qk = abilityFor('anvil');
  assert.equal(qk.id, 'quake');
  assert.equal(qk.cdMs, 20000);
  assert.equal(qk.stunMs, QUAKE_STUN_MS);
  assert.equal(QUAKE_STUN_MS, 1500);
  assert.ok(qk.pushPx > 0 && qk.pushMs > 0);

  // Every ship with an ability has a Ship Select one-liner and a tutorial
  // hint line (the charging caption resolves the name off the table).
  for (const def of ABILITIES) {
    assert.ok(abilityOneLiner(def).length > 0, `${def.id} one-liner`);
    assert.equal(abilityLineText(def), `${def.name} — CD ${def.cdMs / 1000}s`);
    assert.ok(ABILITY_HINT_LINES[def.id], `${def.id} hint line`);
  }
  assert.match(abilityHintText('lancet', false), /OVERCHARGE/);
  assert.match(abilityHintText('moth', true), /FLARE/);
  assert.match(abilityHintText('anvil', false), /QUAKE/);
  // Coolant still shortens the new cooldowns.
  assert.equal(abilityCooldownMs(oc, 2), Math.round(18000 * 0.7));
});

// --- pierce math ----------------------------------------------------------------

test('lancet pierce: the ship pierce adds to the upgrade budget only', () => {
  const none = deriveEffects({});
  assert.equal(none.pierceExtra, 0, 'a shipless run pierces nothing');
  const lancet = shipById('lancet');
  assert.equal(deriveEffects({}, lancet).pierceExtra, 1, 'lancet base: 1');
  const withUpgrades = { piercing: 2 };
  assert.equal(deriveEffects(withUpgrades).pierceExtra, 2);
  assert.equal(deriveEffects(withUpgrades, lancet).pierceExtra, 3,
    'ship pierce ADDS to the upgrade budget');
  // The other ships keep the pure upgrade budget.
  for (const id of ['whisper', 'wasp', 'bulwark', 'prism', 'moth',
    'anvil', 'echo', 'halo']) {
    assert.equal(deriveEffects({}, shipById(id)).pierceExtra, 0, id);
  }
});

// --- moth guns --------------------------------------------------------------------

test('moth: twin diagonal side guns every volley, forward at half cadence', () => {
  const plan = gunPlanFor(shipById('moth'));
  assert.ok(plan, 'the moth has a gun plan');
  const [left, right] = plan.sideAngles;
  const deg = (r) => Math.round((r * 180) / Math.PI);
  assert.equal(deg(left), -MOTH_SIDE_GUN_DEG);
  assert.equal(deg(right), MOTH_SIDE_GUN_DEG);
  assert.equal(MOTH_SIDE_GUN_DEG, 22);
  assert.deepEqual(mothSideGunAngles(), plan.sideAngles);
  // Forward cadence: volleys 1, 3, 5, ... — half the side guns' rate.
  assert.equal(MOTH_FORWARD_EVERY, 2);
  for (let v = 1; v <= 20; v++) {
    assert.equal(mothFiresForward(v), v % 2 === 1, `volley ${v}`);
  }
  assert.equal(mothFiresForward(0), false, 'hostile counts never fire');
  assert.equal(mothFiresForward(NaN), false);
  // No plan for any other hull (the old volley shape is untouched).
  for (const id of ['whisper', 'wasp', 'bulwark', 'prism', 'lancet', 'anvil']) {
    assert.equal(gunPlanFor(shipById(id)), null, id);
  }
  assert.equal(gunPlanFor(null), null);
});

// --- anvil shells ------------------------------------------------------------------

test('anvil shells: only the anvil is a shell ship, shells are slower', () => {
  assert.ok(SHELL_SPEED_MUL > 0 && SHELL_SPEED_MUL < 1, 'shells are SLOWER');
  assert.ok(isShellShip(shipById('anvil')));
  for (const id of ['whisper', 'wasp', 'bulwark', 'prism', 'lancet', 'moth']) {
    assert.ok(!isShellShip(shipById(id)), `${id} is not a shell ship`);
  }
  assert.ok(!isShellShip(null));
});

// --- overcharge (pure gates) -----------------------------------------------------

test('overcharge: a 3 s window of double damage, nothing outside it', () => {
  assert.equal(OVERCHARGE_DAMAGE_MUL, 2);
  const s = { overchargeUntil: 3000 };
  assert.equal(overchargeActive(s, 0), true);
  assert.equal(overchargeActive(s, 2999), true);
  assert.equal(overchargeActive(s, 3000), false, 'the window ends AT the stamp');
  assert.equal(overchargeActive({}, 100), false, 'missing stamp: never on');
  assert.equal(overchargeActive(null, 100), false);
  assert.equal(overchargeDamage(2, true), 4);
  assert.equal(overchargeDamage(2, false), 2);
  assert.equal(overchargeDamage(NaN, true), 0, 'hostile damage degrades');
});

// --- flare (pure gates) --------------------------------------------------------------

test('flare: dive retarget — the flare x while up, null otherwise', () => {
  const s = { flareUntil: 3000, flareX: 180 };
  assert.equal(flareActive(s, 1500), true);
  assert.equal(flareActive(s, 3000), false);
  assert.equal(flareTargetX(s, 1500), 180, 'dives converge on the flare');
  assert.equal(flareTargetX(s, 3000), null, 'expired: the ship wins again');
  assert.equal(flareTargetX({}, 0), null, 'no flare burned: never retargets');
  assert.equal(flareTargetX({ flareUntil: 10 }, 5), null,
    'up but no captured position: null (caller falls back)');
  assert.equal(flareTargetX(null, 0), null);
});

// --- quake (pure gates) -----------------------------------------------------------------

test('quake: the formation push is a bounded up-and-back curve', () => {
  assert.equal(QUAKE_PUSH_PX, 64);
  assert.equal(QUAKE_PUSH_MS, 700);
  assert.equal(quakePushOffsetPx(0), 0, 'the push starts at rest');
  assert.equal(quakePushOffsetPx(-50), 0, 'hostile elapsed: no push');
  assert.equal(quakePushOffsetPx(QUAKE_PUSH_MS), 0, 'over: settled home');
  assert.equal(quakePushOffsetPx(QUAKE_PUSH_MS * 3), 0);
  const peak = quakePushOffsetPx(QUAKE_PUSH_MS / 2);
  assert.ok(Math.abs(peak - QUAKE_PUSH_PX) < 0.001, `peak ${peak}`);
  for (let t = 0; t <= QUAKE_PUSH_MS; t += 50) {
    const o = quakePushOffsetPx(t);
    assert.ok(o >= 0 && o <= QUAKE_PUSH_PX + 0.001, `t ${t}: ${o}`);
  }
});

test('quake: the diver stun window reads stunUntil only', () => {
  assert.equal(diveStunActive({ stunUntil: 1500 }, 1499), true);
  assert.equal(diveStunActive({ stunUntil: 1500 }, 1500), false,
    'the stun ends AT the stamp');
  assert.equal(diveStunActive({}, 0), false, 'never stamped: never stunned');
  assert.equal(diveStunActive(null, 0), false);
  assert.equal(diveStunActive({ stunUntil: NaN }, 0), false);
});

// --- pagination (the nine-ship layout math) ------------------------------------------

test('pagination: pages cover the roster exactly, hostile inputs degrade', () => {
  // The menus page four ships per page at the fixed 540-px base.
  assert.equal(MENU_PAGE_SIZE, 4);
  assert.equal(pageCount(9, MENU_PAGE_SIZE), 3, 'nine ships: three pages');
  assert.equal(pageCount(SHIPS.length, MENU_PAGE_SIZE),
    Math.ceil(SHIPS.length / MENU_PAGE_SIZE), 'the live roster pages too');
  assert.equal(pageCount(0, 4), 1, 'an empty roster still has one page');
  assert.equal(pageCount(4, 4), 1);
  assert.equal(pageCount(5, 4), 2);
  assert.equal(pageCount(-3, 4), 1);
  assert.equal(pageOfIndex(0, 4), 0);
  assert.equal(pageOfIndex(3, 4), 0);
  assert.equal(pageOfIndex(4, 4), 1);
  assert.equal(pageOfIndex(8, 4), 2);
  assert.equal(pageOfIndex(-2, 4), 0, 'hostile index: page 0');
  // followPage clamps the cursor page into the roster range.
  assert.equal(followPage(8, 4, 9), 2);
  assert.equal(followPage(99, 4, 9), 2, 'a stale cursor cannot leave the pages');
  assert.equal(followPage(-1, 4, 9), 0);
  // Ranges: full pages then a short last page.
  assert.deepEqual(pageRange(0, 4, 9), { from: 0, to: 4 });
  assert.deepEqual(pageRange(1, 4, 9), { from: 4, to: 8 });
  assert.deepEqual(pageRange(2, 4, 9), { from: 8, to: 9 });
  assert.deepEqual(pageRange(5, 4, 9), { from: 8, to: 9 },
    'a stale page clamps to the last');
  assert.ok(onVisiblePage(8, 2, 4, 9));
  assert.ok(!onVisiblePage(7, 2, 4, 9));
  assert.ok(!onVisiblePage(0, 1, 4, 9), 'page 2 hides page 1');
  // Every index is visible on exactly one page.
  for (let i = 0; i < SHIPS.length; i++) {
    const pages = [];
    for (let p = 0; p < pageCount(SHIPS.length, MENU_PAGE_SIZE); p++) {
      if (onVisiblePage(i, p, MENU_PAGE_SIZE, SHIPS.length)) pages.push(p);
    }
    assert.equal(pages.length, 1, `ship ${i} on page(s) ${pages}`);
  }
});

// --- saves ------------------------------------------------------------------------------

function storageWith(obj) {
  const text = JSON.stringify(obj);
  return {
    getItem: (k) => (k === SAVE_KEY ? text : null),
    setItem: () => {},
  };
}

test('saves: v4-style save keeps the old four ships and their counts intact', () => {
  const fixture = JSON.parse(readFileSync(
    new URL('./fixtures/save-v4.json', import.meta.url), 'utf8'));
  const save = loadSave(storageWith(fixture));
  // The old ships load, nothing gained or lost...
  for (const id of fixture.unlockedShips) {
    assert.ok(save.unlockedShips.includes(id), `lost ${id}`);
  }
  assert.equal(save.equippedShip, fixture.equippedShip);
  // ...and stats.ships keeps the four recorded counts EXACTLY, with the
  // new ids riding the current format at 0 (additive, never a reset).
  for (const [id, count] of Object.entries(fixture.stats.ships)) {
    assert.equal(save.stats.ships[id], count, `count for ${id}`);
  }
  for (const s of SHIPS) {
    if (!(s.id in fixture.stats.ships)) {
      assert.equal(save.stats.ships[s.id], 0, `new id ${s.id} defaults to 0`);
    }
  }
  assert.equal(Object.keys(save.stats.ships).length, SHIPS.length,
    'every roster id has a count slot');
});

test('saves: the new ids are known — they unlock, equip and count like the old four', () => {
  assert.deepEqual(normalizeUnlocked(['whisper', 'lancet', 'moth', 'anvil']),
    ['whisper', 'lancet', 'moth', 'anvil']);
  const save = loadSave(storageWith({
    version: SAVE_VERSION,
    unlockedShips: ['lancet', 'moth', 'bogus'], equippedShip: 'moth',
  }));
  assert.deepEqual(save.unlockedShips, ['whisper', 'lancet', 'moth'],
    'known new ids survive sanitize, unknown ones drop');
  assert.equal(save.equippedShip, 'moth', 'moth is a real id now');
});