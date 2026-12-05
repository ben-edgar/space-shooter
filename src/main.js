// HUEBREAKER entry point. Registers the scenes and honours the ?scene=<Key>
// URL option by putting the requested scene first (Phaser boots the first
// scene in the list).
import Title from './scenes/Title.js';
import Game from './scenes/Game.js';
import GameOver from './scenes/GameOver.js';

const allScenes = [Title, Game, GameOver];
const SCENES_BY_KEY = { Title, Game, GameOver };

let sceneList = allScenes;
// Tolerate stray leading "?"/"#" (e.g. a double-quoted "??scene=Game" URL).
const search = window.location.search.replace(/^[?#]+/, '');
const requested = new URLSearchParams(search).get('scene');
if (requested) {
  const key = requested.toLowerCase();
  const entry = Object.entries(SCENES_BY_KEY).find(
    ([name]) => name.toLowerCase() === key,
  );
  const match = entry && entry[1];
  if (match) {
    sceneList = [match, ...allScenes.filter((s) => s !== match)];
  }
  // Unknown keys are ignored; the game boots at Title.
}

new Phaser.Game({
  type: Phaser.AUTO,
  width: 480,
  height: 640,
  backgroundColor: '#05010f',
  physics: {
    default: 'arcade',
    arcade: { gravity: { y: 0 }, debug: false },
  },
  scene: sceneList,
});
