// Kill explosion visuals: the boom-style burst, the per-type death
// signature and the expanding ring pop (extracted from
// src/entities/Enemies.js unchanged — M2 split).
// v3-M12: every burst goes through explodeCapped — the GLOBAL particle
// budget (≤150 alive) lives in src/logic/particleCap.js.
import { explodeCapped } from '../../logic/particleCap.js';
/**
 * The BOOM cosmetic switch (v2 M8): switches the kill explosion's LOOK
 * only — kills, drops and scoring are untouched. Called from kill() after
 * the sprite's timers are cleared; `enemy` is still active here.
 * @param {import('../Enemies.js').default} mgr the Enemies manager
 */
export function boomKillFx(mgr, enemy) {
  // Tint per enemy hue so the magenta/cyan bursts are correct end-to-end.
  // The BOOM cosmetic (M8) switches the kill's LOOK only.
  switch (mgr.boomStyle) {
    case 'boom.ring':
      // Two expanding rings in the enemy's hue: a clean shockwave, no sparks.
      expandRing(mgr, enemy.x, enemy.y, enemy.hue, 3.2, 340);
      mgr.scene.time.delayedCall(60, () => {
        if (mgr.scene.sys.isActive()) {
          expandRing(mgr, enemy.x, enemy.y, enemy.hue, 1.8, 260);
        }
      });
      break;
    case 'boom.shatter':
      // Line shards flung outward + a couple of embers, no burst cloud.
      mgr.shards.setParticleTint(enemy.hue);
      explodeCapped(mgr.scene, mgr.shards, 9, enemy.x, enemy.y);
      mgr.embers.setParticleTint(enemy.hue);
      explodeCapped(mgr.scene, mgr.embers, 3, enemy.x, enemy.y);
      break;
    case 'boom.supernova': {
      // A bigger, brighter flash: dense burst, white core flare and a
      // short camera shake (the biggest kill in the game).
      mgr.fx.setParticleTint(enemy.hue);
      explodeCapped(mgr.scene, mgr.fx, 36, enemy.x, enemy.y);
      mgr.embers.setParticleTint(enemy.hue);
      explodeCapped(mgr.scene, mgr.embers, 8, enemy.x, enemy.y);
      const flare = mgr.scene.add.image(enemy.x, enemy.y, 'spark')
        .setTint(0xffffff).setDepth(6).setScale(1).setAlpha(1);
      mgr.scene.tweens.add({
        targets: flare,
        scale: 7,
        alpha: 0,
        duration: 280,
        ease: 'Cubic.easeOut',
        onComplete: () => flare.destroy(),
      });
      expandRing(mgr, enemy.x, enemy.y, enemy.hue, 2.4, 260);
      // Screen shake respects settings.screenShake via the scene seam (M9).
      mgr.scene.shake(140, 0.007);
      break;
    }
    default: {
      // 'boom.burst' (and any unknown style): the M5 look, unchanged.
      mgr.fx.setParticleTint(enemy.hue);
      explodeCapped(mgr.scene, mgr.fx, 20, enemy.x, enemy.y);
      mgr.embers.setParticleTint(enemy.hue);
      explodeCapped(mgr.scene, mgr.embers, 5, enemy.x, enemy.y);
      expandRing(mgr, enemy.x, enemy.y, enemy.hue, 2.4, 200);
      break;
    }
  }
  // M9: the TYPE adds its own death signature on top of the boom style
  // (all bounded: a handful of sprites/particles per kill, pooled textures).
  typeDeathFx(mgr, enemy);
}

/** Quick expanding ring "pop" in a hue (kill juice; scales with the boom style). */
export function expandRing(mgr, x, y, hue, scale, durationMs) {
  const ring = mgr.scene.add.image(x, y, 'ring')
    .setTint(hue)
    .setDepth(6)
    .setScale(0.5)
    .setAlpha(0.9);
  mgr.scene.tweens.add({
    targets: ring,
    scale,
    alpha: 0,
    duration: durationMs,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
}

/**
 * M9 per-type death signature, layered ON TOP of the equipped boom style:
 * - diver: the stock burst + embers (already the base look — nothing here)
 * - splitling: a tiny pop ring (the base burst is already proportionate)
 * - sniper: diamond shatter — 4 hue-tinted shards fly off diagonally
 * - tank: heavy shockwave ring + extra embers + a bigger camera shake
 *   (shake goes through scene.shake, so settings.screenShake gates it)
 * - splitter: quick double-ring plus two ring fragments orbiting the death
 *   point while the splitlings launch (purely cosmetic; the splitlings
 *   themselves spawn via pendingSplits on the next frame)
 * - kamikaze: a cone of sparks along its dive vector (straight down when
 *   killed before launching)
 * All bounded: at most a handful of sprites/particles per kill.
 */
export function typeDeathFx(mgr, enemy) {
  const { x, y, hue, type } = enemy;
  switch (type) {
    case 'sniper': {
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        const shard = mgr.scene.add.image(x, y, 'diamondshard')
          .setTint(hue).setDepth(6).setScale(1.2).setAlpha(1)
          .setRotation(a);
        mgr.scene.tweens.add({
          targets: shard,
          x: x + Math.cos(a) * 62,
          y: y + Math.sin(a) * 62,
          rotation: a + Math.PI,
          alpha: 0,
          duration: 340,
          ease: 'Cubic.easeOut',
          onComplete: () => shard.destroy(),
        });
      }
      break;
    }
    case 'tank': {
      // Heavy burst accent: a wide shockwave, a second ember puff and the
      // biggest kill shake in the game (gated by settings.screenShake).
      expandRing(mgr, x, y, hue, 4.6, 420);
      mgr.embers.setParticleTint(hue);
      explodeCapped(mgr.scene, mgr.embers, 6, x, y);
      mgr.scene.shake(200, 0.012);
      break;
    }
    case 'splitter': {
      expandRing(mgr, x, y, hue, 2.2, 200);
      mgr.scene.time.delayedCall(70, () => {
        if (mgr.scene.sys.isActive()) {
          expandRing(mgr, x, y, hue, 3.1, 260);
        }
      });
      // Two ring fragments orbit the death point briefly while the
      // splitlings launch — the "ring pops into fragments" read.
      const orbit = { a: 0 };
      const frags = [0, Math.PI].map((offset) => mgr.scene
        .add.image(x, y, 'ring')
        .setTint(hue).setDepth(6).setScale(0.32).setAlpha(0.95));
      mgr.scene.tweens.add({
        targets: orbit,
        a: Math.PI * 1.5,
        duration: 320,
        ease: 'Sine.easeOut',
        onUpdate: () => {
          frags.forEach((frag, i) => {
            const a = orbit.a + (i === 0 ? 0 : Math.PI);
            frag.setPosition(x + Math.cos(a) * 18, y + Math.sin(a) * 18);
          });
        },
        onComplete: () => {
          for (const frag of frags) {
            if (frag.active) frag.destroy();
          }
        },
      });
      break;
    }
    case 'kamikaze': {
      // Sparks fan along the dive vector: the launch velocity while diving,
      // straight down (90°) when it dies parked in the formation.
      const v = enemy.dive && enemy.dive.linear;
      const deg = v
        ? (Math.atan2(v.vy, v.vx) * 180) / Math.PI
        : 90;
      mgr.coneFx.setEmitterAngle({ min: deg - 26, max: deg + 26 });
      mgr.coneFx.setParticleTint(hue);
      explodeCapped(mgr.scene, mgr.coneFx, 14, x, y);
      break;
    }
    case 'splitling': {
      // Tiny pop: a small quick ring on top of the base burst.
      expandRing(mgr, x, y, hue, 1.3, 150);
      break;
    }
    // v5-M7 -------------------------------------------------------------
    case 'binary': {
      // The link snaps: two small rings, one at each end of the beam (the
      // partner's position was captured by kill() before the unlink).
      expandRing(mgr, x, y, hue, 1.8, 220);
      const pf = enemy.pairFx;
      if (pf) {
        mgr.scene.time.delayedCall(60, () => {
          if (mgr.scene.sys.isActive()) {
            expandRing(mgr, pf.x, pf.y, pf.hue, 1.8, 220);
          }
        });
      }
      break;
    }
    case 'bastion': {
      // The vault collapses: a heavy wide shockwave + an ember puff — the
      // biggest non-boss kill ring in the roster.
      expandRing(mgr, x, y, hue, 4.2, 400);
      mgr.embers.setParticleTint(hue);
      explodeCapped(mgr.scene, mgr.embers, 6, x, y);
      break;
    }
    case 'lancer': {
      // Sparks fan along the charge vector (straight down when killed
      // parked) — the same read as the kamikaze's, on a thin needle.
      const v = enemy.dive && enemy.dive.linear;
      const deg = v
        ? (Math.atan2(v.vy, v.vx) * 180) / Math.PI
        : 90;
      mgr.coneFx.setEmitterAngle({ min: deg - 14, max: deg + 14 });
      mgr.coneFx.setParticleTint(hue);
      explodeCapped(mgr.scene, mgr.coneFx, 12, x, y);
      break;
    }
    case 'weaver': {
      // The moth comes apart in two soft rings — a quiet double pop.
      expandRing(mgr, x, y, hue, 1.6, 200);
      mgr.scene.time.delayedCall(70, () => {
        if (mgr.scene.sys.isActive()) {
          expandRing(mgr, x, y, hue, 2.6, 240);
        }
      });
      break;
    }
    default:
      break; // diver: the stock burst + embers ARE its signature
  }
}