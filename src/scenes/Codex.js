// v5-M14 CODEX screen: the catalog of everything the player has met — the
// enemy roster (+ the elite), the eight-boss rotation and the wave
// modifiers. Unmet entries are darkened SILHOUETTES named "???" (no line,
// no counters); met entries show their code-drawn shape in its own colors
// with its name, the ONE line on how to beat it and the kill count —
// bosses additionally show the best kill time. All the rules, order and
// strings live in src/logic/codex.js; this scene only renders.
//
// Reached from the Title (C key or the CODEX button) and from How To Play
// (the CODEX button — the overlay stays underneath, so BACK returns to it).
// Keyboard: LEFT/RIGHT (or A/D) walk the cursor across pages, UP/DOWN flip
// pages, COMMA/PERIOD page too, ESC/H go back. Touch: tap a card to select,
// ‹ › zones and a horizontal DRAG flick page.
//
// e2e seams: this.cursor / this.page (numbers), this.cards (6 slots of
// {rect, nameText, icon}), this.detailKind/Name/Line/Stat (text objects),
// this.pageText, prevHit / nextHit / backHit, and the moveCursor /
// cyclePage / goBack methods.
/* global Phaser */
import { initSfx, playSfx } from '../audio/Sfx.js';
import { initMusic, setTrack } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { wireFullscreen } from '../ui/fullscreen.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
import { neonText } from '../ui/neonText.js';
import { loadSave } from '../logic/save.js';
import {
  codexView, formatKillTime, CODEX_PAGE_SIZE,
} from '../logic/codex.js';
import { pageCount, followPage, pageRange } from '../logic/pagination.js';
import { HUE_MAGENTA, HUE_CYAN } from '../logic/hues.js';
import {
  buildEnemyTexture, enemyTextureKey,
} from '../entities/enemies/textures.js';
import { buildRingTexture } from '../entities/Player.js';
import Starfield from '../entities/Starfield.js';
// v5-M15: guarded transitions + button hover/press feel.
import { changeScene, closeOverlay } from '../ui/sceneFlow.js';
import { wireButtonFeel } from '../ui/menuButton.js';

const DEPTH = 40; // paints above every menu (it may open over How To Play)

// Card grid geometry (the 540-px base fits three 156-px columns either side
// of centre: cx ± 172 ± 78 stays inside the ±270 edges).
const CARD_W = 156;
const CARD_H = 88;
const COL_DX = 172;
const GOLD = 0xffd23f;
// Silhouette palette for the unmet entries: a neutral grey — the shape
// stays readable, the colors do not (a too-dark tint read as "empty" on
// the dim backdrop, so this is deliberately bright).
const DARK_FILL = 0x55556a;
const DARK_STROKE = 0x8b8ba4;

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

// --- icon factory (code-drawn shapes only — no image files anywhere) --------

/**
 * The boss icon drawer: one small stylised shape per boss id, drawn centred
 * on (0, 0) into the given graphics in the palette's colors. `dark` draws
 * the unmet SILHOUETTE (gray-on-gray). Pure drawing code — the codex's
 * "own colors" for a met boss.
 * @param {Phaser.GameObjects.Graphics} g
 * @param {string} id a boss id from src/logic/bosses.js
 * @param {boolean} dark unmet silhouette?
 */
function drawBossIcon(g, id, dark) {
  const m = dark ? DARK_FILL : HUE_MAGENTA;
  const c = dark ? DARK_FILL : HUE_CYAN;
  const gold = dark ? DARK_STROKE : GOLD;
  const core = dark ? DARK_STROKE : 0xcfd6e4;
  const stroke = dark ? DARK_STROKE : 0xffffff;
  const circle = (x, y, r, fill, a = 1) => {
    g.fillStyle(fill, a);
    g.fillCircle(x, y, r);
    g.lineStyle(1.5, stroke, dark ? 0.7 : 0.8);
    g.strokeCircle(x, y, r);
  };
  if (id === 'twinGate') {
    // Two pylons flanking the core.
    g.fillStyle(m, 1); g.fillRect(-26, -14, 11, 28);
    g.lineStyle(1.5, stroke, 0.8); g.strokeRect(-26, -14, 11, 28);
    g.fillStyle(c, 1); g.fillRect(15, -14, 11, 28);
    g.strokeRect(15, -14, 11, 28);
    circle(0, 2, 9, core);
  } else if (id === 'warden') {
    // The core inside its cycling shield arc (drawn with a gap).
    circle(0, 0, 9, core);
    g.lineStyle(4, m, dark ? 0.7 : 1);
    g.beginPath();
    g.arc(0, 0, 19, Phaser.Math.DegToRad(-40), Phaser.Math.DegToRad(220));
    g.strokePath();
  } else if (id === 'hiveQueen') {
    // Four alternating-hue armour segments around the core.
    circle(0, -17, 6, m); circle(17, 0, 6, c);
    circle(0, 17, 6, m); circle(-17, 0, 6, c);
    circle(0, 0, 8, core);
  } else if (id === 'eclipse') {
    // Two orbs: the dimmed BACK one behind the bright FRONT one.
    circle(9, 0, 11, c, dark ? 0.7 : 0.45);
    circle(-8, 0, 12, m);
  } else if (id === 'loom') {
    // The woven frame with its hanging threads.
    g.lineStyle(2, gold, dark ? 0.7 : 1);
    g.strokeRect(-20, -18, 40, 36);
    const hues = [m, c, m, c];
    for (let i = 0; i < 4; i++) {
      const x = -12 + i * 8;
      g.lineStyle(2, hues[i], dark ? 0.7 : 1);
      g.lineBetween(x, -18, x, 10 + (i % 2) * 6);
    }
  } else if (id === 'mirror') {
    // The crystal shield (diamond) around its core.
    g.lineStyle(3, c, dark ? 0.7 : 1);
    g.strokePoints([
      { x: 0, y: -22 }, { x: 20, y: 0 }, { x: 0, y: 22 }, { x: -20, y: 0 },
    ], true);
    circle(0, 0, 7, m);
  } else if (id === 'coil') {
    // The head and the shrinking segments of the serpent.
    circle(-19, -8, 9, m);
    const pts = [[-6, -12, 6], [6, -8, 5.5], [15, 0, 5], [18, 10, 4.5]];
    for (const [x, y, r] of pts) circle(x, y, r, c, dark ? 0.7 : 0.9);
  } else {
    // conductor: the bar lines, a gold baton and its downbeat dot.
    g.lineStyle(1.5, core, dark ? 0.6 : 0.8);
    for (const y of [-12, 0, 12]) g.lineBetween(-22, y, 8, y);
    g.lineStyle(2.5, gold, dark ? 0.7 : 1);
    g.lineBetween(10, 16, 24, -14);
    circle(24, -16, 3.5, gold);
  }
}

/**
 * The modifier icon drawer: one glyph per modifier id, centred on (0, 0).
 * @param {Phaser.GameObjects.Graphics} g
 * @param {string} id a modifier id from src/logic/modifiers.js
 * @param {boolean} dark unmet silhouette?
 */
function drawModifierIcon(g, id, dark) {
  const m = dark ? DARK_FILL : HUE_MAGENTA;
  const c = dark ? DARK_FILL : HUE_CYAN;
  const gold = dark ? DARK_STROKE : GOLD;
  const white = dark ? DARK_STROKE : 0xeafeff;
  if (id === 'swiftWinds') {
    // Three speed chevrons racing to the right.
    g.lineStyle(3, c, dark ? 0.7 : 1);
    for (let i = 0; i < 3; i++) {
      const y = -14 + i * 14;
      g.lineBetween(-16 + i * 3, y - 5, -6 + i * 3, y);
      g.lineBetween(-6 + i * 3, y, -16 + i * 3, y + 5);
    }
  } else if (id === 'mirrorHue') {
    // One circle, two hues: the roles swapped.
    g.fillStyle(m, dark ? 0.7 : 1);
    g.slice(0, 0, 18, Math.PI / 2, Math.PI * 1.5);
    g.fillPath();
    g.fillStyle(c, dark ? 0.7 : 1);
    g.slice(0, 0, 18, Math.PI * 1.5, Math.PI / 2);
    g.fillPath();
    g.lineStyle(1.5, white, 0.8);
    g.strokeCircle(0, 0, 18);
  } else if (id === 'shardRush') {
    // A big diamond shard with a glint.
    g.fillStyle(gold, dark ? 0.7 : 1);
    g.fillPoints([
      { x: 0, y: -20 }, { x: 13, y: 0 }, { x: 0, y: 20 }, { x: -13, y: 0 },
    ], true);
    g.lineStyle(1.5, white, 0.9);
    g.strokePoints([
      { x: 0, y: -20 }, { x: 13, y: 0 }, { x: 0, y: 20 }, { x: -13, y: 0 },
    ], true);
    g.lineStyle(2, white, dark ? 0.4 : 0.9);
    g.lineBetween(-3, -10, 3, -2);
  } else {
    // ironRain: short bolt-dashes falling.
    g.lineStyle(3, c, dark ? 0.7 : 1);
    const cols = [-18, -6, 6, 18];
    cols.forEach((x, i) => {
      const y = -16 + (i % 2) * 8;
      g.lineBetween(x, y, x, y + 14);
    });
    g.lineStyle(3, m, dark ? 0.7 : 1);
    g.lineBetween(-12, 2, -12, 16);
    g.lineBetween(12, -6, 12, 8);
  }
}

/**
 * Build ONE codex icon: a container holding the entry's code-drawn shape
 * (enemy texture image, or the boss/modifier graphics above), in its own
 * colors when met and as a darkened silhouette when not. The elite rides a
 * gold ring around its shape (the in-game elite tell).
 * @param {Phaser.Scene} scene
 * @param {object} entry a codexView entry
 * @param {number} scale extra scale (the detail panel draws bigger)
 * @returns {Phaser.GameObjects.Container}
 */
function makeCodexIcon(scene, entry, scale = 1) {
  const box = scene.add.container(0, 0).setDepth(DEPTH + 2);
  const dark = !entry.met;
  if (entry.kind === 'enemy') {
    const type = entry.id === 'elite' ? 'flinker' : entry.id;
    const key = enemyTextureKey(type, HUE_MAGENTA);
    const img = scene.add.image(0, 0, key);
    const tex = scene.textures.get(key).getSourceImage();
    const fit = (44 * scale) / Math.max(tex.width, tex.height);
    img.setScale(Math.min(2.8, fit));
    if (dark) img.setTint(DARK_STROKE);
    box.add(img);
    if (entry.id === 'elite') {
      const ring = scene.add.image(0, 0, 'ring')
        .setTint(dark ? DARK_STROKE : GOLD)
        .setScale(scale * 1.85).setAlpha(dark ? 0.8 : 0.95);
      box.add(ring);
    }
    return box;
  }
  const g = scene.add.graphics();
  if (entry.kind === 'boss') drawBossIcon(g, entry.id, dark);
  else drawModifierIcon(g, entry.id, dark);
  g.setScale(scale);
  box.add(g);
  return box;
}

export default class Codex extends Phaser.Scene {
  constructor() { super('Codex'); }

  /**
   * @param {{from?: string}} [data] where the codex was opened from —
   *        'HowTo' keeps the overlay underneath so BACK returns to it.
   */
  init(data) {
    this.from = (data && data.from) || null;
  }

  create() {
    initSfx();
    initMusic();
    setTrack(trackForScene('Codex'));
    // Codex may open OVER How To Play: guarantee the paint order.
    this.scene.bringToTop();
    // The Title's attract backdrop may still be running underneath (the
    // Ship Select / Hangar pattern): stop it now so the codex never burns
    // a full simulation behind a menu.
    if (this.scene.isActive('Game')) this.scene.stop('Game');
    this.touch = isTouchDevice();
    this.save = loadSave(browserStorage());
    this.entries = codexView(this.save);
    this.cursor = 0;
    this.page = 0;
    this.pages = pageCount(this.entries.length, CODEX_PAGE_SIZE);

    buildEnemyTexture(this);
    buildRingTexture(this);
    this.starfield = new Starfield(this);

    // Dim + tap shield: covers the whole canvas ABOVE whatever opened the
    // codex (the Title's attract backdrop, or the How To Play overlay whose
    // dim would otherwise swallow taps aimed at empty codex space). No
    // handler: taps here die with the shield; the cards/zones above it live.
    this.dim = this.add.rectangle(0, 0, 10, 10, 0x05010f, 0.88)
      .setOrigin(0).setDepth(DEPTH).setInteractive();

    this.title = neonText(this, 0, 0, 'CODEX', {
      fontSize: '30px', color: '#eafeff', glow: '#ff2bd6', edge: '#22e6ff',
      outer: 8, depth: DEPTH + 2,
    });

    // The ‹ n/m › pager (How To Play's pattern) with wide tap zones either
    // side of the glyphs.
    this.pageText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '14px', fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(DEPTH + 2).setInteractive({ useHandCursor: true });
    this.pageText.on('pointerdown', () => this.cyclePage(1));
    this.prevHit = this.add.zone(0, 0, 140, 44).setDepth(DEPTH + 4)
      .setInteractive({ useHandCursor: true });
    this.prevHit.on('pointerdown', () => this.cyclePage(-1));
    this.nextHit = this.add.zone(0, 0, 140, 44).setDepth(DEPTH + 4)
      .setInteractive({ useHandCursor: true });
    this.nextHit.on('pointerdown', () => this.cyclePage(1));
    // v5-M15: hover/press on the pager (its blip is the click sound).
    wireButtonFeel(this, [this.pageText, this.prevHit, this.nextHit],
      { click: false });
    // The six card slots of the current page (icons + names rebuilt per
    // page change; the rects are the tap targets).
    this.cards = [];
    for (let i = 0; i < CODEX_PAGE_SIZE; i++) {
      const rect = this.add.rectangle(0, 0, CARD_W, CARD_H, 0x0b0618, 0.82)
        .setDepth(DEPTH + 1).setInteractive({ useHandCursor: true });
      const nameText = this.add.text(0, 0, '', {
        fontFamily: 'monospace', fontSize: '12px', fontStyle: 'bold',
        color: '#eafeff',
      }).setOrigin(0.5).setDepth(DEPTH + 3);
      const slot = { rect, nameText, icon: null, index: -1 };
      rect.on('pointerdown', () => this.setCursor(slot.index));
      // v5-M15: the card lifts under the pointer (the cursor blip covers
      // the click).
      wireButtonFeel(this, [rect], { click: false });
      this.cards.push(slot);
    }

    // The detail panel for the highlighted entry: kind tag, name, the one
    // line, and the counters (destroyed / boss best time).
    const kindStyle = {
      fontFamily: 'monospace', fontSize: '11px', fontStyle: 'bold',
      color: '#9aa0b4',
    };
    this.detailIcon = null;
    this.detailKind = this.add.text(0, 0, '', kindStyle)
      .setOrigin(0.5).setDepth(DEPTH + 3);
    this.detailName = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '19px', fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5).setDepth(DEPTH + 3);
    this.detailLine = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '12px', color: '#c9cede',
      align: 'center', wordWrap: { width: 460 },
    }).setOrigin(0.5, 0).setDepth(DEPTH + 3);
    this.detailStat = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '13px', fontStyle: 'bold',
      color: '#ffd23f',
    }).setOrigin(0.5).setDepth(DEPTH + 3);

    // BACK (Esc/H or tap) — never a dead end, whatever opened the codex.
    this.backLabel = this.add.text(0, 0,
      this.touch ? 'TAP BACK' : 'H / ESC  BACK', {
        fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(DEPTH + 3)
      .setInteractive({ useHandCursor: true });
    this.backLabel.on('pointerdown', () => this.goBack());
    this.backHit = this.add.zone(0, 0, 240, 48).setDepth(DEPTH + 4)
      .setInteractive({ useHandCursor: true });
    this.backHit.on('pointerdown', () => this.goBack());
    // v5-M15: hover/press on BACK (the handler's waveStart is its click).
    wireButtonFeel(this, [this.backLabel, this.backHit], { click: false });

    wireMuteToggle(this);
    wireFullscreen(this);
    this.keys = this.input.keyboard.addKeys({
      esc: 'ESC', h: 'H',
      left: 'LEFT', right: 'RIGHT', up: 'UP', down: 'DOWN',
      a: 'A', d: 'D', w: 'W', s: 'S',
      comma: 'COMMA', period: 'PERIOD',
    });

    // Touch drag paging: a horizontal flick across the grid flips pages
    // (a still tap belongs to the card zone underneath).
    this.dragStart = null;
    this.onPointerDown = (pointer) => {
      this.dragStart = { x: pointer.x, y: pointer.y };
    };
    this.onPointerUp = (pointer) => {
      const start = this.dragStart;
      this.dragStart = null;
      if (!start) return;
      const dx = pointer.x - start.x;
      const dy = pointer.y - start.y;
      if (Math.abs(dx) > 46 && Math.abs(dy) < 70) {
        this.cyclePage(dx < 0 ? 1 : -1);
      }
    };
    this.input.on('pointerdown', this.onPointerDown);
    this.input.on('pointerup', this.onPointerUp);
    this.events.once('shutdown', () => {
      this.input.off('pointerdown', this.onPointerDown);
      this.input.off('pointerup', this.onPointerUp);
    });

    this.paintPage();
    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());
  }

  /**
   * Move the cursor by `delta` entries (clamped to the roster) and follow
   * it across pages — the Ship Select page-follow rule.
   * @param {number} delta -1 or +1
   */
  moveCursor(delta) {
    const next = Math.min(this.entries.length - 1,
      Math.max(0, this.cursor + delta));
    if (next === this.cursor) return;
    this.setCursor(next);
  }

  /** Select entry `index` (clamped), follow its page and repaint. */
  setCursor(index) {
    const n = Math.min(this.entries.length - 1, Math.max(0, Math.floor(index)));
    const page = followPage(n, CODEX_PAGE_SIZE, this.entries.length);
    if (page !== this.page) playSfx('waveStart');
    this.cursor = n;
    this.page = page;
    this.paintPage();
  }

  /** Flip the visible page (wrap-around), cursor follows to its first slot. */
  cyclePage(delta) {
    const n = this.pages;
    const next = (((this.page + delta) % n) + n) % n;
    if (next === this.page) return;
    this.page = next;
    playSfx('waveStart');
    this.setCursor(next * CODEX_PAGE_SIZE);
  }

  /** Leave: back to whatever opened it, or the Title when standalone. */
  goBack() {
    playSfx('waveStart');
    if (this.scene.isActive('HowTo') || this.scene.isActive('Title')) {
      // v5-M15: a quick dim reveals the overlay beneath instead of a cut.
      closeOverlay(this);
      return;
    }
    changeScene(this, 'Title');
  }

  /** Rebuild the six card slots + the detail panel for the current page. */
  paintPage() {
    const { from, to } = pageRange(this.page, CODEX_PAGE_SIZE,
      this.entries.length);
    this.cards.forEach((slot, i) => {
      const index = from + i;
      if (slot.icon && !slot.icon.destroyed) slot.icon.destroy();
      slot.icon = null;
      if (index >= to) {
        slot.index = -1;
        slot.rect.setVisible(false);
        slot.nameText.setVisible(false);
        return;
      }
      const entry = this.entries[index];
      slot.index = index;
      slot.rect.setVisible(true);
      slot.nameText.setVisible(true);
      slot.icon = makeCodexIcon(this, entry, 1);
      slot.nameText.setText(entry.met ? entry.name : '???');
      slot.nameText.setColor(entry.met ? '#eafeff' : '#5a5a70');
    });
    const entry = this.entries[this.cursor];
    this.detailKind.setText(entry.met
      ? `— ${entry.kind === 'enemy' ? 'ENEMY'
        : entry.kind === 'boss' ? 'BOSS' : 'MODIFIER'} —`
      : '— NOT MET YET —');
    this.detailName.setText(entry.met ? entry.name : '???');
    this.detailLine.setText(entry.met ? (entry.line ?? '') : '');
    if (!entry.met) {
      this.detailStat.setText('');
    } else if (entry.kind === 'enemy') {
      this.detailStat.setText(`DESTROYED \u00d7${entry.count ?? 0}`);
    } else if (entry.kind === 'boss') {
      const parts = [`BEST ${formatKillTime(entry.best)}`];
      if ((entry.count ?? 0) > 0) parts.push(`DOWNED \u00d7${entry.count}`);
      this.detailStat.setText(parts.join('  \u00b7  '));
    } else {
      this.detailStat.setText('');
    }
    const pages = this.pages;
    this.pageText.setText(pages > 1
      ? `\u2039  ${this.page + 1} / ${pages}  \u203a` : '');
    // The detail icon follows the highlight (rebuilt — six a page is cheap).
    if (this.detailIcon && !this.detailIcon.destroyed) {
      this.detailIcon.destroy();
    }
    this.detailIcon = makeCodexIcon(this, entry, 1.4);
    this.layoutViewport();
  }

  /** Place everything against the visible canvas; re-run on every resize.
   *  The block is designed ~380 px tall (it fits the 390-px landscape
   *  screen) and VERTICALLY CENTERED on taller canvases. */
  layoutViewport() {
    const base = baseOf(this);
    const H = this.scale.height;
    this.dim.setPosition(0, 0).setSize(this.scale.width, H);
    // The block is designed ~386 px tall so it fits the 390-px landscape
    // screen; taller canvases CENTER it.
    const top = Math.max(2, (H - 386) / 2);
    this.title.forEach((layer) => layer.setPosition(base.cx, top + 24));
    this.pageText.setPosition(base.cx, top + 58);
    this.prevHit.setPosition(base.cx - 74, top + 58);
    this.nextHit.setPosition(base.cx + 74, top + 58);
    const rowY = [top + 110, top + 202];
    const colX = [base.cx - COL_DX, base.cx, base.cx + COL_DX];
    const { from } = pageRange(this.page, CODEX_PAGE_SIZE,
      this.entries.length);
    this.cards.forEach((slot, i) => {
      const x = colX[i % 3];
      const y = rowY[Math.floor(i / 3)];
      slot.rect.setPosition(x, y);
      slot.rect.setStrokeStyle(slot.index === this.cursor ? 2 : 1,
        slot.index === this.cursor ? GOLD : HUE_CYAN,
        slot.index === this.cursor ? 1 : 0.3);
      const visible = slot.index >= from
        && slot.index < from + CODEX_PAGE_SIZE;
      slot.rect.setVisible(visible);
      if (!visible) {
        slot.nameText.setVisible(false);
        return;
      }
      slot.nameText.setVisible(true);
      if (slot.icon) {
        slot.icon.setPosition(x, y - 12);
        slot.icon.setVisible(true);
      }
      slot.nameText.setPosition(x, y + 32);
    });
    // Detail panel: the big icon at the left flank, the text block centred.
    const dy = top + 290;
    if (this.detailIcon) this.detailIcon.setPosition(base.cx - 208, dy + 12);
    this.detailKind.setPosition(base.cx, dy);
    this.detailName.setPosition(base.cx, dy + 22);
    this.detailLine.setPosition(base.cx, dy + 36);
    this.detailStat.setPosition(base.cx, dy + 58);
    this.backLabel.setPosition(base.cx, H - 12);
    this.backHit.setPosition(base.cx, H - 12);
  }

  update() {
    this.starfield.update(this.time.now);
    const k = this.keys;
    const JD = Phaser.Input.Keyboard.JustDown;
    if (JD(k.esc) || JD(k.h)) { this.goBack(); return; }
    if (JD(k.left) || JD(k.a)) this.moveCursor(-1);
    else if (JD(k.right) || JD(k.d)) this.moveCursor(1);
    if (JD(k.up) || JD(k.w) || JD(k.comma)) this.cyclePage(-1);
    else if (JD(k.down) || JD(k.s) || JD(k.period)) this.cyclePage(1);
  }
}