// Mines dropped by miners (v3 M5). DESIGN CHOICE (documented in
// src/logic/mines.js): mines are their own small entity, NOT EnemyBullets —
// they are hue-colored (the miner's hue), destructible by a matching-hue
// shot (1 hp; wrong-hue shots pass right through — v5-M4: no wrong-hue
// chip exists anymore),
// and they drift on a closed-form seeded path instead of a fired velocity.
// They are DROPPED by a miner hovering at ~35% playfield height, never
// aimed: contact damage behaves like a diver touch (i-frames / Aegis /
// Warp Drive dodge all apply), not like a shot, so the fair-fire aim cone
// doesn't apply — and a drop from high above can't be unfair anyway.
import { playfieldOf } from '../ui/viewport.js';
import { projectX, clampIntoField } from '../logic/playfield.js';
import { HUE_MAGENTA, HUE_CYAN, canDamage } from '../logic/hues.js';
import { mineDrift } from '../logic/mines.js';
import { sigilForHue, SIGIL_DOT } from '../logic/sigils.js';
import { explodeCapped } from '../logic/particleCap.js';

const MINE_R = 7;

/** Texture key for one mine hue; `marked` picks the colorblind sigil variant. */
export function mineTextureKey(hue, marked = false) {
  const base = `mine_${hue === HUE_CYAN ? 'c' : 'm'}`;
  return marked ? `${base}_marked` : base;
}

/** Spiked mine texture per hue (drawn once; marked variants when colorblind). */
export function buildMineTextures(scene, opts = {}) {
  const marked = opts.colorblind === true;
  for (const hue of [HUE_MAGENTA, HUE_CYAN]) {
    for (const m of marked ? [false, true] : [false]) {
      buildOneMineTexture(scene, hue, m);
    }
  }
}

function buildOneMineTexture(scene, hue, marked) {
  const key = mineTextureKey(hue, marked);
  if (scene.textures.exists(key)) return;
  {
    const s = MINE_R * 2 + 8;
    const c = s / 2;
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    // Soft halo, then 8 spikes, then the body.
    g.fillStyle(hue, 0.18);
    g.fillCircle(c, c, c);
    g.lineStyle(2, hue, 1);
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i + Math.PI / 8;
      g.lineBetween(
        c + Math.cos(a) * (MINE_R - 1), c + Math.sin(a) * (MINE_R - 1),
        c + Math.cos(a) * (MINE_R + 3), c + Math.sin(a) * (MINE_R + 3));
    }
    g.fillStyle(hue, 1);
    g.fillCircle(c, c, MINE_R);
    g.lineStyle(1.5, 0xffffff, 0.85);
    g.strokeCircle(c, c, MINE_R);
    // Dark prying light in the middle: mines read as dangerous, not loot.
    g.fillStyle(0x05010f, 1);
    g.fillCircle(c, c, 2.5);
    // v3-M11 colorblind marks: mines are hue-critical (only a matching
    // shot pops them), so the marked variant bakes the hue's sigil glyph
    // over the body — hue is never colour-only while marks are on.
    if (marked) {
      g.lineStyle(2, 0x05010f, 1);
      const sigil = sigilForHue(hue);
      if (sigil === SIGIL_DOT) {
        g.fillStyle(0xffffff, 1);
        g.fillCircle(c, c, 3.4);
        g.strokeCircle(c, c, 3.4);
      } else {
        g.fillStyle(0xffffff, 1);
        g.fillTriangle(c, c - 3.8, c - 3.4, c + 2.6, c + 3.4, c + 2.6);
        g.strokeTriangle(c, c - 3.8, c - 3.4, c + 2.6, c + 3.4, c + 2.6);
      }
    }
    g.generateTexture(key, s, s);
    g.destroy();
  }
}

export default class Mines {
  /**
   * @param {Phaser.Scene} scene
   * @param {object} [opts]
   * @param {() => number} [opts.rng=Math.random] sway-phase source; the
   *        Game injects the seeded ?seed=N mine channel so drifts replay
   */
  constructor(scene, opts = {}) {
    buildMineTextures(scene, { colorblind: scene.colorblind });
    this.scene = scene;
    this.rng = opts.rng ?? Math.random;
    /** @type {Phaser.Physics.Arcade.Group} */
    this.group = scene.physics.add.group({ runChildUpdate: false });
    /** Lifetime count of mines dropped (test seam: the demo/e2e specs
     * snapshot it to prove mines really spawn during a window). */
    this.totalSpawned = 0;
    // M12 perf audit: ONE shared pop emitter for the whole manager. The
    // old code created a NEW emitter per mine pop (an unbounded leak of
    // emitter objects on wave 8+); it is now pooled and inside the global
    // particle budget (registered in scenes/game/setup.js setupWorld).
    this.fx = scene.add.particles(0, 0, 'spark', {
      speed: { min: 40, max: 160 }, lifespan: 260,
      scale: { start: 1.2, end: 0 }, alpha: { start: 0.9, end: 0 },
      blendMode: 'ADD', emitting: false,
    }).setDepth(5);
  }

  /**
   * Drop one mine from a miner at (x, y) with the miner's hue. One seeded
   * draw (the sway phase) per drop keeps ?seed=N reproducible.
   * @returns {Phaser.Physics.Arcade.Sprite} the mine
   */
  spawn(x, y, hue) {
    // Colorblind marks on (v3-M11): mines get the sigil variant so their
    // hue is never colour-only (the texture is built by the constructor).
    const marked = this.scene.colorblind === true
      && this.scene.textures.exists(mineTextureKey(hue, true));
    const mine = this.group.get(x, y, mineTextureKey(hue, marked));
    this.totalSpawned += 1;
    /** The mine's hue — a matching-hue shot is the ONLY thing that pops it. */
    mine.hue = hue;
    /** 1 hp: destroyed by any matching hit (documented above). */
    mine.hp = 1;
    mine.isMine = true; // honest flag for tests/tools
    mine.baseX = x;
    mine.baseY = y;
    mine.phase = this.rng() * Math.PI * 2;
    mine.bornAt = this.scene.time.now;
    // Warp Drive (like enemy bullets): the dodge roll caches on FIRST
    // contact so a lingering dodged mine passes through every overlap frame.
    mine.dodgeRolled = false;
    mine.dodged = false;
    mine.setActive(true).setVisible(true);
    mine.setAlpha(1);
    mine.body.reset(x, y);
    mine.setVelocity(0, 0); // position is driven by mineDrift, not velocity
    return mine;
  }

  /**
   * Advance every mine on its closed-form drift and retire the ones that
   * have left the playfield. Call once per frame.
   */
  update() {
    const field = playfieldOf(this.scene);
    const now = this.scene.time.now;
    for (const mine of [...this.group.getChildren()]) {
      if (!mine.active) continue;
      const p = mineDrift(
        mine.baseX, mine.baseY, now - mine.bornAt, mine.phase);
      mine.setPosition(p.x, p.y);
      // Expire off-screen (bottom, or re-projected out the sides on resize).
      if (p.y > field.bottom + 16 || p.x < field.x - 24 || p.x > field.right + 24) {
        mine.destroy();
      }
    }
  }

  /** Pop a mine (matching shot or debug): tiny hue spark, then destroy. */
  destroyMine(mine) {
    if (!mine || !mine.active) return;
    this.fx.setParticleTint(mine.hue);
    explodeCapped(this.scene, this.fx, 8, mine.x, mine.y);
    mine.destroy();
  }

  /**
   * Can a bullet of `bulletHue` destroy this mine? Only an exact hue match.
   * @param {number} bulletHue
   * @param {object} mine
   */
  canDestroy(bulletHue, mine) {
    return canDamage(bulletHue, mine.hue);
  }

  /**
   * Resize safety: re-project every mine's drop column onto the new field
   * rect (the drift itself is relative to baseX, so mines never strand).
   * Only baseX is re-projected — baseY deliberately is NOT: y simply
   * continues from the drop point on the closed-form drift. The drift only
   * ever moves DOWN, and expiry reads the NEW field rect (field.bottom), so
   * a resize can only retire a mine early (bottom rose past it) or let it
   * keep drifting (bottom dropped) — there is no position where a mine can
   * be stranded off-field.
   * @param {{x: number, width: number}|null} oldField previous playfield
   * @param {{x: number, width: number}} field current playfield rect
   */
  relayout(oldField, field) {
    for (const mine of this.group.getChildren()) {
      if (!mine.active) continue;
      const x = oldField ? projectX(mine.baseX, oldField, field) : mine.baseX;
      mine.baseX = clampIntoField(x, field, 2);
    }
  }

  /** Destroy every live mine (wave-clear sweep — mines must never outlive
   * the formation that dropped them, exactly like the enemy-bullet sweep). */
  sweep() {
    for (const mine of [...this.group.getChildren()]) {
      if (mine.active) mine.destroy();
    }
  }

  /** Positions of all live mines (autopilot threat input in demo mode). */
  positions() {
    return this.group
      .getChildren()
      .filter((m) => m.active)
      .map((m) => ({ x: m.x, y: m.y }));
  }
}