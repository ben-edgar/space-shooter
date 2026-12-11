// Bullet-vs-enemy combat: the overlap handler, damage/kill resolution,
// the hit flash and the roster debug seam (extracted from
// src/scenes/Game.js unchanged — M2 split).
import { canDamage } from '../../logic/hues.js';
import { flipHue, HUE_CYAN } from '../../logic/hues.js';
import { effectiveStats } from '../../logic/enemyTypes.js';
import { mergeDropMods } from '../../logic/shards.js';
import { rollDrop } from '../../logic/economy.js';
import { modifierEffects } from '../../logic/modifiers.js';
import { spawnScorePopup, squashEnemy, killPunch } from './fx.js';
import {
  spawnDamageNumber, startHitStop,
} from './feel.js';
import { glanceVelocity, KILL_HIT_PITCH_SEMIS } from '../../logic/shotFeel.js';
import { explodeCapped } from '../../logic/particleCap.js';
import { debugHitBoss } from './boss.js';
import { NOVA_COOLDOWN_MS } from '../../logic/runEffects.js';
import { detonateAllMarks, chainArcActive, chainArcTargets,
  overflowCarry } from '../../logic/flipUpgrades.js';
import { noteExecutorKill } from './fire.js';
import {
  addWrongHueMark, resolveMatchingHit, dropMarks, noteFlipKill,
  nearestSameHue, flipFx,
} from './flipRewards.js';
import {
  noteChainKill, noteBulletTouched, noteWrongHueTouch,
  chainScoreMul, chainDropBonus,
} from './chain.js';
import { FROST_TINT } from '../../entities/enemies/constants.js';
import { bastionCoreTextureKey } from '../../entities/enemies/textures.js';
import { playSfxInScene } from '../../audio/Sfx.js';

// Wrong-hue spark retrigger gate: one flicker per this many ms per bullet,
// so a bullet lingering inside a pass-through enemy doesn't strobe.
const SPARK_COOLDOWN_MS = 200;
const WRONG_HUE_FLASH_MS = 70; // white tint flicker on a pass-through hit
const SHAKE_DIVER_KILL_RADIUS = 130; // px: divers shot this close shake the screen
const SHAKE_DIVER_KILL_MS = 120;
const SHAKE_DIVER_KILL_INTENSITY = 0.008;

/**
 * Bullet-vs-enemy overlap. Matching hue: pop, score, bullet consumed
 * (unless Piercing still has budget — the bullet passes on through and
 * damages each enemy at most once). Wrong hue: the bullet passes through
 * with a gray flicker at the impact point (rate-limited). v5-M4: Phase
 * Rounds is gone — a wrong-hue hit NEVER damages; with Chromatic Mark it
 * leaves a MARK (a hue-coloured pip) the next MATCHING hit pays out +1
 * per mark, and it still breaks the chain exactly as before.
 *
 * v3 M3 damage layers, all on this one handler:
 * - Lucky Charm crits: matching hits roll critChance for double damage
 *   (Math.random — crits are juice, not a pinned determinism domain);
 * - Frost Rounds: every damage instance (matching, chip or crit) chills
 *   the enemy (frostUntil) for frostDuration;
 * - Prism Lance: a bullet that has already pierced deals +pierceDamageBonus
 *   per pierce spent on top of its base damage.
 * @param {import('../Game.js').default} scene
 */
export function onBulletHitEnemy(scene, bullet, enemy) {
  // During the game-over freeze nothing may change: the score handed to
  // GameOver must equal the score shown on the HUD.
  if (scene.stoppingAt !== null) return;
  // v5-M10: a GLANCE bolt is pure feedback — it passes through everything,
  // damages nothing and never touches the chain (spawnGlance leaves it out
  // of volley tracking entirely).
  if (bullet.glanced) return;
  if (!bullet.active || !enemy.active || enemy.hp <= 0) return;
  // v3-M7 hue chain: the bullet TOUCHED this enemy whatever happens next,
  // so its volley can never fizzle.
  noteBulletTouched(scene, bullet);
  // Guardian link (v3 M5): while a living guardian shields this enemy, it
  // takes NO damage from ANY source — matching hits, wrong-hue chips and
  // shockwaves alike — and every hit just sparks gray at the impact point.
  // The bullet passes through (it is not consumed) and NO chip is applied:
  // a chip could never bypass the link, any more than it bypasses the
  // guardian's own shield.
  if (isGuardianShielded(enemy)) {
    const now = scene.time.now;
    if (now - (bullet.lastSparkAt ?? -Infinity) >= SPARK_COOLDOWN_MS) {
      bullet.lastSparkAt = now;
      explodeCapped(scene, scene.missFx, 3, bullet.x, bullet.y);
    }
    return;
  }
  const eff = scene.runEffects;
  if (!canDamage(bullet.hue, enemy.hue)) {
    const now = scene.time.now;
    if (now - bullet.lastSparkAt >= SPARK_COOLDOWN_MS) {
      bullet.lastSparkAt = now;
      explodeCapped(scene, scene.missFx, 3, bullet.x, bullet.y);
      // Subtle white flicker on the drone itself: the bullet passed, but
      // the hull acknowledges the hit. Rate gate keeps it from strobing.
      flashEnemy(scene, enemy);
      // v5-M4 Chromatic Mark: the wrong-hue hit leaves a mark (cap = the
      // level; pips in the shot's hue). It deals NO damage — wrong-hue
      // shots never damage again, that is the core rule.
      addWrongHueMark(scene, enemy, bullet.hue);
      // v3-M7 hue chain: a bare wrong-hue touch BREAKS the chain; only the
      // exempt bullets (drone shot, homing overshoot, Prism's purified gun
      // — all bullet.chainSafe) survive it.
      noteWrongHueTouch(scene, bullet);
      // v5-M10: the shot VISIBLY glances off — a cosmetic bolt in the
      // ENEMY's hue skips away at the reflection angle (pure math in
      // src/logic/shotFeel.js) with a dull tink. Feedback only: the real
      // bullet still passes through above, the chain rules above stand and
      // the Chromatic Mark pip already landed. The spark cooldown above
      // rate-limits it (one glance per bullet per 200 ms window).
      const gv = bullet.body
        ? glanceVelocity(bullet.body.velocity.x, bullet.body.velocity.y,
          enemy.x, enemy.y, bullet.x, bullet.y)
        : { vx: 0, vy: 300 };
      const glanceBolt = scene.bullets.spawnGlance(bullet.x, bullet.y,
        enemy.hue, gv.vx, gv.vy, now);
      // v5-M10/M11 review: an e2e seam recording THIS glance at spawn —
      // the bolt itself is destroyed 450 ms later and later pass-throughs
      // re-glance, so a spec re-finding "the" glanced bolt could capture
      // an unrelated one.
      scene.__lastGlance = {
        enemyType: enemy.type, hue: enemy.hue, vx: gv.vx, vy: gv.vy,
        x: bullet.x, y: bullet.y, at: now,
        volleyId: glanceBolt ? glanceBolt.volleyId : 'nobolt',
      };
      playSfxInScene(scene, 'glanceTink');
    }
    return; // pass-through: the bullet is NOT destroyed
  }
  // Piercing: a bullet that survived a hit must not re-chip the same enemy
  // on the next overlap frame while it is still inside it.
  if (bullet.hitSet && bullet.hitSet.has(enemy)) return;
  let dmg = bullet.dmg ?? 1;
  // Prism Lance: +1 damage per pierce already spent on this bullet.
  dmg += (eff.pierceDamageBonus ?? 0) * (bullet.pierceUsed ?? 0);
  // Lucky Charm: crits roll on every matching hit (never on chips).
  const crit = (eff.critChance ?? 0) > 0
    && Math.random() < eff.critChance;
  if (crit) dmg *= 2;
  // v5-M4 Chromatic Mark: a MATCHING hit pays +1 per mark on this enemy
  // and clears them (flipRewards.resolveMatchingHit owns the state).
  dmg += resolveMatchingHit(scene, enemy);
  damageEnemy(scene, enemy, dmg, crit);
  if (bullet.pierceLeft > 0) {
    bullet.hitSet.add(enemy);
    bullet.pierceLeft -= 1; // bullet keeps flying to the next enemy
    bullet.pierceUsed = (bullet.pierceUsed ?? 0) + 1;
  } else {
    bullet.destroy();
  }
}

/**
 * Is this enemy a living guardian's LINKED ally (v3 M5)? The guardian may
 * be anywhere (formation or diving) but must be alive for the link to hold.
 * @param {object} enemy
 * @returns {boolean}
 */
export function isGuardianShielded(enemy) {
  return !!(enemy.linkedFrom && enemy.linkedFrom.active
    && enemy.linkedFrom.hp > 0);
}

/**
 * Frost Rounds (v3 M3): re-arm an enemy's chill deadline. The slow itself
 * is applied in the formation/dive loop (enemies/behavior.js); this just
 * owns the timestamp (pause-shifted via timeBookkeeping).
 */
export function applyFrost(scene, enemy) {
  const eff = scene.runEffects;
  if (!eff || !enemy.active || !(eff.frostDuration > 0)) return;
  enemy.frostUntil = scene.time.now + eff.frostDuration * 1000;
}

/**
 * A hit landed: `dmg` hp of damage (1 base, +1 per Overcharge level; Nova
 * Flips and v5-M4 Chromatic Mark payouts add on top). Non-fatal hits (the
 * tank has 4) flash white and award nothing; the fatal hit pops the enemy,
 * runs the nearby-kill shake and awards the type's points (enemyTypes stats).
 *
 * v3 M3 kill layers: Frost Rounds chill on the way in (matching-hue path
 * only — chips chill in chipEnemy); Midas Touch multiplies the drop and
 * halves the score; Singularity guarantees a drop on every kill; Executor
 * stacks the fire-rate buff; Storm Barrel may burst a shockwave.
 * @param {import('../Game.js').default} scene
 * @param {boolean} [crit=false] the killing hit critted (gold flash)
 */
export function damageEnemy(scene, enemy, dmg = 1, crit = false) {
  if (!enemy.active || enemy.hp <= 0) return false;
  // Guardian link (v3 M5): a linked ally is invulnerable while its
  // guardian lives — this gates EVERY damage path (debugHitType, shockwave
  // / Nova Flip, Kinetic Leap rams, chips), not just bullets.
  if (isGuardianShielded(enemy)) return false;
  // Guardian shield (v3 M5): while the shield holds, ALL damage lands on
  // it — matching hits and wrong-hue chips alike (a chip must never
  // bypass the shield to reach the core; the shield is a pure hp buffer).
  // The core hp only starts taking damage once the shield is at 0.
  if (enemy.type === 'guardian' && (enemy.shield ?? 0) > 0) {
    enemy.shield = Math.max(0, enemy.shield - dmg);
    applyFrost(scene, enemy);
    flashEnemy(scene, enemy);
    squashEnemy(scene, enemy); // v5-M10: the shield takes the squash too
    playSfxInScene(scene, 'enemyHit');
    return true; // the hit LANDED (on the shield); the core is untouched
  }
  // Bastion shell (v5-M7): the shell SOAKS every damage instance that
  // reaches here (matching shots land on it; wrong-hue shots never arrive —
  // the hue rule already passed them through). At 0 the shell BREAKS: the
  // enemy's hue FLIPS to the core's (the matching rule now reads the core —
  // the player must flip mid-kill) and the sprite swaps to the solid core
  // texture. The shell is a pure hp buffer over the core, exactly the
  // guardian shield's shape — see GUARDIAN_SHIELD_HP in enemyTypes.js.
  if (enemy.type === 'bastion' && (enemy.shell ?? 0) > 0) {
    enemy.shell = Math.max(0, enemy.shell - dmg);
    applyFrost(scene, enemy);
    flashEnemy(scene, enemy);
    squashEnemy(scene, enemy); // v5-M10: the shell takes the squash too
    playSfxInScene(scene, 'enemyHit');
    if (enemy.shell === 0) breakBastionShell(scene, enemy);
    return true; // the hit LANDED (on the shell); the core is untouched
  }
  // Frost Rounds (v3 M3): matching hits chill the enemy as they land.
  applyFrost(scene, enemy);
  const hpBefore = enemy.hp; // v5-M4 Overflow: the overkill measure
  enemy.hp -= dmg;
  if (enemy.hp > 0) {
    // Armored, not dead: the white hit flash sells the "chipping it down"
    // and v5-M10 adds the squash pop + a short dry tick on the landing.
    flashEnemy(scene, enemy);
    squashEnemy(scene, enemy);
    playSfxInScene(scene, 'enemyHit');
    // v3-M12 damage numbers: ONLY on 4+ max-hp enemies (tanks and their
    // elite doubles) — 1-2 hp mobs die in one hit and would only add noise.
    // White text, capped (spawnDamageNumber), colorblind-safe by design.
    if ((enemy.maxHp ?? 0) >= 4) {
      spawnDamageNumber(scene, enemy.x, enemy.y, dmg);
    }
    if (crit) critFlash(scene, enemy.x, enemy.y);
    return true;
  }
  // v5-M7 BINARY: a lethal hit on a linked orb DOWNS it instead of
  // destroying it while the pair still owes a rebuild (the DESIGN rule):
  // the partner must die within BINARY_REBUILD_MS or this orb REVIVES at
  // 1 hp (behavior.js ticks the window on its own clamped clock). Killing
  // the partner INSIDE the window destroys both for good; once the rebuild
  // has happened (rebuilt flag) every later kill is final. An unpaired orb
  // (the odd leftover of pairBinaryOrbs) skips all of this and dies plainly.
  if (enemy.type === 'binary' && enemy.pair) {
    const p = enemy.pair;
    if (p.active && p.state === 'down') {
      // The window was HIT: the pair is cleared for good — the downed orb
      // goes with this kill (no second rebuild, ever). v5-M7 review fix:
      // the partner is the SECOND kill of the pair and gets its own credit
      // (killsByType, chain step, drop roll, points) — a pair-clear used to
      // pay like a single kill. It skips the dmg-dependent payouts (no
      // overkill exists on a 0-hp orb) and the flip-reward notes (the
      // primary kill carries them); its kill sound rides enemies.kill.
      p.pair = null;
      enemy.pair = null;
      enemy.rebuilt = true;
      creditDownedPartner(scene, p);
    } else if (!enemy.rebuilt && p.active) {
      // First kill of the pair: this orb goes DOWN (hp 0, not destroyed)
      // and the 1.5 s window opens on its own down clock.
      enemy.rebuilt = true;
      p.rebuilt = true;
      enemy.hp = 0;
      enemy.down = true;
      enemy.state = 'down';
      enemy.downT = 0;
      enemy.setAlpha(0.35);
      playSfxInScene(scene, 'enemyBinary');
      return true;
    }
  }
  // Juice: shooting a diver down right next to the ship is a big moment —
  // a short shake for that case only (never on formation kills).
  if (enemy.state === 'diving'
    && Math.hypot(enemy.x - scene.player.sprite.x, enemy.y - scene.player.sprite.y)
      < SHAKE_DIVER_KILL_RADIUS) {
    scene.shake(SHAKE_DIVER_KILL_MS, SHAKE_DIVER_KILL_INTENSITY);
  }
  // Captured BEFORE the kill destroys the sprite (M6 drop position/type).
  const dropX = enemy.x;
  const dropY = enemy.y;
  const dropType = enemy.type;
  const wasElite = enemy.elite === true;
  // v3-M10 run stats: the kill-10-tanks mission reads this tally (every
  // kill pipeline — bullets, chips, shockwaves, rams, debug seams — passes
  // through here).
  if (scene.runStats) {
    scene.runStats.killsByType[dropType]
      = (scene.runStats.killsByType[dropType] ?? 0) + 1;
    // v5-M14: the elite flag is counted separately (the codex's ELITE entry).
    if (wasElite) scene.runStats.eliteKills = (scene.runStats.eliteKills ?? 0) + 1;
    // v5-M13: the recap's kills-by-hue tally (the hue AT the kill — a
    // bastion's core may die in the other hue than its shell started in).
    const kh = scene.runStats.killsByHue
      ?? (scene.runStats.killsByHue = { magenta: 0, cyan: 0 });
    if (enemy.hue === HUE_CYAN) kh.cyan += 1; else kh.magenta += 1;
  }
  const eff = scene.runEffects;
  // v3-M7 hue chain: the kill builds the chain FIRST (the kill sound —
  // played inside enemies.kill — pitches up with the fresh chain, and the
  // score/drop below read the fresh multiplier/bonus).
  noteChainKill(scene, enemy.x, enemy.y);
  // v5-M10: the last hit before a kill is punchy — a bigger spark burst +
  // a short pitch-up tick layered under the chain-pitched explosion.
  killPunch(scene, enemy.x, enemy.y, enemy.hue);
  playSfxInScene(scene, 'enemyHit', KILL_HIT_PITCH_SEMIS);
  // v5-M4: any marks left on the corpse go with it (no payout).
  dropMarks(scene, enemy);
  scene.enemies.kill(enemy);
  // v3-M12 hit-stop: the two armored formation types land a 60 ms world
  // freeze on death (feel.js — pause-holder based, seam-safe).
  if (dropType === 'tank' || dropType === 'guardian') startHitStop(scene);
  // Shard drop (M6): one roll on the dedicated drop-rng channel with the
  // run + permanent Scavenger/Wealth mods merged in — and the chain's
  // +1%/chain drop bonus (cap +20%) merged into the SAME mods object, so
  // the roll stays ONE draw and ?seed= stays honest. Singularity (v3 M3)
  // skips the roll: EVERY enemy drops. Midas Touch multiplies the value.
  // Elites (v3 M5) roll with dropChance ×1.5 (cap 1) and shardValue +2.
  const mods = mergeDropMods(eff, scene.permDropMods);
  mods.dropBonus += chainDropBonus(scene);
  const amount = eff.dropAll
    ? 1
    : rollDrop(dropType, scene.dropRng, { ...mods, elite: wasElite });
  // v3-M8 wave modifiers: Shard Rush drops ×2, Iron Rain ×1.5 (the wave's
  // modifier scales the haul of every kill while it stands).
  const waveDropMul = modifierEffects(scene.waveModifier)?.dropMul ?? 1;
  if (amount > 0) {
    scene.shardPickups.spawn(
      dropX, dropY,
      Math.max(1, Math.round(amount * (eff.shardMul ?? 1) * waveDropMul)));
  }
  // Kills award the type's points (diver 10, splitling 5, sniper 25, ... —
  // src/logic/enemyTypes.js; elites score ×2). Midas Touch halves the
  // score for the rest of the run. The hue chain multiplies it too
  // (1 + 0.1 × chain, cap ×3 — v3-M7), and the popup shows the same
  // multiplied number.
  const points = Math.max(
    1, Math.round(effectiveStats(dropType, wasElite).points
      * (eff.scoreMul ?? 1) * chainScoreMul(scene)));
  scene.score += points;
  scene.scoreText.setText(`SCORE ${scene.score}`);
  // M9: floating "+N" at the kill position (bounded, white, tank bigger).
  spawnScorePopup(scene, dropX, dropY, points, dropType);
  // Executor (v3 M3): the kill feeds the fire-rate buff stacks.
  noteExecutorKill(scene, scene.time.now);
  // Storm Barrel (v3 M3): kills may burst a small shockwave nearby.
  if ((eff.stormNovaChance ?? 0) > 0
    && Math.random() < eff.stormNovaChance) {
    shockwave(scene, dropX, dropY, eff.stormNovaRadius, 1, 0xffd23f);
  }
  // v5-M4 flip rewards on the kill: flipCharge's 1 s window opens, the
  // rhythm streak counts this kill's hue (fire rate repaints with it),
  // Chain Arc fires at chain 10+, and Overflow carries the overkill.
  noteFlipKill(scene, enemy);
  applyChainArc(scene, enemy);
  applyOverflow(scene, enemy, Math.max(0, dmg - hpBefore));
  if (crit) critFlash(scene, dropX, dropY);
  return true; // the kill landed
}

/**
 * v5-M7 review fix: the BINARY pair-clear pays the downed partner as the
 * second kill of the pair — its own kill-credit (runStats, chain step,
 * drop roll on the SAME seeded channel, points + popup), then the kill
 * itself (sound rides enemies.kill). Deliberately skips the dmg-dependent
 * payouts (a 0-hp orb has no overkill) and the flip-reward notes (the
 * primary kill carries them), so a pair-clear pays like TWO kills.
 * @param {import('../Game.js').default} scene
 * @param {object} p the downed partner (active, state 'down', hp 0)
 */
function creditDownedPartner(scene, p) {
  if (scene.runStats) {
    scene.runStats.killsByType[p.type]
      = (scene.runStats.killsByType[p.type] ?? 0) + 1;
    // v5-M14: an elite partner is an elite kill too.
    if (p.elite === true) {
      scene.runStats.eliteKills = (scene.runStats.eliteKills ?? 0) + 1;
    }
    // v5-M13: the partner's kill counts toward the hue tally too (it is a
    // real kill, credited like any other).
    const kh = scene.runStats.killsByHue
      ?? (scene.runStats.killsByHue = { magenta: 0, cyan: 0 });
    if (p.hue === HUE_CYAN) kh.cyan += 1; else kh.magenta += 1;
  }
  noteChainKill(scene, p.x, p.y);
  dropMarks(scene, p);
  scene.enemies.kill(p);
  const eff = scene.runEffects;
  const mods = mergeDropMods(eff, scene.permDropMods);
  mods.dropBonus += chainDropBonus(scene);
  const amount = eff.dropAll
    ? 1
    : rollDrop(p.type, scene.dropRng, { ...mods, elite: p.elite === true });
  const waveDropMul = modifierEffects(scene.waveModifier)?.dropMul ?? 1;
  if (amount > 0) {
    scene.shardPickups.spawn(
      p.x, p.y,
      Math.max(1, Math.round(amount * (eff.shardMul ?? 1) * waveDropMul)));
  }
  const points = Math.max(1, Math.round(
    effectiveStats(p.type, p.elite === true).points
    * (eff.scoreMul ?? 1) * chainScoreMul(scene)));
  scene.score += points;
  scene.scoreText.setText(`SCORE ${scene.score}`);
  spawnScorePopup(scene, p.x, p.y, points, p.type);
}

/**
 * v5-M7: the bastion's shell just broke — the enemy's hue FLIPS to the
 * core's (matching now means the OTHER hue: the mid-kill flip the DESIGN
 * asks for), the core overlay goes away, the sprite becomes the solid core
 * texture and the break lands with a ring + the bastion thud.
 * @param {import('../Game.js').default} scene
 * @param {object} enemy the bastion (shell at 0)
 */
function breakBastionShell(scene, enemy) {
  enemy.hue = flipHue(enemy.hue);
  if (enemy.coreImg && !enemy.coreImg.destroyed) {
    enemy.coreImg.destroy();
  }
  enemy.coreImg = null;
  enemy.setTexture(bastionCoreTextureKey(enemy.hue));
  scene.enemies.expandRing(enemy.x, enemy.y, enemy.hue, 3.4, 380);
  playSfxInScene(scene, 'enemyBastion');
}

/**
 * v5-M4 Chain Arc: at chain 10+, the kill arcs 1 damage to the 1/2/3
 * NEAREST same-hue (as the killed enemy) enemies. Pure predicates +
 * target counts from src/logic/flipUpgrades.js; damage rides the real
 * pipeline (score, drops, further arcs and carries all behave).
 */
function applyChainArc(scene, enemy) {
  const level = scene.runStacks?.chainArc ?? 0;
  if (!chainArcActive(scene.chain ? scene.chain.chain : 0, level)) return;
  const targets = chainArcTargets(level);
  for (let k = 0; k < targets; k++) {
    const t = nearestSameHue(scene, enemy.x, enemy.y, enemy.hue);
    if (!t) break;
    explodeCapped(scene, scene.missFx, 3, t.x, t.y);
    damageEnemy(scene, t, 1);
  }
}

/**
 * v5-M4 Overflow: overkill damage from the kill carries 25/50/75% of
 * itself (floored to whole points, pure math in flipUpgrades) to the
 * nearest same-hue enemy. A carry of 0 is a no-op.
 */
function applyOverflow(scene, enemy, overkill) {
  const level = scene.runStacks?.overflow ?? 0;
  const carry = overflowCarry(overkill, level);
  if (carry <= 0) return;
  const t = nearestSameHue(scene, enemy.x, enemy.y, enemy.hue);
  if (!t) return;
  explodeCapped(scene, scene.missFx, 3, t.x, t.y);
  damageEnemy(scene, t, carry);
}

/** Lucky Charm feedback: a quick gold ring at the impact point. */
function critFlash(scene, x, y) {
  const ring = scene.add.image(x, y, 'ring')
    .setTint(0xffd23f).setDepth(6).setScale(0.4).setAlpha(0.9);
  scene.tweens.add({
    targets: ring,
    scale: 1.4,
    alpha: 0,
    duration: 220,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
}

/**
 * A shockwave at (x, y): an expanding white/tinted ring plus `dmg` damage
 * to every enemy within `radius` px (ANY hue). Shared by Nova Flip, Thorn
 * Burst and Storm Barrel (v3 M3). Purely scene-side juice + damage.
 * @param {import('../Game.js').default} scene
 * @param {number} x
 * @param {number} y
 * @param {number} radius px
 * @param {number} dmg damage per enemy in range
 * @param {number} tint ring color (0xffffff = white)
 */
export function shockwave(scene, x, y, radius, dmg, tint = 0xffffff) {
  if (!(radius > 0)) return;
  // Ring expands to exactly the damage radius (texture is 28px across).
  const ring = scene.add.image(x, y, 'ring')
    .setTint(tint).setDepth(6).setScale(0.5).setAlpha(0.95);
  scene.tweens.add({
    targets: ring,
    scale: (radius * 2) / 28,
    alpha: 0,
    duration: 300,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
  for (const e of [...scene.enemies.group.getChildren()]) {
    if (!e.active) continue;
    if (Math.hypot(e.x - x, e.y - y) <= radius) {
      damageEnemy(scene, e, dmg); // chip, any hue
    }
  }
}

/**
 * Very brief solid-white tint on an enemy (wrong-hue pass-through feedback).
 * Rate-limited by the caller's spark cooldown; the pending clear is stored
 * on the enemy so re-hits restart instead of stacking. A frost-chilled
 * enemy (v3 M3) lands back on its ice-blue tint, not a clean hull.
 */
export function flashEnemy(scene, enemy) {
  if (enemy.flashTimer) enemy.flashTimer.remove(false);
  enemy.setTintFill(0xffffff);
  enemy.flashTimer = scene.time.delayedCall(WRONG_HUE_FLASH_MS, () => {
    enemy.flashTimer = null;
    if (!enemy.active) return;
    if (Number.isFinite(enemy.frostUntil)
      && scene.time.now < enemy.frostUntil) {
      enemy.setTint(FROST_TINT);
    } else {
      enemy.clearTint();
    }
  });
}

/**
 * Debug seam for the e2e roster tests: apply `hits` matching-hue-equivalent
 * damage hits to every alive enemy of one type (bypassing the hue check and
 * any bullets — ?god=1 keeps the player alive while it runs). Returns the
 * number of hits actually applied. Kills go through damageEnemy, so score,
 * flashes and splitter splits all behave exactly like real shots.
 * Guardian rules (v3 M5) apply through the real pipeline: hits on a
 * guardian's LINKED ally are blocked (not counted), hits on a shielded
 * guardian chip the shield. `filter` (optional) narrows the pass to enemies
 * matching a predicate — e2e uses it to hit one SPECIFIC enemy.
 * Boss parts (v3-M6) are handled by the same seam: types 'bossPylon' /
 * 'bossCore' run through the boss damage pipeline (the core lock blocks
 * hits while a pylon lives — see scenes/game/boss.js debugHitBoss).
 * @param {import('../Game.js').default} scene
 * @param {string} type enemy type id
 * @param {number} [hits=1] damage per enemy
 * @param {((enemy: object) => boolean)} [filter] optional enemy predicate
 * @returns {number} hits actually applied
 */
export function debugHitType(scene, type, hits = 1, filter = null) {
  let applied = debugHitBoss(scene, type, hits, filter);
  for (const e of [...scene.enemies.group.getChildren()]) {
    if (!e.active || e.type !== type) continue;
    if (filter && !filter(e)) continue;
    for (let h = 0; h < hits; h++) {
      if (!e.active || e.hp <= 0) break;
      if (damageEnemy(scene, e)) applied++;
    }
  }
  return applied;
}

/**
 * Debug seam (v3): kill up to `n` INDIVIDUAL alive enemies through the real
 * kill pipeline (score, popups, death effects, drops all behave like real
 * shots). Used by the busy-screenshot specs, which need a guaranteed pair of
 * overlapping popups mid-fight without waiting for autopilot kill pace. The
 * wave is never cleared by this seam on purpose when enemies remain.
 * @param {import('../Game.js').default} scene
 * @param {number} n max enemies to kill
 * @returns {number} enemies actually killed
 */
export function debugKillN(scene, n = 1) {
  let killed = 0;
  for (const e of [...scene.enemies.group.getChildren()]) {
    if (killed >= n) break;
    if (!e.active || e.hp <= 0) continue;
    // One lethal hit — except a guardian's shield or a bastion's shell
    // soaks it first (v3 M5 / v5-M7): keep hitting until the layer falls.
    // A blocked hit (a living guardian's linked ally) leaves the enemy
    // alive: it just isn't killed.
    let guard = 0;
    while (e.active
      && e.hp + (e.type === 'guardian' ? (e.shield ?? 0) : 0)
        + (e.type === 'bastion' ? (e.shell ?? 0) : 0) > 0
      && guard < 8) {
      if (!damageEnemy(scene, e, e.hp)) break;
      guard += 1;
    }
    if (!e.active) killed++;
  }
  return killed;
}

/**
 * Nova Flip (M5, v3 M3): a hue flip emits a shockwave dealing 1 damage to
 * every enemy within the derived nova radius (ANY hue; Nova Flip levels
 * grow it 140/180/230, the Hue Storm evolution doubles it). Cooldown-gated
 * (NOVA_COOLDOWN_MS) so mashing the flip key can't fire one per frame.
 * v5-M4 HUE STORM (chromaticMark + novaFlip): the SAME flip detonates
 * EVERY mark on screen for 1 damage each (the radius doubling is already
 * in the derived novaRadius via hueStorm.novaRadiusMul).
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function tryNovaFlip(scene, time) {
  if (!scene.runEffects.novaFlip || scene.player.dead) return;
  if (time - scene.novaReadyAt < NOVA_COOLDOWN_MS) return;
  scene.novaReadyAt = time;
  shockwave(scene, scene.player.sprite.x, scene.player.sprite.y,
    scene.runEffects.novaRadius, 1);
  const fx = flipFx(scene);
  if (fx.hueStorm === true) detonateMarksOnFlip(scene, fx);
}

/**
 * Hue Storm detonation: every mark on screen pops for 1 damage each
 * (per-mark counts survive: a 2-mark foe takes 2) and the mark state
 * empties. Kills inside ride the real pipeline (score/drops/arcs).
 * @param {import('../Game.js').default} scene
 * @param {object} fx the derived flip effects (markDetonateDamage)
 */
function detonateMarksOnFlip(scene, fx) {
  const entries = Object.entries(scene.marks ?? {})
    .filter(([, n]) => Number.isFinite(n) && n > 0);
  if (entries.length === 0) return;
  const per = fx.markDetonateDamage > 0 ? fx.markDetonateDamage : 1;
  // detonateAllMarks owns the payout math + the emptied state.
  scene.marks = detonateAllMarks(scene.marks, per).marks;
  for (const [markId, n] of entries) {
    const id = Number(markId);
    const e = scene.enemies.group.getChildren()
      .find((x) => x.active && x.hp > 0 && x.markId === id);
    if (!e) continue;
    dropMarks(scene, e); // pips go with the marks, before the damage
    damageEnemy(scene, e, n * per);
  }
}

/**
 * Debug seam (v3-M7 hue chain): fire ONE real wrong-hue bullet INTO an
 * alive formation enemy, exercising the exact pass-through path a real
 * missed shot takes (the bullet spawns inside the enemy, so the overlap
 * handler runs on the next physics step). The chain break (or its
 * exemption) is then whatever the real rules say — this seam only places
 * the bullet, it never touches the chain itself.
 * Enemy choice: the alive enemy with the most clear space ABOVE it (no
 * other enemy within 150 px), so the wrong-hue touch is the bullet's
 * first contact and no matching enemy above can swallow the bullet before
 * the spec checks the result. Guardian-linked allies are skipped.
 * @param {import('../Game.js').default} scene
 * @param {{drone?: boolean, type?: string}} [opts] drone=true fires it as a
 *        WING-DRONE shot ({ fan: false }) — the chainSafe exemption case;
 *        type prefers an alive enemy of that type (e2e: hit a TANK so a
 *        Chromatic Mark payout or crit can't kill it mid-test)
 * @returns {boolean} whether a bullet was fired
 */
export function debugWrongHueTouch(scene, opts = {}) {
  if (scene.stoppingAt !== null || scene.player.dead) return false;
  // v5-M10/M11 review: never a kamikaze (it self-launches mid-flight) and
  // never mid-dive/charge: those break the glance spec's hit-from-below
  // geometry (the contact point lands on the far side and the away vector
  // flips). Everything else — entering, formation, hovering, returning —
  // is a valid wrong-hue target; the chain specs fire while the formation
  // is still flying in, so there is deliberately NO position gate.
  let alive = scene.enemies.group.getChildren()
    .filter((e) => e.active && e.hp > 0
      && e.state !== 'diving' && e.state !== 'telegraph'
      && e.type !== 'kamikaze'
      && !isGuardianShielded(e));
  if (alive.length === 0) return false;
  // A preferred type narrows the pick (falling back to any alive enemy).
  if (opts.type) {
    const typed = alive.filter((e) => e.type === opts.type);
    if (typed.length > 0) alive = typed;
  }
  let best = alive[0];
  let bestClear = -1;
  for (const e of alive) {
    let clear = Infinity;
    for (const o of alive) {
      if (o === e) continue;
      const dy = e.y - o.y;
      if (dy > 0 && Math.abs(o.x - e.x) < 40 && dy < clear) clear = dy;
    }
    if (clear > bestClear) {
      bestClear = clear;
      best = e;
    }
  }
  // v5-M10 e2e seam: remember WHICH enemy the shot is aimed at so a spec
  // can check the glance bolt's hue against it.
  scene.__lastWrongHueEnemy = best;
  const wrongHue = flipHue(best.hue);
  scene.bullets.fire(best.x, best.y, wrongHue,
    opts.drone === true ? { fan: false } : {});
  return true;
}