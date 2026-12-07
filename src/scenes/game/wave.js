// Wave flow: the WAVE N intro card, the formation launch and the spawn
// retry (extracted from src/scenes/Game.js unchanged — M2 split).
import { hueHex } from '../../logic/hues.js';
import { holdCardMs } from '../../urlOptions.js';
import { waveConfig, WAVE_CARD_MS } from '../../logic/waves.js';
import { bossForWave, BOSS_WARNING_MS } from '../../logic/bosses.js';
import { pickWaveTypes } from '../../logic/roster.js';
import { baseOf } from '../../ui/viewport.js';
import { neonText } from '../../ui/neonText.js';
import { playSfx } from '../../audio/Sfx.js';
import { updateAegisVisual } from './hits.js';
import { spawnBossWave } from './boss.js';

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
  // v3-M6: every 5th wave is a BOSS wave — the formation is replaced by a
  // boss, and the intro card becomes the 1.5 s "⚠ WARNING" (src/logic/
  // bosses.js owns the rotation and the timings).
  scene.waveIsBoss = bossForWave(n) !== null;
  scene.waveCardMs = (scene.waveIsBoss ? BOSS_WARNING_MS : WAVE_CARD_MS)
    + holdCardMs(); // ?holdcard=1 stretches the card for tests/screenshots
  // A finished boss is done: drop the reference so a normal wave never
  // carries one (startWave only runs after the previous wave fully cleared).
  if (!scene.waveIsBoss) scene.boss = null;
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
  // Boss waves warn in red ("⚠ WARNING"); normal waves keep the hue glow.
  const glow = scene.waveIsBoss ? '#ff3b5c' : hueHex(scene.player.hue);
  const label = scene.waveIsBoss ? '⚠ WARNING' : `WAVE ${n}`;
  const base = baseOf(scene);
  scene.waveCardText = neonText(
    scene, base.cx, base.y + base.height / 2 - 40, label, {
      fontSize: scene.waveIsBoss ? '44px' : '40px',
      color: scene.waveIsBoss ? '#ffd7de' : glow,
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
    // Fade in 250 + hold + fade out 250 must total exactly the card's
    // duration (waveCardMs — the WARNING card is longer, v3-M6), the pure
    // cardPhase uses to unfreeze the world — deriving the hold from it keeps
    // the two from drifting apart (no frozen blank window, no early
    // unfreeze under a still-visible card).
    hold: scene.waveCardMs - 500,
    onUpdate: (_tween, target) => {
      // launchWave (or pause teardown) may have destroyed the layers; the
      // tween can still tick one more frame behind the card phase.
      if (!scene.waveCardText) return;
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

/** The card is done: unfreeze and launch this wave — the boss on a boss
 * wave (v3-M6), the formation otherwise. */
export function launchWave(scene, now) {
  scene.waveCardStart = null;
  // Destroy any leftover card layers HERE: on a throttled loop (headless
  // Chrome) the fade tween can finish behind the card phase, and the card
  // must never still be on screen once the world unfreezes (a boss wave
  // would otherwise show "⚠ WARNING" over the flying-in boss). The tween's
  // onComplete double-covers this, guarded by the same null check.
  if (scene.waveCardText) {
    for (const layer of scene.waveCardText) layer.destroy();
    scene.waveCardText = null;
  }
  scene.physicsPausedByCard = false;
  scene.syncPhysicsPause();
  if (scene.waveIsBoss) {
    spawnBossWave(scene, now);
    // No formation, no dive scheduler: the boss attacks on its own clocks.
    scene.diveNextAt = null;
    return;
  }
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