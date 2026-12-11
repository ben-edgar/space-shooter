// Save backward compatibility (AGENTS.md "Saves are sacred"). The fixture
// tests/fixtures/save-v4.json is a populated save exactly as the v4 game
// (live on the website) writes it, generated from the v4 code before v5
// work began. Every later version must load it with nothing lost: shards,
// unlocked ships, permanent upgrade tiers, cosmetics, settings, stats and
// scores. New fields may be added; nothing here may be removed or lowered.
// Never edit the fixture to make this pass: fix the loader (or add a
// migration) instead.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSave, saveGame, SAVE_KEY } from '../src/logic/save.js';

const FIXTURE_TEXT = readFileSync(
  new URL('./fixtures/save-v4.json', import.meta.url), 'utf8');
const V4 = JSON.parse(FIXTURE_TEXT);
// tests/fixtures/save-v5.json: a populated save exactly as tonight's v5
// game writes it (generated with the v5 save module's own writers from the
// v4 fixture: five new ships bought, the codex fields folded, all eight
// bosses beaten). v6 must load it with nothing lost.
const FIXTURE_V5_TEXT = readFileSync(
  new URL('./fixtures/save-v5.json', import.meta.url), 'utf8');
const V5 = JSON.parse(FIXTURE_V5_TEXT);

function storageWith(text) {
  const data = new Map([[SAVE_KEY, text]]);
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
  };
}

function assertNothingLost(save, label) {
  assert.ok(save.shards >= V4.shards, `${label}: shards ${save.shards} < ${V4.shards}`);
  assert.ok(save.highScore >= V4.highScore, `${label}: highScore lowered`);
  assert.ok(save.bestChain >= V4.bestChain, `${label}: bestChain lowered`);
  assert.equal(save.equippedShip, V4.equippedShip, `${label}: equipped ship changed`);
  for (const id of V4.unlockedShips) {
    assert.ok(save.unlockedShips.includes(id), `${label}: lost unlocked ship ${id}`);
  }
  for (const [track, tier] of Object.entries(V4.perm)) {
    assert.ok(save.perm && save.perm[track] >= tier,
      `${label}: perm.${track} ${save.perm && save.perm[track]} < ${tier}`);
  }
  for (const id of V4.ownedCosmetics) {
    assert.ok(save.ownedCosmetics.includes(id), `${label}: lost cosmetic ${id}`);
  }
  assert.deepEqual(save.equippedCosmetics, V4.equippedCosmetics,
    `${label}: equipped cosmetics changed`);
  for (const [key, value] of Object.entries(V4.settings)) {
    assert.deepEqual(save.settings[key], value, `${label}: setting ${key} changed`);
  }
  assert.equal(save.tutorialDone, true, `${label}: tutorial would replay`);
  for (const id of V4.metEnemies) {
    assert.ok(save.metEnemies.includes(id), `${label}: forgot met enemy ${id}`);
  }
  assert.ok(save.stats.runs >= V4.stats.runs, `${label}: stats.runs lowered`);
  assert.ok(save.stats.bestWave >= V4.stats.bestWave, `${label}: stats.bestWave lowered`);
  for (const [id, n] of Object.entries(V4.stats.bosses)) {
    assert.ok(save.stats.bosses[id] >= n, `${label}: boss kills for ${id} lowered`);
  }
  for (const [id, n] of Object.entries(V4.stats.ships)) {
    assert.ok(save.stats.ships[id] >= n, `${label}: runs flown on ${id} lowered`);
  }
  for (const id of V4.missions.completed) {
    assert.ok(save.missions.completed.includes(id), `${label}: lost completed mission ${id}`);
  }
  for (const [date, score] of Object.entries(V4.dailyBests)) {
    assert.ok(save.dailyBests[date] >= score, `${label}: daily best ${date} lowered`);
  }
}

test('a v4 save loads with nothing lost', () => {
  assertNothingLost(loadSave(storageWith(FIXTURE_TEXT)), 'load');
});

test('a v4 save survives load -> save -> load with nothing lost', () => {
  const storage = storageWith(FIXTURE_TEXT);
  saveGame(storage, loadSave(storage));
  assertNothingLost(loadSave(storage), 'round trip');
});

test('loading never writes (a v4 save is only rewritten on the next real save)', () => {
  let writes = 0;
  const storage = storageWith(FIXTURE_TEXT);
  const counting = { getItem: storage.getItem, setItem: () => { writes++; } };
  loadSave(counting);
  assert.equal(writes, 0);
});

test('the save key never changes (live players keep their progress)', () => {
  assert.equal(SAVE_KEY, 'huebreaker.save.v2');
});

// --- v5 (added at the end of overnight-v5; v6 must keep this working) ---

function assertNothingLostV5(save, label) {
  assert.ok(save.shards >= V5.shards, `${label}: shards lowered`);
  assert.ok(save.highScore >= V5.highScore, `${label}: highScore lowered`);
  assert.ok(save.bestChain >= V5.bestChain, `${label}: bestChain lowered`);
  assert.equal(save.equippedShip, V5.equippedShip,
    `${label}: equipped ship changed`);
  for (const id of V5.unlockedShips) {
    assert.ok(save.unlockedShips.includes(id), `${label}: lost ship ${id}`);
  }
  for (const id of V5.metEnemies) {
    assert.ok(save.metEnemies.includes(id), `${label}: forgot enemy ${id}`);
  }
  for (const id of V5.metBosses) {
    assert.ok(save.metBosses.includes(id), `${label}: forgot boss ${id}`);
  }
  for (const id of V5.metModifiers) {
    assert.ok(save.metModifiers.includes(id),
      `${label}: forgot modifier ${id}`);
  }
  for (const [id, n] of Object.entries(V5.kills)) {
    assert.ok(save.kills[id] >= n, `${label}: kill count ${id} lowered`);
  }
  for (const [id, t] of Object.entries(V5.bossBestTimes)) {
    assert.ok(save.bossBestTimes[id] <= t && save.bossBestTimes[id] > 0,
      `${label}: best time ${id} worsened or lost`);
  }
  for (const [id, n] of Object.entries(V5.stats.bosses)) {
    assert.ok(save.stats.bosses[id] >= n, `${label}: boss kills ${id} lowered`);
  }
  for (const [id, n] of Object.entries(V5.stats.ships)) {
    assert.ok(save.stats.ships[id] >= n, `${label}: ship plays ${id} lowered`);
  }
  for (const [track, tier] of Object.entries(V5.perm)) {
    assert.ok(save.perm[track] >= tier, `${label}: perm.${track} lowered`);
  }
}

test('a v5 save loads with nothing lost', () => {
  assertNothingLostV5(loadSave(storageWith(FIXTURE_V5_TEXT)), 'load');
});

test('a v5 save survives load -> save -> load with nothing lost', () => {
  const storage = storageWith(FIXTURE_V5_TEXT);
  saveGame(storage, loadSave(storage));
  assertNothingLostV5(loadSave(storage), 'round trip');
});
