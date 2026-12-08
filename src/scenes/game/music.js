// Music sync for the Game scene (v3-M9): the ONE place the run state feeds
// the Web Audio engine. Polled from Game.update (never from events), which
// gives the lifecycle contract for free:
// - the track follows the wave — 'boss' from the moment the ⚠ WARNING card
//   is up (startWave has already set waveIsBoss), 'game' otherwise;
// - the game track's key rotates with the sector (rootForSector);
// - the chain layers (octave arp >= 5, shimmer >= 10) follow chain.chain.
// The poll is idempotent (setTrack no-ops on the same track), and because
// Game.update returns early while paused, a Settings overlay (which takes
// the menu track) hands the game/boss track back on the first resumed frame.
import { setTrack, setChain, setSector } from '../../audio/Music.js';
import { trackForWave } from '../../logic/music.js';

/**
 * Push the scene's wave/sector/chain state into the music engine.
 * @param {import('../Game.js').default} scene
 */
export function syncMusic(scene) {
  setTrack(trackForWave(scene.waveIsBoss));
  setSector(scene.sector ?? 1);
  setChain(scene.chain ? scene.chain.chain : 0);
}