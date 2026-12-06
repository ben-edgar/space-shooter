/* global Phaser */
// The post-wave upgrade card screen (v2 M5): 3 drafted cards stacked inside
// the 540x960 base over a dimmed world. Pick by tapping a card (touch) — the
// keyboard wiring lives in the Game scene, which forwards keys here. Pure
// geometry is src/logic/cards.js; this module only draws and hit-tests.
import { baseOf, onViewportResize } from './viewport.js';
import { isTouchDevice } from './touch.js';
import { upgradeCardRects } from '../logic/cards.js';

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
const DEPTH = 21; // above the dim (19) and the wave card layer (20)

/**
 * Show the upgrade card screen. The caller freezes the world (the Game uses
 * its card flag); this module draws the dim, the title, the cards and the
 * input hint, and reports picks back via opts.onPick(index).
 * @param {Phaser.Scene} scene the Game scene
 * @param {Array<{id: string, name: string, rarity: string, desc: string}>} cards
 * @param {{onPick: (index: number) => void}} opts
 * @returns {{cards: Array, highlight: number, hitAreas: Array,
 *            move: (delta: number) => void, setHighlight: (i: number) => void,
 *            relayout: () => void, destroy: () => void}} the live screen
 */
export function showUpgradeCards(scene, cards, opts) {
  const base = baseOf(scene);
  const touch = isTouchDevice();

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
    touch ? 'TAP A CARD TO PICK' : '1/2/3 · ARROWS + ENTER', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(DEPTH);

  let rects = upgradeCardRects(base, cards.length);
  const items = cards.map((card, i) => {
    const colorHex = RARITY_HEX[card.rarity] ?? 0xffffff;
    const colorCss = RARITY_COLORS[card.rarity] ?? '#ffffff';
    const bg = scene.add.rectangle(
      0, 0, rects[i].width, rects[i].height, CARD_FILL, 0.96,
    ).setStrokeStyle(2, colorHex, 0.9).setDepth(DEPTH)
      .setInteractive({ useHandCursor: true }); // full-card tap target
    const name = scene.add.text(0, 0, card.name, {
      fontFamily: 'monospace',
      fontSize: '22px',
      fontStyle: 'bold',
      color: colorCss,
    }).setOrigin(0.5).setDepth(DEPTH + 1);
    const rarity = scene.add.text(0, 0, card.rarity.toUpperCase(), {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: colorCss,
    }).setOrigin(0, 0.5).setAlpha(0.9).setDepth(DEPTH + 1);
    const desc = scene.add.text(0, 0, card.desc, {
      fontFamily: 'monospace',
      fontSize: '15px',
      color: '#ffffff',
      align: 'center',
      wordWrap: { width: rects[i].width - 36 },
    }).setOrigin(0.5).setDepth(DEPTH + 1);
    const key = scene.add.text(0, 0, `[${i + 1}]`, {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#9aa0b4',
    }).setOrigin(1, 1).setDepth(DEPTH + 1);
    bg.on('pointerdown', () => opts.onPick(i));
    return { bg, name, rarity, desc, key };
  });

  let highlight = 0;
  let destroyed = false;

  /** Repaint highlight state: the chosen card gets a bright fill + fat frame. */
  const paint = () => {
    items.forEach((item, i) => {
      const hot = i === highlight;
      item.bg
        .setFillStyle(hot ? CARD_FILL_HOT : CARD_FILL, 0.96)
        .setStrokeStyle(
          hot ? 4 : 2, RARITY_HEX[cards[i].rarity] ?? 0xffffff,
          hot ? 1 : 0.9);
      item.name.setAlpha(hot ? 1 : 0.85);
    });
  };

  /** Re-place everything against the (possibly new) base rect. */
  const relayout = () => {
    if (destroyed) return;
    const b = baseOf(scene);
    rects = upgradeCardRects(b, cards.length);
    dim.setPosition(0, 0).setSize(scene.scale.width, scene.scale.height);
    title.setPosition(b.cx, rects[0].y - 48);
    hint.setPosition(b.cx, rects[rects.length - 1].y + rects[0].height + 28);
    items.forEach((item, i) => {
      const r = rects[i];
      item.bg.setPosition(r.cx, r.cy).setSize(r.width, r.height);
      item.name.setPosition(r.cx, r.y + 34);
      item.rarity.setPosition(r.x + 18, r.y + 34);
      item.desc.setPosition(r.cx, r.cy + 24);
      item.key.setPosition(r.x + r.width - 16, r.y + r.height - 10);
    });
  };

  const screen = {
    cards,
    highlight: 0,
    /** Full-card interactive rects — e2e tapObject seam. */
    hitAreas: items.map((item) => item.bg),
    move(delta) {
      if (destroyed) return;
      screen.highlight = (((highlight + delta) % cards.length) + cards.length)
        % cards.length;
      highlight = screen.highlight;
      paint();
    },
    setHighlight(i) {
      if (destroyed || i < 0 || i >= cards.length) return;
      highlight = i;
      screen.highlight = i;
      paint();
    },
    relayout,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      dim.destroy();
      title.destroy();
      hint.destroy();
      for (const item of items) {
        item.bg.destroy();
        item.name.destroy();
        item.rarity.destroy();
        item.desc.destroy();
        item.key.destroy();
      }
    },
  };

  relayout();
  paint();
  onViewportResize(scene, () => screen.relayout());
  return screen;
}