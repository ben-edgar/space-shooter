// Enemy texture construction (extracted from src/entities/Enemies.js
// unchanged — M2 split). Shape drawers: plain graphics calls on a size x
// size cell, hue-filled with a bright outline. All shapes are drawn
// point/face DOWN where it matters — enemies come at the player from above.
import { HUE_MAGENTA, HUE_CYAN } from '../../logic/hues.js';
import { SIGIL_TRI, SIGIL_DOT, markedEnemyTextureKey,
  markedEnemyBulletTextureKey, shipSigilTextureKey } from '../../logic/sigils.js';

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
  binary: 18, // linked orb: bright ring around a bright core (v5-M7)
  bastion: 30, // hex SHELL (ring + inner webbing) over a core (v5-M7)
  lancer: 20, // thin elongated dart (v5-M7)
  weaver: 30, // broad moth: two wing fans over a body (v5-M7)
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
  // v5 M7 -------------------------------------------------------------
  binary(g, s, hue, stroke) {
    const cx = s / 2;
    // A LINK NODE: bright filled core inside a thick hue ring with a dark
    // gap between — the two ends of the beam read as circuit nodes.
    g.lineStyle(2.5, hue, 1);
    g.strokeCircle(cx, cx, s / 2 - 2);
    g.lineStyle(1, stroke, 0.9);
    g.strokeCircle(cx, cx, s / 2 - 0.5);
    g.fillStyle(hue, 1);
    g.fillCircle(cx, cx, s * 0.22);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(cx, cx, s * 0.1);
  },
  bastion(g, s, hue, stroke) {
    const cx = s / 2;
    const r = s / 2 - 2;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      pts.push({ x: cx + r * Math.cos(a), y: cx + r * Math.sin(a) });
    }
    // A SHELL, not a hull: a thick hex BAND with a dark vault inside (the
    // core image rides the dark centre) and webbing spokes. When the shell
    // breaks the sprite swaps to the solid bastionCore texture (other hue).
    g.lineStyle(s * 0.16, hue, 1);
    g.strokePoints(pts, true);
    g.lineStyle(1.5, stroke, 1);
    g.strokePoints(pts, true);
    // Webbing: faint spokes from the rim to the centre.
    g.lineStyle(1, hue, 0.45);
    for (const p of pts) g.lineBetween(cx, cx, p.x, p.y);
    g.fillStyle(0x05010f, 0.55);
    g.fillCircle(cx, cx, s * 0.2);
  },
  lancer(g, s, hue, stroke) {
    const cx = s / 2;
    // THIN ELONGATED dart: a narrow needle pointing down — visibly thinner
    // and longer-looking than the kamikaze's swept arrow.
    const pts = [
      { x: cx, y: s - 1 }, { x: cx + s * 0.16, y: s * 0.3 },
      { x: cx, y: 1 }, { x: cx - s * 0.16, y: s * 0.3 },
    ];
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(1.5, stroke, 1);
    g.strokePoints(pts, true);
    g.fillStyle(0xffffff, 0.85);
    g.fillCircle(cx, s * 0.32, 1.6);
  },
  weaver(g, s, hue, stroke) {
    const cx = s / 2;
    // BROAD MOTH: two wide wing fans swept back over a slim central body.
    for (const dir of [-1, 1]) {
      const wing = [
        { x: cx, y: s * 0.3 },
        { x: cx + dir * (s / 2 - 1), y: s * 0.12 },
        { x: cx + dir * (s * 0.34), y: s * 0.62 },
        { x: cx, y: s * 0.52 },
      ];
      g.fillStyle(hue, 0.9);
      g.fillPoints(wing, true);
      g.lineStyle(1.5, stroke, 1);
      g.strokePoints(wing, true);
    }
    // Body: a slim vertical bar down the middle, nose pointing down.
    g.fillStyle(0x05010f, 1);
    g.fillRect(cx - 2, s * 0.18, 4, s * 0.62);
    g.fillStyle(hue, 1);
    g.fillRect(cx - 1.2, s * 0.2, 2.4, s * 0.56);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(cx, s * 0.78, 1.8);
  },
};

function buildEnemyTypeTexture(scene, type, hue, marked = false) {
  const key = marked ? markedEnemyTextureKey(type, hue)
    : enemyTextureKey(type, hue);
  if (scene.textures.exists(key)) return;
  const s = TYPE_SIZES[type];
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  // Soft glow halo (shared by every shape).
  g.fillStyle(hue, 0.16);
  g.fillCircle(s / 2, s / 2, s / 2);
  SHAPES[type](g, s, hue, HUE_STYLES[hue].stroke);
  // v3-M11 colorblind marks: the hue's sigil baked onto the body — white
  // glyph with a dark edge, big enough to read at every type's size.
  if (marked) drawBodySigil(g, s, hue === HUE_CYAN ? SIGIL_DOT : SIGIL_TRI);
  g.generateTexture(key, s, s);
  g.destroy();
}

/**
 * Draw the colorblind sigil (white glyph, dark edge) at the centre of a
 * type's texture cell. Scales with the type so even 14px splitlings carry a
 * readable mark without swallowing the shape.
 */
function drawBodySigil(g, s, sigil) {
  const cx = s / 2;
  const cy = s / 2;
  const r = Math.max(2.2, s * 0.14); // glyph radius
  g.fillStyle(0x05010f, 0.9);
  if (sigil === SIGIL_DOT) {
    g.fillCircle(cx, cy, r + 1.4);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(cx, cy, r);
  } else {
    const h = r * 1.15;
    const tri = [
      { x: cx, y: cy - h }, { x: cx - h, y: cy + h * 0.7 },
      { x: cx + h, y: cy + h * 0.7 },
    ];
    // Dark edge: the same triangle inflated a touch under the white one.
    const e = 1.4;
    const dark = [
      { x: cx, y: cy - h - e }, { x: cx - h - e, y: cy + h * 0.7 + e },
      { x: cx + h + e, y: cy + h * 0.7 + e },
    ];
    g.fillPoints(dark, true);
    g.fillStyle(0xffffff, 1);
    g.fillPoints(tri, true);
  }
}

/**
 * v5-M7 bastion CORE texture: a solid filled hex in the CORE's hue — the
 * exposed core once the shell breaks (the sprite swaps to this key, and
 * the shell-phase core overlay image rides it while the shell holds).
 * Idempotent; built alongside the enemy textures.
 * @param {Phaser.Scene} scene
 */
export function bastionCoreTextureKey(hue) {
  return `bastionCore_${hue === HUE_CYAN ? 'c' : 'm'}`;
}

export function buildBastionCoreTexture(scene) {
  for (const hue of [HUE_MAGENTA, HUE_CYAN]) {
    const key = bastionCoreTextureKey(hue);
    if (scene.textures.exists(key)) continue;
    const s = TYPE_SIZES.bastion - 8; // a touch smaller than the shell
    const c = s / 2;
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    g.fillStyle(hue, 0.16);
    g.fillCircle(c, c, s / 2);
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      pts.push({ x: c + (s / 2 - 1) * Math.cos(a), y: c + (s / 2 - 1) * Math.sin(a) });
    }
    g.fillStyle(hue, 1);
    g.fillPoints(pts, true);
    g.lineStyle(1.5, HUE_STYLES[hue].stroke, 1);
    g.strokePoints(pts, true);
    g.fillStyle(0x05010f, 1);
    g.fillCircle(c, c, 3);
    g.generateTexture(key, s, s);
    g.destroy();
  }
}

export function buildEnemyTexture(scene) {
  for (const type of Object.keys(TYPE_SIZES)) {
    buildEnemyTypeTexture(scene, type, HUE_MAGENTA);
    buildEnemyTypeTexture(scene, type, HUE_CYAN);
  }
  buildBastionCoreTexture(scene);
}

/**
 * v3-M11 colorblind marks: build the marked variant of EVERY type+hue pair
 * (the sigil baked onto the body). Idempotent; only called when the run's
 * settings.colorblind is on, so marks-off mode keeps the old texture set.
 * @param {Phaser.Scene} scene
 */
export function buildMarkedEnemyTextures(scene) {
  for (const type of Object.keys(TYPE_SIZES)) {
    buildEnemyTypeTexture(scene, type, HUE_MAGENTA, true);
    buildEnemyTypeTexture(scene, type, HUE_CYAN, true);
  }
}

/**
 * v3-M11 colorblind marks: the enemy-bullet variants — the white dot with
 * the shooter hue's small sigil tinted on it. Idempotent.
 * @param {Phaser.Scene} scene
 */
export function buildMarkedEnemyBulletTextures(scene) {
  for (const [hue, sigil] of [[HUE_MAGENTA, SIGIL_TRI], [HUE_CYAN, SIGIL_DOT]]) {
    const key = markedEnemyBulletTextureKey(hue);
    if (scene.textures.exists(key)) continue;
    const r = 4; // BULLET_R, as in EnemyBullets
    // v5-M12: same dark outline ring as the plain bullet (see
    // buildEnemyBulletTexture) — the sigil variants read the same way.
    const size = r * 2 + 10;
    const c = size / 2;
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    g.fillStyle(0x0a0512, 1);
    g.fillCircle(c, c, r + 3);
    g.fillStyle(0xffffff, 0.25);
    g.fillCircle(c, c, r + 1.5);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(c, c, r - 1);
    // The sigil, tinted with the shooter's hue, on top of the dot.
    const gr = 2.6;
    g.fillStyle(hue, 1);
    if (sigil === SIGIL_DOT) {
      g.fillCircle(c, c, gr);
    } else {
      const h = gr * 1.2;
      g.fillPoints([
        { x: c, y: c - h }, { x: c - h, y: c + h * 0.7 },
        { x: c + h, y: c + h * 0.7 },
      ], true);
    }
    g.generateTexture(key, size, size);
    g.destroy();
  }
}

/**
 * v3-M11 colorblind marks: the hull sigil images for the player — one per
 * glyph, WHITE with a dark edge so it reads on any tinted hull (magenta or
 * cyan) without tinting. Idempotent; Player builds them on demand.
 * @param {Phaser.Scene} scene
 */
export function buildShipSigilTextures(scene) {
  for (const [sigil, hue] of [[SIGIL_TRI, HUE_MAGENTA], [SIGIL_DOT, HUE_CYAN]]) {
    const key = shipSigilTextureKey(hue);
    if (scene.textures.exists(key)) continue;
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    const c = 7;
    g.fillStyle(0x05010f, 0.95);
    if (sigil === SIGIL_DOT) {
      g.fillCircle(c, c, 5.4);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(c, c, 4);
    } else {
      const h = 5;
      const dark = [
        { x: c, y: c - h - 1.4 }, { x: c - h - 1.4, y: c + h * 0.7 + 1.4 },
        { x: c + h + 1.4, y: c + h * 0.7 + 1.4 },
      ];
      g.fillPoints(dark, true);
      g.fillStyle(0xffffff, 1);
      g.fillPoints([
        { x: c, y: c - h }, { x: c - h, y: c + h * 0.7 },
        { x: c + h, y: c + h * 0.7 },
      ], true);
    }
    g.generateTexture(key, 14, 14);
    g.destroy();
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