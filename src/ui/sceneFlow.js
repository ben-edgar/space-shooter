// Scene transitions (v5-M15): every menu screen change runs through here
// instead of a hard scene.start — the whole screen fades OUT over
// TRANSITION_OUT_MS (camera fades on EVERY active scene, so the Title's
// attract backdrop dims with it), the swap happens at the black frame, and
// the new scene fades IN over TRANSITION_IN_MS. 220 ms total, under the
// 250 ms contract (src/logic/transition.js), and INPUT IS IGNORED during
// it: a module-level TransitionLock swallows every further request (a
// double-tap can never stack two scene changes) and each scene's input
// plugin is disabled for the duration.
//
// No per-scene overlay objects are created — Phaser's camera fades ARE the
// transition (the perf contract: one effect, never duplicated per scene).
// The game's own pause/respawn flow never goes through here, so it is
// untouched.
/* global Phaser */
import {
  TRANSITION_OUT_MS, TRANSITION_IN_MS, TRANSITION_TOTAL_MS,
  OVERLAY_CLOSE_MS, FADE_RGB, TransitionLock,
} from '../logic/transition.js';

const lock = new TransitionLock();
// OVERLAY CLOSES get their OWN guard: a BACK press right after the overlay
// opened must never be swallowed by the open's lock (the menus spec presses
// straight through), while a double BACK still can't double-close.
const closeLock = new TransitionLock();

/** The seam clock (monotonic; Date.now fallback for odd environments). */
function nowMs() {
  if (typeof performance !== 'undefined'
    && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Enable/disable a scene's pointer + keyboard input. Hostile scenes (no
 * input plugin — headless shims) degrade to a silent no-op.
 * @param {?Phaser.Scene} scene
 * @param {boolean} locked true = swallow input
 */
function setSceneInputLocked(scene, locked) {
  try {
    if (!scene || !scene.input) return;
    scene.input.enabled = !locked;
    if (scene.input.keyboard) scene.input.keyboard.enabled = !locked;
  } catch {
    // A transition must never crash the game over an input quirk.
  }
}

/** Fade every active scene's camera out to the backdrop colour. */
function fadeAllScenesOut(gameScene) {
  let scenes = [];
  try {
    scenes = gameScene.game.scene.getScenes(true) ?? [];
  } catch {
    scenes = [gameScene];
  }
  for (const s of scenes) {
    try {
      if (s && s.cameras && s.cameras.main) {
        s.cameras.main.fadeOut(TRANSITION_OUT_MS, ...FADE_RGB);
      }
    } catch {
      // Skip a scene whose camera refuses (it fades hard-cut instead).
    }
  }
}

/** Record the seam the e2e specs time a change with (never a crash). */
function markTransition(patch) {
  try {
    if (typeof window === 'undefined') return;
    window.__hbTransition = Object.assign({}, window.__hbTransition, patch);
  } catch {
    // Seam only.
  }
}

/** True while a screen transition is in flight (the guard, for callers). */
export function isTransitionLocked() {
  return lock.isLocked(nowMs());
}

/**
 * The guarded screen change: fade every active scene out, swap, fade the
 * new scene in — with input swallowed for the whole window. This is the
 * ONE place menus change scenes (v5-M15); a request that arrives mid-
 * transition is swallowed and returns false.
 * @param {Phaser.Scene} scene the scene requesting the change
 * @param {string} key the scene to start
 * @param {object} [data] scene start data (rides the swap as usual)
 * @returns {boolean} true when this call owns the transition
 */
export function changeScene(scene, key, data) {
  const now = nowMs();
  if (!lock.tryLock(now, TRANSITION_TOTAL_MS)) return false;
  markTransition({ key, startedAt: now, doneAt: null });
  fadeAllScenesOut(scene);
  // v5-M14/M15 review: remember EVERY scene locked here — a scene that
  // survives the swap (an overlay launched a frame earlier) would otherwise
  // stay input-dead, because the release below only unlocks `next`.
  const lockedBefore = scene.game?.scene?.getScenes?.(true) ?? [scene];
  for (const s of lockedBefore) {
    setSceneInputLocked(s, true);
  }
  // The swap rides a REAL-TIME timer at exactly TRANSITION_OUT_MS, not the
  // camera's fadeout event: the event lags the visual fade by several frames
  // (headless drops frames during a scene swap), and the contract measures
  // real time. The camera fades remain the visual; the switch simply lands
  // on schedule (both screens are black at that frame either way).
  setTimeout(() => {
    try {
      if (!scene.sys || !scene.sys.isActive()) return;
      scene.scene.start(key, data);
    } catch {
      return;
    }
    markTransition({ switchedAt: nowMs() });
    const next = scene.game.scene.getScene(key);
    setSceneInputLocked(next, true);
    try {
      if (next && next.cameras && next.cameras.main) {
        next.cameras.main.fadeIn(TRANSITION_IN_MS, ...FADE_RGB);
      }
    } catch {
      // A scene without a working camera simply appears; input still unlocks.
    }
    // Input comes back at the real-time deadline (out + in + a frame of
    // slack) — a real-time pump, because the scene clock can lag behind.
    const deadline = now + TRANSITION_OUT_MS + TRANSITION_IN_MS + 10;
    const release = () => {
      for (const s of lockedBefore) setSceneInputLocked(s, false);
      setSceneInputLocked(next, false);
      markTransition({ doneAt: nowMs() });
    };
    const iv = setInterval(() => {
      if (nowMs() >= deadline) {
        clearInterval(iv);
        release();
      }
    }, 8);
  }, TRANSITION_OUT_MS);
  return true;
}

/**
 * Launch an overlay scene (Settings / HowTo / Codex over whatever opened
 * them) with a quick fade-in instead of a hard cut. The lock still swallows
 * a double-open inside the window; the underlying scene keeps running and
 * is NOT input-locked (overlays never pause the world).
 * @param {Phaser.Scene} scene the scene launching the overlay
 * @param {string} key the overlay scene to launch
 * @param {object} [data] launch data
 * @returns {boolean} true when this call owns the open
 */
export function openOverlay(scene, key, data) {
  const now = nowMs();
  if (!lock.tryLock(now, TRANSITION_IN_MS + 60)) return false;
  markTransition({ key, startedAt: now, doneAt: now + TRANSITION_IN_MS });
  scene.scene.launch(key, data);
  const next = scene.game.scene.getScene(key);
  // A scene that was input-LOCKED by an earlier changeScene keeps that flag
  // after it stops; re-launching it as an overlay must hand it back its
  // input, or its keys silently die (the codex-over-HowTo flow hit this).
  setSceneInputLocked(next, false);
  try {
    if (next && next.cameras && next.cameras.main) {
      next.cameras.main.fadeIn(TRANSITION_IN_MS, ...FADE_RGB);
    }
  } catch {
    // Fine: the overlay just appears.
  }
  return true;
}

/**
 * Close the CURRENT overlay with a quick dim, then stop it (the scene
 * underneath is revealed). Standalone screens (?scene=Settings) use
 * changeScene to a real destination instead — goBack callers pick one.
 * @param {Phaser.Scene} scene the overlay closing itself
 * @returns {boolean} true when this call owns the close
 */
export function closeOverlay(scene) {
  const now = nowMs();
  if (!closeLock.tryLock(now, OVERLAY_CLOSE_MS + 40)) return false;
  markTransition({ key: '', startedAt: now, doneAt: now + OVERLAY_CLOSE_MS });
  try {
    scene.cameras.main.fadeOut(OVERLAY_CLOSE_MS, ...FADE_RGB);
  } catch {
    // No camera: the overlay just stops.
  }
  // Real-time stop (see changeScene: camera events lag in headless).
  setTimeout(() => {
    try {
      if (scene.sys && scene.sys.isActive()) scene.scene.stop();
    } catch {
      // Already gone.
    }
  }, OVERLAY_CLOSE_MS);
  return true;
}