// HUEBREAKER entry point. Registers the scenes and honours the URL options:
// ?scene=<Key> boots that scene first (Phaser boots the first scene in the
// list); ?demo=1 alone starts the Game scene in attract mode.
import Title from './scenes/Title.js';
import ShipSelect from './scenes/ShipSelect.js';
import Hangar from './scenes/Hangar.js';
import Game from './scenes/Game.js';
import GameOver from './scenes/GameOver.js';
import Stats from './scenes/Stats.js';
import Settings from './scenes/Settings.js';
import HowTo from './scenes/HowTo.js';
import Codex from './scenes/Codex.js';
import { isDemoMode, isDailyMode, requestedScene } from './urlOptions.js';
import { startViewportSizing } from './ui/viewportSizing.js';

// Settings, HowTo and the Codex are scenes that launch ABOVE whatever
// opened them (Title, How To Play), so they register LAST — the scene
// list order is the paint order.
const allScenes = [Title, ShipSelect, Hangar, Game, GameOver, Stats,
  Settings, HowTo, Codex];
const SCENES_BY_KEY = {
  Title, ShipSelect, Hangar, Game, GameOver, Stats, Settings, HowTo, Codex,
};

let sceneList = allScenes;
const requested = requestedScene();
if (requested) {
  const key = requested.toLowerCase();
  const entry = Object.entries(SCENES_BY_KEY).find(
    ([name]) => name.toLowerCase() === key,
  );
  const match = entry && entry[1];
  if (match) {
    sceneList = [match, ...allScenes.filter((s) => s !== match)];
  }
  // Unknown keys are ignored; fall through to the demo/default rule below.
} else if (isDemoMode() || isDailyMode()) {
  // ?demo=1 alone starts the Game scene in demo mode; ?daily=1 (v3-M10)
  // alone launches today's daily run directly (the Game reads the flag).
  sceneList = [Game, ...allScenes.filter((s) => s !== Game)];
}

// Exposed for debugging from the browser console (window.game.scene, etc.).
window.game = new Phaser.Game({
  type: Phaser.AUTO,
  width: 540,
  height: 960,
  scale: {
    // EXPAND: the canvas fills the whole parent (letterbox-free); the
    // 540x960 base area is the guaranteed-visible play region, centred in
    // the canvas. Extra space shows starfield only (src/logic/layout.js).
    mode: Phaser.Scale.EXPAND,
    width: 540,
    height: 960,
    // v4-M1: the canvas lives in #game-shell, which src/ui/viewportSizing.js
    // sizes to the VISIBLE viewport (not the taller-than-screen layout
    // viewport some browser states report). expandParent: false keeps Phaser
    // from fighting that explicit sizing with its own 100% height tweaks.
    parent: 'game-shell',
    expandParent: false,
  },
  backgroundColor: '#05010f',
  // Headless Chrome (scripts/shot.sh with --virtual-time-budget) does not
  // pump requestAnimationFrame under virtual time, so screenshots would
  // freeze after a few frames. Timer-driven stepping keeps the simulation
  // in sync with virtual time there; real browsers keep the smooth rAF loop.
  fps: {
    forceSetTimeOut: /HeadlessChrome/i.test(navigator.userAgent),
  },
  physics: {
    default: 'arcade',
    arcade: { gravity: { y: 0 }, debug: false },
  },
  scene: sceneList,
});

// v4-M1: keep the canvas parent sized to the VISIBLE viewport (visual
// viewport, offsets, same-origin parent) and re-check it on every resize-
// like event, with late settles at +100 ms and +400 ms.
startViewportSizing(window.game);
