// Unit tests for the URL-option debug seams (src/urlOptions.js).
// The seam parsers are PURE (the URL read lives in the requestedX wrappers,
// which need a browser), so the ?bosses=N clamp/parse rules stay testable
// in Node per the v5-M3 follow-up task.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBossesStart, parseBossKey } from '../src/urlOptions.js';

test('v5-M8 ?boss=<key> parse: known keys map to boss ids', () => {
  assert.equal(parseBossKey('twin'), 'twinGate');
  assert.equal(parseBossKey('warden'), 'warden');
  assert.equal(parseBossKey('queen'), 'hiveQueen');
  assert.equal(parseBossKey('eclipse'), 'eclipse');
  assert.equal(parseBossKey('loom'), 'loom');
  assert.equal(parseBossKey('mirror'), 'mirror');
  assert.equal(parseBossKey('coil'), 'coil');
  assert.equal(parseBossKey('conductor'), 'conductor');
});

test('v5-M8 ?boss=<key> parse: absent / unknown keys fall back to null', () => {
  assert.equal(parseBossKey(null), null);
  assert.equal(parseBossKey(''), null);
  assert.equal(parseBossKey('hivequeen'), null); // ids are not keys
  assert.equal(parseBossKey('TWIN'), null); // case matters, like the params
  assert.equal(parseBossKey('nope'), null);
});

test('?bosses=N parse: absent / invalid fall back to 0', () => {
  assert.equal(parseBossesStart(null), 0);
  assert.equal(parseBossesStart(''), 0);
  assert.equal(parseBossesStart('abc'), 0);
  assert.equal(parseBossesStart('1e309'), 0); // Infinity
});

test('?bosses=N parse: floors and clamps into 0..99', () => {
  assert.equal(parseBossesStart('0'), 0);
  assert.equal(parseBossesStart('2'), 2);
  assert.equal(parseBossesStart('5'), 5);
  assert.equal(parseBossesStart('2.9'), 2); // floor
  assert.equal(parseBossesStart('-3'), 0); // clamp low
  assert.equal(parseBossesStart('99'), 99);
  assert.equal(parseBossesStart('150'), 99); // clamp high
});