// Wave flow: the WAVE N intro card, the formation launch and the spawn
// retry (extracted from src/scenes/Game.js unchanged — M2 split).
import { hueHex } from '../../logic/hues.js';
import { holdCardMs, requestedModifier, requestedShape } from '../../urlOptions.js';
import { waveConfig, squadPlan, WAVE_CARD_MS } from '../../logic/waves.js';
import { sectorFor, paletteForSector, isSectorBoundary } from '../../logic/sectors.js';
import { pickFormationShape } from '../../logic/formation.js';
import { rollModifier, modifierEffects } from '../../logic/modifiers.js';
import {
  bossForWave, bossIdForWave, BOSS_WARNING_MS,
  bossNameForWave, bossHintForWave,
} from '../../logic/bosses.js';
import { pickWaveTypes } from '../../logic/roster.js';
import { setSectorMotif } from './backdropMotif.js';
import { baseOf, playfieldOf } from '../../ui/viewport.js';
import { neonText } from '../../ui/neonText.js';
import { playSfx } from '../../audio/Sfx.js';
import { playSting } from '../../audio/Music.js';
import { updateAegisVisual } from './hits.js';
import { noteFormationSpawned } from './callouts.js';
import { noteCodexModifier } from './codex.js';
import { spawnBossWave } from './boss.js';

// Retry delay when a formation spawn is refused because one is still alive
// (ms). Should never happen in normal play; better loud-and-safe than a
// silently skipped wave.
const SPAWN_RETRY_MS = 250;

// v5-M3: a playfield at least this wide lets the GRID grow past 4x8 from
// wave 12 (waveConfig opts.wide); narrower playfields keep 4x8 forever and
// get their extra enemies from reinforcement squads instead.
export const WIDE_PLAYFIELD_PX = 620;

/**
 * Apply the sector palette (v3-M8): the camera background takes the
 * palette's bg, the starfield layers take its star tint, and the formation
 * accent (read by the Enemies under-glow each frame) rides on the scene.
 * Called from startWave for EVERY wave, so a sector change repaints exactly
 * at its boundary. Boss waves keep the palette (a boss fight still happens
 * inside its sector) while their own red WARNING card is untouched.
 * @param {import('../Game.js').default} scene
 * @param {number} sector 1-based sector number
 */
export function applySectorPalette(scene, sector) {
  scene.sector = sector;
  scene.sectorPalette = paletteForSector(sector);
  scene.sectorAccent = scene.sectorPalette.accent;
  scene.cameras.main.setBackgroundColor(scene.sectorPalette.bg);
  for (const { ts } of scene.starfield.layers) {
    ts.setTint(scene.sectorPalette.star);
  }
  // v4-M12 backdrop motif ("The place, too"): a no-op inside a sector, so
  // this appears at the run start and crossfades exactly at the boundary
  // (boss waves keep their sector's motif — it is quiet enough for that).
  setSectorMotif(scene, sector);
}

/**
 * Re-derive the enemy bullet speed multiplier (v3-M8): the wave growth
 * curve (waveCfg.bulletSpeedMul, +1%/wave past the plateau, cap +40%) times
 * Fever Dream's slowdown. Called from startWave (wave change) and from
 * applyRunEffects (an upgrade landed mid-run), so both factors stay live.
 * @param {import('../Game.js').default} scene
 */
export function refreshEnemyBulletSpeed(scene) {
  const slow = scene.runEffects?.enemyBulletSlow ?? 0;
  scene.enemyBullets.speedMul
    = (1 - slow) * (scene.waveBulletSpeedMul ?? 1);
}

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
  // v5-M3: the GRID may grow past 4x8 only on WIDE playfields (>= 620 px).
  // The scene owns the playfield; the pure waveConfig takes the flag.
  scene.waveCfg = waveConfig(n, { wide: playfieldOf(scene).width >= WIDE_PLAYFIELD_PX });
  // v3-M6: every 5th wave is a BOSS wave — the formation is replaced by a
  // boss, and the intro card becomes the "⚠ WARNING" (src/logic/bosses.js
  // owns the rotation and the timings; v4-M6 stretched it to 2.6 s and
  // added the boss NAME + hint lines under the warning).
  scene.waveIsBoss = bossForWave(n) !== null;
  // v3-M10 run stats: reaching this wave counts toward the wave/sector
  // missions, the clean-wave clock restarts, and a fresh boss fight starts
  // untouched (waveBossId names it for noteWaveCleared's tally).
  if (scene.runStats) {
    scene.runStats.bestWave = Math.max(scene.runStats.bestWave, n);
    scene.runStats.bestSector = Math.max(scene.runStats.bestSector, sectorFor(n));
    scene.runStats.livesLostThisWave = 0;
    scene.runStats.bossHitThisFight = false;
  }
  scene.waveBossId = bossIdForWave(n);
  // v3-M8 endless variety, all decided here on their dedicated seeded
  // channels so ?seed=N stays honest: the formation shape (one draw per
  // non-boss wave from wave 6 on) and the wave modifier (30% roll from wave
  // 8 on, never on a boss wave). Both have debug forces (?shape=, ?modifier=)
  // that skip the draw entirely.
  const forcedShape = requestedShape();
  scene.waveShape = scene.waveIsBoss ? 'grid'
    : (forcedShape ?? pickFormationShape(n, scene.shapeRng));
  scene.waveModifier = scene.waveIsBoss ? null
    : (requestedModifier() ?? rollModifier(n, scene.modifierRng));
  // v5-M14 codex: a wave that starts WITH a modifier marks it met in the
  // save right here (the attract backdrop and ?demo=1 never record).
  noteCodexModifier(scene);
  // v5-M14 codex: a fresh wave has no boss-fight clock until the boss
  // itself spawns (spawnBossWave stamps it).
  scene.bossFightStartMs = null;
  // Sector palette (v3-M8): background + starfield tint + formation accent.
  applySectorPalette(scene, sectorFor(n));
  // v3-M8 growth: enemy bullet speed follows the wave's growth curve.
  scene.waveBulletSpeedMul = scene.waveCfg.bulletSpeedMul ?? 1;
  refreshEnemyBulletSpeed(scene);
  // v5-M3: squads arm per formation spawn (spawnFormation); clear any
  // stale plan from the previous wave right here.
  scene.squadState = null;
  scene.waveShapedCfg = null;
  scene.waveCardMs = (scene.waveIsBoss ? BOSS_WARNING_MS : WAVE_CARD_MS)
    + holdCardMs(); // ?holdcard=1 stretches the card for tests/screenshots
  // A finished boss is done: drop the reference so a normal wave never
  // carries one (startWave only runs after the previous wave fully cleared).
  if (!scene.waveIsBoss) scene.boss = null;
  scene.waveText.setText(`WAVE ${n}`);
  // v3-M8 card sub-line: "SECTOR n — PALETTE NAME" at every sector
  // boundary (v4-M12: the name joins the number as the new theme starts —
  // the engine crossfades to it at the next bar line) and the wave
  // modifier's name when one is active (plain-string e2e seam kept below).
  const subParts = [];
  if (!scene.waveIsBoss && isSectorBoundary(n)) {
    subParts.push(`SECTOR ${scene.sector} — ${scene.sectorPalette.name}`);
  }
  const waveMod = modifierEffects(scene.waveModifier);
  if (waveMod) subParts.push(waveMod.name);
  scene.waveCardSub = subParts.length > 0 ? subParts.join(' · ') : null;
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
  // v4-M12: the ⚠ WARNING card opens with its warning sting, transposed
  // into the key of whatever is PLAYING (the flip to the boss theme is
  // still pending at this moment — DESIGN: "in the key of what's
  // playing"); normal waves keep their blip only.
  if (scene.waveIsBoss) playSting('warning');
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
  // v4-M6 boss name cards: under "⚠ WARNING" the boss NAME (24 px, with
  // its loop suffix from wave 20 on) and the one-line hue-rule hint
  // (12 px), both from the pure tables in src/logic/bosses.js. The
  // plain-string seams (waveCardBossName / waveCardBossHint) mirror
  // waveCardSub for e2e lookups; only boss waves ever set them.
  scene.waveCardBossName = scene.waveIsBoss ? bossNameForWave(n) : null;
  scene.waveCardBossHint = scene.waveIsBoss ? bossHintForWave(n) : null;
  const warnGlow = '#ff3b5c';
  if (scene.waveCardBossName) {
    scene.waveCardNameText = neonText(
      scene, base.cx, base.y + base.height / 2 + 8, scene.waveCardBossName, {
        fontSize: '24px',
        color: '#ffd7de',
        glow: warnGlow,
        outer: 5,
        depth: 20,
      });
    for (const layer of scene.waveCardNameText) layer.setAlpha(0);
  }
  if (scene.waveCardBossHint) {
    scene.waveCardHintText = neonText(
      scene, base.cx, base.y + base.height / 2 + 38, scene.waveCardBossHint, {
        fontSize: '12px',
        color: '#ffffff',
        glow: warnGlow,
        outer: 4,
        depth: 20,
      });
    for (const layer of scene.waveCardHintText) layer.setAlpha(0);
  }
  // The sub-line (SECTOR / modifier) rides 46 px under the main label, in
  // the sector accent color — same layered-glow helper, same fade shape.
  if (scene.waveCardSub) {
    const subGlow = hueHex(scene.sectorPalette.accent);
    scene.waveCardSubText = neonText(
      scene, base.cx, base.y + base.height / 2 + 4, scene.waveCardSub, {
        fontSize: '20px',
        color: '#ffffff',
        glow: subGlow,
        outer: 5,
        depth: 20,
      });
    for (const layer of scene.waveCardSubText) layer.setAlpha(0);
  }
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
      if (scene.waveCardSubText) {
        for (const layer of scene.waveCardSubText) layer.destroy();
        scene.waveCardSubText = null;
      }
    },
  });
  // The sub-line fades on the SAME timeline as the main label (same
  // duration/hold math — see the comment above).
  if (scene.waveCardSubText) {
    scene.tweens.add({
      targets: { a: 0 },
      a: 1,
      duration: 250,
      yoyo: true,
      hold: scene.waveCardMs - 500,
      onUpdate: (_tween, target) => {
        if (!scene.waveCardSubText) return;
        scene.waveCardSubText.forEach((layer, i) => {
          layer.setAlpha(baseAlpha[i] * target.a);
        });
      },
      onComplete: () => {
        if (scene.waveCardSubText) {
          for (const layer of scene.waveCardSubText) layer.destroy();
          scene.waveCardSubText = null;
        }
      },
    });
  }
  // v4-M6: the boss name + hint lines fade on the SAME timeline as the
  // main label (same duration/hold math — see the comment above).
  if (scene.waveCardNameText || scene.waveCardHintText) {
    scene.tweens.add({
      targets: { a: 0 },
      a: 1,
      duration: 250,
      yoyo: true,
      hold: scene.waveCardMs - 500,
      onUpdate: (_tween, target) => {
        if (!scene.waveCardNameText && !scene.waveCardHintText) return;
        for (const group of [scene.waveCardNameText,
          scene.waveCardHintText]) {
          if (!group) continue;
          group.forEach((layer, i) => {
            layer.setAlpha(baseAlpha[i] * target.a);
          });
        }
      },
      onComplete: () => {
        destroyBossCardLines(scene);
      },
    });
  }
}

/**
 * v4-M6: destroy the boss name/hint card layers (idempotent — the tween's
 * onComplete and launchWave both race it on a throttled loop).
 * @param {import('../Game.js').default} scene
 */
function destroyBossCardLines(scene) {
  for (const key of ['waveCardNameText', 'waveCardHintText']) {
    if (scene[key]) {
      for (const layer of scene[key]) layer.destroy();
      scene[key] = null;
    }
  }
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
  if (scene.waveCardSubText) {
    for (const layer of scene.waveCardSubText) layer.destroy();
    scene.waveCardSubText = null;
  }
  destroyBossCardLines(scene);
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
  // v3-M8: the wave's shape rides on the cfg (pure layout math in
  // src/logic/formation.js), and Mirror Hue INVERTS the wave's cyan ratio —
  // the hue roles swap, so the wave comes in on the opposite mix.
  const shaped = { ...cfg, shape: scene.waveShape };
  const waveMod = modifierEffects(scene.waveModifier);
  if (waveMod && waveMod.hueMirror) {
    shaped.cyanRatio = 1 - shaped.cyanRatio;
  }
  // The roster comes from the wave's type mix (src/logic/enemyTypes.js
  // typeMixFor via pickWaveTypes), drawn on the dedicated type-rng channel
  // so ?seed=N fixes the whole lineup without touching hue/dive streams.
  const types = pickWaveTypes(shaped.count, shaped.wave, scene.typeRng);
  // Enemies.spawnFormation refuses (returns false) while a formation is
  // still alive. Rather than dropping the wave silently, retry shortly.
  if (!scene.enemies.spawnFormation(shaped, scene.rng, types)) {
    scene.time.delayedCall(SPAWN_RETRY_MS, () => {
      spawnFormation(scene, scene.time.now, shaped);
    });
    return;
  }
  // v4-M7: first-encounter callouts — queue + persist the met types of
  // this formation (no-op in attract/demo/tutorial; starters never queue).
  noteFormationSpawned(scene);
  // v5-M3 reinforcement squads: arm the wave's squad plan (pure squadPlan;
  // squad 0 flies when the standing formation drops to the first trigger
  // share of the BASE grid count). Boss waves never arm one.
  scene.waveShapedCfg = shaped;
  scene.squadState = scene.waveIsBoss ? null
    : { plan: squadPlan(shaped.wave), baseCount: shaped.count,
      launched: 0, flying: false };
  scene.diveNextAt = time + scene.waveCfg.dive.firstDelayMs;
}

/**
 * v5-M3 reinforcement squads (DESIGN "Reinforcement squads"): while a
 * formation wave fights, fly extra squads in on the NORMAL fly-in paths
 * (Enemies.spawnSquad) when the standing formation drops to the next
 * squad's trigger share of the wave's BASE grid count. Rules (pure plan in
 * src/logic/waves.js squadPlan):
 * - squad `i` triggers at triggers[min(i, len-1)] of the base count;
 * - a squad only flies once the PREVIOUS one has ARRIVED (every member
 *   settled — no 'entering' members left);
 * - squad members count toward the wave total (they live in the same
 *   group), ride the same HP/elite curve and never burst as splitters
 *   (Enemies.spawnSquad sets noSplit).
 * Called from Game.update once per frame, after the formation updates.
 * @param {import('../Game.js').default} scene
 */
export function tickSquads(scene) {
  const st = scene.squadState;
  if (!st || scene.waveIsBoss) return;
  if (!st.plan || st.plan.squadCount <= 0) return;
  if (st.launched >= st.plan.squadCount) return;
  if (st.flying) {
    // The squad is in the air: it counts as ARRIVED once none of its
    // members is still flying in (state 'entering').
    const stillEntering = scene.enemies.group.getChildren()
      .some((e) => e.active && e.squad && e.state === 'entering');
    if (stillEntering) return;
    st.flying = false;
  }
  // "Standing" = alive formation members minus transient splitlings
  // (children have no slot and peel off after one dive — they are not part
  // of the standing formation).
  let standing = 0;
  for (const e of scene.enemies.group.getChildren()) {
    if (e.active && !e.child) standing++;
  }
  const share = st.plan.triggers[
    Math.min(st.launched, st.plan.triggers.length - 1)];
  if (standing > share * st.baseCount) return;
  // Fly in: types ride the dedicated type channel (event-fixed draws),
  // hues/elite rolls ride theirs — ?seed=N stays reproducible.
  const types = pickWaveTypes(st.plan.squadSize, scene.waveNumber,
    scene.typeRng);
  if (scene.enemies.spawnSquad(scene.waveShapedCfg, st.plan.squadSize, types)) {
    st.launched += 1;
    st.flying = true;
  }
}
