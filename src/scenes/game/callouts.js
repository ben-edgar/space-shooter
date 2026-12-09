// v4-M7 first-encounter enemy callouts (DESIGN.md "v4-M7"): the first time
// this RUN's save meets a type that needs explaining (flinker / guardian /
// miner / first elite — src/logic/callouts.js owns the table), a short
// label pops over the enemy for CALLOUT_MS, ONE AT A TIME. The met list
// (`metEnemies`, rides the v3 save) is marked and persisted the moment a
// type is queued, so a run quit mid-callout never re-shows it.
//
// Suppression (all decided BEFORE anything is marked or shown):
//  - attract backdrop and ?demo=1 never queue, show or mark;
//  - the first-run tutorial never shows one (wave 1 fields starters only
//    anyway — this is the belt to the starters' braces).
//
// e2e seams: scene.calloutQueue (array of {key, x, y, hue} waiting),
// scene.calloutSeen (Set of ids marked this run), scene.enemyCallout (the
// live {key, text, ...} or null).
import { loadSave, saveGame } from '../../logic/save.js';
import {
  CALLOUT_MS, calloutKeyFor, isMet, markMet, enemyLineFor,
} from '../../logic/callouts.js';
import { clamp } from '../../logic/layout.js';
import { playfieldOf } from '../../ui/viewport.js';
import { browserStorage } from './storage.js';

// Visual tuning: the label rides ABOVE its enemy (which it follows while
// alive), on its own dimmed panel, above every gameplay layer but below
// the pause/card overlays (depth 20).
const DEPTH = 16;
const Y_ABOVE_ENEMY = 46;
/** The label stays inside the playfield, never climbing into the HUD band
 *  (score/lives/wave/shards occupy the top ~80px of the field) nor past
 *  the ship's row. */
const HUD_BAND = 100;

/**
 * Note one freshly spawned formation (called from wave.js right after a
 * successful spawnFormation): queue + persist the callout for every type
 * in it the save has NOT met yet. Cheap — one load per formation spawn,
 * one write only when something new landed.
 * @param {import('../Game.js').default} scene
 */
export function noteFormationSpawned(scene) {
  // Attract/demo never mark or show; neither does the tutorial.
  if (scene.attract || scene.demo) return;
  if (scene.tutorial && scene.tutorial.active) return;
  const storage = browserStorage();
  const save = loadSave(storage);
  let met = save.metEnemies;
  let dirty = false;
  for (const enemy of scene.enemies.group.getChildren()) {
    if (!enemy.active) continue;
    const key = calloutKeyFor(enemy.type, enemy.elite);
    if (!key || isMet(met, key) || scene.calloutSeen.has(key)) continue;
    met = markMet(met, key);
    scene.calloutSeen.add(key);
    // The label follows the enemy while it lives; x/y/hue here are its
    // frozen position + hue if it dies before its turn comes up.
    scene.calloutQueue.push({
      key, x: enemy.x, y: enemy.y, hue: enemy.hue, enemy,
    });
    dirty = true;
  }
  if (dirty) {
    save.metEnemies = met;
    saveGame(storage, save);
  }
}

/**
 * Advance the callout: expire the live one when its 2.2 s are up, keep it
 * pinned over its enemy, and start the next queued entry when free (ONE AT
 * A TIME). Called every frame from Game.update.
 * @param {import('../Game.js').default} scene
 * @param {number} time scene time in ms
 */
export function tickCallouts(scene, time) {
  const cur = scene.enemyCallout;
  if (cur) {
    if (time >= cur.until) {
      destroyCallout(scene);
    } else {
      // Follow the enemy while it lives; freeze at the last live position
      // once it is gone (a killed-before-shown callout still explains).
      if (cur.entry.enemy && cur.entry.enemy.active) {
        cur.entry.x = cur.entry.enemy.x;
        cur.entry.y = cur.entry.enemy.y;
      }
      placeCallout(scene, cur);
    }
  }
  if (!scene.enemyCallout && scene.calloutQueue.length > 0) {
    showNextCallout(scene, time);
  }
}

/** Pop the next queued entry into the live callout (queue order). */
function showNextCallout(scene, time) {
  const entry = scene.calloutQueue.shift();
  const text = enemyLineFor(entry.key);
  if (!text) return; // unknown key: drop it silently (sanitization says no)
  const label = scene.add.text(0, 0, text, {
    fontFamily: 'monospace', fontSize: '12px', fontStyle: 'bold',
    color: '#eafeff',
  }).setOrigin(0.5).setDepth(DEPTH + 1);
  const panel = scene.add.rectangle(0, 0, label.width + 20, 28, 0x05010f, 0.85)
    .setStrokeStyle(1, entry.hue ?? 0xffffff, 0.9).setDepth(DEPTH);
  scene.enemyCallout = {
    key: entry.key, text, entry, label, panel, until: time + CALLOUT_MS,
  };
  placeCallout(scene, scene.enemyCallout);
}

/** Re-position the live callout over its (frozen) position, screen-clamped. */
function placeCallout(scene, cur) {
  const field = playfieldOf(scene);
  const half = cur.panel.width / 2 + 8;
  const x = clamp(cur.entry.x, half, Math.max(half, scene.scale.width - half));
  const y = clamp(cur.entry.y - Y_ABOVE_ENEMY,
    field.y + HUD_BAND, field.y + field.height - 60);
  cur.panel.setPosition(x, y);
  cur.label.setPosition(x, y);
}

/** Tear the live callout's display objects down (idempotent). */
export function destroyCallout(scene) {
  const cur = scene.enemyCallout;
  if (!cur) return;
  if (cur.label && !cur.label.destroyed) cur.label.destroy();
  if (cur.panel && !cur.panel.destroyed) cur.panel.destroy();
  scene.enemyCallout = null;
}