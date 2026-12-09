// Visible-viewport page sizing (v4-M1): the game canvas lives inside a
// #game-shell div (see index.html) instead of directly in <body>, and this
// module sizes + positions that div to the VISIBLE viewport
// (src/logic/viewport.js). In some Firefox states the layout viewport is
// taller than what is visible, so a canvas sized to the body hung off the
// bottom of the screen; sizing the shell to visualViewport keeps the whole
// game — HUD at the top, ship and touch buttons at the bottom — inside the
// visible area. Phaser's ScaleManager is then re-measured (scale.
// getParentBounds + refresh), which fires its 'resize' event and reuses the
// existing mid-run re-projection logic (Game.layoutViewport and friends).
import { visibleViewport } from '../logic/viewport.js';

/** @type {HTMLElement | null} */
let shell = null;
/** @type {Phaser.Game | null} */
let game = null;
/** Last applied size/position key, so identical results never re-refresh. */
let lastKey = '';
/** The visualViewport object we currently listen to (may be swapped). */
let watchedVV = null;
/** The bound handlers for watchedVV (null when nothing is watched). */
let vvHandlers = null;

/**
 * window.parent when framed, null when not framed or unreadable. Every
 * access is guarded: cross-origin frames throw on even the simplest read.
 * @returns {unknown}
 */
function framedParent() {
  try {
    if (window.parent && window.parent !== window) return window.parent;
  } catch (_e) {
    // Some embedders throw on window.parent itself; treat as unframed.
  }
  return null;
}

/** Size key of a visibleViewport result (dedupe guard for refresh). */
function keyOf(vp) {
  return `${vp.width}x${vp.height}+${vp.top}+${vp.left}`;
}

/**
 * Measure the visible viewport and apply it to the shell div (and ask
 * Phaser to re-measure its parent). Cheap and idempotent: identical
 * results are no-ops, so it is safe to call on every event.
 */
export function applyViewportSize() {
  if (!shell) return;
  const vv = window.visualViewport || null;
  const vp = visibleViewport(window, vv, framedParent());
  const key = keyOf(vp);
  if (key === lastKey) return;
  lastKey = key;
  shell.style.width = `${vp.width}px`;
  shell.style.height = `${vp.height}px`;
  shell.style.top = `${vp.top}px`;
  shell.style.left = `${vp.left}px`;
  // Re-measure the canvas against the new shell bounds. Phaser caches the
  // parent size (parentSize) and refresh() computes from that cache, so the
  // bounds must be re-read FIRST (getParentBounds), then refresh() applies
  // it and fires the 'resize' event the scenes already listen to. Guarded:
  // the game may not be booted yet (the first apply runs before boot
  // finishes), and the boot refresh itself picks up the size set here.
  if (game && game.isBooted && game.scale) {
    game.scale.getParentBounds();
    game.scale.refresh();
  }
}

/**
 * Follow a swapped-out window.visualViewport: the object can be replaced
 * after load (e2e specs stub it; some browser states rebuild it), so the
 * listeners are (re)attached whenever the identity changes.
 * @returns {boolean} true when the watched object changed
 */
function syncVVListener() {
  const vv = window.visualViewport || null;
  if (vv === watchedVV) return false;
  if (watchedVV && vvHandlers) {
    watchedVV.removeEventListener('resize', vvHandlers.onEvent);
    watchedVV.removeEventListener('scroll', vvHandlers.onEvent);
  }
  watchedVV = vv;
  vvHandlers = vv ? { onEvent: recheck } : null;
  if (vv) {
    vv.addEventListener('resize', vvHandlers.onEvent);
    vv.addEventListener('scroll', vvHandlers.onEvent);
  }
  return true;
}

/**
 * Re-measure now AND at +100 ms and +400 ms after the event: browser
 * toolbars and zoom settle late, so a single synchronous read can catch a
 * mid-transition size.
 */
function recheck() {
  syncVVListener();
  applyViewportSize();
  setTimeout(applyViewportSize, 100);
  setTimeout(applyViewportSize, 400);
}

/**
 * Start visible-viewport sizing for the game. Call once, after the Phaser
 * game is created and the #game-shell div exists.
 * @param {Phaser.Game} phaserGame
 */
export function startViewportSizing(phaserGame) {
  shell = document.getElementById('game-shell');
  if (!shell) return; // No shell (unexpected): the old body sizing stands.
  game = phaserGame || null;
  recheck();
  window.addEventListener('resize', recheck);
  window.addEventListener('orientationchange', recheck);
  document.addEventListener('fullscreenchange', recheck);
  // A poll as a safety net: it re-attaches the visualViewport listeners
  // when the object is swapped (see syncVVListener), and ALWAYS re-applies
  // (idempotent + deduped by key, so cheap): some environments (headless
  // CDP metrics overrides, some Firefox states) drop or precede the resize
  // event, and without this the shell could stay stuck at a stale size.
  setInterval(() => { if (syncVVListener()) recheck(); else applyViewportSize(); }, 250);
}