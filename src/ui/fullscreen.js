// Fullscreen toggle (v2 M1): the F key and a small on-screen button (mouse +
// touch), kept in sync with the browser's fullscreenchange event.
// requestFullscreen() only works from a user gesture; a keydown or a
// pointerdown both count, so the toggle is always called from one of those
// handlers. Headless/odd environments where requestFullscreen is missing or
// rejects simply stay windowed — the toggle is still recorded
// (window.__fullscreen.toggles) so tests can verify the input reached the
// game even when the browser refuses the request.
//
// Placement (M1 review + M2 move): the button lives in the starfield margin
// right of the base rect whenever one exists — outside the play area, so it
// can never swallow taps meant for the ship. On exact-fit screens (no
// margin) it falls back to the TOP-LEFT of the base, just under the SCORE
// text: the bottom corners belong to the touch flip button (M2) and the
// ship's travel lane, and the hit circle stays much smaller than the icon.
/* global Phaser */
import { baseOf, onViewportResize } from './viewport.js';

// Button tuning. BTN_SIZE is the icon texture; the HIT circle is much
// smaller so an in-base fallback can't eat gameplay taps near the corner.
const BTN_SIZE = 48; // icon texture size
const BTN_HIT_R = 12; // touch hit radius (in-base fallback safety)
const BTN_INSET_X = 16 + BTN_SIZE / 2; // clear of the SCORE text's left edge
const BTN_INSET_Y = 64; // below SCORE (16px text at base.y + 8)
const BTN_ALPHA = 0.55;
const BTN_DEPTH = 12; // above HUD text (10), below overlays

// Module-level state, exposed for tests/tools as window.__fullscreen.
let toggles = 0;
let active = false;

if (typeof window !== 'undefined') {
  // Keep `active` in sync no matter who started/ended fullscreen (F, the
  // button, the browser's own chrome, or Esc).
  document.addEventListener('fullscreenchange', () => {
    active = Boolean(document.fullscreenElement);
  });
  window.__fullscreen = {
    get toggles() { return toggles; },
    get active() { return active; },
  };
}

/**
 * Toggle browser fullscreen. Never throws: browsers without the API,
 * non-gesture calls and rejected promises all degrade to a no-op after the
 * toggle count has been recorded.
 * @returns {boolean} the fullscreen state we asked for (best guess)
 */
export function toggleFullscreen() {
  toggles += 1;
  try {
    if (document.fullscreenElement) {
      const p = document.exitFullscreen && document.exitFullscreen();
      if (p && p.catch) p.catch(() => {});
      active = false;
      return false;
    }
    const p = document.documentElement.requestFullscreen
      && document.documentElement.requestFullscreen();
    if (p && p.catch) p.catch(() => {});
    // Don't claim `active` here: fullscreenchange is the only truth.
    return true;
  } catch {
    return Boolean(document.fullscreenElement);
  }
}

/** The current fullscreen state as far as the browser has told us. */
export function isFullscreenActive() {
  return active;
}

/** Build the small "expand" icon texture (circle + corner brackets). */
function buildFsTexture(scene) {
  const key = 'fsIcon';
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const c = BTN_SIZE / 2;
  g.lineStyle(2, 0xffffff, 1);
  g.strokeCircle(c, c, c - 2);
  // Four corner brackets pointing outwards: the universal "expand" mark.
  const o = 10; // bracket arm length
  const i = 15; // bracket corner inset from the circle edge
  const corners = [[i, i, 1, 1], [BTN_SIZE - i, i, -1, 1],
    [i, BTN_SIZE - i, 1, -1], [BTN_SIZE - i, BTN_SIZE - i, -1, -1]];
  for (const [x, y, dx, dy] of corners) {
    g.lineBetween(x, y, x + dx * o, y);
    g.lineBetween(x, y, x, y + dy * o);
  }
  g.generateTexture(key, BTN_SIZE, BTN_SIZE);
  g.destroy();
}

/**
 * Wire the F key and the on-screen button for one scene. Call from create();
 * everything unregisters itself on scene shutdown. The attract backdrop
 * (Title's background Game) passes { skip: true } so the Title owns the key.
 * @param {Phaser.Scene} scene
 * @param {{skip?: boolean}} [opts]
 * @returns {Phaser.GameObjects.Image|null} the button (or null when skipped)
 */
export function wireFullscreen(scene, opts = {}) {
  if (opts.skip) return null;
  buildFsTexture(scene);
  const base = baseOf(scene);
  const btn = scene.add.image(0, 0, 'fsIcon')
    .setAlpha(BTN_ALPHA)
    .setDepth(BTN_DEPTH)
    .setInteractive({
      hitArea: new Phaser.Geom.Circle(BTN_SIZE / 2, BTN_SIZE / 2, BTN_HIT_R),
      hitAreaCallback: Phaser.Geom.Circle.Contains,
      useHandCursor: true,
    });

  const place = () => {
    const b = baseOf(scene);
    // Starfield margin to the RIGHT of the base rect, if one is wide enough
    // for the button: the tap target then sits fully outside the play area.
    const room = scene.scale.width - b.right;
    if (room >= BTN_SIZE + 8) {
      btn.setPosition(b.right + room / 2, b.bottom - BTN_SIZE / 2 - 8);
    } else {
      // Exact-fit screen: top-left inside the base, under the SCORE text —
      // the bottom corners belong to the touch controls (M2) and the ship's
      // travel lane. The hit circle (radius BTN_HIT_R) stays small.
      btn.setPosition(b.x + BTN_INSET_X, b.y + BTN_INSET_Y);
    }
  };
  place();
  onViewportResize(scene, place);

  const onDown = () => toggleFullscreen();
  btn.on('pointerdown', onDown);
  scene.events.once('shutdown', () => btn.off('pointerdown', onDown));

  const keyboard = scene.input && scene.input.keyboard;
  if (keyboard) {
    const onKey = () => toggleFullscreen();
    keyboard.on('keydown-F', onKey);
    scene.events.once('shutdown', () => keyboard.off('keydown-F', onKey));
  }
  return btn;
}
