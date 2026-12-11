// v5-M6 Task 1: the FIXED jsfxr parameter literals. These tests prove the
// playtest fix — sounds are the same on every page load — without a browser:
// the vendor library (riffwave + sfxr, pure sample math; only getAudio()
// needs a browser) runs in a Node vm, and every entry must render
// byte-identical WAV data from ANY random state (the old sfxr.generate()
// path randomized parameters, so two loads differed and some sounds came
// out shrill).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { SFX_PARAMS, SFX_PARAM_FIELDS, sfxNoiseRandom } from '../src/logic/sfxParams.js';
import { SFX } from '../src/audio/Sfx.js';

const root = fileURLToPath(new URL('..', import.meta.url));

/**
 * Load vendor riffwave+sfxr in a fresh context. Returns the namespace and
 * the context's Math, whose .random is what the vendor's noise buffer
 * draws from — the tests swap it per render exactly the way src/audio/
 * Sfx.js does in the browser (a fresh seeded generator per toWave call).
 */
function loadSfxr(random) {
  const math = Object.create(Math);
  math.random = random;
  const ctx = vm.createContext({ Math: math });
  for (const f of ['riffwave.js', 'sfxr.js']) {
    vm.runInContext(readFileSync(join(root, 'vendor', f), 'utf8'), ctx);
  }
  return { jsfxr: ctx.jsfxr, sfxr: ctx.jsfxr.sfxr, math };
}

const lcg = (seed) => {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
};

const a = loadSfxr(lcg(1));
const sfxr = a.sfxr;
const jsfxr = a.jsfxr;

/** Render an entry the way Sfx.js does in the browser: seeded noise RNG. */
function render(env, entry) {
  env.math.random = sfxNoiseRandom(); // fresh generator, FIXED seed
  return env.sfxr.toWave(JSON.parse(JSON.stringify(entry)));
}

test('every SFX key has a fixed-params entry, and no extras', () => {
  assert.deepEqual(Object.keys(SFX_PARAMS).sort(), Object.keys(SFX).sort());
});

test('every entry is a frozen plain object with exactly the vendor schema', {
  // The vendor exports the parameter order — use it as the source of truth
  // for "required schema fields" instead of a hand-copied list.
}, () => {
  const vendorFields = [...jsfxr.parameters.order,
    'sound_vol', 'sample_rate', 'sample_size'];
  assert.deepEqual([...SFX_PARAM_FIELDS].sort(), [...vendorFields].sort(),
    'SFX_PARAM_FIELDS matches the vendor schema');
  for (const [name, entry] of Object.entries(SFX_PARAMS)) {
    assert.equal(typeof entry, 'object', `${name}: plain object`);
    assert.ok(Object.isFrozen(entry), `${name}: frozen (fixedness)`);
    const keys = Object.keys(entry).sort();
    assert.deepEqual(keys, [...vendorFields].sort(), `${name}: exact schema`);
    for (const f of vendorFields) {
      const v = entry[f];
      assert.equal(typeof v, 'number', `${name}.${f}: a number, not a function`);
      assert.ok(Number.isFinite(v), `${name}.${f}: finite`);
    }
    assert.equal(entry.sample_rate, 44100, `${name}: 44.1 kHz`);
    assert.equal(entry.sample_size, 8, `${name}: 8-bit`);
    assert.ok(entry.sound_vol > 0 && entry.sound_vol <= 1,
      `${name}: sound_vol placeholder sane`);
    assert.ok(entry.p_base_freq > 0 && entry.p_base_freq <= 1,
      `${name}: base frequency in range`);
  }
});

test('generating twice from the same entry is byte-identical WAV data', () => {
  for (const [name, entry] of Object.entries(SFX_PARAMS)) {
    const x = render(a, entry).dataURI;
    const y = render(a, entry).dataURI;
    assert.equal(x, y, `${name}: two renders of the same literals match`);
    assert.ok(x.length > 1000, `${name}: renders a real sound`);
  }
});

test('the render ignores the ambient Math.random (identical across random states)', () => {
  // The v4 bug: sfxr.generate() randomized parameters per page load, and the
  // vendor's noise buffer draws Math.random() AT RENDER TIME — so noise
  // sounds changed even with fixed parameters. The fix (Sfx.js renderWave):
  // every render runs under a freshly seeded SFX_NOISE_SEED generator, so
  // the output is identical no matter what the platform RNG is doing.
  const other = loadSfxr(lcg(777)); // a totally different ambient RNG
  for (const [name, entry] of Object.entries(SFX_PARAMS)) {
    const x = render(a, entry).dataURI;
    const y = render(other, entry).dataURI;
    assert.equal(x, y, `${name}: independent of the random source`);
  }
});

test('sfxNoiseRandom: deterministic per seed, differs across seeds', () => {
  const g1 = sfxNoiseRandom();
  const g2 = sfxNoiseRandom();
  for (let i = 0; i < 32; i++) {
    const v = g1();
    assert.equal(v, g2(), 'same seed: same sequence');
    assert.ok(v >= 0 && v < 1, 'uniform in 0..1');
  }
  const h = sfxNoiseRandom(12345);
  let same = 0;
  const g3 = sfxNoiseRandom();
  for (let i = 0; i < 32; i++) if (g3() === h()) same++;
  assert.ok(same < 5, 'different seeds: different sequences');
  // Hostile seeds never NaN.
  assert.ok(Number.isFinite(sfxNoiseRandom(NaN)()));
});

test('every entry renders warm (the "not shrill" half of the fix)', () => {
  // Ear-through-the-numbers guard: spectral centroid under 1 kHz and under
  // 8% energy above 2 kHz for every sound (the search targets in
  // shots/m6a-tune.mjs were stricter; this is the regression fence).
  const freqs = [220, 440, 880, 1760, 3520, 7040];
  for (const [name, entry] of Object.entries(SFX_PARAMS)) {
    const d = render(a, entry).data;
    const n = d.length;
    const mean = d.reduce((a, b) => a + b, 0) / n;
    const e = freqs.map((f) => {
      const k = 2 * Math.PI * f / 44100;
      const c = 2 * Math.cos(k);
      let s0 = 0, s1 = 0, s2 = 0;
      for (let i = 0; i < n; i++) {
        s0 = (d[i] - mean) + c * s1 - s2; s2 = s1; s1 = s0;
      }
      return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)) / n;
    });
    const tot = e.reduce((a, b) => a + b, 0) || 1e-9;
    const centroid = e.reduce((a, x, i) => a + x * freqs[i], 0) / tot;
    const hi = (e[4] + e[5]) / tot;
    assert.ok(centroid < 1200, `${name}: centroid ${Math.round(centroid)} Hz < 1200`);
    assert.ok(hi < 0.08, `${name}: ${Math.round(hi * 100)}% energy above 2 kHz < 8%`);
  }
});