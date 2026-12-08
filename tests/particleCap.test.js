// v3-M12: the GLOBAL particle budget (DESIGN: "particle caps ≤150 alive").
// Pure module, no Phaser — fakes only.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PARTICLE_CAP, aliveParticles, explodeCapped,
} from '../src/logic/particleCap.js';

/** A fake emitter: counts alive particles and the emits it accepted. */
function fakeEmitter(initialAlive = 0) {
  return {
    alive: initialAlive,
    lastEmit: 0,
    getAliveParticleCount() { return this.alive; },
    explode(n) { this.lastEmit = n; this.alive += n; },
  };
}

test('particleCap: the DESIGN contract is exactly 150', () => {
  assert.equal(PARTICLE_CAP, 150);
});

test('particleCap: aliveParticles sums the registry (skips junk)', () => {
  const a = fakeEmitter(10);
  const b = fakeEmitter(25);
  assert.equal(aliveParticles([a, b, null, {}]), 35);
  assert.equal(aliveParticles([]), 0);
});

test('particleCap: a burst under budget emits in full', () => {
  const scene = { particleEmitters: [fakeEmitter(20)] };
  const fx = fakeEmitter();
  assert.equal(explodeCapped(scene, fx, 20, 0, 0), 20);
  assert.equal(fx.lastEmit, 20);
});

test('particleCap: a burst over the remaining room is clamped', () => {
  // 140 alive already: only 10 room left of a 36-particle supernova burst.
  // (The emitting emitter IS in the registry, exactly like setupWorld builds
  // it — the budget counts the emitter's own alive particles too.)
  const fx = fakeEmitter(0);
  const scene = { particleEmitters: [fakeEmitter(140), fx] };
  assert.equal(explodeCapped(scene, fx, 36, 5, 5), 10);
  assert.equal(fx.lastEmit, 10);
  assert.equal(aliveParticles(scene.particleEmitters), 150);
});

test('particleCap: a spent budget emits NOTHING (never exceeds 150)', () => {
  const scene = { particleEmitters: [fakeEmitter(150)] };
  const fx = fakeEmitter();
  assert.equal(explodeCapped(scene, fx, 12, 0, 0), 0);
  assert.equal(fx.lastEmit, 0);
  assert.equal(fx.alive, 0);
});

test('particleCap: zero/negative counts are no-ops', () => {
  const scene = { particleEmitters: [] };
  const fx = fakeEmitter();
  assert.equal(explodeCapped(scene, fx, 0, 0, 0), 0);
  assert.equal(explodeCapped(scene, fx, -5, 0, 0), 0);
});

test('particleCap: a missing registry degrades to the plain cap', () => {
  // A scene without the registry (defensive) still never emits over 150.
  const fx = fakeEmitter();
  assert.equal(explodeCapped({}, fx, 500, 0, 0), 150);
});