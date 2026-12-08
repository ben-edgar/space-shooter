// Keeps the #game box (the Phaser parent) the size of what is actually on
// screen. See src/logic/visibleArea.js for why: Firefox for Android can make
// the page, and a fullscreen frame, taller than the screen, which pushed the
// HUD down and the ship off the bottom. Phaser re-reads the parent's size on
// its own, so this only has to keep the box right.
import { visibleArea } from '../logic/visibleArea.js';

/** The parent window's visual viewport and our frame's rect, when same-origin. */
function parentInfo() {
  try {
    if (window.parent === window || !window.frameElement) return [null, null];
    const vv = window.parent.visualViewport;
    if (!vv) return [null, null];
    return [vv, window.frameElement.getBoundingClientRect()];
  } catch {
    return [null, null]; // cross-origin parent: its size can't be read
  }
}

/**
 * Size `box` now and whenever the screen, the browser bars or fullscreen
 * change. Sizes can settle a little after those events on phones, so each
 * one re-checks a few times.
 * @param {HTMLElement} box
 */
export function fitToVisibleArea(box) {
  const apply = () => {
    const own = window.visualViewport
      ? { width: Math.min(window.innerWidth, window.visualViewport.width),
        height: Math.min(window.innerHeight, window.visualViewport.height) }
      : { width: window.innerWidth, height: window.innerHeight };
    const [vv, rect] = parentInfo();
    const { width, height } = visibleArea(own, vv, rect);
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
  };
  const settle = () => {
    apply();
    for (const ms of [100, 300, 700]) setTimeout(apply, ms);
  };
  apply();
  window.addEventListener('resize', settle);
  document.addEventListener('fullscreenchange', settle);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', settle);
  const [vv] = parentInfo();
  if (vv) {
    vv.addEventListener('resize', settle);
    vv.addEventListener('scroll', settle);
  }
}
