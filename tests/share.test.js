// v4-M10: the share-text rules (src/logic/share.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { shareText, stripQuery, pickShareHref } from '../src/logic/share.js';
import { dailyKey } from '../src/logic/daily.js';

const RESULT = {
  score: 48210, wave: 14, bestChain: 9, shipId: 'wasp',
};

test('normal run: header, wave, separator-scored points, chain, ship', () => {
  assert.equal(
    shareText(RESULT, 'http://localhost:8080/'),
    'HUEBREAKER — WAVE 14 — 48,210 PTS — BEST CHAIN ×9 — WASP\n'
    + 'http://localhost:8080/',
  );
});

test('score gets en-US thousands separators; small scores have none', () => {
  assert.match(shareText({ ...RESULT, score: 1234567 }, ''), /1,234,567 PTS/);
  assert.match(shareText({ ...RESULT, score: 999 }, ''), /999 PTS/);
  assert.match(shareText({ ...RESULT, score: 1000 }, ''), /1,000 PTS/);
});

test('daily run: the date key follows HUEBREAKER DAILY', () => {
  assert.equal(
    shareText({ ...RESULT, daily: true, dailyKey: '2026-12-08' },
      'https://hue.example/'),
    'HUEBREAKER DAILY 2026-12-08 — WAVE 14 — 48,210 PTS — BEST CHAIN ×9 '
    + '— WASP\nhttps://hue.example/',
  );
});

test('daily without a valid key falls back to today (same default as daily.js)', () => {
  const text = shareText({ ...RESULT, daily: true, dailyKey: 'nope' }, '');
  assert.ok(text.startsWith(`HUEBREAKER DAILY ${dailyKey()} — `));
});

test('the href has its QUERY STRIPPED (and fragment), passed in — not from window', () => {
  assert.ok(shareText(RESULT, 'http://x.test/index.html?daily=1&tutorial=0')
    .endsWith('http://x.test/index.html'));
  assert.ok(shareText(RESULT, 'http://x.test/p?q=1#frag')
    .endsWith('http://x.test/p'));
  assert.ok(shareText(RESULT, 'http://x.test/p#frag')
    .endsWith('http://x.test/p'));
  // no '?' at all → the href rides along untouched
  assert.ok(shareText(RESULT, 'http://x.test/p').endsWith('http://x.test/p'));
});

test('chain 0 OMITS the BEST CHAIN segment (documented rule)', () => {
  assert.equal(
    shareText({ ...RESULT, bestChain: 0 }, ''),
    'HUEBREAKER — WAVE 14 — 48,210 PTS — WASP',
  );
});

test('missing chain omits the segment too', () => {
  const { bestChain, ...rest } = RESULT;
  assert.equal(
    shareText(rest, ''),
    'HUEBREAKER — WAVE 14 — 48,210 PTS — WASP',
  );
});

test('missing ship id omits the ship segment', () => {
  const { shipId, ...rest } = RESULT;
  assert.equal(
    shareText(rest, ''),
    'HUEBREAKER — WAVE 14 — 48,210 PTS — BEST CHAIN ×9',
  );
});

test('UNKNOWN ship id omits the ship (never falls back to the starter name)', () => {
  assert.equal(
    shareText({ ...RESULT, shipId: 'deathstar' }, ''),
    'HUEBREAKER — WAVE 14 — 48,210 PTS — BEST CHAIN ×9',
  );
});

test('every ship display name uppercases', () => {
  assert.match(shareText({ ...RESULT, shipId: 'whisper' }, ''), /— WHISPER$/m);
  assert.match(shareText({ ...RESULT, shipId: 'bulwark' }, ''), /— BULWARK$/m);
  assert.match(shareText({ ...RESULT, shipId: 'prism' }, ''), /— PRISM$/m);
});

test('hostile result degrades: never throws, never "undefined"/"NaN"/"null"', () => {
  for (const bad of [
    undefined, null, 42, 'wasp', [], () => {},
    { score: NaN, wave: Infinity, bestChain: -3, shipId: {} },
    { score: '48210', wave: '14', daily: 'yes' },
  ]) {
    const text = shareText(bad, undefined);
    assert.doesNotThrow(() => shareText(bad, undefined));
    assert.ok(!/undefined|NaN|null|\[object/.test(text), `bad text: ${text}`);
    assert.ok(text.startsWith('HUEBREAKER — WAVE 0 — 0 PTS'));
  }
});

test('hostile href degrades to no URL line', () => {
  for (const bad of [undefined, null, 42, {}, '   ']) {
    const text = shareText(RESULT, bad);
    assert.ok(!text.includes('\n'), `unexpected newline for ${bad}`);
  }
});

test('a fully bare call still produces a sane one-liner', () => {
  assert.equal(shareText(), 'HUEBREAKER — WAVE 0 — 0 PTS');
});

test('stripQuery: pure edge cases', () => {
  assert.equal(stripQuery('a?b'), 'a');
  assert.equal(stripQuery('a#b'), 'a');
  assert.equal(stripQuery('?only'), '');
  assert.equal(stripQuery('no marks'), 'no marks');
  assert.equal(stripQuery(null), '');
});
// --- v5-M2g: the shared link on the website (framed same-origin parent) ----------

test('pickShareHref: the parent page address wins when there is one', () => {
  assert.equal(
    pickShareHref('https://play.example/games/huebreaker/v5/index.html',
      'https://play.example/games/huebreaker'),
    'https://play.example/games/huebreaker');
});

test('pickShareHref: no parent (or hostile/empty parent) keeps the own address', () => {
  const own = 'https://play.example/games/huebreaker/v5/index.html';
  assert.equal(pickShareHref(own, null), own);
  assert.equal(pickShareHref(own, undefined), own);
  assert.equal(pickShareHref(own, ''), own);
  assert.equal(pickShareHref(own, '   '), own);
  assert.equal(pickShareHref(own, 42), own);
});

test('shareText with the parent href strips its query (no query in the share)', () => {
  const text = shareText({ score: 100, wave: 3 },
    'https://play.example/games/huebreaker?utm=x#frag');
  assert.ok(text.endsWith('https://play.example/games/huebreaker'));
});
