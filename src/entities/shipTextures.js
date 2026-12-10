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
  // v5-M9: the five new hulls (ECHO and HALO close the roster).
  lancet: { key: 'ship_lancet', width: 20, height: 44, tintable: true },
  moth: { key: 'ship_moth', width: 40, height: 30, tintable: true },
  anvil: { key: 'ship_anvil', width: 48, height: 34, tintable: true },
  echo: { key: 'ship_echo', width: 32, height: 34, tintable: true },
  halo: { key: 'ship_halo', width: 34, height: 34, tintable: true },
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

/** Lancet (v5-M9): a long needle — narrow spike hull, thin fins at the tail. */
function drawLancet(g) {
  const W = SHIP_DRAW.lancet.width;
  const H = SHIP_DRAW.lancet.height;
  const cx = W / 2;
  // Soft glow: a slim elongated diamond behind the needle.
  g.fillStyle(0xffffff, 0.16);
  g.fillTriangle(cx, 0, 1, H * 0.72, cx, H);
  g.fillTriangle(cx, 0, W - 1, H * 0.72, cx, H);
  // Hull: one very long, very thin spike.
  g.fillStyle(0xffffff, 1);
  g.fillTriangle(cx, 0, cx - 3, H - 8, cx + 3, H - 8);
  // Tail block + thin swept fins.
  g.fillStyle(0xffffff, 0.8);
  g.fillTriangle(cx - 2, H - 14, 0, H, cx - 2, H - 4);
  g.fillTriangle(cx + 2, H - 14, W, H, cx + 2, H - 4);
  g.fillStyle(HULL_BG, 1);
  g.fillRect(cx - 2, H - 6, 4, 4); // single engine notch
  // Bright core line running most of the needle.
  g.lineStyle(1, 0xffffff, 1);
  g.lineBetween(cx, 4, cx, H - 10);
}

/** Moth (v5-M9): twin antennae over wide wings — the two side guns made visible. */
function drawMoth(g) {
  const W = SHIP_DRAW.moth.width;
  const H = SHIP_DRAW.moth.height;
  const cx = W / 2;
  // Wings: two broad rounded panels sweeping back and out.
  g.fillStyle(0xffffff, 0.5);
  g.fillEllipse(W * 0.24, H * 0.62, W * 0.44, H * 0.5);
  g.fillEllipse(W * 0.76, H * 0.62, W * 0.44, H * 0.5);
  // Fuselage: a slim vertical body.
  g.fillStyle(0xffffff, 1);
  g.fillRoundedRect(cx - 3, 6, 6, H - 10, 3);
  // Twin antennae: the diagonal side guns, raked forward.
  g.lineStyle(2, 0xffffff, 1);
  g.lineBetween(cx - 2, 8, cx - 10, 0);
  g.lineBetween(cx + 2, 8, cx + 10, 0);
  g.fillCircle(cx - 10, 1, 2);
  g.fillCircle(cx + 10, 1, 2);
  // Engine notches + core line.
  g.fillStyle(HULL_BG, 1);
  g.fillRect(cx - 3, H - 6, 2, 4);
  g.fillRect(cx + 1, H - 6, 2, 4);
  g.lineStyle(1, 0xffffff, 1);
  g.lineBetween(cx, 8, cx, H - 8);
}

/** Anvil (v5-M9): a heavy slab — wide blocky hull, thick shoulders, twin thrusters. */
function drawAnvil(g) {
  const W = SHIP_DRAW.anvil.width;
  const H = SHIP_DRAW.anvil.height;
  const cx = W / 2;
  // Soft glow under the slab.
  g.fillStyle(0xffffff, 0.14);
  g.fillEllipse(cx, H / 2, W, H);
  // Hull: a chunky slab with angled shoulders and a flat nose.
  const hull = [
    new Phaser.Geom.Point(cx - 8, 2),
    new Phaser.Geom.Point(cx + 8, 2),
    new Phaser.Geom.Point(W - 2, H * 0.45),
    new Phaser.Geom.Point(W - 6, H - 4),
    new Phaser.Geom.Point(6, H - 4),
    new Phaser.Geom.Point(2, H * 0.45),
  ];
  g.fillStyle(0xffffff, 1);
  g.fillPoints(hull, true);
  // Armor seam: a dark inner slab outline reads as plating.
  g.lineStyle(2, HULL_BG, 1);
  g.strokePoints([
    new Phaser.Geom.Point(cx - 6, 8),
    new Phaser.Geom.Point(cx + 6, 8),
    new Phaser.Geom.Point(W - 10, H * 0.5),
    new Phaser.Geom.Point(W - 12, H - 10),
    new Phaser.Geom.Point(12, H - 10),
    new Phaser.Geom.Point(10, H * 0.5),
  ], true, true);
  // Twin heavy thrusters + a stubby barrel line.
  g.fillStyle(HULL_BG, 1);
  g.fillRect(cx - 12, H - 7, 8, 5);
  g.fillRect(cx + 4, H - 7, 8, 5);
  g.lineStyle(3, 0xffffff, 1);
  g.lineBetween(cx, 6, cx, H * 0.45);
}

/** Echo (v5-M9): three stacked chevrons — a volley shape you see repeating. */
function drawEcho(g) {
  const W = SHIP_DRAW.echo.width;
  const H = SHIP_DRAW.echo.height;
  const cx = W / 2;
  // Soft glow under the stack.
  g.fillStyle(0xffffff, 0.14);
  g.fillEllipse(cx, H / 2, W, H);
  // Three chevrons, front (brightest) to tail (dimmest) — the echo trail.
  const chevron = (topY, alpha, thick) => {
    g.fillStyle(0xffffff, alpha);
    g.fillTriangle(cx, topY, 1, topY + 12, cx, topY + 6);
    g.fillTriangle(cx, topY, W - 1, topY + 12, cx, topY + 6);
    g.fillRect(cx - thick, topY + 6, thick * 2, 3);
  };
  chevron(0, 1, 3); // the lead chevron: solid
  chevron(10, 0.6, 2);
  chevron(20, 0.32, 2);
  // Engine notch at the tail.
  g.fillStyle(HULL_BG, 1);
  g.fillRect(cx - 2, H - 5, 4, 4);
}

/** Halo (v5-M9): a clean ring with two dots riding its rim — the orbit in miniature. */
function drawHalo(g) {
  const W = SHIP_DRAW.halo.width;
  const H = SHIP_DRAW.halo.height;
  const cx = W / 2;
  const cy = H / 2;
  const r = W / 2 - 4;
  // Soft glow disc inside the ring.
  g.fillStyle(0xffffff, 0.14);
  g.fillCircle(cx, cy, r - 2);
  // The ring itself.
  g.lineStyle(3, 0xffffff, 1);
  g.strokeCircle(cx, cy, r);
  // The two satellites parked on the rim (left + right), bright cores.
  g.fillStyle(0xffffff, 1);
  g.fillCircle(cx - r, cy, 3.4);
  g.fillCircle(cx + r, cy, 3.4);
  // Central hub dot + engine notch.
  g.fillCircle(cx, cy, 2.2);
  g.fillStyle(HULL_BG, 1);
  g.fillRect(cx - 2, cy + 4, 4, 3);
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
  lancet: drawLancet,
  moth: drawMoth,
  anvil: drawAnvil,
  echo: drawEcho,
  halo: drawHalo,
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