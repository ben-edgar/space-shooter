// Boss wave scene wiring (v3-M6): spawning the boss at the end of the
// WARNING card, the bullet-vs-boss-part overlap (the hue rule + the
// invulnerable-core spark), the debugHitType seam for boss parts and the
// wave-clear gate. The boss entity itself is src/entities/Boss.js; the pure
// rules are src/logic/bosses.js.
import Boss from '../../entities/Boss.js';
import { eclipseFrontOrb } from '../../entities/bossEclipse.js';
import { reflectMirrorShot } from '../../entities/bossMirror.js';
import { bossForWave, bossHpMul, bossLoopForWave } from '../../logic/bosses.js';
import { noteBulletTouched, noteWrongHueTouch } from './chain.js';
import { explodeCapped } from '../../logic/particleCap.js';

// Wrong-hue / blocked-hit spark retrigger gate: one gray spark per this
// many ms per bullet (same doctrine as the formation spark in combat.js).
const SPARK_COOLDOWN_MS = 200;

/**
 * Spawn this wave's boss (called from launchWave when bossForWave is set):
 * a fresh Boss with the wave's def and loop hp scaling, flying in now.
 * @param {import('../Game.js').default} scene
 * @param {number} now scene time in ms
 */
export function spawnBossWave(scene, now) {
  const def = bossForWave(scene.waveNumber);
  if (!def) return; // defensive: launchWave only calls this on boss waves
  scene.boss = new Boss(scene, scene.enemyBullets);
  // v5-M14 codex: the fight clock starts at the spawn — the wave-clear
  // branch turns (now - this) into the boss's recorded best kill time.
  scene.bossFightStartMs = now;
  // v5-M3: boss hp scales with BOTH the bosses this run already passed and
  // the rotation loop — bossHpMul(passed, loop) = 1.6 × 1.35^passed ×
  // (1 + 0.6 × (loop − 1)); the scene tracks bossesPassed (initRunState
  // starts it at 0, every boss-wave clear increments it). bossesPassed is
  // NOT persisted: a fresh run (and the demo loop) starts at 0.
  const loop = bossLoopForWave(scene.waveNumber) + 1;
  scene.boss.spawn(def, bossHpMul(scene.bossesPassed ?? 0, loop),
    scene.waveNumber, now);
}

/**
 * Does the boss block the wave-clear flow? The wave only counts as cleared
 * once the boss exists no more (null) or its death sequence finished
 * (cleared). Formation checks (enemies.isEmpty) alone are not enough on a
 * boss wave: the formation is empty by design.
 * @param {import('../Game.js').default} scene
 * @returns {boolean}
 */
export function bossBlocksWaveClear(scene) {
  return scene.boss !== null && !scene.boss.cleared;
}

/**
 * Player bullet vs boss part. THE HUE RULE IS THE BOSS MECHANIC: only a
 * bullet whose hue equals the part's hue damages it — with one honest
 * exception: the Warden's EXPOSED core has no hue at all (the 2 s
 * post-break window is the mechanic, any hue hurts it). The locked core
 * (a pylon lives, the Warden shield is up, a Queen segment lives) and
 * every wrong-hue hit just spark gray at the impact point and the bullet
 * passes through — same pass-through doctrine as formation enemies
 * (combat.js). Matching hits run the boss damage pipeline (hit flash,
 * part pops, shield breaks, staged core death, payout).
 * @param {import('../Game.js').default} scene
 * @param {Phaser.GameObjects.Sprite} bullet
 * @param {Phaser.GameObjects.Sprite} part
 */
export function onBulletHitBossPart(scene, bullet, part) {
  if (scene.stoppingAt !== null) return;
  // v5-M10: a GLANCE bolt is pure feedback — it passes through everything
  // (mines and boss parts included) and never touches the chain.
  if (bullet.glanced) return;
  if (!bullet.active || !part.active || part.hp <= 0) return;
  // v3-M7 hue chain: the bullet touched a boss part whatever happens
  // next — its volley can never fizzle.
  noteBulletTouched(scene, bullet);
  const boss = scene.boss;
  if (!boss || boss.state === 'dying' || boss.state === 'cleared') return;
  const now = scene.time.now;
  const spark = () => {
    if (now - (bullet.lastBossSparkAt ?? -Infinity) >= SPARK_COOLDOWN_MS) {
      bullet.lastBossSparkAt = now;
      explodeCapped(scene, scene.missFx, 3, bullet.x, bullet.y);
    }
  };
  // A locked core is invulnerable until its lock falls: gray sparks.
  if (part.role === 'core' && boss.coreLocked()) {
    spark();
    return;
  }
  // v5-M8 t2 ECLIPSE: ONLY the FRONT orb takes damage — ANY-hue shots
  // pass straight through the dimmed BACK orb (it is an occluder, not a
  // target; the front orb's glow/brightness is the read). No spark: the
  // bullet visibly misses. When the lead falls, the survivor becomes the
  // de-facto front (eclipseFrontOrb) and takes damage like any orb.
  if (boss.kind === 'eclipse' && (part.role === 'orbA' || part.role === 'orbB')) {
    if (part !== eclipseFrontOrb(boss)) return; // pass through the back
  }
  // v5-M8 t2 THE LOOM: the frame is woven INTO the threads — direct shots
  // spark off it; only a MATCHING cut on a thread spends its hp.
  if (boss.kind === 'loom' && part.role === 'frame') {
    spark();
    return;
  }
  // v5-M8 t3 MIRROR SENTINEL: THE HUE RULE'S ONE HONEST EXCEPTION — the
  // crystal shield REFLECTS wrong-hue shots back down at the player as
  // SLOW bullets (reflectMirrorShot: fair-aim-clamped, under the speed
  // ceiling, so a safe spot is always reachable). Matching hits fall
  // through to the hue rule and crack the shield.
  if (boss.kind === 'mirror' && part.role === 'shield'
      && bullet.hue !== part.hue) {
    reflectMirrorShot(boss, bullet);
    return;
  }
  // Hue rule: a part WITH a hue only takes its own hue. A hue-less part
  // that is not locked is the Warden's exposed core — every hue lands.
  // No chip upgrades chip a boss part.
  if (part.hue != null && bullet.hue !== part.hue) {
    spark();
    // v3-M7 hue chain: a bare wrong-hue touch on a hued part breaks the
    // chain; the exempt bullets (drone / homing / Prism's purified gun —
    // bullet.chainSafe) do not. The hue-less exposed core never reaches
    // here (part.hue == null), so it can never break a chain.
    noteWrongHueTouch(scene, bullet, false);
    return;
  }
  // Piercing: a bullet that survived a hit must not re-damage the same part
  // on the next overlap frame (same guard as combat.js).
  if (bullet.hitSet && bullet.hitSet.has(part)) return;
  const dmg = bullet.dmg ?? 1;
  const landed = boss.damagePart(part, dmg);
  if (!landed) {
    spark();
    return;
  }
  if (bullet.pierceLeft > 0) {
    bullet.hitSet.add(part);
    bullet.pierceLeft -= 1; // the bullet keeps flying to the next part
  } else {
    bullet.destroy();
  }
}

/**
 * Boss branch of the debugHitType seam: apply `hits` damage hits to the
 * boss parts of one type ('bossPylon' | 'bossCore' | 'bossShield' |
 * 'bossSegment'), bypassing the hue check (like the formation seam) but
 * NOT the core lock — hits on a locked core are blocked and not counted,
 * exactly like real shots. `filter` narrows the pass (e2e uses it to hit
 * ONE specific part).
 * @param {import('../Game.js').default} scene
 * @param {string} type part type id
 * @param {number} [hits=1]
 * @param {((part: object) => boolean)} [filter]
 * @returns {number} hits actually applied
 */
export function debugHitBoss(scene, type, hits = 1, filter = null) {
  const boss = scene.boss;
  if (!boss) return 0;
  let applied = 0;
  for (const part of boss.liveParts()) {
    if (part.type !== type) continue;
    if (filter && !filter(part)) continue;
    for (let h = 0; h < hits; h++) {
      if (!part.active || part.hp <= 0) break;
      if (boss.damagePart(part, 1)) applied++;
    }
  }
  return applied;
}
