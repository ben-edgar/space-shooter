// v5-M14 codex recording: the two moments a RUN marks the save during play
// — a boss fight won (metBosses + the best kill time) and a wave starting
// with a modifier (metModifiers). Both write the save IMMEDIATELY (the
// callouts pattern: a run quit later never loses a met mark) and both skip
// the attract backdrop and ?demo=1 like every other save writer here.
//
// The lifetime KILL counts do not ride this path: every kill pipeline
// already feeds runStats.killsByType (combat.js damageEnemy /
// creditDownedPartner — bullets, chain arcs, overflow carries, shockwaves,
// rams, the binary pair partner, the debug seams all funnel through it)
// and src/logic/save.js foldCodexKills banks it at every run end. Glance
// bolts deal no damage, so they have nothing to count.
import { loadSave, saveGame } from '../../logic/save.js';
import { recordBossVictory, withModifierMet } from '../../logic/codex.js';
import { browserStorage } from './storage.js';

/**
 * A wave just started: if it rolled a modifier, mark it met in the save
 * (pure check — a modifier already met rewrites nothing). Called from
 * wave.js startWave right after scene.waveModifier is decided.
 * @param {import('../Game.js').default} scene
 */
export function noteCodexModifier(scene) {
  if (scene.attract || scene.demo) return;
  const id = scene.waveModifier;
  if (!id) return;
  const storage = browserStorage();
  const save = loadSave(storage);
  const known = Array.isArray(save.metModifiers) && save.metModifiers.includes(id);
  if (known) return;
  saveGame(storage, withModifierMet(save, id));
}

/**
 * This wave's boss fight was just WON (called from Game.update's wave-clear
 * branch next to noteWaveCleared): mark the boss met and record the kill
 * time (seconds from the boss spawn — spawnBossWave stamps
 * scene.bossFightStartMs — to the clear). A missing start stamp records
 * the met mark with no time.
 * @param {import('../Game.js').default} scene
 */
export function noteCodexBossVictory(scene) {
  if (scene.attract || scene.demo) return;
  const id = scene.waveBossId;
  if (!id) return;
  let seconds = null;
  if (typeof scene.bossFightStartMs === 'number'
    && Number.isFinite(scene.bossFightStartMs)) {
    seconds = Math.max(0, (scene.time.now - scene.bossFightStartMs) / 1000);
  }
  const storage = browserStorage();
  const save = loadSave(storage);
  saveGame(storage, recordBossVictory(save, id, seconds));
}