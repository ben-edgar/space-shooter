/* global Phaser */
// The post-wave upgrade card screen (v2 M5, v3 M3): 3 drafted cards stacked
// inside the 540x960 base over a dimmed world. Pick by tapping a card
// (touch) — the keyboard wiring lives in the Game scene, which forwards
// keys here (1/2/3, arrows+Enter, R reroll, L lock). Pure geometry is
// src/logic/cards.js; this module only draws and hit-tests.
//
// v3 M3 additions:
// - LEVEL-UP offers badge "Lv II"/"Lv III" (cardFor's level) and the desc
//   is already the NEXT level's stat line;
// - CURSED cards (card.cursed): red-tinted panel, ☠ by the name and the
//   downside line under the desc;
// - EVOLVED cards (card.evolvesFrom): gold frame + an "EVOLVED" flourish;
//   pair partners (card.evolvesWith) hint at their partner;
// - the LOCKED card is badged and pinned;
// - REROLL (live price) + LOCK (flat cost) buttons under the stack, greyed
//   out when the run's shards can't pay. On touch the LOCK button arms a
//   "tap a card to lock" mode (tap it again to cancel).
import { baseOf, onViewportResize } from './viewport.js';
import { isTouchDevice } from './touch.js';
import { upgradeCardRects, romanNumeral } from '../logic/cards.js';
import { upgradeById } from '../logic/upgrades.js';

/** Rarity colors (CSS): readable on the dark card fill at every tier. */
export const RARITY_COLORS = {
  common: '#d5d9e6', // light grey
  rare: '#22e6ff', // cyan
  epic: '#ff2bd6', // magenta
};
/** Same tiers as Phaser fill/stroke numbers for the card frames. */
export const RARITY_HEX = {
  common: 0xd5d9e6,
  rare: 0x22e6ff,
  epic: 0xff2bd6,
};

const CARD_FILL = 0x140b28; // dark panel, readable against the dim
const CARD_FILL_HOT = 0x241546; // highlighted card
const CARD_FILL_CURSED = 0x2a0a16; // cursed panel: red-shifted dark
const CURSED_HEX = 0xff3355; // cursed frame / skull red
const EVOLVED_HEX = 0xffd23f; // evolved frame: gold
const LOCKED_COLOR = '#22e6ff'; // lock badge cyan
const DEPTH = 21; // above the dim (19) and the wave card layer (20)

// v5-M4 card ICONS: a small glyph in front of the card name, keyed by the
// card's `icon` field (src/logic/upgrades.js). Characters chosen to render
// in every monospace fallback the phone and headless Chrome share — no
// image assets, and the name line still fits at 390 px width.
export const ICON_GLYPHS = {
  speed: '»', // thrust: velocity chevrons
  mark: '✕', // chromatic mark: the X struck on a marked foe
  thorn: '✳', // thorn burst: radiating spikes
  rhythm: '♪', // rhythm: alternating kill hues
  charge: 'ϟ', // flip charge: a coiled bolt
  parry: '⊘', // parry: the bullet turned away
  overflow: '≫', // overflow: damage spilling over
  arc: '↯', // chain arc: the arc leaping to the next foe
  wind: '≋', // second wind: one more gust
};

// M9 reveal/outro timing (pure constants; cosmetic only — input works from
// frame one and a pick never waits on these tweens).
const REVEAL_STAGGER_MS = 80; // gap between card i and card i+1
const REVEAL_MS = 240; // one card's slide+fade duration
const REVEAL_RISE = 36; // px each card slides up from
const GLOW_PULSE_MS = 320; // one rarity-glow pulse half-cycle
const OUTRO_MS = 200; // pick flash + others fading out

// Shop button geometry (540-wide base): two 200x44 buttons under the stack.
const BUTTON_W = 200;
const BUTTON_H = 44;
const BUTTON_GAP = 24;

/**
 * Show the upgrade card screen. The caller freezes the world (the Game uses
 * its card flag); this module draws the dim, the title, the cards, the
 * reroll/lock shop row and the input hint, and reports back via opts.
 * @param {Phaser.Scene} scene the Game scene
 * @param {Array<object>} cards cardFor-shaped cards (id, name, rarity,
 *        desc, level, maxLevel, cursed?, downside?, evolvesWith?,
 *        evolvesFrom?)
 * @param {{onPick: (index: number) => void,
 *          onReroll?: () => void,
 *          onLock?: (index: number) => void,
 *          getBalance?: () => number,
 *          getRerollCost?: () => number,
 *          lockCost?: number,
 *          lockedId?: string|null}} opts
 * @returns {object} the live screen (see the returned literal)
 */
export function showUpgradeCards(scene, cards, opts) {
  const base = baseOf(scene);
  const touch = isTouchDevice();
  const lockCost = Number.isFinite(opts.lockCost) ? opts.lockCost : 10;

  // Dim covers the WHOLE canvas (darkens the starfield too), like PAUSED.
  const dim = scene.add.rectangle(
    0, 0, scene.scale.width, scene.scale.height, 0x05010f, 0.72,
  ).setOrigin(0).setDepth(DEPTH - 2);

  const title = scene.add.text(0, 0, 'CHOOSE AN UPGRADE', {
    fontFamily: 'monospace',
    fontSize: '28px',
    fontStyle: 'bold',
    color: '#ffffff',
  }).setOrigin(0.5).setDepth(DEPTH);

  const hint = scene.add.text(0, 0,
    touch
      ? 'TAP A CARD TO PICK'
      : '1/2/3 · ARROWS+ENTER · R REROLL · L LOCK', {
      fontFamily: 'monospace',
      fontSize: touch ? '14px' : '13px',
      color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(DEPTH);

  let rects = upgradeCardRects(base, cards.length);
  const glows = []; // rarity halos behind the cards (M9 pulse + destroy)
  const items = cards.map((card, i) => {
    const evolved = Array.isArray(card.evolvesFrom);
    const cursed = card.cursed === true;
    const colorHex = evolved ? EVOLVED_HEX
      : cursed ? CURSED_HEX : (RARITY_HEX[card.rarity] ?? 0xffffff);
    const colorCss = evolved ? '#ffd23f'
      : cursed ? '#ff5577' : (RARITY_COLORS[card.rarity] ?? '#ffffff');
    const glow = scene.add.rectangle(0, 0, 10, 10, colorHex, 0)
      .setDepth(DEPTH - 1); // halo peeks out from behind the card edge
    glows.push(glow);
    const bg = scene.add.rectangle(
      0, 0, rects[i].width, rects[i].height,
      cursed ? CARD_FILL_CURSED : CARD_FILL, 0.96,
    ).setStrokeStyle(2, colorHex, 0.9).setDepth(DEPTH)
      .setInteractive({ useHandCursor: true }); // full-card tap target
    const glyph = card.icon && ICON_GLYPHS[card.icon]
      ? `${ICON_GLYPHS[card.icon]} ` : '';
    const name = scene.add.text(0, 0,
      `${cursed ? '☠ ' : ''}${glyph}${card.name}`, {
        fontFamily: 'monospace',
        fontSize: '22px',
        fontStyle: 'bold',
        color: colorCss,
      }).setOrigin(0.5).setDepth(DEPTH + 1);
    // Level-up badge: "Lv II" when the offer levels an owned card up.
    const level = card.level ?? 1;
    const levelTag = level > 1
      ? scene.add.text(0, 0, `LV ${romanNumeral(level)}`, {
        fontFamily: 'monospace',
        fontSize: '13px',
        fontStyle: 'bold',
        color: colorCss,
      }).setOrigin(1, 0.5).setAlpha(0.95).setDepth(DEPTH + 1)
      : null;
    const rarity = scene.add.text(0, 0,
      evolved ? 'EVOLVED' : card.rarity.toUpperCase(), {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: evolved ? 'bold' : '',
        color: colorCss,
      }).setOrigin(0, 0.5).setAlpha(0.9).setDepth(DEPTH + 1);
    const desc = scene.add.text(0, 0, card.desc, {
      fontFamily: 'monospace',
      fontSize: '15px',
      color: '#ffffff',
      align: 'center',
      wordWrap: { width: rects[i].width - 36 },
    }).setOrigin(0.5).setDepth(DEPTH + 1);
    // Third line: cursed downside (red), the evolve-with partner hint, or
    // nothing. One text per card; relayout places it under the desc.
    const partner = card.evolvesWith
      ? upgradeById(card.evolvesWith)?.name : null;
    const extraText = cursed && card.downside
      ? card.downside
      : partner ? `EVOLVES WITH ${partner.toUpperCase()}` : '';
    const extra = extraText
      ? scene.add.text(0, 0, extraText, {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: cursed ? '#ff5577' : evolved ? '#ffd23f' : '#9aa0b4',
        align: 'center',
        wordWrap: { width: rects[i].width - 36 },
      }).setOrigin(0.5).setDepth(DEPTH + 1)
      : null;
    const locked = opts.lockedId != null && card.id === opts.lockedId;
    const lockTag = locked
      ? scene.add.text(0, 0, 'LOCKED', {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: LOCKED_COLOR,
      }).setOrigin(0, 1).setDepth(DEPTH + 2)
      : null;
    const key = scene.add.text(0, 0, `[${i + 1}]`, {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#9aa0b4',
    }).setOrigin(1, 1).setDepth(DEPTH + 1);
    bg.on('pointerdown', () => {
      if (screen.lockMode) {
        // Touch LOCK flow: the armed lock mode turns the next card tap
        // into a lock instead of a pick.
        const wasLocking = screen.lockMode;
        screen.lockMode = false;
        refreshLockButton();
        if (wasLocking) opts.onLock?.(i);
      } else {
        opts.onPick(i);
      }
    });
    return { bg, name, rarity, desc, extra, levelTag, lockTag, key };
  });

  // --- Shop row: REROLL (live price) + LOCK (flat cost) ------------------
  const shopOn = typeof opts.onReroll === 'function'
    || typeof opts.onLock === 'function';
  const rerollCost = () => (Number.isFinite(opts.getRerollCost?.())
    ? opts.getRerollCost() : 10);
  const makeButton = (label, onClick) => {
    const bg2 = scene.add.rectangle(0, 0, BUTTON_W, BUTTON_H, 0x140b28, 0.9)
      .setStrokeStyle(1.5, 0x9aa0b4, 0.8).setDepth(DEPTH)
      .setInteractive({ useHandCursor: true });
    const text = scene.add.text(0, 0, label, {
      fontFamily: 'monospace',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#eafeff',
    }).setOrigin(0.5).setDepth(DEPTH + 1);
    bg2.on('pointerdown', () => {
      if (bg2.alpha < 0.6) return; // greyed out: unaffordable
      onClick();
    });
    return { bg: bg2, text };
  };
  const rerollBtn = shopOn && typeof opts.onReroll === 'function'
    ? makeButton('REROLL', () => opts.onReroll()) : null;
  const lockBtn = shopOn && typeof opts.onLock === 'function'
    ? makeButton(`LOCK \u25C6${lockCost}`, () => {
      if (touch) {
        // Touch: arm "tap a card to lock" (tap LOCK again to cancel).
        screen.lockMode = !screen.lockMode;
        refreshLockButton();
      } else {
        opts.onLock(screen.highlight);
      }
    })
    : null;
  const shopParts = [];
  for (const b of [rerollBtn, lockBtn]) {
    if (b) shopParts.push(b.bg, b.text);
  }

  /** Repaint the shop buttons: labels carry the live prices, grey = can't pay. */
  const refreshShop = () => {
    const balance = Number.isFinite(opts.getBalance?.())
      ? opts.getBalance() : Infinity;
    if (rerollBtn) {
      const cost = rerollCost();
      rerollBtn.text.setText(`REROLL \u25C6${cost}`);
      const afford = balance >= cost;
      rerollBtn.bg.setAlpha(afford ? 1 : 0.35);
      rerollBtn.text.setAlpha(afford ? 1 : 0.35);
      rerollBtn.bg.setStrokeStyle(1.5, afford ? 0x9aa0b4 : 0x4a4f60, 0.8);
    }
    if (lockBtn) {
      const locked = scene.lockedCardId != null;
      const afford = balance >= lockCost && !locked;
      lockBtn.text.setText(screen.lockMode
        ? 'TAP A CARD' : `LOCK \u25C6${lockCost}`);
      lockBtn.bg.setAlpha(afford || screen.lockMode ? 1 : 0.35);
      lockBtn.text.setAlpha(afford || screen.lockMode ? 1 : 0.35);
      lockBtn.bg.setStrokeStyle(
        1.5, screen.lockMode ? 0x22e6ff : afford ? 0x9aa0b4 : 0x4a4f60, 0.8);
    }
  };
  const refreshLockButton = refreshShop;

  let highlight = 0;
  let destroyed = false;
  let outro = false; // pick flash is playing: input/relayout stop mattering

  /** Repaint highlight state: the chosen card gets a bright fill + fat frame. */
  const paint = () => {
    items.forEach((item, i) => {
      const hot = i === highlight;
      const hex = items[i].bg.strokeColor;
      item.bg
        .setFillStyle(hot ? CARD_FILL_HOT
          : cards[i].cursed ? CARD_FILL_CURSED : CARD_FILL, 0.96)
        .setStrokeStyle(hot ? 4 : 2, hex, hot ? 1 : 0.9);
      item.name.setAlpha(hot ? 1 : 0.85);
    });
  };

  /** Re-place everything against the (possibly new) base rect. */
  const relayout = () => {
    if (destroyed || outro) return;
    const b = baseOf(scene);
    rects = upgradeCardRects(b, cards.length);
    dim.setPosition(0, 0).setSize(scene.scale.width, scene.scale.height);
    title.setPosition(b.cx, rects[0].y - 48);
    const cardsBottom = rects[rects.length - 1].y + rects[0].height;
    if (shopParts.length > 0) {
      const by = cardsBottom + 44;
      if (rerollBtn) {
        rerollBtn.bg.setPosition(b.cx - BUTTON_GAP / 2 - BUTTON_W / 2, by);
        rerollBtn.text.setPosition(b.cx - BUTTON_GAP / 2 - BUTTON_W / 2, by);
      }
      if (lockBtn) {
        lockBtn.bg.setPosition(b.cx + BUTTON_GAP / 2 + BUTTON_W / 2, by);
        lockBtn.text.setPosition(b.cx + BUTTON_GAP / 2 + BUTTON_W / 2, by);
      }
    }
    hint.setPosition(b.cx, cardsBottom + 92);
    items.forEach((item, i) => {
      const r = rects[i];
      item.bg.setPosition(r.cx, r.cy).setSize(r.width, r.height);
      item.name.setPosition(r.cx, r.y + 32);
      item.rarity.setPosition(r.x + 18, r.y + 32);
      if (item.levelTag) item.levelTag.setPosition(r.x + r.width - 16, r.y + 32);
      item.desc.setPosition(r.cx, r.cy + (item.extra ? 12 : 22));
      if (item.extra) item.extra.setPosition(r.cx, r.cy + 48);
      if (item.lockTag) item.lockTag.setPosition(r.x + 18, r.y + r.height - 10);
      item.key.setPosition(r.x + r.width - 16, r.y + r.height - 10);
      glows[i].setPosition(r.cx, r.cy)
        .setSize(r.width + 12, r.height + 12);
    });
  };

  const screen = {
    cards,
    highlight: 0,
    /** Touch lock-arm state: the next card tap locks instead of picking. */
    lockMode: false,
    /** Full-card interactive rects — e2e tapObject seam. */
    hitAreas: items.map((item) => item.bg),
    move(delta) {
      if (destroyed || outro) return;
      screen.highlight = (((highlight + delta) % cards.length) + cards.length)
        % cards.length;
      highlight = screen.highlight;
      paint();
    },
    setHighlight(i) {
      if (destroyed || outro || i < 0 || i >= cards.length) return;
      highlight = i;
      screen.highlight = i;
      paint();
    },
    /** Badge a card as locked (the scene just paid for the lock). */
    markLocked(index) {
      const item = items[index];
      if (!item || destroyed || outro || item.lockTag) return;
      item.lockTag = scene.add.text(0, 0, 'LOCKED', {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: LOCKED_COLOR,
      }).setOrigin(0, 1).setDepth(DEPTH + 2);
      const r = rects[index];
      item.lockTag.setPosition(r.x + 18, r.y + r.height - 10);
      relayoutCardExtras(index);
    },
    refreshShop,
    relayout,
    /** e2e seam: the REROLL button's live label (null with no shop). */
    get rerollLabel() { return rerollBtn ? rerollBtn.text.text : null; },
    /**
     * M9 pick outro (cosmetic): the chosen card flashes white and the others
     * fade out over OUTRO_MS, then everything self-destroys. The Game calls
     * this INSTEAD of destroy() when a pick lands — the world is already
     * unfrozen, so the animation can never block input or the next wave.
     * @param {number} pickIndex the chosen card
     */
    playOutro(pickIndex) {
      if (destroyed || outro) return;
      outro = true;
      // Fading cards must not eat taps meant for the (now live) world.
      for (const item of items) item.bg.disableInteractive();
      const all = [];
      for (const item of items) {
        all.push(item.bg, item.name, item.rarity, item.desc, item.key);
        if (item.extra) all.push(item.extra);
        if (item.levelTag) all.push(item.levelTag);
        if (item.lockTag) all.push(item.lockTag);
      }
      const flash = scene.add.rectangle(
        items[pickIndex].bg.x, items[pickIndex].bg.y,
        items[pickIndex].bg.width, items[pickIndex].bg.height,
        0xffffff, 0.85).setDepth(DEPTH + 2);
      scene.tweens.add({
        targets: [flash, ...all, ...shopParts, ...glows, dim, title, hint],
        alpha: 0,
        duration: OUTRO_MS,
        ease: 'Quad.easeOut',
        onComplete: () => screen.destroy(),
      });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const obj of [dim, title, hint, ...glows, ...shopParts]) {
        if (obj.active) obj.destroy();
      }
      for (const item of items) {
        const parts = [item.bg, item.name, item.rarity, item.desc, item.key];
        if (item.extra) parts.push(item.extra);
        if (item.levelTag) parts.push(item.levelTag);
        if (item.lockTag) parts.push(item.lockTag);
        for (const obj of parts) {
          if (obj && obj.active) obj.destroy();
        }
      }
    },
  };

  /** Re-place one card's dynamic extras (markLocked grows the parts list). */
  function relayoutCardExtras(index) {
    const item = items[index];
    const r = rects[index];
    item.desc.setPosition(r.cx, r.cy + (item.extra ? 12 : 22));
    if (item.lockTag) {
      item.lockTag.setPosition(r.x + 18, r.y + r.height - 10);
    }
  }

  relayout();
  paint();
  refreshShop();

  // M9 reveal: cards slide/fade in staggered (~80ms apart) with a rarity
  // glow pulse behind each. Purely cosmetic — the cards are interactive and
  // the keys work from the first frame, mid-animation included (the e2e spec
  // picks DURING the reveal). A mid-reveal resize just retargets nothing:
  // relayout re-places the objects and the tweens carry on.
  // `revealDone` is an e2e seam: false until the whole reveal finished.
  screen.revealDone = false;
  items.forEach((item, i) => {
    const objs = [item.bg, item.name, item.rarity, item.desc, item.key];
    if (item.extra) objs.push(item.extra);
    if (item.levelTag) objs.push(item.levelTag);
    const finalY = objs.map((o) => o.y);
    objs.forEach((o, j) => {
      o.setAlpha(0);
      o.y = finalY[j] + REVEAL_RISE;
      // One tween per object: a Phaser tween takes an ARRAY property value
      // as a random range, not per-target values, so each object gets its
      // own tween to land on its own slot.
      scene.tweens.add({
        targets: o,
        alpha: 1,
        y: finalY[j],
        delay: i * REVEAL_STAGGER_MS,
        duration: REVEAL_MS,
        ease: 'Cubic.easeOut',
      });
    });
    // Rarity glow: one pulse each (up and back down), staggered with the card.
    scene.tweens.add({
      targets: glows[i],
      alpha: 0.38,
      duration: GLOW_PULSE_MS,
      delay: REVEAL_MS + i * REVEAL_STAGGER_MS,
      yoyo: true,
      repeat: 1,
      ease: 'Sine.easeInOut',
    });
  });
  scene.time.delayedCall(
    REVEAL_MS + (cards.length - 1) * REVEAL_STAGGER_MS + 2 * GLOW_PULSE_MS,
    () => { screen.revealDone = true; });

  onViewportResize(scene, () => screen.relayout());
  return screen;
}