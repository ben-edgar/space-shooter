// M5 juice tests: the pure starfield config/position helpers (the TileSprite
// plumbing itself needs Phaser, so only the pure parts are tested here).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import Starfield, {
  STAR_LAYERS, starPositions,
} from '../src/entities/Starfield.js';

// Deterministic LCG so distribution tests never flake.
function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('starfield default export is the scene-facing class', () => {
  assert.equal(typeof Starfield, 'function');
});

test('star layers: 3 layers, far->near speeds strictly increase', () => {
  assert.equal(STAR_LAYERS.length, 3);
  const speeds = STAR_LAYERS.map((l) => l.speed);
  for (let i = 1; i < speeds.length; i++) {
    assert.ok(speeds[i] > speeds[i - 1], 'near layers must scroll faster');
  }
});

test('star layers: budget stays tiny (1-64 dots per layer, no live sprites)', () => {
  const keys = new Set();
  for (const layer of STAR_LAYERS) {
    assert.ok(layer.count >= 1 && layer.count <= 64, `count in budget: ${layer.key}`);
    assert.ok(layer.minR > 0 && layer.maxR >= layer.minR, `radii sane: ${layer.key}`);
    assert.ok(layer.alpha > 0 && layer.alpha <= 1, `alpha in (0,1]: ${layer.key}`);
    assert.ok(layer.depth < 0, `behind the game world: ${layer.key}`);
    assert.ok(!keys.has(layer.key), `unique texture key: ${layer.key}`);
    keys.add(layer.key);
  }
});

test('starPositions: returns exactly count dots', () => {
  const stars = starPositions(20, 480, 320, 1.8, rngFrom(7));
  assert.equal(stars.length, 20);
});

test('starPositions: dots stay inside the tile with edge margin', () => {
  const rng = rngFrom(42);
  for (let trial = 0; trial < 50; trial++) {
    for (const s of starPositions(30, 480, 320, 1.8, rng)) {
      assert.ok(s.r > 0 && s.r <= 1.8, 'radius within bounds');
      assert.ok(s.x >= s.r && s.x <= 480 - s.r, `x inside tile: ${s.x}`);
      assert.ok(s.y >= s.r && s.y <= 320 - s.r, `y inside tile: ${s.y}`);
    }
  }
});

test('starPositions: minR sets the dot radius floor (default 0.4)', () => {
  // Wiring check: the configured per-layer minR must actually reach the dots.
  const rng = rngFrom(5);
  for (const s of starPositions(25, 480, 320, 1.8, rng, 0.9)) {
    assert.ok(s.r >= 0.9 && s.r <= 1.8, `radius within [minR, maxR]: ${s.r}`);
    assert.ok(s.x >= s.r && s.x <= 480 - s.r, 'x inside tile with minR margin');
    assert.ok(s.y >= s.r && s.y <= 320 - s.r, 'y inside tile with minR margin');
  }
  const dflt = starPositions(25, 480, 320, 1.8, rngFrom(5));
  assert.ok(dflt.every((s) => s.r >= 0.4), 'default minR is 0.4');
});

test('starPositions: deterministic for a seeded rng', () => {
  const a = starPositions(10, 480, 320, 1.5, rngFrom(99));
  const b = starPositions(10, 480, 320, 1.5, rngFrom(99));
  assert.deepEqual(a, b);
});

test('starPositions: zero count yields no dots', () => {
  assert.deepEqual(starPositions(0, 480, 320, 1.8, rngFrom(1)), []);
});
