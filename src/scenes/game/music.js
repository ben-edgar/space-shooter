// Music sync for the Game scene (v4-M12): the ONE place the run state feeds
// the Web Audio engine. Polled from Game.update (never from events), which
// gives the lifecycle contract for free:
// - the run's track = trackForRunWave(wave, isBoss) (src/logic/soundtrack.js):
//   the sector themes through waves 1-4, the rotating boss themes on boss
//   waves (from the moment the ⚠ WARNING card is up — startWave has already
//   set waveIsBoss);
// - a boss KILL returns to sector music early: once the death sequence has
//   finished (boss.cleared), the NEXT wave's sector theme is requested —
//   it starts under the upgrade screen, before the card is even picked;
// - the sector change itself is just a wave change, so the theme switch is
//   a normal track request — the engine crossfades it at the bar line;
// - the wave's LAYERS (drums+bass → +arp → +hook → +pad, sector 5+ twist)
//   update live within a sector (no track change needed);
// - the chain layers (octave arp >= 5, shimmer >= 10) follow chain.chain.
// The poll is idempotent (a same-track request only refreshes the layers),
// and because Game.update returns early while paused, a Settings overlay
// (which takes the menu track) hands the game track back on the first
// resumed frame.
import { setRunTrack, setChain } from '../../audio/Music.js';
import { trackForRunWave } from '../../logic/soundtrack.js';

/**
 * Push the scene's wave/sector/chain state into the music engine.
 * @param {import('../Game.js').default} scene
 */
export function syncMusic(scene) {
  const bossDown = Boolean(scene.waveIsBoss && scene.boss
    && scene.boss.cleared);
  const isBoss = Boolean(scene.waveIsBoss) && !bossDown;
  const sel = trackForRunWave(
    bossDown ? scene.waveNumber + 1 : scene.waveNumber, isBoss);
  setRunTrack(sel);
  setChain(scene.chain ? scene.chain.chain : 0);
}