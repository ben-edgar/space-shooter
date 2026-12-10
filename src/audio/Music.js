// Web Audio music engine (v4-M12 soundtrack overhaul). A hand-rolled
// lookahead scheduler — the classic pattern: a 25 ms setInterval checks a
// 100 ms horizon and schedules every step that falls inside it slightly
// AHEAD of time, so the audio clock (not frame timing) stays sample-accurate.
//
// v4-M12: the seven soundtrack themes (src/logic/soundtrack.js — tempo,
// mode, bass/arp/pad/drums/hook events, sections A→B→A′ with phrase-end
// fills, per-theme timbre, wave layers, sector 5+ twist) plus the menu
// track from src/logic/music.js. Track changes happen ON A BAR LINE with a
// ~250 ms crossfade: the request is remembered as PENDING and flipped
// exactly at the next bar boundary (pure decision rules in
// src/logic/musicflow.js) — never stacked, never mid-note.
//
// The files: THIS file (scheduler + public API + state seam),
// src/audio/musicTracks.js (the step renderers),
// src/audio/musicSynth.js (the Web Audio voice builders),
// src/audio/musicBuses.js (the persistent send/duck bus graph) and
// src/audio/musicOffline.js (the offline no-clipping test seam); the pure
// rules live in src/logic/music.js, soundtrack.js, musicflow.js and
// chords.js.
//
// Hard rules (mirroring src/audio/Sfx.js):
// - the AudioContext is created only AFTER a real user gesture;
// - every Web Audio touch is wrapped — no AudioContext leaves the engine a
//   SILENT no-op while the state seam (window.__musicState) still reports
//   the intended track;
// - exactly ONE track plays at any time (the seam's activeTracks proves
//   it): requests queue as pending and flip at the bar line;
// - document hidden → ctx.suspend(); visible → resume only if it was
//   running when we hid.

import {
  TRACK_TEMPO, STEPS_PER_BAR, stepToTime,
  layersForChain, FIXED_KEY_ROOT,
} from '../logic/music.js';
import { TRACKS, transposeSting } from '../logic/soundtrack.js';
import { sectionAt, requestDecision, PLAY_TENSIONS } from '../logic/musicflow.js';
import { arrangementFor, sectionIdAtBar } from '../logic/arrangements.js';
import { renderMenuStep, renderThemeStep } from './musicTracks.js';
import { scheduleStingNotes } from './musicOffline.js';
import * as synth from './musicSynth.js';
import { loadSave } from '../logic/save.js';
import { musicVolumeFor } from '../logic/settings.js';

// Lookahead scheduler tuning (the classic 25 ms tick / 100 ms horizon).
const TICK_MS = 25;
const HORIZON_S = 0.1;
// A touch past the horizon start, so the first step never lands in the past.
const START_LEAD_S = 0.06;
// The bar-line crossfade length (DESIGN v4-M12: ~250 ms).
const CROSSFADE_S = 0.25;

/** Default music bus level (quiet enough under SFX); slider overrides. */
export const DEFAULT_MUSIC_VOLUME = 0.6;

let pendingId = null; // a track requested mid-bar, waiting for the flip
let fadingFrom = null; // the track whose mix gain is ramping out (crossfade)
let pendingSel = null; // its run selection (layers/bpm) rides along
let runSel = null; // trackForRunWave() selection of the CURRENT track
let chain = 0;
let musicVolume = DEFAULT_MUSIC_VOLUME;
let muted = false;
let timer = null; // the scheduler's setInterval handle (null = stopped)
let step = 0; // steps since the current track started (sections wrap it)
let nextTime = 0; // ctx time of the next step to schedule
let mixGain = null; // the current track's crossfade gain (null w/o audio)
let stingLog = []; // recent sting ids (the e2e seam; capped)
let wasRunningWhenHidden = false;
let track = null; // the intended/current track id ('menu' | theme | null)
let initialized = false; // gesture + visibility listeners installed
let unlocked = false; // a user gesture has happened
// v5-M6 Task 3: the play-following tension (musicflow.intensityFor's
// level, pushed by src/scenes/game/music.js) and the pause/settings muffle
// (a small source set — pause AND Settings can each hold it, and it lifts
// only when the LAST holder releases).
let playTension = 'normal';
const muffleSources = new Set();
// v5-M8 task 4: THE BAR-GRID seam. The ctx time the CURRENT track's step
// 0 sounded at (and the bpm it was set at) — the scheduler's clock, from
// which getBarBeat() derives the bar/beat the CONDUCTOR's volleys land
// on. Set at scheduler start and at every bar-line track flip; null when
// no scheduler is running (pre-gesture / no audio — the boss then falls
// back to its own musical clock).
let gridAnchorS = null;
let gridAnchorBpm = 0;


// --- state seam ---------------------------------------------------------------

/**
 * The engine's observable state — the e2e seam (window.__musicState). The
 * intended track/layers/mute are tracked INDEPENDENTLY of whether audio can
 * actually play, so the headless checks never depend on sound.
 * @returns {{track: string|null, pendingTrack: string|null, bpm: number,
 *   root: number, layers: string[], section: string|null, layerA: boolean,
 *   layerB: boolean, muted: boolean, musicVolume: number,
 *   activeTracks: string[], schedulerRunning: boolean, voices: number,
 *   stings: string[], lastSting: string|null}}
 */
export function getState() {
  const chainLayers = layersForChain(chain);
  const bar = Math.floor(step / STEPS_PER_BAR);
  const arr = track ? arrangementFor(track) : null;
  return {
    track,
    pendingTrack: pendingId,
    bpm: track ? currentBpm() : 0,
    root: track ? currentRoot() : FIXED_KEY_ROOT,
    layers: track && track !== 'menu' ? [...activeThemeLayers()] : [],
    section: track && track !== 'menu'
      ? (arr ? sectionIdAtBar(arr, bar) : sectionAt(bar % 24).id) : null,
    layerA: chainLayers.layerA,
    layerB: chainLayers.layerB,
    muted,
    musicVolume,
    playTension,
    muffled: muffleSources.size > 0,
    // Structurally 0 or 1 (one track, one scheduler). During a crossfade
    // BOTH mix gains are briefly audible by design — fadingTrack names the
    // one ramping out, so the seam never claims more than is true.
    activeTracks: track ? [track] : [],
    // v5-M8 task 4: the bar-grid seam's position (null when the scheduler
    // is not running) — the e2e specs read it alongside the volley log.
    barBeat: getBarBeat(),
    fadingTrack: fadingFrom,
    // Honesty for the e2e seam: whether the scheduler is actually running
    // and how many voices exist right now (bounded: each voice is stopped
    // within ~0.1 s of its step, so a leak would grow this monotonically).
    schedulerRunning: timer !== null,
    voices: synth.voiceCount(),
    stings: [...stingLog],
    lastSting: stingLog.length > 0 ? stingLog[stingLog.length - 1] : null,
  };
}

// The seam exists as soon as this module loads in a browser (tests read it
// before any gesture, before any sound could exist).
if (typeof window !== 'undefined') {
  window.__musicState = () => getState();
}

// --- track state helpers ----------------------------------------------------------

/** The current track's effective BPM (menu fixed; themes + twist delta). */
function currentBpm() {
  if (track === 'menu') return TRACK_TEMPO.menu;
  const theme = TRACKS[track];
  if (!theme) return 120;
  return runSel ? runSel.bpm : theme.bpm;
}

/** The current track's key root — the key every sting is transposed into. */
function currentRoot() {
  if (track === 'menu') return FIXED_KEY_ROOT;
  const theme = TRACKS[track];
  return theme ? theme.scale.root : FIXED_KEY_ROOT;
}

/** The theme layer ids active for the current run selection (+ twist). */
function activeThemeLayers() {
  if (!runSel) return [];
  const set = new Set(runSel.layers);
  if (runSel.twist && runSel.twist.extraLayer) {
    set.add(runSel.twist.extraLayer);
  }
  return [...set];
}

// --- the scheduler -------------------------------------------------------------------

/**
 * Flip to the pending track EXACTLY at bar-line time `t`: the old mix gain
 * ramps 1 → 0 over the crossfade starting at `t` (its already-scheduled
 * notes glide out — never cut), the new track's voices start at `t` under
 * a gain ramping 0 → 1. From this tick on, only the new track schedules.
 */
function flipAt(t) {
  if (mixGain) {
    synth.rampMixGain(mixGain, t, 0, CROSSFADE_S);
    synth.disposeMixGain(mixGain, CROSSFADE_S);
    // The old track is audible (fading) until the ramp finishes; the seam
    // reports it so specs can tell a crossfade apart from a hard cut.
    fadingFrom = track;
    setTimeout(() => { fadingFrom = null; }, CROSSFADE_S * 1000 + 60);
  }
  track = pendingId;
  runSel = pendingSel;
  pendingId = null;
  pendingSel = null;
  step = 0;
  // v5-M8 task 4: the new track's step 0 sounds AT t — re-anchor the
  // bar grid so getBarBeat() counts bars on the new tempo from here.
  gridAnchorS = t;
  gridAnchorBpm = currentBpm();
  mixGain = track ? synth.makeMixGain(0) : null;
  if (mixGain) {
    synth.rampMixGain(mixGain, t, 1, CROSSFADE_S);
    // v5-M6: the pad duck bus follows the NEW track's mix gain.
    synth.setPadBusDest(mixGain);
  }
}

/** Schedule everything inside the lookahead horizon (one tick). */
function tick() {
  const c = synth.getCtx();
  if (!c) return;
  try {
    while (nextTime < c.currentTime + HORIZON_S) {
      // Bar-line flip: a pending track starts here, the old one fades —
      // the ONE place a track change may happen.
      if (pendingId !== null && step % STEPS_PER_BAR === 0) {
        flipAt(nextTime);
        if (!track) break;
      }
      const view = { trackId: track, sel: runSel, chain, mixGain,
        play: playTension };
      if (track === 'menu') renderMenuStep(view, step, nextTime);
      else if (track) renderThemeStep(view, step, nextTime);
      const stepDur = stepToTime(1, currentBpm());
      // v5-M6: the delay bus stays tempo-synced to the playing track
      // (guarded inside: unchanged tempos touch nothing).
      synth.syncTempoS(stepDur);
      nextTime += stepDur;
      step += 1;
    }
  } catch {
    // A dropped tick is fine: the next one re-syncs from nextTime.
  }
}

/** Start the scheduler for the current track (no-op without audio). */
function startScheduler() {
  if (timer !== null) return;
  const c = synth.ensureSynth();
  if (!c) return;
  try {
    synth.resumeCtx();
    synth.setBusLevel(muted ? 0 : musicVolume);
    step = 0;
    nextTime = c.currentTime + START_LEAD_S;
    // v5-M8 task 4: step 0 sounds at nextTime — anchor the bar grid here.
    gridAnchorS = nextTime;
    gridAnchorBpm = currentBpm();
    if (track && !mixGain) mixGain = synth.makeMixGain(1);
    if (mixGain) synth.setPadBusDest(mixGain);
    synth.syncTempoS(stepToTime(1, currentBpm()));
    timer = setInterval(tick, TICK_MS);
  } catch {
    timer = null;
  }
}

/** Stop the scheduler and fade the mix out (never stacks, never cuts). */
function stopScheduler() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  if (mixGain && synth.getCtx()) {
    synth.rampMixGain(mixGain, synth.now(), 0, 0.2);
    synth.disposeMixGain(mixGain, 0.2);
  }
  mixGain = null;
}

// --- public API ------------------------------------------------------------------------

/**
 * The run's track request (the Game scene polls it every frame): the
 * trackForRunWave selection — theme id, layers, bpm (twist included). The
 * id decides the switch (bar-line crossfade); the selection updates live
 * so wave layers grow within a sector without a track change.
 * @param {?{trackId: string, layers: string[], bpm: number,
 *   twist?: {extraLayer?: ?string}}} sel a trackForRunWave() result
 */
export function setRunTrack(sel) {
  if (!sel || !Object.prototype.hasOwnProperty.call(TRACKS, sel.trackId)) {
    requestTrack(null, null);
    return;
  }
  requestTrack(sel.trackId, sel);
}

/**
 * The single track-request funnel. Decisions come from the pure
 * requestDecision(): the SAME track just updates its selection; a START
 * begins now; a STOP fades out now; anything else is PENDING until the
 * scheduler's next bar line. With no scheduler running (before the first
 * gesture, or no audio at all) the switch applies immediately — the seam
 * stays honest either way.
 */
function requestTrack(id, sel) {
  const decision = requestDecision(track, id);
  if (decision === 'same') {
    // v5-M1a (PR #8 review): the LATEST request wins. If this request matches
    // the CURRENT track, any pending flip is stale and must be cancelled —
    // otherwise menu → azure → menu inside one bar left azure queued to
    // start at the bar line and play over the Hangar/Settings forever.
    if (pendingId !== null) {
      pendingId = null;
      pendingSel = null;
    }
    if (sel) runSel = sel;
    if (id !== null && timer === null && unlocked) startScheduler();
    return;
  }
  if (decision === 'stop') {
    // An explicit stop (leaving the Game) fades out NOW — a queued null
    // would never be reached.
    stopScheduler();
    track = null;
    runSel = null;
    pendingId = null;
    pendingSel = null;
    fadingFrom = null;
    return;
  }
  if (timer === null) {
    // 'start': no live scheduler yet (pre-gesture or no audio) — apply at
    // once; the bar-line rule only binds while the scheduler runs.
    stopScheduler();
    track = id;
    runSel = sel;
    pendingId = null;
    pendingSel = null;
    if (unlocked) startScheduler();
    return;
  }
  // 'pending': a track is playing WITH audio — queue the flip for the
  // next bar line (id is non-null here: null already took the 'stop' path).
  pendingId = id;
  pendingSel = sel;
}

/**
 * Switch the menu track on/off (every non-Game scene): 'menu' starts it,
 * null silences. Unknown names are ignored (the Game scene uses
 * setRunTrack instead). Kept for the v3-M9 scene contract.
 * @param {string|null} name 'menu' | null
 */
export function setTrack(name) {
  if (name !== null && name !== 'menu') return;
  requestTrack(name, null);
}

/** @returns {string|null} the current track id (the seam's source) */
export function getTrack() {
  return track;
}

/**
 * Play a sting (DESIGN v4-M12): warning (the WARNING card), victory (boss
 * death), waveClear, newBest, gameOver — transposed into the key of
 * whatever is playing (the CURRENT engine root; transposeSting). Recorded
 * in the seam's sting log even without audio (the headless checks read the
 * intent); silent — and never creating a context — before the first
 * gesture. Stings ride the sting bus, so a track crossfade can't fade one.
 * v5-M6: a sting with a `pad` spec (waveClear) renders as the warm
 * two-chord swell instead of the generic sequenced blips.
 * @param {string} id a STING_IDS entry
 * @returns {boolean} whether the sting was known (and logged)
 */
export function playSting(id) {
  const st = transposeSting(id, currentRoot());
  if (!st) return false;
  stingLog.push(id);
  if (stingLog.length > 12) stingLog.shift();
  const c = synth.getCtx();
  if (!c) return true; // intent recorded; audio comes with the gesture
  try {
    const dest = synth.getStingBus();
    if (!dest) return true;
    scheduleStingNotes(st, dest, c.currentTime + 0.02);
    // v5-M6 Task 3: duck the TRACK for the sting's length and ramp back
    // (stings ride their own bus, so only the music dips — v4's duck was
    // a rough step; this is ramps from the current value, no clicks).
    synth.duckMusicFor(st.durMs / 1000 + 0.05);
  } catch {
    // A dropped sting beats a dead game.
  }
  return true;
}

/**
 * Feed the run's chain (the scene polls chain.chain every frame). The layer
 * flags are read at schedule time, so a chain change lands within the
 * lookahead horizon — no rescheduling.
 * @param {number} n the current hue chain
 */
export function setChain(n) {
  chain = typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

/**
 * v5-M8 Task 4: THE BAR-GRID seam (THE CONDUCTOR reads it): the current
 * bar and step on the SCHEDULER'S clock — the same clock the notes are
 * scheduled on, so the grid stays exact with the music MUTED or the
 * MUSIC slider at 0 (mute only zeroes the bus gain; the scheduler keeps
 * ticking and ctx time keeps running). Returns null when no scheduler is
 * running (before the first gesture, no audio, or the menu track) — the
 * boss then runs its own musical clock instead.
 * @returns {?{bar: number, stepInBar: number, stepsPerBar: number,
 *   bpm: number, barMs: number}}
 */
export function getBarBeat() {
  const c = synth.getCtx();
  if (!c || timer === null || !track || track === 'menu'
      || gridAnchorS === null) return null;
  const bpm = gridAnchorBpm;
  const stepDur = stepToTime(1, bpm);
  if (!(stepDur > 0)) return null;
  const posSteps = Math.max(0, (c.currentTime - gridAnchorS) / stepDur);
  const bar = Math.floor(posSteps / STEPS_PER_BAR);
  const stepInBar = posSteps - bar * STEPS_PER_BAR;
  return {
    bar,
    stepInBar,
    stepsPerBar: STEPS_PER_BAR,
    bpm,
    barMs: STEPS_PER_BAR * stepDur * 1000,
  };
}

/**
 * v5-M6 Task 3: the play-following tension (musicflow.intensityFor's
 * level): 'tense' opens the filters and doubles the hats, 'breakdown'
 * thins the kit on a wave clear, 'build' rolls the fill into the boss
 * WARNING. Read by the renderers at schedule time. Unknown → 'normal'.
 * @param {string} level a PLAY_TENSIONS entry
 */
export function setPlayTension(level) {
  playTension = PLAY_TENSIONS.includes(level) ? level : 'normal';
}

/**
 * v5-M6 Task 3: hold or release the pause/settings muffle under a named
 * source (the pause menu and the Settings overlay can overlap — the
 * low-pass lifts only when the LAST source releases). Idempotent.
 * @param {string} source 'pause' | 'settings' | any named holder
 * @param {boolean} on hold the muffle under this source
 */
export function muffleMusic(source, on) {
  const key = String(source);
  if (on) muffleSources.add(key);
  else muffleSources.delete(key);
  synth.setMuffle(muffleSources.size > 0);
}

/**
 * Set the music bus level (0..1; hostile values fall back to the default).
 * Applies to the live bus immediately.
 * @param {number} value 0..1
 * @returns {number} the level now in effect
 */
export function setMusicVolume(value) {
  musicVolume = typeof value === 'number' && Number.isFinite(value)
    ? Math.min(Math.max(value, 0), 1) : DEFAULT_MUSIC_VOLUME;
  synth.setBusLevel(muted ? 0 : musicVolume);
  return musicVolume;
}

/** @returns {number} the music bus level in effect (0..1) */
export function getMusicVolume() {
  return musicVolume;
}

/**
 * Mute/unmute the MUSIC bus (the shared M key drives this together with
 * Sfx's own mute — src/audio/muteKey.js). Scheduling continues; the bus
 * gain simply goes to 0, so unmuting resumes seamlessly.
 * @param {boolean} value
 */
export function setMuted(value) {
  muted = Boolean(value);
  synth.setBusLevel(muted ? 0 : musicVolume);
}

/** @returns {boolean} whether music is muted */
export function isMuted() {
  return muted;
}

/**
 * Prepare the engine from a scene's create(): installs the one-time gesture
 * listeners (the AudioContext is only CREATED after a real gesture — see the
 * header) and the visibilitychange handler. Safe to call repeatedly and
 * safe in Node/headless (everything below is guarded).
 */
export function initMusic() {
  if (initialized) return;
  initialized = true;
  try {
    // Pick up the saved music level before any sound can play (the Settings
    // screen and the Game re-apply it live; this covers a cold boot).
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const save = loadSave(window.localStorage);
        setMusicVolume(musicVolumeFor(save));
      }
    } catch {
      // Hostile storage: the default level stands.
    }
    if (typeof document === 'undefined'
      || typeof document.addEventListener !== 'function') return;
    const onGesture = () => {
      unlocked = true;
      document.removeEventListener('keydown', onGesture);
      document.removeEventListener('pointerdown', onGesture);
      if (track) startScheduler();
    };
    document.addEventListener('keydown', onGesture);
    document.addEventListener('pointerdown', onGesture);
    document.addEventListener('visibilitychange', () => {
      try {
        if (typeof document.hidden !== 'undefined' && document.hidden) {
          if (synth.suspendIfRunning()) wasRunningWhenHidden = true;
        } else if (wasRunningWhenHidden) {
          wasRunningWhenHidden = false;
          synth.resumeIfSuspended();
        }
      } catch {
        // Visibility hiccups must never crash the game.
      }
    });
  } catch {
    // Never let audio problems reach the game loop.
  }
}

/** Test seam: reset every piece of engine state (browser-only use). */
export function resetMusicForTests() {
  stopScheduler();
  synth.stopAllVoices();
  track = null;
  pendingId = null;
  pendingSel = null;
  runSel = null;
  chain = 0;
  musicVolume = DEFAULT_MUSIC_VOLUME;
  muted = false;
  unlocked = false;
  wasRunningWhenHidden = false;
  stingLog = [];
  playTension = 'normal';
  muffleSources.clear();
  synth.setMuffle(false);
  gridAnchorS = null;
  gridAnchorBpm = 0;
}