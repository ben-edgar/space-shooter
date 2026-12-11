// Unit tests for src/logic/viewport.js (v4-M1 visible-viewport sizing).
import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleViewport } from '../src/logic/viewport.js';

test('visual viewport shorter than the window wins on height', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const vv = { width: 390, height: 600, offsetTop: 0, offsetLeft: 0 };
  const r = visibleViewport(win, vv, null);
  assert.deepEqual(r, { width: 390, height: 600, top: 0, left: 0 });
});

test('visual viewport narrower than the window wins on width', () => {
  const win = { innerWidth: 1280, innerHeight: 800 };
  const vv = { width: 900, height: 800, offsetTop: 0, offsetLeft: 0 };
  const r = visibleViewport(win, vv, null);
  assert.deepEqual(r, { width: 900, height: 800, top: 0, left: 0 });
});

test('visual viewport offsets are reported', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const vv = { width: 390, height: 700, offsetTop: 120, offsetLeft: 8 };
  const r = visibleViewport(win, vv, null);
  assert.deepEqual(r, { width: 390, height: 700, top: 120, left: 8 });
});

test('never larger than the window inner size (hostile big vv)', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const vv = { width: 5000, height: 5000, offsetTop: 0, offsetLeft: 0 };
  const r = visibleViewport(win, vv, null);
  assert.deepEqual(r, { width: 390, height: 844, top: 0, left: 0 });
});

test('no visual viewport falls back to the inner size', () => {
  const win = { innerWidth: 1280, innerHeight: 800 };
  assert.deepEqual(visibleViewport(win, null, null),
    { width: 1280, height: 800, top: 0, left: 0 });
  assert.deepEqual(visibleViewport(win, undefined, undefined),
    { width: 1280, height: 800, top: 0, left: 0 });
});

test('framed: parent showing only part of the frame wins (smaller in both axes)', () => {
  const win = { innerWidth: 1280, innerHeight: 800 };
  const parent = {
    innerWidth: 1280,
    innerHeight: 800,
    visualViewport: { width: 640, height: 400, offsetTop: 0, offsetLeft: 0 },
  };
  const r = visibleViewport(win, null, parent);
  assert.deepEqual(r, { width: 640, height: 400, top: 0, left: 0 });
});

test('framed: parent intersection capped at the parent inner size', () => {
  const win = { innerWidth: 1280, innerHeight: 900 };
  const parent = {
    innerWidth: 700,
    innerHeight: 800,
    visualViewport: { width: 5000, height: 5000, offsetTop: 0, offsetLeft: 0 },
  };
  const r = visibleViewport(win, null, parent);
  assert.deepEqual(r, { width: 700, height: 800, top: 0, left: 0 });
});

test('framed: parent NOT strictly smaller in both axes keeps our numbers', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  // Parent is wider but SHORTER... not strictly smaller in both? it is
  // smaller in height only -> ours wins (we fit horizontally, and the
  // rule requires strictly smaller in BOTH axes).
  const parent = {
    innerWidth: 1000,
    innerHeight: 900,
    visualViewport: { width: 1000, height: 800, offsetTop: 0, offsetLeft: 0 },
  };
  const r = visibleViewport(win, null, parent);
  assert.deepEqual(r, { width: 390, height: 844, top: 0, left: 0 });
});

test('hostile parent: every getter throws, fall back quietly', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const hostile = {};
  Object.defineProperty(hostile, 'visualViewport', {
    get() { throw new Error('SecurityError'); },
    configurable: true,
  });
  Object.defineProperty(hostile, 'innerWidth', {
    get() { throw new Error('SecurityError'); },
    configurable: true,
  });
  const r = visibleViewport(win, null, hostile);
  assert.deepEqual(r, { width: 390, height: 844, top: 0, left: 0 });
});

test('hostile parent: innerHeight getter throws too', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const hostile = {
    innerWidth: 400,
    visualViewport: { width: 300, height: 500, offsetTop: 0, offsetLeft: 0 },
  };
  Object.defineProperty(hostile, 'innerHeight', {
    get() { throw new Error('SecurityError'); },
    configurable: true,
  });
  const r = visibleViewport(win, null, hostile);
  assert.deepEqual(r, { width: 390, height: 844, top: 0, left: 0 });
});

test('missing parent is fine', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  assert.deepEqual(visibleViewport(win, null, undefined),
    { width: 390, height: 844, top: 0, left: 0 });
  assert.deepEqual(visibleViewport(win, null, null),
    { width: 390, height: 844, top: 0, left: 0 });
});

test('tiny / zero / NaN sizes never go below 1 px', () => {
  const win = { innerWidth: 0, innerHeight: 0 };
  const r = visibleViewport(win, { width: 0, height: NaN, offsetTop: NaN, offsetLeft: undefined }, null);
  assert.deepEqual(r, { width: 1, height: 1, top: 0, left: 0 });
});

test('zero/negative/NaN window with a valid visual viewport still works', () => {
  const win = { innerWidth: NaN, innerHeight: -5 };
  const vv = { width: 390, height: 600, offsetTop: 0, offsetLeft: 0 };
  const r = visibleViewport(win, vv, null);
  assert.deepEqual(r, { width: 390, height: 600, top: 0, left: 0 });
});

test('missing window entirely clamps to 1x1, offsets 0', () => {
  const r = visibleViewport(null, null, null);
  assert.deepEqual(r, { width: 1, height: 1, top: 0, left: 0 });
});

test('fractional sizes are kept (rounded up to at least 1)', () => {
  const win = { innerWidth: 390.5, innerHeight: 843.25 };
  const r = visibleViewport(win, null, null);
  assert.deepEqual(r, { width: 390.5, height: 843.25, top: 0, left: 0 });
});

test('tiny visual viewport (0.5 px) is a real value, clamped up to 1 px', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const vv = { width: 0.5, height: 300, offsetTop: 0, offsetLeft: 0 };
  const r = visibleViewport(win, vv, null);
  assert.deepEqual(r, { width: 1, height: 300, top: 0, left: 0 });
});

test('framed hostile-ish parent with NaN numbers does not adopt', () => {
  const win = { innerWidth: 1280, innerHeight: 800 };
  const parent = {
    innerWidth: NaN,
    innerHeight: 400,
    visualViewport: { width: 100, height: NaN, offsetTop: 0, offsetLeft: 0 },
  };
  const r = visibleViewport(win, null, parent);
  assert.deepEqual(r, { width: 1280, height: 800, top: 0, left: 0 });
});
test('negative visual viewport offsets (overscroll) clamp to 0', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const vv = { width: 390, height: 700, offsetTop: -48, offsetLeft: -12 };
  const r = visibleViewport(win, vv, null);
  assert.deepEqual(r, { width: 390, height: 700, top: 0, left: 0 });
});

test('visual viewport larger than the window on ONE axis only is capped per axis', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const vv = { width: 900, height: 400, offsetTop: 0, offsetLeft: 0 };
  const r = visibleViewport(win, vv, null);
  assert.deepEqual(r, { width: 390, height: 400, top: 0, left: 0 });
});

// --- v5-M2i: a pinch-zoomed / panned same-origin parent -------------------------

test('framed parent that wins the intersection also brings its OFFSETS (zoomed + panned)', () => {
  // The frame fills the parent document, so its own window matches the
  // parent's document size; the zoomed parent SHOWS less than that.
  const win = { innerWidth: 1200, innerHeight: 900 };
  const vv = { width: 1200, height: 900, offsetTop: 0, offsetLeft: 0 };
  // Parent zoomed in and panned: its visible slice is smaller AND starts
  // away from the document origin.
  const parent = {
    innerWidth: 1200, innerHeight: 900,
    visualViewport: { width: 800, height: 600, offsetTop: 120, offsetLeft: 200 },
  };
  const r = visibleViewport(win, vv, parent);
  assert.deepEqual(r, { width: 800, height: 600, top: 120, left: 200 },
    'the shell must sit at the PARENT visible area, not the frame (0,0)');
});

test('framed parent that wins keeps hostile parent offsets out (treated as absent → 0)', () => {
  const win = { innerWidth: 1200, innerHeight: 900 };
  const vv = { width: 1200, height: 900, offsetTop: 0, offsetLeft: 0 };
  const parent = {
    innerWidth: 1200, innerHeight: 900,
    visualViewport: { width: 800, height: 600, offsetTop: -50, offsetLeft: NaN },
  };
  const r = visibleViewport(win, vv, parent);
  assert.deepEqual(r, { width: 800, height: 600, top: 0, left: 0 });
});

test('framed parent NOT smaller in both axes keeps the frame\'s own offsets', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const vv = { width: 390, height: 844, offsetTop: 0, offsetLeft: 0 };
  const parent = {
    innerWidth: 1200, innerHeight: 900,
    visualViewport: { width: 1100, height: 880, offsetTop: 300, offsetLeft: 300 },
  };
  const r = visibleViewport(win, vv, parent);
  assert.deepEqual(r, { width: 390, height: 844, top: 0, left: 0 });
});

test('cross-origin parent (property read throws) falls back quietly', () => {
  const win = { innerWidth: 390, innerHeight: 844 };
  const vv = { width: 390, height: 700, offsetTop: 10, offsetLeft: 5 };
  const hostileParent = {
    get innerWidth() { throw new Error('SecurityError'); },
    get innerHeight() { throw new Error('SecurityError'); },
    get visualViewport() { throw new Error('SecurityError'); },
  };
  const r = visibleViewport(win, vv, hostileParent);
  assert.deepEqual(r, { width: 390, height: 700, top: 10, left: 5 });
});
