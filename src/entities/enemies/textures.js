// Enemy texture construction (extracted from src/entities/Enemies.js
// unchanged — M2 split). Shape drawers: plain graphics calls on a size x
// size cell, hue-filled with a bright outline. All shapes are drawn
// point/face DOWN where it matters — enemies come at the player from above.
import { HUE_MAGENTA, HUE_CYAN } from '../../logic/hues.js';

// Per-hue outline styles: each hue gets its own generated textures with a
// matching bright outline, so no tint multiplication muddies the colors.
const HUE_STYLES = {
  [HUE_MAGENTA]: { stroke: 0xff9dee },
  [HUE_CYAN]: { stroke: 0x9df3ff },
};

/** Texture size in px per type: shape AND size read the type at a glance. */
const TYPE_SIZES = {
  diver: 22, // triangle, pointing down
  splitling: 14, // small square
  sniper: 24, // diamond
  kamikaze: 22, // dart/arrow
  tank: 32, // big hexagon
  splitter: 22, // ring
  flinker: 20, // hollow diamond (v3 M5)
  guardian: 28, // hex inside a shield ring (v3 M5)
  miner: 26, // wide triangle (v3 M5)
};

/** Texture key for one type+hue pair (generated on demand, both hues eager). */
export function enemyTextureKey(type, hue) {
  return `enemy_${type}_${hue === HUE_CYAN ? 'c' : 'm'}`;
}

const SHAPES = {
  diver(g, s, hue, stroke) {
    const cx = s / 2;
    const pts = [{ x: cx, y: s - 2 }, { x: 2, y: 3 }, { x: s - 2, y: 3 }];
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2, stroke, 1);
    g.strokePoints(pts, true);
    g.fillStyle(0x05010f, 1);
    g.fillCircle(cx, s * 0.42, 3);
  },
  splitling(g, s, hue, stroke) {
    g.fillStyle(hue, 1);
    g.fillRect(2, 2, s - 4, s - 4);
    g.lineStyle(2, stroke, 1);
    g.strokeRect(2, 2, s - 4, s - 4);
    g.fillStyle(0x05010f, 1);
    g.fillRect(s / 2 - 2, s / 2 - 2, 4, 4);
  },
  sniper(g, s, hue, stroke) {
    const cx = s / 2;
    const pts = [
      { x: cx, y: 1 }, { x: s - 1, y: cx }, { x: cx, y: s - 1 }, { x: 1, y: cx },
    ];
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2, stroke, 1);
    g.strokePoints(pts, true);
    g.fillStyle(0x05010f, 1);
    g.fillCircle(cx, cx, 3.5);
  },
  kamikaze(g, s, hue, stroke) {
    const cx = s / 2;
    // Downward dart: nose at the bottom, swept wings up top.
    const pts = [
      { x: cx, y: s - 1 }, { x: s - 2, y: 2 }, { x: cx, y: s * 0.42 },
      { x: 2, y: 2 },
    ];
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2, stroke, 1);
    g.strokePoints(pts, true);
  },
  tank(g, s, hue, stroke) {
    const cx = s / 2;
    const r = s / 2 - 2;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2; // pointy top
      pts.push({ x: cx + r * Math.cos(a), y: cx + r * Math.sin(a) });
    }
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2.5, stroke, 1);
    g.strokePoints(pts, true);
    // Armor plating: a second inner hex outline + heavy dark core.
    g.lineStyle(1.5, stroke, 0.55);
    g.strokePoints(pts.map((p) => ({
      x: cx + (p.x - cx) * 0.55, y: cx + (p.y - cx) * 0.55,
    })), true);
    g.fillStyle(0x05010f, 1);
    g.fillCircle(cx, cx, 4.5);
  },
  splitter(g, s, hue, stroke) {
    const cx = s / 2;
    // A true ring: thick hue band with bright edges and a hollow dark core,
    // visually nothing like the solid diver triangle.
    g.lineStyle(s * 0.2, hue, 1);
    g.strokeCircle(cx, cx, s / 2 - s * 0.14);
    g.lineStyle(1.5, stroke, 1);
    g.strokeCircle(cx, cx, s / 2 - 1);
    g.lineStyle(1.5, stroke, 0.7);
    g.strokeCircle(cx, cx, s / 2 - s * 0.26);
  },
  // v3 M5 -------------------------------------------------------------
  flinker(g, s, hue, stroke) {
    const cx = s / 2;
    // HOLLOW diamond (the sniper's is solid): a bright hue edge around a
    // dark core with a glowing center dot — the blinking beacon.
    const pts = [
      { x: cx, y: 1 }, { x: s - 1, y: cx }, { x: cx, y: s - 1 }, { x: 1, y: cx },
    ];
    g.fillStyle(hue, 0.35);
    g.fillPoints(pts, true);
    g.lineStyle(2.5, hue, 1);
    g.strokePoints(pts, true);
    g.lineStyle(1, stroke, 1);
    g.strokePoints(pts, true);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(cx, cx, 2.5);
  },
  guardian(g, s, hue, stroke) {
    const cx = s / 2;
    // Hex core (smaller than the tank's) INSIDE a separate ring: the shield
    // read is the gap between hull and ring. The live shield ring visual is
    // a separate image that tracks the enemy (behavior.js).
    const r = s * 0.28;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      pts.push({ x: cx + r * Math.cos(a), y: cx + r * Math.sin(a) });
    }
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(1.5, stroke, 1);
    g.strokePoints(pts, true);
    g.fillStyle(0x05010f, 1);
    g.fillCircle(cx, cx, 3);
    // Faint static halo where the shield ring rides (the live ring image
    // sits on top at GUARDIAN_SHIELD_HP scale).
    g.lineStyle(1.5, hue, 0.4);
    g.strokeCircle(cx, cx, s / 2 - 1.5);
  },
  miner(g, s, hue, stroke) {
    const cx = s / 2;
    // Wide flat-bottom triangle with a cargo notch: reads as a hauler.
    const pts = [
      { x: s - 1, y: s * 0.3 }, { x: 1, y: s * 0.3 }, { x: cx, y: s - 2 },
    ];
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2, stroke, 1);
    g.strokePoints(pts, true);
    // Cargo bay: dark slot along the top edge.
    g.fillStyle(0x05010f, 1);
    g.fillRect(cx - 4, s * 0.3 + 2, 8, 4);
  },
};

function buildEnemyTypeTexture(scene, type, hue) {
  const key = enemyTextureKey(type, hue);
  if (scene.textures.exists(key)) return;
  const s = TYPE_SIZES[type];
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Soft glow halo (shared by every shape).
  g.fillStyle(hue, 0.16);
  g.fillCircle(s / 2, s / 2, s / 2);
  SHAPES[type](g, s, hue, HUE_STYLES[hue].stroke);
  g.generateTexture(key, s, s);
  g.destroy();
}

export function buildEnemyTexture(scene) {
  for (const type of Object.keys(TYPE_SIZES)) {
    buildEnemyTypeTexture(scene, type, HUE_MAGENTA);
    buildEnemyTypeTexture(scene, type, HUE_CYAN);
  }
}

export function buildSparkTexture(scene) {
  if (scene.textures.exists('spark')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillCircle(3, 3, 3);
  g.generateTexture('spark', 6, 6);
  g.destroy();
}

/** Thin white line shard for the 'Shatter' boom cosmetic (v2 M8). */
export function buildShardLineTexture(scene) {
  if (scene.textures.exists('shardline')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillRect(0, 0, 10, 2);
  g.generateTexture('shardline', 10, 2);
  g.destroy();
}

/** Small white diamond for the sniper's diamond-shatter death (M9). */
export function buildDiamondShardTexture(scene) {
  if (scene.textures.exists('diamondshard')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillPoints([
    { x: 5, y: 0 }, { x: 10, y: 5 }, { x: 5, y: 10 }, { x: 0, y: 5 },
  ], true);
  g.generateTexture('diamondshard', 10, 10);
  g.destroy();
}