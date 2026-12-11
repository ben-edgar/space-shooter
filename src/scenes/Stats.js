// Stats screen (v3-M10): the career readout — runs played, best wave,
// bosses beaten (one line per boss of the rotation), the favourite ship
// (most-played hull) and the best hue chain ever. Every number reads the
// save's `stats` block + `bestChain` (src/logic/save.js — plain counts,
// sanitised on load, folded in by recordRunResult at every run end).
// Reached from the Title (T key or the STATS button); ESC/H/tap BACK return
// to the Title (and booting it standalone with ?scene=Stats still has a
// way back — no dead ends).
/* global Phaser */
import { initSfx } from '../audio/Sfx.js';
import { initMusic, setTrack } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { wireFullscreen } from '../ui/fullscreen.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
import { neonText } from '../ui/neonText.js';
import { loadSave } from '../logic/save.js';
import { SHIPS, shipById } from '../logic/ships.js';
import { BOSS_ROTATION, BOSS_DEFS } from '../logic/bosses.js';
import Starfield from '../entities/Starfield.js';
// v5-M15: guarded transition + button hover/press feel.
import { changeScene } from '../ui/sceneFlow.js';
import { wireButtonFeel } from '../ui/menuButton.js';

const DEPTH = 26;

/** window.localStorage when usable, else null (headless, private mode). */
function browserStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Touching localStorage can throw in some privacy modes.
  }
  return null;
}

/**
 * The favourite ship: the hull with the most recorded plays (STATS screen's
 * "most-played"). Ties and zero-play histories fall back to the starter —
 * a fresh save shows WHISPER, never a blank.
 * @param {Object<string, number>} shipPlays stats.ships
 * @returns {string} a ship id
 */
export function favoriteShipId(shipPlays) {
  let bestId = null;
  let bestCount = 0;
  for (const s of SHIPS) {
    const n = shipPlays?.[s.id] ?? 0;
    if (n > bestCount) {
      bestCount = n;
      bestId = s.id;
    }
  }
  return bestId ?? SHIPS[0].id;
}

export default class Stats extends Phaser.Scene {
  constructor() { super('Stats'); }

  create() {
    initSfx();
    initMusic();
    setTrack(trackForScene('Stats'));
    this.touch = isTouchDevice();
    this.save = loadSave(browserStorage());

    this.starfield = new Starfield(this);

    this.title = neonText(this, 0, 0, 'STATS', {
      fontSize: '34px', color: '#eafeff', glow: '#ff2bd6', edge: '#22e6ff',
      outer: 8, depth: DEPTH,
    });

    const labelStyle = {
      fontFamily: 'monospace', fontSize: '16px', fontStyle: 'bold',
      color: '#9aa0b4',
    };
    const valueStyle = {
      fontFamily: 'monospace', fontSize: '16px', fontStyle: 'bold',
      color: '#ffffff',
    };

    // The five readouts (DESIGN v3-M10): runs, best wave, the three boss
    // counts, the favourite ship and the best chain. e2e seams: the row
    // objects keyed by metric (this.rows.runsText etc.).
    const stats = this.save.stats;
    this.rows = {};
    const addRow = (key, label) => {
      const labelObj = this.add.text(0, 0, label, labelStyle)
        .setOrigin(0, 0.5).setDepth(DEPTH);
      const valueObj = this.add.text(0, 0, '', valueStyle)
        .setOrigin(1, 0.5).setDepth(DEPTH);
      this.rows[`${key}Text`] = valueObj;
      this.rows[key] = { labelObj, valueObj };
      return valueObj;
    };
    addRow('runs', 'RUNS PLAYED').setText(String(stats.runs));
    addRow('bestWave', 'BEST WAVE').setText(String(stats.bestWave));
    for (const id of BOSS_ROTATION) {
      addRow(`boss_${id}`, `BEAT ${BOSS_DEFS[id].name}`)
        .setText(String(stats.bosses?.[id] ?? 0));
    }
    const fav = shipById(favoriteShipId(stats.ships));
    addRow('favShip', 'FAVOURITE SHIP').setText(fav.name.toUpperCase());
    addRow('bestChain', 'BEST CHAIN').setText(`\u00d7${this.save.bestChain}`);

    // BACK (Esc/H or tap) — the Title is always one key away.
    this.backHit = this.add.zone(0, 0, 220, 48).setDepth(DEPTH + 2)
      .setInteractive({ useHandCursor: true });
    this.backLabel = this.add.text(0, 0,
      this.touch ? 'TAP BACK / TITLE' : 'H / ESC  BACK TO TITLE', {
        fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(DEPTH).setInteractive({ useHandCursor: true });
    this.backHit.on('pointerdown', () => this.goBack());
    this.backLabel.on('pointerdown', () => this.goBack());
    // v5-M15: hover/press + the soft uiClick on BACK.
    wireButtonFeel(this, [this.backLabel, this.backHit]);

    wireMuteToggle(this);
    wireFullscreen(this);
    this.keys = this.input.keyboard.addKeys({
      esc: 'ESC', h: 'H',
    });

    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());
  }

  /** Back to the hub. */
  goBack() {
    changeScene(this, 'Title');
  }

  /** Place everything against the base rect; re-run on every resize. */
  layoutViewport() {
    const base = baseOf(this);
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 200);
    const rows = Object.values(this.rows).filter((r) => r.labelObj);
    // v5-M8: the rotation grew to EIGHT bosses (12 rows) — the tighter
    // pitch and earlier start keep the last row clear of the BACK
    // button at y + 800.
    rows.forEach((row, i) => {
      const y = base.y + 285 + i * 44;
      row.labelObj.setPosition(base.x + 40, y);
      row.valueObj.setPosition(base.right - 40, y);
    });
    this.backHit.setPosition(base.cx, base.y + 800);
    this.backLabel.setPosition(base.cx, base.y + 800);
  }

  update() {
    this.starfield.update(this.time.now);
    const JD = Phaser.Input.Keyboard.JustDown;
    if (JD(this.keys.esc) || JD(this.keys.h)) this.goBack();
  }
}