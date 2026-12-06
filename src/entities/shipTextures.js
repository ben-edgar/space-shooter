// Per-ship hull textures (v2 M7): every ship is drawn differently in code,
// in the same neon style. Whisper/Wasp/Bulwark are drawn WHITE and tinted
// with the player's current hue at runtime (setTint); Prism keeps its
// two-tone magenta/cyan look and is never tinted. Textures are built once
// per texture key (idempotent), so Player and ShipSelect can both call
// buildShipTextures freely.
/* global Phaser */

/**
 * Texture metadata per ship id.
 * - key: the Phaser texture key built by buildShipTextures.
 * - width/height: texture size in px (the hull's drawn bounds).
 * - tintable: white-hull ships recolor with the player hue; Prism (false)
 *   keeps its painted two-tone halves.
 */
export const SHIP_DRAW = {
  whisper: { key: 'ship_whisper', width: 32, height: 32, tintable: true },
  wasp: { key: 'ship_wasp', width: 26, height: 26, tintable: true },
  bulwark: { key: 'ship_bulwark', width: 44, height: 32, tintable: true },
  prism: { key: 'ship_prism', width: 32, height: 36, tintable: false },
};

const MAGENTA = 0xff2bd6;
const CYAN = 0x22e6ff;
const HULL_BG = 0x05010f;

/** Whisper: the v1 dart — soft glow triangle, hull triangle, core line. */
function drawWhisper(g) {
  const W = SHIP_DRAW.whisper.width;
  const H = SHIP_DRAW.whisper.height;
  // Soft glow: a larger translucent triangle behind the hull.
  g.fillStyle(0xffffff, 0.18);
  g.fillTriangle(W / 2, 0, W / 2 - 14, H, W / 2 + 14, H);
  // Hull: dart shape.
  g.fillStyle(0xffffff, 1);
  g.fillTriangle(W / 2, 2, W / 2 - 10, H - 4, W / 2 + 10, H - 4);
  // Engine notch.
  g.fillStyle(HULL_BG, 1);
  g.fillRect(W / 2 - 3, H - 9, 6, 5);
  // Bright core line.
  g.lineStyle(2, 0xffffff, 1);
  g.lineBetween(W / 2, 6, W / 2, H - 10);
}

/** Wasp: a narrow dart with swept-back wings — smaller and angrier. */
function drawWasp(g) {
  const W = SHIP_DRAW.wasp.width;
  const H = SHIP_DRAW.wasp.height;
  const cx = W / 2;
  // Swept wings: two sharp triangles raked back from the fuselage.
  g.fillStyle(0xffffff, 0.55);
  g.fillTriangle(cx - 2, 4, 1, H - 3, cx - 4, H - 8);
  g.fillTriangle(cx + 2, 4, W - 1, H - 3, cx + 4, H - 8);
  // Fuselage: a slim spike.
  g.fillStyle(0xffffff, 1);
  g.fillTriangle(cx, 0, cx - 4, H - 4, cx + 4, H - 4);
  // Twin engine notches.
  g.fillStyle(HULL_BG, 1);
  g.fillRect(cx - 4, H - 6, 3, 4);
  g.fillRect(cx + 1, H - 6, 3, 4);
  // Hot core line.
  g.lineStyle(2, 0xffffff, 1);
  g.lineBetween(cx, 3, cx, H - 8);
}

/** Bulwark: a wide hexagonal hull — slow, big and armored. */
function drawBulwark(g) {
  const W = SHIP_DRAW.bulwark.width;
  const H = SHIP_DRAW.bulwark.height;
  const cx = W / 2;
  // Soft glow behind the plate.
  g.fillStyle(0xffffff, 0.15);
  g.fillEllipse(cx, H / 2, W, H);
  // Wide hexagonal hull (flat nose and tail, angled shoulders).
  const hull = [
    new Phaser.Geom.Point(cx, 1),
    new Phaser.Geom.Point(W - 3, 9),
    new Phaser.Geom.Point(W - 3, H - 9),
    new Phaser.Geom.Point(cx, H - 1),
    new Phaser.Geom.Point(3, H - 9),
    new Phaser.Geom.Point(3, 9),
  ];
  g.fillStyle(0xffffff, 1);
  g.fillPoints(hull, true);
  // Armor seam: a dark inner hexagon outline reads as plating.
  g.lineStyle(2, HULL_BG, 1);
  g.strokePoints([
    new Phaser.Geom.Point(cx, 7),
    new Phaser.Geom.Point(W - 10, 12),
    new Phaser.Geom.Point(W - 10, H - 12),
    new Phaser.Geom.Point(cx, H - 7),
    new Phaser.Geom.Point(10, H - 12),
    new Phaser.Geom.Point(10, 12),
  ], true, true);
  // Twin engines + bright bridge line.
  g.fillStyle(HULL_BG, 1);
  g.fillRect(cx - 10, H - 8, 6, 5);
  g.fillRect(cx + 4, H - 8, 6, 5);
  g.lineStyle(2, 0xffffff, 1);
  g.lineBetween(cx, 10, cx, H - 12);
}

/** Prism: a diamond/kite split into magenta and cyan halves, white edge. */
function drawPrism(g) {
  const W = SHIP_DRAW.prism.width;
  const H = SHIP_DRAW.prism.height;
  const cx = W / 2;
  // Left half: magenta. Right half: cyan — the ship IS the two hues.
  g.fillStyle(MAGENTA, 1);
  g.fillTriangle(cx, 1, 2, H / 2, cx, H - 1);
  g.fillStyle(CYAN, 1);
  g.fillTriangle(cx, 1, W - 2, H / 2, cx, H - 1);
  // Soft glow diamonds behind each half.
  g.fillStyle(MAGENTA, 0.2);
  g.fillTriangle(cx, 0, 0, H / 2, cx, H);
  g.fillStyle(CYAN, 0.2);
  g.fillTriangle(cx, 0, W, H / 2, cx, H);
  // White outline ties the halves together.
  g.lineStyle(2, 0xffffff, 0.9);
  g.strokePoints([
    new Phaser.Geom.Point(cx, 1),
    new Phaser.Geom.Point(W - 2, H / 2),
    new Phaser.Geom.Point(cx, H - 1),
    new Phaser.Geom.Point(2, H / 2),
  ], true, true);
  // Bright splitter spine.
  g.lineStyle(1, 0xffffff, 1);
  g.lineBetween(cx, 2, cx, H - 2);
}

/**
 * Small engine stripe for the equipped COLOR cosmetic accent (v2 M8): a
 * 12x4 rounded white bar tinted with the cosmetic's hex at runtime. It rides
 * the ship's tail as a tiny accent — the magenta/cyan hull itself is never
 * recoloured, so hue readability is untouched.
 * @param {Phaser.Scene} scene
 */
export function buildAccentTexture(scene) {
  if (scene.textures.exists('accentStripe')) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 0.5);
  g.fillRoundedRect(0, 0, 12, 4, 2);
  g.fillStyle(0xffffff, 1);
  g.fillRoundedRect(1, 1, 10, 2, 1);
  g.generateTexture('accentStripe', 12, 4);
  g.destroy();
}

const BUILDERS = {
  whisper: drawWhisper,
  wasp: drawWasp,
  bulwark: drawBulwark,
  prism: drawPrism,
};

/**
 * Build (once) the hull texture for every ship in SHIP_DRAW. Safe to call
 * from any scene at any time; existing textures are left untouched.
 * @param {Phaser.Scene} scene
 */
export function buildShipTextures(scene) {
  for (const [id, def] of Object.entries(SHIP_DRAW)) {
    if (scene.textures.exists(def.key)) continue;
    const g = scene.make.graphics({ x: 0, y: 0, add: false });
    BUILDERS[id](g);
    g.generateTexture(def.key, def.width, def.height);
    g.destroy();
  }
}