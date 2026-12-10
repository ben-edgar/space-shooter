// v5-M1a: the "stuck music" bug (Codex, PR #8). requestTrack() used to
// return early on a 'same' request WITHOUT clearing an earlier pending
// transition, so menu → azure → menu inside one bar left azure queued to
// start at the bar line and play over the Hangar (or Settings) forever.
//
// These tests drive the real engine (src/audio/Music.js) against a stubbed
// AudioContext and a manually-advanced audio clock — the scheduler is a real
// setInterval over the fake ctx.currentTime, so the bar-line flip logic runs
// for real.

import test from 'node:test';
import assert from 'node:assert/strict';

// --- the fake Web Audio world ------------------------------------------------

function fakeParam() {
  return {
    value: 0,
    setValueAtTime() {}, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}, setTargetAtTime() {},
    cancelScheduledValues() {},
  };
}

function makeFakeCtx() {
  const node = () => ({
    connect() { return this; },
    disconnect() {},
    start() {}, stop() {},
    gain: fakeParam(),
    frequency: fakeParam(),
    detune: fakeParam(),
    onended: null,
  });
  return {
    currentTime: 0,
    state: 'running',
    sampleRate: 44100,
    destination: node(),
    createGain: node,
    createOscillator: node,
    createBiquadFilter: node,
    createBufferSource: node,
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    resume() { return Promise.resolve(); },
    suspend() { return Promise.resolve(); },
  };
}

// Install the fake window/document BEFORE the engine module loads (it reads
// window at import time for its seam and at gesture time for the context).
const fakeCtx = makeFakeCtx();
const gestureHandlers = [];
globalThis.window = {
  AudioContext: function FakeAudioContext() { return fakeCtx; },
  localStorage: null,
  addEventListener() {}, removeEventListener() {},
};
globalThis.document = {
  hidden: false,
  addEventListener(type, fn) { if (type === 'keydown') gestureHandlers.push(fn); },
  removeEventListener() {},
};

const Music = await import('../src/audio/Music.js');

/** Fire the captured gesture handlers (the engine's unlock path). */
function gesture() {
  for (const fn of gestureHandlers) fn({});
}

/** Let the real scheduler timers run for `ms`. */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const AZURE = { trackId: 'azure', layers: ['drums', 'bass'], bpm: 112, twist: null };

test.beforeEach(() => {
  Music.resetMusicForTests();
  fakeCtx.currentTime = 0;
});

// The scheduler is a real setInterval: without this the runner would wait
// on the live timer forever after the last test.
test.after(() => {
  Music.resetMusicForTests();
});

test('menu → azure → menu within one bar leaves nothing pending; menu keeps playing', async () => {
  Music.initMusic();
  gesture(); // unlock: the scheduler may start
  Music.setTrack('menu');
  assert.equal(Music.getTrack(), 'menu');
  assert.equal(Music.getState().schedulerRunning, true);

  // Enter the Game: azure is QUEUED for the next bar line...
  Music.setRunTrack(AZURE);
  assert.equal(Music.getState().pendingTrack, 'azure');
  // ...but we are back on the Hangar before the bar line: menu is the
  // current track, so this request is 'same' — it must CANCEL the queue.
  Music.setTrack('menu');
  assert.equal(Music.getState().pendingTrack, null,
    'a same-track request must clear the stale pending flip');

  // Cross the bar line (the menu track at 92 BPM runs ~2.6 s per bar).
  fakeCtx.currentTime += 6;
  await sleep(120);
  const st = Music.getState();
  assert.equal(st.track, 'menu', 'menu must still be the playing track');
  assert.deepEqual(st.activeTracks, ['menu']);
  assert.equal(st.pendingTrack, null);
});

test('start a run then pause into Settings before the bar line: no stuck gameplay theme', async () => {
  Music.initMusic();
  gesture();
  Music.setTrack('menu');
  assert.equal(Music.getTrack(), 'menu');

  // The run starts: azure queues for the bar line (the Game polls every
  // frame — idempotent same-pending requests while it plays nothing yet).
  Music.setRunTrack(AZURE);
  Music.setRunTrack(AZURE);
  assert.equal(Music.getState().pendingTrack, 'azure');

  // Pause and open Settings BEFORE the bar line: Settings takes the menu
  // track ('same' as what is playing) and the Game stops polling while
  // paused — the queued azure must be gone for good.
  Music.setTrack('menu');
  assert.equal(Music.getState().pendingTrack, null);

  fakeCtx.currentTime += 6;
  await sleep(120);
  const st = Music.getState();
  assert.equal(st.track, 'menu');
  assert.equal(st.pendingTrack, null);
});

test('control: a pending flip that is NOT cancelled still happens at the bar line', async () => {
  Music.initMusic();
  gesture();
  Music.setTrack('menu');
  Music.setRunTrack(AZURE);
  assert.equal(Music.getState().pendingTrack, 'azure');
  // No "same" request to cancel it: the flip lands at the bar line.
  fakeCtx.currentTime += 6;
  await sleep(120);
  const st = Music.getState();
  assert.equal(st.track, 'azure');
  assert.equal(st.pendingTrack, null);
});