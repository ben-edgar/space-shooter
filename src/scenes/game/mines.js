// Mine combat (v3 M5): player-shot vs mine and mine-vs-ship handlers.
// Mines are hue-colored destructible entities (NOT enemy bullets — see
// src/entities/Mines.js for the documented choice): a MATCHING-hue shot
// pops them, a wrong-hue shot passes straight through with no effect. Mine contact damage is not a "shot": it goes
// through the same gates as an enemy-bullet touch — god mode, respawn
// i-frames, Warp Drive dodge (rolled once, cached on the mine) and Aegis.
import { rollDodge } from '../../logic/dodge.js';
import { consumeAegis, hitPlayer } from './hits.js';
import { noteBulletTouched } from './chain.js';

/**
 * Player bullet vs mine: matching hue destroys the mine (the bullet is
 * consumed unless it has Piercing budget left — piercing treats mines like
 * any other pierceable target); wrong hue passes through silently.
 * @param {import('../Game.js').default} scene
 */
export function onBulletHitMine(scene, bullet, mine) {
  if (scene.stoppingAt !== null) return;
  // v5-M10: a GLANCE bolt is pure feedback — it passes through mines too
  // (it may never pop one or consume a shot's pierce budget).
  if (bullet.glanced) return;
  if (!bullet.active || !mine.active) return;
  // v3-M7 hue chain: the bullet touched a mine — its volley never fizzles
  // (matching OR pass-through: the shot met something).
  noteBulletTouched(scene, bullet);
  if (bullet.hitSet && bullet.hitSet.has(mine)) return;
  if (!scene.mines.canDestroy(bullet.hue, mine)) return; // pass through
  scene.mines.destroyMine(mine);
  if (bullet.pierceLeft > 0) {
    bullet.hitSet.add(mine);
    bullet.pierceLeft -= 1;
    bullet.pierceUsed = (bullet.pierceUsed ?? 0) + 1;
  } else {
    bullet.destroy();
  }
}

/**
 * Mine vs ship: the mine pops and the ship is hit — unless god mode,
 * respawn i-frames or an Aegis charge blocks it (Aegis consumed, ship
 * unharmed). Warp Drive's dodge rolls ONCE per mine on first contact and a
 * dodged mine passes harmlessly through forever (same contract as enemy
 * bullets). (overlap(group, sprite) delivers the sprite first.)
 * @param {import('../Game.js').default} scene
 */
export function onMineHitPlayer(scene, _sprite, mine) {
  if (!mine || !mine.active) return;
  if (scene.player.dead || scene.stoppingAt !== null) return;
  if (scene.god || scene.time.now < scene.invulnUntil) return;
  if (!mine.dodgeRolled && (scene.runEffects.dodgeChance ?? 0) > 0) {
    mine.dodgeRolled = true;
    mine.dodged = rollDodge(scene.runEffects.dodgeChance ?? 0);
    if (mine.dodged) {
      scene.tweens.add({ targets: mine, alpha: 0.25, duration: 120, yoyo: true });
    }
  }
  if (mine.dodged === true) return; // a dodged mine passes through
  scene.mines.destroyMine(mine);
  if (consumeAegis(scene)) return;
  hitPlayer(scene);
}