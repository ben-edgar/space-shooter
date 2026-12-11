// Ship select screen (v2 M7): shown between the Title and every fresh run
// (Title SPACE/tap → ShipSelect → Game). All four ships are visible as a row
// of cards with their drawn hulls; ‹ › (or arrows/AD) move the highlight,
// the detail panel below shows the highlighted ship big with its stats,
// desc and price. START (Space/Enter, or the button) equips and launches the
// run; a LOCKED ship cannot start — confirming it flashes "earn shards in
// the Hangar" instead (the Hangar's shop arrives in M8). Esc/P or the BACK
// tag returns to the Title.
// Seams for the e2e specs: this.highlightIndex, this.cards[i], prevButton /
// nextButton / startButton / backButton, and lockedFlash (the message obj).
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
import { SHIPS, shipById, normalizeUnlocked, isUnlocked } from '../logic/ships.js';
import { MENU_PAGE_SIZE, pageCount, followPage, onVisiblePage } from '../logic/pagination.js';
import { abilityFor, abilityLineText, abilityOneLiner } from '../logic/abilities.js';
import AbilityDemo from '../entities/abilityDemo.js';
import { loadSave, saveGame } from '../logic/save.js';
import Starfield from '../entities/Starfield.js';
import { buildRingTexture } from '../entities/Player.js';
import ThrusterTrail from '../entities/ThrusterTrail.js';
import { bankAngleDeg, settleToward } from '../logic/shipFeel.js';
import { buildBulletTexture } from '../entities/Bullets.js';
import { buildShipTextures, SHIP_DRAW } from '../entities/shipTextures.js';
// v5-M15: guarded transitions + button hover/press feel.
import { changeScene } from '../ui/sceneFlow.js';
import { wireButtonFeel } from '../ui/menuButton.js';

// Stat-bar normalisation ranges: wide enough that every ship reads clearly
// against the extremes of the roster (see src/logic/ships.js). v5-M9: the
// fire range stretches to the Anvil's 420 ms shell cadence.
const SPEED_MIN = 150, SPEED_MAX = 380;
const LIVES_MAX = 4;
const FIRE_MIN_MS = 140, FIRE_MAX_MS = 440; // lower cooldown = better bar

const CARD_DEPTH = 26;
const LOCKED_MSG_MS = 1400;

// v5-M11 preview feel: the big hull sways gently as if flying, banks
// toward the sway (and the ability demo's dash moves it for real) and drags
// a hue thruster trail — the SAME bankAngleDeg/settleToward/ThrusterTrail
// the gameplay ship uses (src/logic/shipFeel.js).
const PREVIEW_SWAY_VX = 150; // virtual px/s of the idle sway
const PREVIEW_MAX_SPEED = 320; // bank/trail normalization reference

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

export default class ShipSelect extends Phaser.Scene {
  constructor() { super('ShipSelect'); }

  create() {
    initSfx();
    // v3-M9: menu track under the ship-select screen.
    initMusic();
    setTrack(trackForScene('ShipSelect'));
    this.touch = isTouchDevice();
    this.storage = browserStorage();
    this.save = loadSave(this.storage);
    // M10: the saved volume scales the sound bank (applies to this screen's
    // blips and everything after).
    setVolume(volumeFor(this.save));
    this.unlocked = normalizeUnlocked(this.save.unlockedShips);

    // The Title's attract backdrop may still be running underneath: stop it
    // NOW so only this screen is active while choosing (and so a spec's
    // "wait for Game" can't pass on the backdrop). confirm() starts the run.
    if (this.scene.isActive('Game')) this.scene.stop('Game');

    this.starfield = new Starfield(this);
    buildShipTextures(this);
    buildRingTexture(this);
    buildBulletTexture(this); // for the Wasp fan in the ability demo (v4-M5)

    // Highlight starts on the equipped ship (so re-entering the screen
    // remembers the last choice).
    const equipped = shipById(this.save.equippedShip);
    this.highlightIndex = Math.max(0, SHIPS.findIndex((s) => s.id === equipped.id));
    // v5-M9: the opening page follows the equipped ship (an Anvil save
    // opens on the last page, not the first).
    this.shipPage = followPage(this.highlightIndex, MENU_PAGE_SIZE, SHIPS.length);

    this.title = neonText(this, 0, 0, 'SELECT SHIP', {
      fontSize: '34px',
      color: '#eafeff',
      glow: '#ff2bd6',
      edge: '#22e6ff',
      outer: 8,
      depth: CARD_DEPTH,
    });

    // ‹ › arrow buttons flank the ship row.
    const arrowStyle = {
      fontFamily: 'monospace', fontSize: '44px', color: '#22e6ff',
      fontStyle: 'bold',
    };
    this.prevButton = this.add.text(0, 0, '‹', arrowStyle)
      .setOrigin(0.5).setDepth(CARD_DEPTH).setInteractive({ useHandCursor: true });
    this.nextButton = this.add.text(0, 0, '›', arrowStyle)
      .setOrigin(0.5).setDepth(CARD_DEPTH).setInteractive({ useHandCursor: true });
    this.prevButton.on('pointerdown', () => this.move(-1));
    this.nextButton.on('pointerdown', () => this.move(1));
    // v5-M15: hover/press states (the selection blip is their click sound).
    wireButtonFeel(this, [this.prevButton], { click: false });
    wireButtonFeel(this, [this.nextButton], { click: false });

    // The ship cards: hull sprite + name + price/lock line, PAGED four per
    // page (v5-M9: nine ships, ‹ › walk all of them and the page follows;
    // this.shipPage was seeded from the equipped ship above).
    this.cards = SHIPS.map((ship, i) => {
      const draw = SHIP_DRAW[ship.id];
      const sprite = this.add.image(0, 0, draw.key)
        .setDepth(CARD_DEPTH + 1)
        .setInteractive({ useHandCursor: true });
      sprite.on('pointerdown', () => this.selectIndex(i));
      // v5-M15: the card lifts under the pointer (the blip is the click).
      wireButtonFeel(this, [sprite], { click: false });
      const name = this.add.text(0, 0, ship.name.toUpperCase(), {
        fontFamily: 'monospace', fontSize: '13px', color: '#ffffff',
      }).setOrigin(0.5, 0).setDepth(CARD_DEPTH + 1);
      const tag = this.add.text(0, 0, '', {
        fontFamily: 'monospace', fontSize: '11px', color: '#ffd23f',
      }).setOrigin(0.5, 0).setDepth(CARD_DEPTH + 1);
      return { ship, sprite, name, tag };
    });

    // Page indicator under the prompt (v5-M9): "PAGE 1/3".
    this.pageText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '12px', color: '#22e6ff',
    }).setOrigin(0.5).setDepth(CARD_DEPTH + 1);

    // Highlight ring: rides behind the highlighted card's sprite.
    this.ring = this.add.image(0, 0, 'ring')
      .setTint(0xffffff).setAlpha(0.8).setScale(2.6).setDepth(CARD_DEPTH);

    // Detail panel: big hull, name, desc, price, three stat bars.
    this.big = this.add.image(0, 0, 'ship_whisper')
      .setScale(2.6).setDepth(CARD_DEPTH + 1);
    // v5-M11: the preview's thruster trail (under the hull, over the ring).
    this.previewTrail = new ThrusterTrail(this, { depth: CARD_DEPTH });
    /** Preview bank/trail sampler state (v5-M11); nulls = re-seed. */
    this.previewBank = 0;
    this.previewLastX = null;
    this.previewLastT = null;
    this.nameText = neonText(this, 0, 0, 'WHISPER', {
      fontSize: '26px', color: '#ffffff', glow: '#22e6ff', outer: 6,
      depth: CARD_DEPTH + 1,
    });
    this.descText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '14px', color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(CARD_DEPTH + 1);
    // v4-M5: the ability line (name + cooldown) and its one-liner, both
    // from src/logic/abilities.js. Exposed for the e2e text checks.
    this.abilityText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '16px', fontStyle: 'bold',
      color: '#22e6ff',
    }).setOrigin(0.5).setDepth(CARD_DEPTH + 1);
    this.abilityDescText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '12px', color: '#c9d2e8',
    }).setOrigin(0.5).setDepth(CARD_DEPTH + 1);
    this.priceText = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '14px', color: '#ffd23f',
    }).setOrigin(0.5).setDepth(CARD_DEPTH + 1);

    // Stat bars: SPEED / LIVES / FIRE RATE. Each is a dim track with a
    // coloured fill scaled 0..1 (refreshed on every highlight move).
    // v5-M4: TOUCH runs hide the SPEED bar — move-speed upgrades never
    // draft on touch (draftFilter), and the ship goes straight to the
    // finger, so a speed stat would promise a lever that doesn't exist.
    this.barKeys = this.touch
      ? ['lives', 'fire']
      : ['speed', 'lives', 'fire'];
    this.bars = {};
    for (const key of ['speed', 'lives', 'fire']) {
      const label = this.add.text(0, 0, key.toUpperCase(), {
        fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
      }).setOrigin(1, 0.5).setDepth(CARD_DEPTH + 1)
        .setVisible(this.barKeys.includes(key));
      const track = this.add.rectangle(0, 0, 170, 10, 0x2a2a3e)
        .setOrigin(0, 0.5).setDepth(CARD_DEPTH + 1)
        .setVisible(this.barKeys.includes(key));
      const fill = this.add.rectangle(0, 0, 0, 10, 0x22e6ff)
        .setOrigin(0, 0.5).setDepth(CARD_DEPTH + 2)
        .setVisible(this.barKeys.includes(key));
      this.bars[key] = { label, track, fill };
    }

    // START + BACK.
    this.startButton = neonText(this, 0, 0, 'START', {
      fontSize: '30px', color: '#d9fbff', glow: '#22e6ff', outer: 8,
      depth: CARD_DEPTH + 1,
    });
    // Invisible hit zone over the START glow (neonText is three texts).
    this.startHit = this.add.zone(0, 0, 220, 60).setOrigin(0.5)
      .setDepth(CARD_DEPTH + 3).setInteractive({ useHandCursor: true });
    this.startHit.on('pointerdown', () => this.confirm());
    wireButtonFeel(this, [this.startHit], { click: false });
    this.backButton = this.add.text(0, 0, this.touch ? 'TAP BACK' : 'ESC BACK', {
      fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(CARD_DEPTH + 1).setInteractive({ useHandCursor: true });
    this.backButton.on('pointerdown', () => this.goBack());
    wireButtonFeel(this, [this.backButton]);

    // Locked flash message (hidden until a locked confirm).
    this.lockedFlash = this.add.text(0, 0,
      'LOCKED — earn shards in the Hangar', {
        fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold',
        color: '#ffd23f', stroke: '#05010f', strokeThickness: 4,
      }).setOrigin(0.5).setDepth(CARD_DEPTH + 4).setAlpha(0).setVisible(false);
    this.lockedFlashTimer = null;

    this.prompt = this.add.text(0, 0,
      this.touch ? 'TAP ‹ › OR A SHIP  ·  TAP START' : '←→ SELECT   SPACE START', {
        fontFamily: 'monospace', fontSize: '13px', color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(CARD_DEPTH + 1);

    // v4-M5: the looping ability demo on the big hull preview (pooled
    // sprites/tweens, stopped on every selection change and on shutdown).
    this.demo = new AbilityDemo(this);

    wireMuteToggle(this);
    wireFullscreen(this);

    this.keys = this.input.keyboard.addKeys({
      left: 'LEFT', right: 'RIGHT', a: 'A', d: 'D',
      space: 'SPACE', enter: 'ENTER', esc: 'ESC', p: 'P',
    });
    // A SPACE held over from the Title must not skip this screen.
    this.armedAt = this.time.now + 300;

    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());
    this.refresh();

    this.events.once('shutdown', () => {
      if (this.lockedFlashTimer) this.lockedFlashTimer.remove(false);
      this.demo.stop();
      this.previewTrail.destroy(); // v5-M11: free the plume graphics
    });
  }

  /** The highlighted ship entry. */
  get highlighted() {
    return SHIPS[this.highlightIndex];
  }

  /** Is the highlighted ship unlocked in the save? */
  isLocked(ship = this.highlighted) {
    return !isUnlocked(this.unlocked, ship.id);
  }

  /** Move the highlight by delta (clamped at both ends), follow + refresh. */
  move(delta) {
    const next = Phaser.Math.Clamp(this.highlightIndex + delta, 0, SHIPS.length - 1);
    if (next === this.highlightIndex) return;
    this.highlightIndex = next;
    this.shipPage = followPage(this.highlightIndex, MENU_PAGE_SIZE, SHIPS.length);
    playSfx('waveStart'); // blip: highlight moved
    this.refresh();
  }

  /** Tap on a card: jump the highlight straight to that ship. */
  selectIndex(index) {
    if (index < 0 || index >= SHIPS.length) return;
    if (index === this.highlightIndex) return;
    this.highlightIndex = index;
    this.shipPage = followPage(this.highlightIndex, MENU_PAGE_SIZE, SHIPS.length);
    playSfx('waveStart');
    this.refresh();
  }

  /**
   * Confirm the highlighted ship: unlocked ships are persisted as the
   * equipped ship (saveGame) and boot the run; locked ships flash the
   * "earn shards" message and do nothing else (the Hangar arrives in M8).
   */
  confirm() {
    const ship = this.highlighted;
    if (this.isLocked(ship)) {
      this.flashLocked();
      return;
    }
    this.save.equippedShip = ship.id;
    saveGame(this.storage, this.save);
    // Exposed for the e2e save-persistence check.
    this.equippedAndStarting = ship.id;
    playSfx('upgradePick');
    // Boot the run with the chosen ship (Game resolves data.shipId first,
    // see its create()).
    changeScene(this, 'Game', { shipId: ship.id });
  }

  /** Show the LOCKED flash message for a moment (rate-safe). */
  flashLocked() {
    playSfx('waveStart'); // short blip: "can't start with this one"
    if (this.lockedFlashTimer) this.lockedFlashTimer.remove(false);
    this.lockedFlash.setVisible(true).setAlpha(1);
    this.lockedFlashTimer = this.time.delayedCall(LOCKED_MSG_MS, () => {
      this.lockedFlashTimer = null;
      this.tweens.add({
        targets: this.lockedFlash,
        alpha: 0,
        duration: 300,
        onComplete: () => this.lockedFlash.setVisible(false),
      });
    });
  }

  /** Esc / P / the BACK tag: back to the Title. */
  goBack() {
    changeScene(this, 'Title');
  }

  /** Repaint cards, ring, detail panel and bars for the highlight. */
  refresh() {
    const ship = this.highlighted;
    const locked = this.isLocked(ship);
    // v5-M9: the visible page follows the highlight; off-page cards hide.
    this.layoutCardRow();
    // Cards: highlight ring rides the selected card; locked cards dim.
    this.cards.forEach((card, i) => {
      const selected = i === this.highlightIndex;
      card.sprite.setAlpha(!this.isLocked(card.ship) ? 1 : 0.55);
      card.sprite.setScale(selected ? 1.25 : 1);
      card.name.setColor(selected ? '#ffffff' : '#9aa0b4');
      card.tag.setText(this.isLocked(card.ship)
        ? `${card.ship.price} ◆` : (card.ship.price === 0 ? 'STARTER' : 'OWNED'));
    });
    const card = this.cards[this.highlightIndex];
    this.ring.setPosition(card.sprite.x, card.sprite.y);

    // Detail panel.
    const draw = SHIP_DRAW[ship.id];
    this.big.setTexture(draw.key);
    if (draw.tintable) this.big.setTint(this.playerHue());
    else this.big.clearTint();
    for (const layer of this.nameText) layer.setText(ship.name.toUpperCase());
    this.descText.setText(ship.desc);
    // v4-M5: ability name + cooldown and one-liner, straight from the table.
    const ab = abilityFor(ship.id);
    this.abilityText.setText(abilityLineText(ab));
    this.abilityDescText.setText(abilityOneLiner(ab));
    this.priceText.setText(locked
      ? `LOCKED — ${ship.price} ◆ IN THE HANGAR`
      : (ship.price === 0 ? 'FREE — YOUR STARTER' : 'UNLOCKED'));
    this.priceText.setColor(locked ? '#ffd23f' : '#9aa0b4');
    this.startButton.forEach((layer) => layer.setAlpha(locked ? 0.35 : 1));

    // Stat bars: normalised across the roster's ranges.
    const clamp01 = (v) => Phaser.Math.Clamp(v, 0, 1);
    this.setBar('speed', clamp01((ship.speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN)));
    this.setBar('lives', clamp01(ship.lives / LIVES_MAX));
    this.setBar('fire', clamp01(
      (FIRE_MAX_MS - ship.fireCooldownMs) / (FIRE_MAX_MS - FIRE_MIN_MS)));
    // Special badge in the desc line keeps Prism/Bulwark readable.
    if (ship.special === 'altHue') this.descText.setText(`${ship.desc}  [ALT HUES]`);
    else if (ship.special === 'shieldStart') this.descText.setText(`${ship.desc}  [STARTS SHIELDED]`);

    // Restart the looping demo for the newly highlighted ship.
    this.demo.setShip(ship.id, () => ({ x: this.big.x, y: this.big.y }));
  }

  /** Set one bar's fill fraction (bar fill widths are in layoutViewport). */
  setBar(key, fraction) {
    const bar = this.bars[key];
    bar.fill.width = Math.round(170 * fraction);
  }

  /** The hue the preview hulls are tinted with (HUD-style consistency). */
  playerHue() {
    return 0xff2bd6; // magenta: the default hue the run starts with
  }

  /**
   * Place the CURRENT page's cards across the base (four per page, as the
   * original four-card row) and hide every other page's cards — hidden
   * sprites drop out of the input system too, so ‹ › + taps are the only
   * way across pages.
   */
  layoutCardRow() {
    const base = baseOf(this);
    const rowY = base.y + 300;
    const slot = base.width / MENU_PAGE_SIZE;
    this.cards.forEach((card, i) => {
      const on = onVisiblePage(i, this.shipPage, MENU_PAGE_SIZE, SHIPS.length);
      card.sprite.setVisible(on);
      card.name.setVisible(on);
      card.tag.setVisible(on);
      if (!on) return;
      const cx = base.x + slot * ((i % MENU_PAGE_SIZE) + 0.5);
      card.sprite.setPosition(cx, rowY);
      card.name.setPosition(cx, rowY + 34);
      card.tag.setPosition(cx, rowY + 52);
    });
    this.pageText.setText(
      `PAGE ${this.shipPage + 1}/${pageCount(SHIPS.length, MENU_PAGE_SIZE)}`);
  }

  /** Place everything against the base rect; re-run on every resize. */
  layoutViewport() {
    const base = baseOf(this);
    // A resize mid-demo re-lays the hull out: reset the demo's tweens and
    // sprites, but keep the loop running (stop() would kill it for good).
    this.demo.relayout();
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 100);

    // Ship row: the CURRENT page's four slots across the base, arrows at
    // the flanks (v5-M9: nine ships page four-across; the page follows the
    // highlight — see layoutCardRow).
    this.layoutCardRow();
    this.prevButton.setPosition(base.x + 16, base.y + 300);
    this.nextButton.setPosition(base.right - 16, base.y + 300);
    this.pageText.setPosition(base.cx, base.y + 258);
    const selected = this.cards[this.highlightIndex];
    this.ring.setPosition(selected.sprite.x, selected.sprite.y);

    // Detail panel.
    this.big.setPosition(base.cx, base.y + 470);
    for (const layer of this.nameText) {
      layer.setPosition(base.cx, base.y + 565);
    }
    this.descText.setPosition(base.cx, base.y + 598);
    this.abilityText.setPosition(base.cx, base.y + 630);
    this.abilityDescText.setPosition(base.cx, base.y + 653);
    this.priceText.setPosition(base.cx, base.y + 682);

    // Stat bars, stacked: label right-aligned left of a 170px track. Only
    // the visible bars take a row (touch runs skip SPEED — see create).
    const barX = base.cx - 60;
    this.barKeys.forEach((key, i) => {
      const y = base.y + 716 + i * 26;
      const bar = this.bars[key];
      bar.label.setPosition(barX - 12, y);
      bar.track.setPosition(barX, y);
      bar.fill.setPosition(barX, y);
    });

    // START + BACK + prompt.
    for (const layer of this.startButton) {
      layer.setPosition(base.cx, base.y + 842);
    }
    this.startHit.setPosition(base.cx, base.y + 842);
    this.lockedFlash.setPosition(base.cx, base.y + 800);
    this.backButton.setPosition(base.cx, base.y + 898);
    this.prompt.setPosition(base.cx, base.y + 200);
    // The hull teleported with the layout: re-seed the preview sampler so
    // the jump doesn't read as one huge movement frame (v5-M11).
    this.previewLastX = null;
  }

  /**
   * v5-M11: drive the Ship Select preview's banking + trail. A gentle
   * virtual sway (sin of time) plus the hull's REAL per-frame movement (the
   * ability demo's dash moves it) feed bankAngleDeg; settleToward eases the
   * tilt, and the same ThrusterTrail as gameplay draws the plume in the
   * preview's hue under the hull.
   * @param {number} time scene time in ms
   */
  tickPreviewFeel(time) {
    const big = this.big;
    if (!big || !big.visible) return;
    const dt = this.previewLastT === null
      ? 16 : Math.max(1, Math.min(100, time - this.previewLastT));
    const realVx = this.previewLastX === null
      ? 0 : Math.max(-600, Math.min(600, (big.x - this.previewLastX) / dt * 1000));
    this.previewLastX = big.x;
    this.previewLastT = time;
    const swayVx = Math.sin(time / 950) * PREVIEW_SWAY_VX;
    const vx = swayVx + realVx;
    this.previewBank = settleToward(
      this.previewBank, bankAngleDeg(vx, PREVIEW_MAX_SPEED), dt);
    big.setRotation(this.previewBank * Math.PI / 180);
    const draw = SHIP_DRAW[this.highlighted.id];
    const scale = big.scaleX;
    this.previewTrail.update({
      x: big.x,
      y: big.y + (draw.height / 2 - 2) * scale, // the engine line
      vx,
      maxSpeed: PREVIEW_MAX_SPEED,
      hue: this.playerHue(),
      hullWidth: draw.width * scale * 0.55,
      time,
    });
  }

  update(time) {
    this.starfield.update(time);
    this.tickPreviewFeel(time); // v5-M11: the preview banks + trails
    const k = this.keys;
    if (Phaser.Input.Keyboard.JustDown(k.left)
      || Phaser.Input.Keyboard.JustDown(k.a)) this.move(-1);
    if (Phaser.Input.Keyboard.JustDown(k.right)
      || Phaser.Input.Keyboard.JustDown(k.d)) this.move(1);
    if (Phaser.Input.Keyboard.JustDown(k.esc)
      || Phaser.Input.Keyboard.JustDown(k.p)) {
      this.goBack();
      return;
    }
    if (time >= this.armedAt
      && (Phaser.Input.Keyboard.JustDown(k.space)
        || Phaser.Input.Keyboard.JustDown(k.enter))) {
      this.confirm();
    }
  }
}