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
// - the chain layers (octave arp >= 5, shimmer >= 10) follow chain.chain;
// - v5-M6 Task 3: the PLAY-FOLLOWING tension (pure musicflow.intensityFor)
//   follows the dive count, the formation's remaining share, the wave-clear
//   moment and the boss WARNING card — tense play opens the filters and
//   doubles the hats, a clear breaks the kit down, the WARNING builds.
// The poll is idempotent (a same-track request only refreshes the layers),
// and because Game.update returns early while paused, a Settings overlay
// (which takes the menu track) hands the game track back on the first
// resumed frame.
import { setRunTrack, setChain, setPlayTension } from '../../audio/Music.js';
import { trackForRunWave } from '../../logic/soundtrack.js';
import { intensityFor } from '../../logic/musicflow.js';

/**
 * Push the scene's wave/sector/chain/tension state into the music engine.
 * @param {import('../Game.js').default} scene
 */
export function syncMusic(scene) {
  const bossDown = Boolean(scene.waveIsBoss && scene.boss
    && scene.boss.cleared);
  const isBoss = Boolean(scene.waveIsBoss) && !bossDown;
  const sel = trackForRunWave(
    bossDown ? scene.waveNumber + 1 : scene.waveNumber, isBoss);
  // v5-M6 Task 3: the ABSOLUTE wave rides the selection — the per-wave
  // arrangement seed (which chord rotations, which hook variant) is a
  // function of it, so every wave of a long run sounds different.
  setRunTrack({ ...sel, wave: scene.waveNumber });
  setChain(scene.chain ? scene.chain.chain : 0);

  // The play-following signals: divers right now, the formation's alive
  // share, the cleared-but-cards-coming window, the WARNING card.
  let alive = 0;
  let divers = 0;
  for (const e of scene.enemies.group.getChildren()) {
    if (!e.active) continue;
    alive += 1;
    if (e.state === 'diving' && !e.child) divers += 1;
  }
  // M6 review fix: the wave's TOTAL includes squads not yet flown (M3),
  // or the last-quarter tension misfires on squad waves.
  const squadState = scene.squadState;
  const squadTotal = squadState
    ? squadState.plan.squadCount * squadState.plan.squadSize : 0;
  setPlayTension(intensityFor({
    divers,
    alive,
    waveTotal: scene.waveCfg ? scene.waveCfg.count + squadTotal : 0,
    waveClearing: scene.respawnSince !== null,
    bossWarning: scene.waveCardStart !== null && scene.waveIsBoss,
  }));
}