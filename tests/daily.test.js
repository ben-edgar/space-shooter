// Daily run rules (v3-M10): the stable date key/hash, the fixed ship of
// the day, and the last-7 dailyBests bookkeeping. All pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyKey, isValidDateKey, dayOfYear, hashString, dailySeed, dailyShipId,
  sanitizeDailyBests, recordDailyBest, resolveRunSeed, DAILY_BESTS_KEPT,
} from '../src/logic/daily.js';
import { SHIPS, STARTER_SHIP_ID } from '../src/logic/ships.js';

test('dailyKey is a local YYYY-MM-DD and always well-formed', () => {
  const key = dailyKey(new Date(2026, 1, 14)); // Feb = month 1
  assert.equal(key, '2026-02-14');
  assert.equal(dailyKey(new Date(2026, 11, 31)), '2026-12-31');
  assert.match(dailyKey(new Date()), /^\d{4}-\d{2}-\d{2}$/);
  // Hostile input degrades to today, never throws.
  assert.match(dailyKey('not a date'), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(dailyKey(undefined), /^\d{4}-\d{2}-\d{2}$/);
});

test('isValidDateKey accepts real keys and rejects junk', () => {
  assert.equal(isValidDateKey('2026-02-14'), true);
  assert.equal(isValidDateKey('1999-01-01'), true);
  for (const bad of [null, undefined, 42, '', '26-02-14', '2026-2-14',
    '2026-13-01', '2026-00-10', '2026-01-32', 'hello', '2026-02-14x']) {
    assert.equal(isValidDateKey(bad), false, String(bad));
  }
});

test('dayOfYear counts from 1 and skips no timezones (UTC math)', () => {
  assert.equal(dayOfYear('2026-01-01'), 1);
  assert.equal(dayOfYear('2026-02-14'), 45); // 31 + 14
  assert.equal(dayOfYear('2026-12-31'), 365);
  assert.equal(dayOfYear('2024-12-31'), 366); // leap year
  assert.equal(dayOfYear('junk'), 1);
});

test('hashString/dailySeed are stable, unsigned and date-sensitive', () => {
  assert.equal(hashString(''), 0x811c9dc5);
  assert.equal(hashString('2026-02-14'), hashString('2026-02-14'));
  assert.notEqual(hashString('2026-02-14'), hashString('2026-02-15'));
  assert.equal(dailySeed('2026-02-14'), hashString('2026-02-14'));
  const s = dailySeed('2026-02-14');
  assert.ok(Number.isInteger(s) && s >= 0 && s <= 0xffffffff);
});

test('resolveRunSeed: ?seed wins, daily falls back to the date, plain runs stay unseeded', () => {
  // ?seed= ALWAYS wins — even on a daily (the debug seam overrides the date).
  assert.equal(resolveRunSeed(7, true, '2026-02-14'), 7);
  assert.equal(resolveRunSeed(7, false, '2026-02-14'), 7);
  // Fractional debug seeds floor (makeRng floors too; keep the rule in one place).
  assert.equal(resolveRunSeed(7.9, true, '2026-02-14'), 7);
  // A daily WITHOUT a debug seed gets the stable per-date seed — same date,
  // same seed, every player, every boot.
  assert.equal(resolveRunSeed(null, true, '2026-02-14'), dailySeed('2026-02-14'));
  assert.notEqual(resolveRunSeed(null, true, '2026-02-14'),
    resolveRunSeed(null, true, '2026-02-15'));
  // Invalid/absent daily key degrades to today's key (never throws, never null).
  for (const bad of [undefined, null, 'junk', '2026-13-99']) {
    const s = resolveRunSeed(undefined, true, bad);
    assert.equal(s, dailySeed(dailyKey()), `key ${String(bad)}`);
  }
  // Hostile debug seeds are NOT a seed: they fall through to the daily/plain
  // rule instead of poisoning the run.
  assert.equal(resolveRunSeed(NaN, true, '2026-02-14'), dailySeed('2026-02-14'));
  assert.equal(resolveRunSeed('7', true, '2026-02-14'), dailySeed('2026-02-14'));
  // A plain (non-daily) run without ?seed= stays UNSEEDED (null → Math.random).
  assert.equal(resolveRunSeed(null, false, undefined), null);
  assert.equal(resolveRunSeed(undefined, false), null);
});

test('dailyShipId rotates the hulls by day of year', () => {
  const ids = SHIPS.map((s) => s.id);
  // v5-M9: the rotation covers the WHOLE roster (dayOfYear % SHIPS.length).
  const n = ids.length;
  // dayOfYear indexes the roster exactly (Jan 1 2026 is doy 1 → ids[1]).
  assert.equal(dailyShipId('2026-01-01'), ids[1]);
  assert.equal(dailyShipId('2026-01-02'), ids[2]);
  assert.equal(dailyShipId('2026-01-03'), ids[3]);
  assert.equal(dailyShipId('2026-01-04'), ids[4 % n]);
  assert.equal(dailyShipId('2026-01-05'), ids[5 % n]);
  // Every hull shows up across a full rotation.
  const week = new Set();
  for (let d = 1; d <= n; d++) {
    const mm = d <= 9 ? `0${d}` : String(d);
    week.add(dailyShipId(`2026-01-${mm}`));
  }
  assert.equal(week.size, n);
  // Hostile keys fall back to the starter, never crash.
  assert.equal(dailyShipId('junk'), STARTER_SHIP_ID);
});

test('sanitizeDailyBests keeps only valid dates, clamps scores, keeps the last 7', () => {
  const raw = {};
  for (let i = 1; i <= 10; i++) {
    raw[`2026-01-${String(i).padStart(2, '0')}`] = i * 10;
  }
  raw['2026-13-99'] = 5; // invalid key dropped
  raw.junk = 5; // invalid key dropped
  raw['2026-02-01'] = -50; // hostile score → 0
  const s = sanitizeDailyBests(raw);
  const keys = Object.keys(s);
  assert.equal(keys.length, DAILY_BESTS_KEPT);
  // 2026-02-01 (valid, hostile score → 0) is the NEWEST kept date; the
  // invalid keys are gone.
  assert.deepEqual(keys, [
    '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08',
    '2026-01-09', '2026-01-10', '2026-02-01',
  ]);
  assert.equal(s['2026-01-05'], 50);
  assert.equal(s['2026-02-01'], 0);
  for (const junk of [undefined, null, 42, 'x', []]) {
    assert.deepEqual(sanitizeDailyBests(junk), {});
  }
});

test('recordDailyBest raises per-date scores and never grows past 7 dates', () => {
  let bests = {};
  bests = recordDailyBest(bests, '2026-02-14', 500);
  assert.deepEqual(bests, { '2026-02-14': 500 });
  // A worse run never lowers the record.
  bests = recordDailyBest(bests, '2026-02-14', 300);
  assert.equal(bests['2026-02-14'], 500);
  // A better one does.
  bests = recordDailyBest(bests, '2026-02-14', 900);
  assert.equal(bests['2026-02-14'], 900);
  // Eight different dates: the oldest falls off.
  for (let d = 1; d <= 8; d++) {
    bests = recordDailyBest(bests, `2026-03-0${d}`, d * 100);
  }
  const keys = Object.keys(bests);
  assert.equal(keys.length, DAILY_BESTS_KEPT);
  assert.equal(bests['2026-03-01'], undefined);
  assert.equal(bests['2026-03-02'], 200);
  // Hostile scores/keys degrade sanely (bad key → today's key, bad score → 0).
  const before = recordDailyBest({}, 'junk', -5);
  assert.equal(Object.keys(before).length, 1);
  assert.equal(Object.values(before)[0], 0);
});