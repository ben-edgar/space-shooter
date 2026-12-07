// Wave flow: the WAVE N intro card, the formation launch and the spawn
// retry (extracted from src/scenes/Game.js unchanged — M2 split).
import { hueHex } from '../../logic/hues.js';
import { waveConfig, WAVE_CARD_MS } from '../../logic/waves.js';
import { pickWaveTypes } from '../../logic/roster.js';
import { baseOf } from '../../ui/viewport.js';
import { neonText } from '../../ui/neonText.js';
import { playSfx } from '../../audio/Sfx.js';
import { updateAegisVisual } from './hits.js';

// Retry delay when a formation spawn is refused because one is still alive
// (ms). Should never happen in normal play; better loud-and-safe than a
// silently skipped wave.
const SPAWN_RETRY_MS = 250;

/**
 * Show the "WAVE N" intro card for wave n and freeze the world; when the
 * card finishes (driven by the pure cardPhase in src/logic/waves.js) the
 * formation flies in.
 * @param {import('../Game.js').default} scene
 * @param {number} n 1-based wave number
 * @param {number} now scene time in ms
 */
export function startWave(scene, n, now) {
  scene.waveNumber = n;
  scene.waveCfg = waveConfig(n);
  scene.waveText.setText(`WAVE ${n}`);
  // Aegis recharges at every wave boundary (startWave runs once per wave,
  // including the first): charges = stacks, so a fresh Aegis pick is live
  // from the next wave on (M5; the Bulwark ship reuses this in M7).
  scene.aegisCharges = scene.runEffects.aegis;
  // Shield Battery (v3 M3): arm the regen clock for one Aegis charge every
  // shieldRegenMs; null without the upgrade (or until it is picked — the
  // next wave boundary arms it).
  scene.shieldRegenAt = scene.runEffects.shieldRegenMs > 0
    ? now + scene.runEffects.shieldRegenMs
    : null;
  updateAegisVisual(scene);
  scene.waveCardStart = now;
  scene.physicsPausedByCard = true; // the world is frozen while the card is up
  scene.syncPhysicsPause();
  if (scene.attract) return; // Title backdrop: no card, no sound (M6 review)
  playSfx('waveStart');
  // M7: layered-stroke neon glow (same helper as PAUSED), no box artifact.
  const glow = hueHex(scene.player.hue);
  const base = baseOf(scene);
  scene.waveCardText = neonText(
    scene, base.cx, base.y + base.height / 2 - 40, `WAVE ${n}`, {
      fontSize: '40px',
      color: glow,
      glow,
      depth: 20,
    });
  for (const layer of scene.waveCardText) layer.setAlpha(0);
  // Fade via a proxy value scaled onto each layer's designed alpha (the
  // halo layers sit at 0.3/0.55 under the core — tweening all of them to
  // 1 would make the glow fully opaque).
  const baseAlpha = [0.3, 0.55, 1];
  scene.tweens.add({
    targets: { a: 0 },
    a: 1,
    duration: 250,
    yoyo: true,
    // Fade in 250 + hold + fade out 250 must total exactly WAVE_CARD_MS,
    // the duration cardPhase uses to unfreeze the world — deriving the
    // hold from it keeps the two from drifting apart (no frozen blank
    // window, no early unfreeze under a still-visible card).
    hold: WAVE_CARD_MS - 500,
    onUpdate: (_tween, target) => {
      scene.waveCardText.forEach((layer, i) => {
        layer.setAlpha(baseAlpha[i] * target.a);
      });
    },
    onComplete: () => {
      if (scene.waveCardText) {
        for (const layer of scene.waveCardText) layer.destroy();
        scene.waveCardText = null;
      }
    },
  });
}

/** The card is done: unfreeze and fly in this wave's formation. */
export function launchWave(scene, now) {
  scene.waveCardStart = null;
  scene.physicsPausedByCard = false;
  scene.syncPhysicsPause();
  spawnFormation(scene, now, scene.waveCfg);
}

/** Spawn a formation and (re)arm the dive scheduler for it. */
export function spawnFormation(scene, time, cfg = scene.waveCfg) {
  // The roster comes from the wave's type mix (src/logic/enemyTypes.js
  // typeMixFor via pickWaveTypes), drawn on the dedicated type-rng channel
  // so ?seed=N fixes the whole lineup without touching hue/dive streams.
  const types = pickWaveTypes(cfg.count, cfg.wave, scene.typeRng);
  // Enemies.spawnFormation refuses (returns false) while a formation is
  // still alive. Rather than dropping the wave silently, retry shortly.
  if (!scene.enemies.spawnFormation(cfg, scene.rng, types)) {
    scene.time.delayedCall(SPAWN_RETRY_MS, () => {
      spawnFormation(scene, scene.time.now, cfg);
    });
    return;
  }
  scene.diveNextAt = time + scene.waveCfg.dive.firstDelayMs;
}