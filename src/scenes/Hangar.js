// Hangar (v2 M8): the shop between runs — reached from the Title (H key or
// the HANGAR button) and from Game Over (H key or tap). Three tabs:
// SHIPS (unlock/equip with shards), UPGRADES (the four permanent tracks)
// and COSMETICS (colors / trails / explosions). Every purchase runs through
// the pure transitions in src/logic/hangar.js and is persisted immediately
// with save.js saveGame; the shard balance is always shown top-right.
//
// Keyboard: 1/2/3 (or Tab) switch tabs, arrows move the cursor, SPACE acts
// on the cursor (buy / equip), ENTER launches a run with the equipped ship,
// H or Escape leaves to the Title. Touch: everything is a tap target ≥44px
// (tab headers, rows, swatches, LAUNCH, BACK).
//
// e2e seams: this.save, this.tab, this.cursor, this.rows (per-tab entry
// objects with .hit zones), this.tabHits, this.balanceText, launchHit,
// backHit, flashText.
/* global Phaser */
import { initSfx, playSfx } from '../audio/Sfx.js';
import { setVolume } from '../audio/Sfx.js';
import { initMusic, setTrack } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { volumeFor } from '../logic/settings.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { wireFullscreen } from '../ui/fullscreen.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
import { neonText } from '../ui/neonText.js';
import { SHIPS } from '../logic/ships.js';
import {
  MENU_PAGE_SIZE, pageCount, followPage, pageRange, onVisiblePage,
} from '../logic/pagination.js';
import {
  PERM_TRACKS, COSMETICS, nextTierPrice,
} from '../logic/shop.js';
import { loadSave, saveGame } from '../logic/save.js';
import { buyShip, equipShip, buyPerm, buyCosmetic, equipCosmetic } from '../logic/hangar.js';
import { missionById } from '../logic/missions.js';
import Starfield from '../entities/Starfield.js';
import { buildShipTextures, SHIP_DRAW } from '../entities/shipTextures.js';
import { buildRingTexture } from '../entities/Player.js';
// v5-M15: guarded transitions + button hover/press feel.
import { changeScene } from '../ui/sceneFlow.js';
import { wireButtonFeel } from '../ui/menuButton.js';

const DEPTH = 26;
const FLASH_MS = 1400;

/** Cosmetic catalog ids per category, in display order. */
const COS_CATEGORIES = ['color', 'trail', 'boom'];
const COS_LABELS = { color: 'COLOR', trail: 'TRAIL', boom: 'EXPLOSION' };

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
 * Draw one cosmetic's preview swatch (44x44, code-drawn): color squares,
 * representative trail dots/lines and boom bursts. Built once per catalog id.
 * @param {Phaser.Scene} scene
 * @param {object} c a COSMETICS entry
 */
export function buildCosmeticSwatch(scene, c) {
  const key = `cs_${c.id}`;
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  const s = 44;
  const m = s / 2;
  const W = 0xffffff;
  if (c.category === 'color') {
    if (c.id === 'color.neon') {
      // The default look: the two game hues side by side.
      g.fillStyle(0xff2bd6, 1);
      g.fillRoundedRect(4, 4, 17, 36, 4);
      g.fillStyle(0x22e6ff, 1);
      g.fillRoundedRect(23, 4, 17, 36, 4);
    } else {
      g.fillStyle(c.hex ?? W, 1);
      g.fillRoundedRect(4, 4, 36, 36, 6);
    }
  } else {
    switch (c.id) {
      case 'trail.dot':
        g.fillStyle(W, 1);
        g.fillCircle(m, m, 5);
        break;
      case 'trail.ribbon':
        g.fillStyle(W, 1);
        g.fillRoundedRect(m - 3, 4, 6, 36, 3);
        break;
      case 'trail.sparks':
        g.fillStyle(W, 1);
        for (const [dx, dy] of [[-10, -9], [9, -4], [-4, 10], [10, 8]]) {
          g.fillCircle(m + dx, m + dy, 3);
        }
        break;
      case 'trail.plasma':
        g.fillStyle(W, 0.22);
        g.fillCircle(m, m, 17);
        g.fillStyle(W, 0.5);
        g.fillCircle(m, m, 10);
        g.fillStyle(W, 1);
        g.fillCircle(m, m, 5);
        break;
      case 'boom.burst':
        g.fillStyle(W, 1);
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i;
          g.fillCircle(m + Math.cos(a) * 11, m + Math.sin(a) * 11, 3);
        }
        g.fillCircle(m, m, 4);
        break;
      case 'boom.ring':
        g.lineStyle(3, W, 1);
        g.strokeCircle(m, m, 14);
        break;
      case 'boom.shatter':
        g.lineStyle(2, W, 1);
        g.lineBetween(m - 14, m - 6, m - 2, m + 2);
        g.lineBetween(m + 4, m - 14, m + 12, m - 2);
        g.lineBetween(m - 8, m + 12, m + 6, m + 8);
        break;
      case 'boom.supernova':
        g.fillStyle(W, 1);
        g.fillCircle(m, m, 6);
        g.lineStyle(2, W, 0.9);
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI / 4) * i;
          g.lineBetween(
            m + Math.cos(a) * 9, m + Math.sin(a) * 9,
            m + Math.cos(a) * 18, m + Math.sin(a) * 18);
        }
        break;
      default:
        g.fillStyle(W, 1);
        g.fillCircle(m, m, 5);
    }
  }
  g.generateTexture(key, s, s);
  g.destroy();
}

export default class Hangar extends Phaser.Scene {
  constructor() { super('Hangar'); }

  create(data) {
    initSfx();
    // v3-M9: menu track under the hangar.
    initMusic();
    setTrack(trackForScene('Hangar'));
    this.touch = isTouchDevice();
    this.storage = browserStorage();
    this.save = loadSave(this.storage);
    // M10: the saved volume scales the sound bank (applies to this screen's
    // blips/purchases and everything after).
    setVolume(volumeFor(this.save));

    // The Title may still run the attract backdrop underneath: stop it now
    // so only the Hangar renders (same discipline as ShipSelect).
    if (this.scene.isActive('Game')) this.scene.stop('Game');

    this.starfield = new Starfield(this);
    buildShipTextures(this);
    buildRingTexture(this);
    for (const c of COSMETICS) buildCosmeticSwatch(this, c);

    this.title = neonText(this, 0, 0, 'HANGAR', {
      fontSize: '34px', color: '#eafeff', glow: '#ff2bd6', edge: '#22e6ff',
      outer: 8, depth: DEPTH,
    });

    // Balance: always visible, top-right (the shop's one constant).
    this.balanceText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '18px', fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(1, 0).setDepth(DEPTH);

    // Tab headers: four equal slots; the active one lights up (v3-M10 adds
    // the MISSIONS tab).
    this.tabHits = [];
    this.tabLabels = ['1 SHIPS', '2 UPGRADES', '3 COSMETICS',
      '4 MISSIONS'].map((label, i) => {
      const text = this.add.text(0, 0, label, {
        fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold',
        color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(DEPTH);
      const hit = this.add.zone(0, 0, 10, 10).setDepth(DEPTH + 1)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => this.setTab(i));
      // v5-M15: the label lifts on hover/press (the tab blip already covers
      // the click sound — no second uiClick on top).
      wireButtonFeel(this, [text, hit], { click: false });
      this.tabHits.push(hit);
      return text;
    });
    const tabUnderline = this.add.rectangle(0, 0, 120, 3, 0x22e6ff)
      .setDepth(DEPTH);
    this.tabUnderline = tabUnderline;
    // v3-M10: the number of tabs (the layout and the Tab cycle share it).
    this.tabCount = 4;

    this.prompt = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '12px', color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(DEPTH);

    // Cursor highlight: rides the active row/cell of the current tab.
    this.cursorRing = this.add.rectangle(0, 0, 10, 10)
      .setFillStyle(0x22e6ff, 0.08)
      .setStrokeStyle(2, 0x22e6ff, 0.9)
      .setDepth(DEPTH);

    // LAUNCH + BACK.
    this.launchButton = neonText(this, 0, 0, 'LAUNCH', {
      fontSize: '28px', color: '#d9fbff', glow: '#22e6ff', outer: 8,
      depth: DEPTH,
    });
    this.launchHit = this.add.zone(0, 0, 240, 60).setDepth(DEPTH + 2)
      .setInteractive({ useHandCursor: true });
    this.launchHit.on('pointerdown', () => this.launch());
    this.backHit = this.add.zone(0, 0, 200, 48).setDepth(DEPTH + 2)
      .setInteractive({ useHandCursor: true });
    this.backLabel = this.add.text(0, 0, this.touch ? 'TAP BACK / TITLE' : 'H / ESC  BACK TO TITLE', {
      fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(DEPTH).setInteractive({ useHandCursor: true });
    this.backHit.on('pointerdown', () => this.goBack());
    this.backLabel.on('pointerdown', () => this.goBack());
    // v5-M15: hover/press + the soft uiClick on LAUNCH and BACK (LAUNCH's
    // own upgradePick chime would muddy the click, so it stays silent).
    wireButtonFeel(this, [this.launchHit], { click: false });
    wireButtonFeel(this, [this.backLabel, this.backHit]);

    // Flash message (denied purchase / already equipped).
    this.flashText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold',
      color: '#ffd23f', stroke: '#05010f', strokeThickness: 4,
    }).setOrigin(0.5).setDepth(DEPTH + 3).setAlpha(0).setVisible(false);
    this.flashTimer = null;

    wireMuteToggle(this);
    wireFullscreen(this);

    this.keys = this.input.keyboard.addKeys({
      one: 'ONE', two: 'TWO', three: 'THREE', four: 'FOUR',
      tab: 'TAB', left: 'LEFT', right: 'RIGHT', up: 'UP', down: 'DOWN',
      pageUp: 'PAGEUP', pageDown: 'PAGEDOWN',
      space: 'SPACE', enter: 'ENTER', esc: 'ESC', h: 'H',
    });

    // Cursor state: one index per 1-D tab, a {group, index} pair for the
    // cosmetics grid.
    this.cursor = { 0: 0, 1: 0, 2: { group: 0, index: 0 }, 3: 0 };
    this.tab = 0;
    // v5-M9: the SHIPS tab pages nine hulls four rows at a time; the page
    // follows the cursor (arrows walk all nine, ‹ › jump pages, and
    // PageUp/PageDown do the same on keyboard).
    this.shipPage = 0;
    this.shipPagerPrev = this.add.text(0, 0, '‹', {
      fontFamily: 'monospace', fontSize: '30px', color: '#22e6ff',
      fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(DEPTH + 1);
    this.shipPagerNext = this.add.text(0, 0, '›', {
      fontFamily: 'monospace', fontSize: '30px', color: '#22e6ff',
      fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(DEPTH + 1);
    this.shipPagerLabel = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(DEPTH + 1);
    this.shipPagerPrevHit = this.add.zone(0, 0, 64, 44).setDepth(DEPTH + 2)
      .setInteractive({ useHandCursor: true });
    this.shipPagerNextHit = this.add.zone(0, 0, 64, 44).setDepth(DEPTH + 2)
      .setInteractive({ useHandCursor: true });
    this.shipPagerPrevHit.on('pointerdown', () => this.moveShipPage(-1));
    this.shipPagerNextHit.on('pointerdown', () => this.moveShipPage(1));
    wireButtonFeel(this, [this.shipPagerPrev, this.shipPagerPrevHit],
      { click: false });
    wireButtonFeel(this, [this.shipPagerNext, this.shipPagerNextHit],
      { click: false });
    /** Actionable row/cell entries of the current tab. */
    this.rows = [];
    /** Static group labels of the cosmetics tab. */
    this.groupLabels = [];

    this.layoutViewport();
    onViewportResize(this, () => {
      this.layoutViewport();
      this.layoutRows(); // rows/cells follow the new base rect
    });
    this.setTab(0);

    // v3-M10: a run that FINISHED missions on its way here (GameOver's H
    // hands the completions over) lands on the MISSIONS tab with the
    // claim flash — the rewards are already banked in the save.
    const completions = data && Array.isArray(data.completedMissions)
      ? data.completedMissions.filter((m) => m && typeof m.reward === 'number')
      : [];
    if (completions.length > 0) {
      this.setTab(3);
      const total = completions.reduce((s, m) => s + m.reward, 0);
      this.flash(`MISSION COMPLETE — +${total} ◆ BANKED`);
    }

    this.events.once('shutdown', () => {
      if (this.flashTimer) this.flashTimer.remove(false);
    });
  }

  // --- navigation ------------------------------------------------------------

  /** Switch to a tab (0 ships, 1 upgrades, 2 cosmetics, 3 missions). */
  setTab(i) {
    if (i === this.tab && this.rows.length > 0) return;
    this.tab = i;
    playSfx('waveStart'); // blip: tab moved
    this.buildContent();
  }

  /** Leave to the Title (the hub; GameOver re-folds its run, so never there). */
  goBack() {
    changeScene(this, 'Title');
  }

  /** Start a run with the equipped ship. */
  launch() {
    playSfx('upgradePick');
    changeScene(this, 'Game', { shipId: this.save.equippedShip });
  }

  // --- cursor / acting ---------------------------------------------------------

  /** Entries of the current tab. */
  get entries() {
    return this.rows;
  }

  /** Move the cursor by delta within a 1-D tab (ships/upgrades, clamped). */
  move(delta) {
    this.cursor[this.tab] = Phaser.Math.Clamp(
      this.cursor[this.tab] + delta, 0, this.rows.length - 1);
    // v5-M9: on the SHIPS tab the visible page follows the cursor, so the
    // arrows walk all nine hulls across pages — and the rows RE-LAYOUT so
    // the new page's rows actually appear (refresh alone repaints status).
    if (this.tab === 0) {
      const page = followPage(this.cursor[0], MENU_PAGE_SIZE, SHIPS.length);
      const changed = page !== this.shipPage;
      this.shipPage = page;
      // The rows RE-LAYOUT when the page turns (refresh alone repaints
      // statuses; without this the new page's rows never appear).
      if (changed) this.layoutRows();
    }
    playSfx('waveStart');
    this.refresh();
  }

  /**
   * v5-M9 SHIPS tab: jump ‹ › one page (the cursor rides the page's first
   * row). No-op on other tabs or at the ends.
   * @param {number} dir -1 back, +1 forward
   */
  moveShipPage(dir) {
    if (this.tab !== 0) return;
    const pages = pageCount(SHIPS.length, MENU_PAGE_SIZE);
    const next = Phaser.Math.Clamp(this.shipPage + dir, 0, pages - 1);
    if (next === this.shipPage) return;
    this.shipPage = next;
    const { from } = pageRange(this.shipPage, MENU_PAGE_SIZE, SHIPS.length);
    this.cursor[0] = from;
    playSfx('waveStart');
    this.layoutRows();
    this.refresh();
  }

  /** Cosmetics: move along the current group's swatch row (clamped). */
  moveInGroup(delta) {
    const cells = this.rows.filter((r) => r.group === this.cursor[2].group);
    this.cursor[2].index = Phaser.Math.Clamp(
      this.cursor[2].index + delta, 0, cells.length - 1);
    playSfx('waveStart');
    this.refresh();
  }

  /** Cosmetics: switch group by delta (0..2), clamping the column index. */
  moveGroup(delta) {
    this.cursor[2].group = Phaser.Math.Clamp(
      this.cursor[2].group + delta, 0, COS_CATEGORIES.length - 1);
    const cells = this.rows.filter((r) => r.group === this.cursor[2].group);
    this.cursor[2].index = Phaser.Math.Clamp(this.cursor[2].index, 0, cells.length - 1);
    playSfx('waveStart');
    this.refresh();
  }

  /** The row/cell object under the cursor (or null). */
  currentEntry() {
    if (this.tab === 2) {
      const cells = this.rows.filter(
        (r) => r.group === this.cursor[2].group);
      return cells[this.cursor[2].index] ?? null;
    }
    return this.rows[this.cursor[this.tab]] ?? null;
  }

  /** Tap on an entry: move the cursor onto it AND act (one tap, one job). */
  tapEntry(entry) {
    if (!entry) return;
    if (entry.group !== undefined && this.tab === 2) {
      this.cursor[2].group = entry.group;
      this.cursor[2].index = entry.indexInGroup;
    } else {
      this.cursor[this.tab] = entry.index;
    }
    this.act();
  }

  /** SPACE / tap on the cursor entry: buy or equip, with sounds + saves.
   * The MISSIONS tab (3) has nothing to act on — missions complete by
   * playing, not by tapping — so the tap only rides the cursor there. */
  act() {
    const entry = this.currentEntry();
    if (!entry) return;
    if (this.tab === 0) this.actShip(entry);
    else if (this.tab === 1) this.actPerm(entry);
    else if (this.tab === 3) return;
    else this.actCosmetic(entry);
  }

  /** Ship row: locked → BUY (purchase unlocks + equips); unlocked → equip. */
  actShip(entry) {
    const ship = entry.ship;
    const unlocked = this.save.unlockedShips.includes(ship.id);
    if (!unlocked) {
      const next = buyShip(this.save, ship.id);
      if (!next) {
        this.flash(`NEED ${Math.max(0, ship.price - this.save.shards)} ◆ MORE`);
        playSfx('denied');
        return;
      }
      this.applySave(next);
      playSfx('purchase');
      return;
    }
    if (this.save.equippedShip === ship.id) {
      this.flash('ALREADY EQUIPPED');
      playSfx('waveStart');
      return;
    }
    const next = equipShip(this.save, ship.id);
    if (!next) {
      playSfx('denied');
      return;
    }
    this.applySave(next);
    playSfx('upgradePick');
  }

  /** Upgrade row: buy the next tier (MAX rows just deny). */
  actPerm(entry) {
    const next = buyPerm(this.save, entry.track.id);
    if (!next) {
      const tier = this.save.perm[entry.track.id] ?? 0;
      if (nextTierPrice(entry.track.id, tier) === null) {
        this.flash('MAXED OUT');
      } else {
        this.flash(`NEED ${Math.max(0, nextTierPrice(entry.track.id, tier) - this.save.shards)} ◆ MORE`);
      }
      playSfx('denied');
      return;
    }
    this.applySave(next);
    playSfx('purchase');
  }

  /** Cosmetic cell: equipped → nothing; owned → equip; else → buy+equip. */
  actCosmetic(entry) {
    const c = entry.cosmetic;
    const owned = this.save.ownedCosmetics.includes(c.id);
    if (this.save.equippedCosmetics[c.category] === c.id) {
      this.flash('EQUIPPED');
      playSfx('waveStart');
      return;
    }
    const next = owned
      ? equipCosmetic(this.save, c.category, c.id)
      : buyCosmetic(this.save, c.id);
    if (!next) {
      this.flash(owned ? 'CANNOT EQUIP' : `NEED ${Math.max(0, c.price - this.save.shards)} ◆ MORE`);
      playSfx('denied');
      return;
    }
    this.applySave(next);
    playSfx('purchase');
  }

  /** Persist a new save from a purchase/equip and rebuild the tab. */
  applySave(next) {
    this.save = next;
    const ok = saveGame(this.storage, next);
    if (!ok) {
      // Storage refused the write (quota, private mode, newer-version save):
      // the UI would otherwise advertise a purchase that won't survive a
      // reload — say so loudly.
      this.flash('WARNING: SAVE FAILED — NOT PERSISTED');
      playSfx('denied');
    }
    this.refreshBalance();
    this.buildContent();
  }

  /** Show a flash message for a moment (rate-safe). */
  flash(message) {
    if (this.flashTimer) this.flashTimer.remove(false);
    this.flashText.setText(message).setVisible(true).setAlpha(1);
    const base = baseOf(this);
    this.flashText.setPosition(base.cx, base.y + 762);
    this.flashTimer = this.time.delayedCall(FLASH_MS, () => {
      this.flashTimer = null;
      this.tweens.add({
        targets: this.flashText,
        alpha: 0,
        duration: 300,
        onComplete: () => this.flashText.setVisible(false),
      });
    });
  }

  /** Repaint the shard balance (◆ n). */
  refreshBalance() {
    this.balanceText.setText(`◆ ${this.save.shards}`);
  }

  // --- content -----------------------------------------------------------------

  /**
   * Rebuild the current tab's rows against the base rect. Destroys the
   * previous rows first; called on tab switch, after purchases and on
   * resize, so rows are ALWAYS laid out and in sync with the save.
   */
  buildContent() {
    for (const row of this.rows) {
      for (const obj of row.objects) obj.destroy();
    }
    for (const { label } of this.groupLabels) label.destroy();
    this.rows = [];
    this.groupLabels = [];
    if (this.tab === 0) this.buildShipRows();
    else if (this.tab === 1) this.buildPermRows();
    else if (this.tab === 3) this.buildMissionRows();
    else this.buildCosmeticCells();
    this.layoutRows(); // place against the base rect BEFORE the ring rides one
    this.refresh();
  }

  /** Shared row scaffolding: highlight-free objects + a ≥44px tap zone. */
  addRow(objects, entry) {
    const base = baseOf(this);
    const row = { ...entry, objects, index: this.rows.length };
    const hit = this.add.zone(0, 0, base.width - 32, 10).setDepth(DEPTH + 1)
      .setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => this.tapEntry(row));
    // v5-M15: rows lift on hover/press; the buy/equip chime is the click.
    wireButtonFeel(this, [hit], { click: false });
    row.hit = hit;
    row.objects.push(hit);
    this.rows.push(row);
    return row;
  }

  /** SHIPS tab: one row per ship — hull, name/desc, status, BUY tag. */
  buildShipRows() {
    for (const ship of SHIPS) {
      const draw = SHIP_DRAW[ship.id];
      const sprite = this.add.image(0, 0, draw.key).setDepth(DEPTH + 1);
      if (draw.tintable) sprite.setTint(0xff2bd6);
      const name = this.add.text(0, 0, ship.name.toUpperCase(), {
        fontFamily: 'monospace', fontSize: '16px', fontStyle: 'bold',
        color: '#ffffff',
      }).setOrigin(0, 0.5).setDepth(DEPTH + 1);
      const desc = this.add.text(0, 0, ship.desc, {
        fontFamily: 'monospace', fontSize: '11px', color: '#9aa0b4',
      }).setOrigin(0, 0.5).setDepth(DEPTH + 1);
      const status = this.add.text(0, 0, '', {
        fontFamily: 'monospace', fontSize: '13px', fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(1, 0.5).setDepth(DEPTH + 1);
      const row = this.addRow([sprite, name, desc, status], { ship });
      row.sprite = sprite;
      row.name = name;
      row.desc = desc;
      row.status = status;
    }
  }

  /** UPGRADES tab: one row per perm track — name, desc, tier pips, price. */
  buildPermRows() {
    for (const track of PERM_TRACKS) {
      const name = this.add.text(0, 0, track.name.toUpperCase(), {
        fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold',
        color: '#ffffff',
      }).setOrigin(0, 0.5).setDepth(DEPTH + 1);
      const desc = this.add.text(0, 0, track.desc, {
        fontFamily: 'monospace', fontSize: '11px', color: '#9aa0b4',
      }).setOrigin(0, 0.5).setDepth(DEPTH + 1);
      const pips = this.add.text(0, 0, '', {
        fontFamily: 'monospace', fontSize: '15px', color: '#22e6ff',
      }).setOrigin(0, 0.5).setDepth(DEPTH + 1);
      const status = this.add.text(0, 0, '', {
        fontFamily: 'monospace', fontSize: '13px', fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(1, 0.5).setDepth(DEPTH + 1);
      const row = this.addRow([name, desc, pips, status], { track });
      row.name = name;
      row.desc = desc;
      row.pips = pips;
      row.status = status;
    }
  }

  /**
   * MISSIONS tab (v3-M10): the three ACTIVE missions — text, a progress
   * bar with the percent, and the shard reward. Non-interactive apart from
   * the cursor (nothing to buy here); completed missions never appear (they
   * were replaced at run end — see src/logic/missions.js).
   */
  buildMissionRows() {
    const { active, progress } = this.save.missions;
    for (const id of active) {
      const mission = missionById(id);
      if (!mission) continue;
      const name = this.add.text(0, 0, mission.text, {
        fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold',
        color: '#ffffff',
      }).setOrigin(0, 0.5).setDepth(DEPTH + 1);
      const barTrack = this.add.rectangle(0, 0, 10, 8, 0x2a2a3e)
        .setOrigin(0, 0.5).setDepth(DEPTH + 1);
      const barFill = this.add.rectangle(0, 0, 0, 8, 0x22e6ff)
        .setOrigin(0, 0.5).setDepth(DEPTH + 2);
      const pct = this.add.text(0, 0, '', {
        fontFamily: 'monospace', fontSize: '12px', color: '#9aa0b4',
      }).setOrigin(0, 0.5).setDepth(DEPTH + 1);
      const status = this.add.text(0, 0, `◆ ${mission.reward}`, {
        fontFamily: 'monospace', fontSize: '14px', fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(1, 0.5).setDepth(DEPTH + 1);
      const row = this.addRow([name, barTrack, barFill, pct, status],
        { mission });
      row.name = name;
      row.barTrack = barTrack;
      row.barFill = barFill;
      row.pct = pct;
      row.status = status;
      row.progress = progress[id] ?? 0;
    }
  }

  /** COSMETICS tab: three labelled rows of preview swatches (buy/equip). */
  buildCosmeticCells() {
    COS_CATEGORIES.forEach((category, group) => {
      const label = this.add.text(0, 0, `${COS_LABELS[category]} — ${category === 'color' ? 'HULL ACCENT' : category === 'trail' ? 'SHOT TRAIL' : 'ENEMY BOOM'}`, {
        fontFamily: 'monospace', fontSize: '12px', fontStyle: 'bold',
        color: '#9aa0b4',
      }).setOrigin(0, 0.5).setDepth(DEPTH + 1);
      this.groupLabels.push({ label, group });
      const cells = COSMETICS.filter((c) => c.category === category);
      cells.forEach((cosmetic, indexInGroup) => {
        const swatch = this.add.image(0, 0, `cs_${cosmetic.id}`)
          .setDepth(DEPTH + 1);
        const tag = this.add.text(0, 0, '', {
          fontFamily: 'monospace', fontSize: '10px', color: '#ffd23f',
        }).setOrigin(0.5, 0).setDepth(DEPTH + 1);
        const row = this.addRow([swatch, tag], { cosmetic, group, indexInGroup });
        row.swatch = swatch;
        row.tag = tag;
      });
    });
  }

  /** Repaint statuses/pips/tags and ride the cursor ring onto the entry. */
  refresh() {
    this.refreshBalance();
    // Tab headers: active one bright cyan, underline follows it.
    this.tabLabels.forEach((label, i) => {
      label.setColor(i === this.tab ? '#22e6ff' : '#9aa0b4');
    });
    const base = baseOf(this);
    // Four equal tab slots — must match layoutViewport()'s math, or the
    // underline drifts right of its tab after every switch (QA found it
    // still dividing by the old 3-tab count here).
    const slot = base.width / this.tabCount;
    this.tabUnderline.setPosition(
      base.x + slot * (this.tab + 0.5), base.y + 152);
    for (const row of this.rows) {
      if (this.tab === 0) {
        const unlocked = this.save.unlockedShips.includes(row.ship.id);
        const equipped = this.save.equippedShip === row.ship.id;
        row.sprite.setAlpha(unlocked ? 1 : 0.5);
        row.status.setText(equipped ? 'EQUIPPED'
          : unlocked ? 'OWNED — TAP TO EQUIP' : `BUY ${row.ship.price} ◆`);
        row.status.setColor(equipped ? '#22e6ff' : '#ffd23f');
      } else if (this.tab === 1) {
        const track = row.track;
        const tier = this.save.perm[track.id] ?? 0;
        row.pips.setText('●'.repeat(tier) + '○'.repeat(track.maxTier - tier));
        const price = nextTierPrice(track.id, tier);
        row.status.setText(price === null ? 'MAX' : `BUY ${price} ◆`);
        row.status.setColor(price === null ? '#9aa0b4' : '#ffd23f');
      } else if (this.tab === 3) {
        const p = Phaser.Math.Clamp(
          this.save.missions.progress[row.mission.id] ?? 0, 0, 1);
        const base = baseOf(this);
        row.barTrack.setSize(base.width - 240, 8);
        row.barFill.setSize(Math.round((base.width - 240) * p), 8);
        row.pct.setText(`${Math.round(p * 100)}%`);
      } else {
        const c = row.cosmetic;
        const owned = this.save.ownedCosmetics.includes(c.id);
        const equipped = this.save.equippedCosmetics[c.category] === c.id;
        row.swatch.setAlpha(owned ? 1 : 0.75);
        row.tag.setText(equipped ? '✓ ON' : owned ? 'TAP: EQUIP' : `${c.price} ◆`);
        row.tag.setColor(equipped ? '#22e6ff' : '#ffd23f');
      }
    }
    this.placeCursorRing();
    // v5-M9: the SHIPS-tab pager (‹ PAGE n/3 ›) — only on the ships tab,
    // and only when there is more than one page.
    const shipPagerOn = this.tab === 0
      && pageCount(SHIPS.length, MENU_PAGE_SIZE) > 1;
    for (const obj of [this.shipPagerPrev, this.shipPagerNext,
      this.shipPagerLabel, this.shipPagerPrevHit, this.shipPagerNextHit]) {
      obj.setVisible(shipPagerOn);
    }
    if (shipPagerOn) {
      this.shipPagerLabel.setText(
        `SHIPS ${this.shipPage + 1}/${pageCount(SHIPS.length, MENU_PAGE_SIZE)}`);
    }
    // Prompt line per tab.
    this.prompt.setText(this.touch
      ? 'TAP A TAB · TAP AN ITEM TO BUY / EQUIP · TAP LAUNCH'
      : '1/2/3/4 TABS · ARROWS CURSOR · SPACE BUY/EQUIP · ENTER LAUNCH · H BACK');
  }

  /** Move/size the cursor ring onto the current entry (hidden when none). */
  placeCursorRing() {
    const entry = this.currentEntry();
    const base = baseOf(this);
    if (!entry) {
      this.cursorRing.setVisible(false);
      return;
    }
    this.cursorRing.setVisible(true);
    if (this.tab === 2) {
      // One ring per swatch cell.
      this.cursorRing
        .setPosition(entry.hit.x, entry.hit.y)
        .setSize(64, 78);
      return;
    }
    const h = this.tab === 0 ? 100 : 96;
    this.cursorRing
      .setPosition(base.cx, entry.hit.y)
      .setSize(base.width - 24, h);
  }

  /** Place everything against the base rect; re-run on every resize. */
  layoutViewport() {
    const base = baseOf(this);
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 64);
    this.balanceText.setPosition(base.right - 16, base.y + 22);

    // Tab headers: four equal slots.
    const slot = base.width / this.tabCount;
    this.tabHits.forEach((hit, i) => {
      hit.setPosition(base.x + slot * (i + 0.5), base.y + 128)
        .setSize(slot - 8, 48);
      this.tabLabels[i].setPosition(base.x + slot * (i + 0.5), base.y + 128);
    });
    this.tabUnderline.setPosition(
      base.x + slot * (this.tab + 0.5), base.y + 152).setSize(slot - 40, 3);
    this.prompt.setPosition(base.cx, base.y + 176);

    // LAUNCH + BACK + flash.
    for (const layer of this.launchButton) {
      layer.setPosition(base.cx, base.y + 720);
    }
    this.launchHit.setPosition(base.cx, base.y + 720);
    this.backHit.setPosition(base.cx, base.y + 795);
    this.backLabel.setPosition(base.cx, base.y + 795);
    this.flashText.setPosition(base.cx, base.y + 762);

    // v5-M9: the SHIPS pager sits between the rows and LAUNCH.
    this.shipPagerPrev.setPosition(base.cx - 110, base.y + 662);
    this.shipPagerNext.setPosition(base.cx + 110, base.y + 662);
    this.shipPagerLabel.setPosition(base.cx, base.y + 662);
    this.shipPagerPrevHit.setPosition(base.cx - 110, base.y + 662);
    this.shipPagerNextHit.setPosition(base.cx + 110, base.y + 662);

    this.layoutRows();
  }

  /** Re-place the current tab's rows/cells against the base rect. */
  layoutRows() {
    const base = baseOf(this);
    if (this.tab === 2) {
      // Three groups: label row + a row of swatch cells beneath it.
      const groupY = [base.y + 210, base.y + 372, base.y + 534];
      for (const { label, group } of this.groupLabels) {
        label.setPosition(base.x + 20, groupY[group]);
      }
      groupY.forEach((gy, g) => {
        const cells = this.rows.filter((r) => r.group === g);
        const cellW = Math.min(84, (base.width - 40) / cells.length);
        const startX = base.cx - ((cells.length - 1) * cellW) / 2;
        cells.forEach((row, idx) => {
          const cx = startX + idx * cellW;
          row.swatch.setPosition(cx, gy + 44);
          row.tag.setPosition(cx, gy + 74);
          row.hit.setPosition(cx, gy + 52).setSize(Math.min(76, cellW - 4), 88);
        });
      });
      return;
    }
    // 1-D rows. The upgrades tab holds five tracks since v3 M4 (Coolant):
    // 96px rows keep the last one's hit zone clear of the LAUNCH button.
    // The missions tab (v3-M10) shows three rows on the same grid. The
    // SHIPS tab (v5-M9) shows FOUR of the nine hulls per page — off-page
    // rows hide entirely (hidden zones drop out of the input system).
    const rowH = this.tab === 0 ? 108 : 96;
    const startY = base.y + 210;
    this.rows.forEach((row, i) => {
      const on = this.tab !== 0
        || onVisiblePage(i, this.shipPage, MENU_PAGE_SIZE, SHIPS.length);
      for (const obj of row.objects) obj.setVisible(on);
      if (!on) return;
      const local = this.tab === 0 ? i - this.shipPage * MENU_PAGE_SIZE : i;
      const cy = startY + local * rowH + rowH / 2 - 12;
      row.hit.setPosition(base.cx, cy).setSize(base.width - 32, rowH - 8);
      if (this.tab === 0) {
        row.sprite.setPosition(base.x + 56, cy);
        row.name.setPosition(base.x + 96, cy - 18);
        row.desc.setPosition(base.x + 96, cy + 4);
        row.status.setPosition(base.right - 24, cy);
      } else if (this.tab === 3) {
        row.name.setPosition(base.x + 28, cy - 16);
        row.barTrack.setPosition(base.x + 28, cy + 12);
        row.barFill.setPosition(base.x + 28, cy + 12);
        row.pct.setPosition(base.x + 28 + (base.width - 240) + 12, cy + 12);
        row.status.setPosition(base.right - 24, cy);
      } else {
        row.name.setPosition(base.x + 28, cy - 22);
        row.desc.setPosition(base.x + 28, cy);
        row.pips.setPosition(base.x + 28, cy + 24);
        row.status.setPosition(base.right - 24, cy);
      }
    });
  }

  update() {
    this.starfield.update(this.time.now);
    const k = this.keys;
    const JD = Phaser.Input.Keyboard.JustDown;
    if (JD(k.one)) { this.setTab(0); return; }
    if (JD(k.two)) { this.setTab(1); return; }
    if (JD(k.three)) { this.setTab(2); return; }
    if (JD(k.four)) { this.setTab(3); return; }
    if (JD(k.tab)) { this.setTab((this.tab + 1) % this.tabCount); return; }
    if (JD(k.esc) || JD(k.h)) { this.goBack(); return; }
    if (JD(k.space)) { this.act(); return; }
    if (JD(k.enter)) { this.launch(); return; }
    if (this.tab === 0) {
      // v5-M9: PageUp/PageDown jump the SHIPS pages (arrows already walk
      // all nine rows with the page following the cursor).
      if (JD(k.pageUp)) { this.moveShipPage(-1); return; }
      if (JD(k.pageDown)) { this.moveShipPage(1); return; }
    }
    if (this.tab === 2) {
      // Cosmetics grid: left/right walk the swatch row, up/down switch it.
      if (JD(k.left)) this.moveInGroup(-1);
      if (JD(k.right)) this.moveInGroup(1);
      if (JD(k.up)) this.moveGroup(-1);
      if (JD(k.down)) this.moveGroup(1);
    } else {
      if (JD(k.left) || JD(k.up)) this.move(-1);
      if (JD(k.right) || JD(k.down)) this.move(1);
    }
  }
}