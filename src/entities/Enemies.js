// Enemy drones (v2 roster): five types with distinct drawn shapes AND
// behaviors (src/logic/enemyTypes.js stats + src/logic/roster.js math). Every
// enemy is hue-locked magenta or cyan (assigned per wave via
// src/logic/hues.js) — the SHAPE and SIZE carry the type read, the hue stays
// the fill. Types fly in staggered from above and settle into a grid that
// sways; divers break off along bezier paths (src/logic/dive.js), snipers
// stay put and fire aimed shots, tanks dive slow and armored, splitters
// burst into splitlings on death, and kamikazes launch one fast dead-straight
// dive. Dive timing and fire schedules come from the wave config
// (src/logic/waves.js).
//
// M2 split: this class is the entity manager. Textures live in
// ./enemies/textures.js, the kill emitters in ./enemies/emitters.js, the
// formation spawn + per-frame loop in ./enemies/behavior.js, the dive/
// sniper/split maneuvers in ./enemies/maneuvers.js, resize re-projection in
// ./enemies/relayout(Mgr).js, and the death visuals in ./enemies/deathFx.js.
import { waveConfig } from '../logic/waves.js';
import { columnSpacing } from '../logic/playfield.js';
import { playSfxInScene } from '../audio/Sfx.js';
import { killPitchSemisOf } from '../scenes/game/chain.js';
import {
  enemyTextureKey, buildEnemyTexture, buildSparkTexture,
  buildShardLineTexture, buildDiamondShardTexture, buildMarkedEnemyTextures,
  buildMarkedEnemyBulletTextures,
} from './enemies/textures.js';
import { markedEnemyTextureKey } from '../logic/sigils.js';
import { buildKillEmitters } from './enemies/emitters.js';
import { spawnFormation, updateFormation, spawnSquad } from './enemies/behavior.js';
import {
  beginDive, beginKamikazeDive, fireSniperShot, spawnSplitlings, beginReturn,
} from './enemies/maneuvers.js';
import { relayoutFormation } from './enemies/relayoutMgr.js';
import { boomKillFx, expandRing } from './enemies/deathFx.js';

/**
 * v5-M7: the per-type signature sound layered over the chain-pitched
 * explosion on every kill of a new type (fixed entries in
 * src/logic/sfxParams.js — never randomized).
 */
const ENEMY_KILL_SFX = {
  binary: 'enemyBinary',
  bastion: 'enemyBastion',
  lancer: 'enemyLancer',
  weaver: 'enemyWeaver',
};

// Kept exported from here for backwards compatibility (M2 split): the
// texture builders moved to ./enemies/textures.js.
export {
  enemyTextureKey, buildEnemyTexture, buildSparkTexture,
  buildShardLineTexture, buildDiamondShardTexture,
} from './enemies/textures.js';

export default class Enemies {
  /**
   * @param {Phaser.Scene} scene
   * @param {import('./EnemyBullets.js').default} enemyBullets
   * @param {object} [opts]
   * @param {() => number} [opts.rng=Math.random] gameplay randomness source
   *        (dive swing/duration jitter); the Game injects the seeded ?seed=N
   *        generator here so runs are reproducible
   * @param {() => number} [opts.eliteRng=Math.random] the dedicated ELITE
   *        roll channel (v3 M5; v5-M3: rolls run from wave 8 on —
   *        rollElite short-circuits before that, no draw at all), so
   *        ?seed=N stays deterministic without shifting the other streams
   *        (see behavior.js for the details)
   */
  constructor(scene, enemyBullets, opts = {}) {
    buildEnemyTexture(scene);
    buildSparkTexture(scene);
    buildShardLineTexture(scene);
    buildDiamondShardTexture(scene);
    this.scene = scene;
    this.enemyBullets = enemyBullets;
    /** Seeded elite rolls (v3 M5) — see the opts doc above. */
    this.eliteRng = opts.eliteRng ?? Math.random;
    /**
     * Equipped BOOM cosmetic (v2 M8): switches the kill explosion's look
     * ('boom.burst' default | 'boom.ring' | 'boom.shatter' | 'boom.supernova').
     * Purely visual — kills, drops and scoring are untouched.
     */
    this.boomStyle = opts.boomStyle ?? 'boom.burst';
    /** Gameplay randomness (seeded via ?seed=N, else Math.random). */
    this.rng = opts.rng ?? Math.random;
    /**
     * v3-M11 colorblind marks: when true every enemy is spawned with its
     * hue's sigil baked into the body texture (marked variants, built once
     * here). Purely visual — hue rules, stats and drops are untouched.
     */
    this.colorblind = opts.colorblind === true;
    if (this.colorblind) {
      buildMarkedEnemyTextures(this.scene);
      buildMarkedEnemyBulletTextures(this.scene);
    }
    /** @type {Phaser.Physics.Arcade.Group} */
    this.group = scene.physics.add.group();
    // True while any enemy is still flying IN (state 'entering', i.e. its
    // fly-in tween is running). 'returning' divers don't count: they're
    // already on-screen and heading home to the formation.
    this.flying = false;
    // Splitter deaths queue their splitlings here (kill() runs inside physics
    // overlap callbacks; spawning bodies mid-callback is unsafe, so update()
    // flushes this list at the start of the next frame instead).
    this.pendingSplits = [];
    // Difficulty knobs for this formation (src/logic/waves.js waveConfig).
    this.waveCfg = waveConfig(1);

    // Kill-burst emitters (fx, embers, shards, coneFx) — built once here.
    const emitters = buildKillEmitters(scene);
    this.fx = emitters.fx;
    this.embers = emitters.embers;
    this.shards = emitters.shards;
    this.coneFx = emitters.coneFx;
    // Guardian link lines (v3 M5): one graphics layer redrawn every frame
    // from updateFormation — the visible proof of the shielding link.
    this.linkFx = scene.add.graphics().setDepth(3);
    // Sector accent under-glow (v3-M8): faint dots under the formation on a
    // layer BELOW the enemies (the hue-locked sprites stay untinted).
    this.accentFx = scene.add.graphics().setDepth(-5);
  }

  /**
   * Texture key for one type+hue pair, honouring the colorblind setting:
   * the marked variant (sigil on the body) when marks are on, the classic
   * texture otherwise. Spawn code calls THIS, never enemyTextureKey.
   * @param {string} type enemy type id
   * @param {number} hue
   * @returns {string}
   */
  textureKeyFor(type, hue) {
    return this.colorblind ? markedEnemyTextureKey(type, hue)
      : enemyTextureKey(type, hue);
  }

  /**
   * Column spacing for a formation of `cols` columns on a playfield of
   * `width` px: the DESIGN v3-M1 scale (68 * speedScale) capped so the grid
   * still fits with 32px side margins. Shared by spawnFormation and
   * relayout so both always agree.
   * @param {number} width playfield width in px
   * @param {number} cols column count (>= 1)
   * @returns {number} spacing in px
   */
  spacingFor(width, cols) {
    const scaled = columnSpacing(width);
    if (cols <= 1) return scaled;
    return Math.min(scaled, (width - 64) / (cols - 1));
  }

  /**
   * Spawn a fresh formation for a wave (see ./enemies/behavior.js for the
   * full doc). Delegates; kept as a method for the manager's public API.
   */
  spawnFormation(cfg = waveConfig(1), rng = Math.random, types = null) {
    return spawnFormation(this, cfg, rng, types);
  }

  /**
   * Fly in a v5-M3 reinforcement squad (see ./enemies/behavior.js for the
   * full doc): `size` enemies on the standard fly-in paths, settling in a
   * row below the grid; never splitter parents.
   */
  spawnSquad(cfg, size, types = null) {
    return spawnSquad(this, cfg, size, types);
  }

  /** Break one settled enemy off the formation (see ./enemies/maneuvers.js).
   * `opts.pattern` selects the v3-M8 dive pattern ('arc' default). */
  beginDive(enemy, playerX, opts = {}) {
    return beginDive(this, enemy, playerX, opts);
  }

  /** Launch a kamikaze's one-shot straight dive (see maneuvers.js). */
  beginKamikazeDive(enemy, playerX) {
    return beginKamikazeDive(this, enemy, playerX);
  }

  /** A sniper's aimed shot (see ./enemies/maneuvers.js). */
  fireSniperShot(enemy, player, timeMs) {
    fireSniperShot(this, enemy, player, timeMs);
  }

  /** Spawn a splitter's splitlings (see ./enemies/maneuvers.js). */
  spawnSplitlings(x, y, hue) {
    spawnSplitlings(this, x, y, hue);
  }

  /** Send a diver home / splitlings off-screen (see maneuvers.js). */
  beginReturn(enemy) {
    beginReturn(this, enemy);
  }

  /**
   * Re-place the formation against the current playfield rect after a
   * viewport resize (see ./enemies/relayoutMgr.js for the full doc).
   */
  relayout(oldField = null, newField = null) {
    relayoutFormation(this, oldField, newField);
  }

  /** Advance the sway and any dives. Call once per frame. */
  update(timeMs, player = null) {
    updateFormation(this, timeMs, player);
  }

  /** Kill pop: hue-tinted burst + lingering embers + ring pop, then destroy.
   * Call from the overlap handler (or the debug damage seam). Splitters
   * queue their splitlings for the next frame instead of dying quietly. */
  kill(enemy) {
    if (!enemy.active) return;
    enemy.hp = 0;
    // v3 M5 cleanup: break the guardian link BOTH ways (the shielded ally
    // becomes damageable the instant its guardian dies) and drop the
    // cosmetic rings (elite glow / guardian shield) with their tweens.
    if (enemy.linkedAlly) {
      enemy.linkedAlly.linkedFrom = null;
      enemy.linkedAlly = null;
    }
    if (enemy.linkedFrom) {
      enemy.linkedFrom.linkedAlly = null;
      enemy.linkedFrom = null;
    }
    // v5-M7 binary: a destroyed orb unlinks its partner for good (no more
    // "the other half" to rebuild toward). The pair-clear path in combat.js
    // already nulled both refs before calling kill(); this covers every
    // OTHER destruction path (ram, debug seams, shockwave).
    if (enemy.type === 'binary' && enemy.pair) {
      const p = enemy.pair;
      enemy.pair = null;
      if (p.active) {
        // Remember where the beam's other end was: the death effect (which
        // runs below, after the unlink) pops a ring at it too.
        enemy.pairFx = { x: p.x, y: p.y, hue: p.hue };
        p.pair = null;
      }
    }
    for (const key of ['eliteRing', 'shieldRing', 'coreImg']) {
      const ring = enemy[key];
      if (ring) {
        this.scene.tweens.killTweensOf(ring);
        ring.destroy();
        enemy[key] = null;
      }
    }
    // Stop the fly-in tween so it can't write to the destroyed sprite.
    this.scene.tweens.killTweensOf(enemy);
    enemy.flyInTween = null;
    if (enemy.flashTimer) {
      enemy.flashTimer.remove(false);
      enemy.flashTimer = null;
    }
    // The BOOM cosmetic switch + the per-type death signature (deathFx.js).
    boomKillFx(this, enemy);
    if (enemy.type === 'splitter' && !enemy.noSplit) {
      // Deferred to the next update (see pendingSplits). v5-M3: squad
      // members carry noSplit — a squad splitter never bursts.
      this.pendingSplits.push({ x: enemy.x, y: enemy.y, hue: enemy.hue });
    }
    // v3-M7 hue chain: the kill sound rises a semitone per chain step
    // (cap +12). The chain was already incremented by noteChainKill in
    // the damage pipeline before kill() runs.
    playSfxInScene(this.scene, 'explosion', killPitchSemisOf(this.scene));
    // v5-M7: the new types layer their own fixed signature over the boom.
    const killSfx = ENEMY_KILL_SFX[enemy.type];
    if (killSfx) playSfxInScene(this.scene, killSfx);
    enemy.destroy();
  }

  /** Quick expanding ring "pop" in a hue (see ./enemies/deathFx.js). */
  expandRing(x, y, hue, scale, durationMs) {
    expandRing(this, x, y, hue, scale, durationMs);
  }

  /** True when nothing is alive and nothing is still flying in. */
  isEmpty() {
    return this.group.countActive(true) === 0 && !this.flying;
  }

  /** X positions and hues of all alive enemies (autopilot targets). The
   * `shielded` flag marks a guardian-linked ally (v3 M5): the autopilot
   * deprioritizes it while the guardian lives. */
  aliveTargets() {
    return this.group
      .getChildren()
      .filter((e) => e.active && e.hp > 0)
      .map((e) => ({
        x: e.x,
        hue: e.hue,
        shielded: !!(e.linkedFrom && e.linkedFrom.active
          && e.linkedFrom.hp > 0),
      }));
  }

  /** X positions of all alive enemies (kept for debugging/tools). */
  aliveXs() {
    return this.aliveTargets().map((t) => t.x);
  }

  /** Positions of enemies currently diving (autopilot threat input). */
  diverPositions() {
    return this.group
      .getChildren()
      .filter((e) => e.active && e.state === 'diving')
      .map((e) => ({ x: e.x, y: e.y }));
  }
}
