/* global Phaser */
// The core game scene: player ship near the bottom, bullets fired upward,
// enemy formations that fly in, sway, dive and pop when shot; player lives,
// hit/respawn with invulnerability blink, and the run-ending game over.
// ?demo=1 hands control to the autopilot (src/logic/autopilot.js) and loops
// the attract mode silently instead of showing GameOver. Launched with
// { attract: true } (by the Title) it doubles as the Title's dimmed backdrop:
// no HUD, no keyboard, no mute/pause keys (those scenes own them).
// P toggles pause: physics, timer events and tweens freeze and the M10 pause
// MENU (RESUME / SETTINGS / QUIT TO HANGAR) comes up — quitting still banks
// the run's shards and score into the save. Every timestamp this scene keeps
// on the loop clock is shifted forward on resume
// (src/logic/pause.js) so nothing fires stale after unpause.
import Player from '../entities/Player.js';
import Bullets from '../entities/Bullets.js';
import BulletTrails from '../entities/BulletTrails.js';
import EnemyBullets from '../entities/EnemyBullets.js';
import Enemies from '../entities/Enemies.js';
import Starfield from '../entities/Starfield.js';
import {
  isDemoMode, pauseAtMs, requestedWave, seededRngChannels, godMode,
  forcedUpgrade, shardSpawnCount, requestedShipId,
} from '../urlOptions.js';
import { shipById, isShipId, startLives, STARTER_SHIP_ID } from '../logic/ships.js';
import { cosmeticById } from '../logic/shop.js';
import ShardPickups from '../entities/ShardPickups.js';
import { rollDrop } from '../logic/economy.js';
import { loadSave, saveGame, recordRunResult } from '../logic/save.js';
import {
  permDropMods, mergeDropMods, effectivePickupRadius, SHARD_SWEEP_MS,
} from '../logic/shards.js';
import { initSfx, playSfx, setVolume } from '../audio/Sfx.js';
import { volumeFor } from '../logic/settings.js';
import {
  PAUSE_ITEMS, cyclePauseIndex, quickPauseAction,
} from '../logic/pauseMenu.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { wireFullscreen } from '../ui/fullscreen.js';
import { isTouchDevice } from '../ui/touch.js';
import { wireTouchControls } from '../ui/touchControls.js';
import { baseOf, playfieldOf, onViewportResize } from '../ui/viewport.js';
import { clamp } from '../logic/layout.js';
import { PLAYFIELD_MARGIN } from '../logic/playfield.js';
import {
  shouldRespawn, waveConfig, cardPhase, WAVE_CARD_MS,
} from '../logic/waves.js';
import { canDamage, hueHex, altHueForShot } from '../logic/hues.js';
import { statsFor } from '../logic/enemyTypes.js';
import { pickWaveTypes } from '../logic/roster.js';
import { neonText } from '../ui/neonText.js';
import { createLivesState, loseLife, gainLife, isGameOver } from '../logic/lives.js';
import { pickDiveCandidates } from '../logic/dive.js';
import { shiftTimestamps } from '../logic/pause.js';
import {
  draftUpgrades, freshStacks, takeUpgrade, upgradeById,
} from '../logic/upgrades.js';
import {
  deriveEffects, NOVA_RADIUS_PX, NOVA_COOLDOWN_MS,
  DRONE_OFFSET, DRONE_FIRE_MS,
} from '../logic/runEffects.js';
import { showUpgradeCards } from '../ui/upgradeCards.js';

// Hit/respawn tuning (ms).
const SHIP_RESPAWN_DELAY_MS = 1200; // wreck pause before the ship is back
const INVULN_MS = 2000; // blinking invulnerability after respawn
const GAME_OVER_DELAY_MS = 1000; // freeze before the GameOver screen
// Wrong-hue spark retrigger gate: one flicker per this many ms per bullet,
// so a bullet lingering inside a pass-through enemy doesn't strobe.
const SPARK_COOLDOWN_MS = 200;
// Beat between a cleared formation and the next wave's card (ms).
const PRE_CARD_DELAY_MS = 300;
// Retry delay when a formation spawn is refused because one is still alive
// (ms). Should never happen in normal play; better loud-and-safe than a
// silently skipped wave.
const SPAWN_RETRY_MS = 250;
// Juice tuning (M5).
const SHAKE_HIT_MS = 200; // player hit: medium shake
const SHAKE_HIT_INTENSITY = 0.015;
const SHAKE_DIVER_KILL_RADIUS = 130; // px: divers shot this close shake the screen
const SHAKE_DIVER_KILL_MS = 120;
const SHAKE_DIVER_KILL_INTENSITY = 0.008;
const SHAKE_WAVE_CLEAR_MS = 150; // formation cleared: soft rumble
const SHAKE_WAVE_CLEAR_INTENSITY = 0.005;
// Score popups (M9): small floating "+N" at kill positions, capped so late
// waves don't spam the screen.
const SCORE_POPUP_MAX = 12;
const SCORE_POPUP_MS = 500;
const SCORE_POPUP_RISE = 34;
const WRONG_HUE_FLASH_MS = 70; // white tint flicker on a pass-through hit
// Upgrade card screen (M5): demo/attract autopilot picks a card this long
// after the screen appears, so attract mode never stalls.
const DEMO_PICK_DELAY_MS = 900;
// The Aegis ring sits around the ship at this scale of the 28px ring texture.
const AEGIS_RING_SCALE = 2.1;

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

export default class Game extends Phaser.Scene {
  constructor() { super('Game'); }

  create(data) {
    // Attract mode: launched by the Title as its dimmed backdrop (no HUD,
    // no keyboard, no P/M keys). ?demo=1 also runs the autopilot, but keeps
    // the HUD — it's a full game the viewer watches.
    this.attract = Boolean(data && data.attract);
    this.demo = this.attract || isDemoMode();
    this.score = 0;
    // Gameplay randomness: ?seed=N installs deterministic generator channels
    // so the same seed replays the same hues, dive schedule and dive swings.
    // One stream per domain so draws consumed in one domain never shift
    // another's sequence — together with the dive scheduler consuming draws
    // only when a dive actually starts (src/logic/dive.js), ?seed=N is
    // reproducible across frame rates. Within a domain, streams stay
    // deterministic as long as every draw is event-fixed (a fixed count per
    // event, e.g. one stagger draw per kamikaze spawn), never frame-coupled;
    // the dive-visuals channel (2) is shared by dive swing/duration draws and
    // kamikaze/splitling draws for that reason. Visual-only randomness like
    // camera shake stays on Math.random.
    const channels = seededRngChannels(6);
    this.rng = channels ? channels[0] : Math.random; // hue assignment etc.
    this.diveRng = channels ? channels[1] : Math.random; // dive scheduler
    const enemyRng = channels ? channels[2] : Math.random; // dive visuals
    // Enemy TYPE picks (src/logic/roster.js pickWaveTypes) get their own
    // channel so roster rolls never shift the hue/dive streams.
    const typeRng = channels ? channels[3] : Math.random;
    // Upgrade card DRAFTS (src/logic/upgrades.js draftUpgrades) get a fifth
    // channel: ?seed=N pins the whole card sequence, picks included, without
    // touching any gameplay stream. No ?seed= → Math.random.
    this.cardRng = channels ? channels[4] : Math.random;
    // Shard DROP rolls (economy.rollDrop) get a sixth channel (M6): exactly
    // one draw per enemy kill, so the drop sequence is a pure function of the
    // kill order under ?seed=N — and drop rolls never shift the hue/dive/
    // type/card streams above.
    this.dropRng = channels ? channels[5] : Math.random;

    // Run upgrades (M5): stacks reset on every fresh Game start (a scene
    // restart — the demo loop and every new run — builds freshStacks()), and
    // this.runEffects holds every derived stat (src/logic/runEffects.js).
    this.runStacks = freshStacks();
    this.runEffects = deriveEffects(this.runStacks);
    /** Aegis shield charges left (refilled to runStacks.aegis each wave). */
    this.aegisCharges = 0;
    /** Scene time the next Nova Flip shockwave may fire (cooldown gate). */
    this.novaReadyAt = 0;
    /** Wing Drone sprite (created when the upgrade is picked), or null. */
    this.drone = null;
    this.droneNextShotAt = 0;
    /** Prism drone's own alternation counter (never the main gun's). */
    this.droneShotIndex = 0;
    /** The live upgrade card screen {cards, highlight, ...}, or null. */
    this.upgradeScreen = null;

    // M5 juice: parallax starfield behind everything (depth < 0) and audio
    // setup (gesture-gated; sounds render on the first play after a gesture,
    // silent no-ops before that and in headless/broken audio).
    this.starfield = new Starfield(this);
    initSfx();

    // HUD (v3 M1a): score pinned to the LEFT canvas edge, lives/wave to the
    // RIGHT canvas edge, hue swatch top-center — all with 16px margins and a
    // 960-tall full-width playfield. Positions are re-applied on every resize
    // (see layoutViewport).
    const field = playfieldOf(this);

    // Shards (M6): the run's permanent bonuses come from the SAVE (perm
    // Scavenger adds drop chance, perm Magnetism adds pickup radius); loaded
    // once at run start. localStorage is best-effort (private mode → a fresh
    // save → no perm bonuses).
    const runSave = loadSave(browserStorage());
    this.permDropMods = permDropMods(runSave.perm);
    this.permMagnetismTier = runSave.perm.magnetism;
    // M9: settings.screenShake gates EVERY camera shake in the game (player
    // hit, near kills, tank kills, supernova, wave clear). The M10 settings
    // screen writes the flag; this read at create means a change applies to
    // the NEXT run (noted on the settings screen itself).
    this.screenShakeEnabled = runSave.settings.screenShake;
    // M10: the saved volume scales the jsfxr-generated sound bank (Sfx
    // re-renders it on the next play if the level changed elsewhere).
    setVolume(volumeFor(runSave));
    /** e2e seam: count of camera shakes ACTUALLY applied (0 while disabled). */
    this.shakeCount = 0;
    /** e2e seam: live score popups (bounded by SCORE_POPUP_MAX). */
    this.activePopups = 0;
    // The full perm block feeds the derived stats (M8: Hull adds starting
    // lives, Precision shortens the fire cooldown) and the cosmetics.
    this.permStats = runSave.perm;
    // The ship this run flies (v2 M7), in priority order:
    //   1. the attract backdrop is ALWAYS the Whisper (demo/screenshots stay
    //      deterministic and the Title's hint text matches);
    //   2. an explicit shipId from the launcher (ShipSelect persists it);
    //   3. the ?ship=<id> URL seam (unknown ids fall back via shipById);
    //   4. the save's equipped ship (default Whisper on a fresh save).
    this.ship = this.attract
      ? shipById(STARTER_SHIP_ID)
      : shipById((data && data.shipId)
        || requestedShipId()
        || runSave.equippedShip);
    this.shipId = this.ship.id;
    // Ship stats replace the v1 base values in the derived effects (M7),
    // and the save's permanent Precision track divides the cooldown too
    // (M8). A fresh pick re-derives through applyRunEffects, which passes
    // both this.ship and this.permStats.
    this.runEffects = deriveEffects(this.runStacks, this.ship, runSave.perm);
    // Equipped cosmetics (M8): looks only. The attract backdrop AND ?demo=1
    // keep the default look so demos and screenshots stay deterministic.
    const equippedCosmetics = runSave.equippedCosmetics;
    const defaultLook = this.attract || this.demo;
    this.accentHex = defaultLook
      ? null
      : (cosmeticById(equippedCosmetics.color)?.hex ?? null);
    this.boomStyle = defaultLook ? 'boom.burst' : equippedCosmetics.boom;
    /** Shards collected this run (the HUD counter; handed to GameOver). */
    this.shardsEarned = 0;
    this.shardPickups = new ShardPickups(this, {
      onCollect: () => {
        this.updateShardHud();
        this.pulseShardHud();
      },
    });

    this.scoreText = this.add.text(field.x + 16, field.y + 8, 'SCORE 0', {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#ffffff',
    }).setOrigin(0, 0).setDepth(10);

    // Shard counter under WAVE on the right: a small gold diamond + the run
    // count. Right side, not the left: the fullscreen button lives top-left
    // inside the field (src/ui/fullscreen.js).
    this.shardIcon = this.add.image(field.right - 60, field.y + 67, 'shard')
      .setDepth(10);
    this.shardText = this.add.text(field.right - 16, field.y + 60, '0', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ffd23f',
    }).setOrigin(1, 0).setDepth(10);

    // Hull perm track (M8): starting lives are the ship's own plus one per
    // Hull tier.
    this.lives = createLivesState(startLives(this.ship, runSave.perm.hull));
    this.livesText = this.add.text(field.right - 16, field.y + 8, `LIVES ${this.lives.lives}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#ffffff',
    }).setOrigin(1, 0).setDepth(10);

    // Small persistent wave readout under LIVES (the WAVE N card is transient).
    this.waveText = this.add.text(field.right - 16, field.y + 34, 'WAVE 1', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#9aa0b4',
    }).setOrigin(1, 0).setDepth(10);

    // HUD hue indicator: a "HUE" swatch top-center of the CANVAS, filled
    // with the player's current hue (readable at a glance during the twist).
    const hudY = field.y + 16;
    this.hueLabel = this.add.text(field.cx - 22, hudY, 'HUE', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ffffff',
    }).setOrigin(1, 0.5).setDepth(10);
    this.hueSwatch = this.add.rectangle(
      field.cx - 10, hudY, 18, 18, 0xffffff)
      .setStrokeStyle(1, 0xffffff, 0.7)
      .setDepth(10);
    // Prism's HUD marker (M7): a small "ALT" tag next to the swatch says
    // the gun alternates hues on its own, whatever the swatch shows.
    this.altHueTag = this.ship.special === 'altHue'
      ? this.add.text(field.cx + 8, hudY, 'ALT', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#ffffff',
      }).setOrigin(0, 0.5).setDepth(10)
      : null;
    if (this.attract) {
      // Backdrop for the Title: the dimmed attract game shows action, not
      // chrome. The Title layered on top owns the visible state.
      this.scoreText.setVisible(false);
      this.livesText.setVisible(false);
      this.waveText.setVisible(false);
      this.hueLabel.setVisible(false);
      this.hueSwatch.setVisible(false);
      if (this.altHueTag) this.altHueTag.setVisible(false);
      this.shardIcon.setVisible(false);
      this.shardText.setVisible(false);
    }

    // M toggles mute (shared helper, M6). The attract backdrop deliberately
    // does NOT wire it: the Title on top owns the M key, so a single press
    // can never toggle twice.
    if (!this.attract) wireMuteToggle(this);

    this.bullets = new Bullets(this);
    this.bullets.effects = this.runEffects; // run upgrades shape every shot
    // Equipped trail cosmetic (M8): fades behind every in-flight bullet.
    this.trailFx = this.attract
      ? null
      : new BulletTrails(this, equippedCosmetics.trail);
    this.enemyBullets = new EnemyBullets(this);
    this.enemies = new Enemies(this, this.enemyBullets, {
      rng: enemyRng,
      boomStyle: this.boomStyle,
    });
    /** Roster picks for the current/next formation (dedicated rng channel). */
    this.typeRng = typeRng;
    // ?god=1 debug seam: the player ignores ALL enemy damage (bullets and
    // dives). Used by the e2e roster tests to survive snipers/kamikazes.
    this.god = godMode();
    // The attract backdrop registers no player keys: the autopilot drives
    // the ship and the Title's SPACE handling stays uncontested.
    // Ship home: centre-bottom of the PLAYFIELD (re-applied on resize).
    this.player = new Player(this, field.cx, field.bottom - 50, {
      attract: this.attract,
      ship: this.ship,
      accent: this.accentHex,
    });
    // Wire the run effects into the ship (move speed, fire cooldown).
    // The effects are already ship-based (deriveEffects above); these lines
    // keep the player in sync if the two ever diverge.
    this.player.speed = this.runEffects.moveSpeed;
    this.player.fireDelayMs = this.runEffects.fireCooldownMs;
    this.updateHueHud();

    // Aegis indicator: a white ring around the ship while charges remain
    // (hidden otherwise; follows the ship every frame in update).
    this.aegisRing = this.add.image(0, 0, 'ring')
      .setTint(0xffffff).setAlpha(0.45).setScale(AEGIS_RING_SCALE)
      .setDepth(4).setVisible(false);

    // NOTE on callback arg order: for overlap(group, sprite) Phaser runs
    // collideSpriteVsGroup, whose callback receives (sprite, groupChild) —
    // swapped vs the registration order. The handlers below expect that.

    // Player deaths come from enemy bullets and from divers on contact;
    // formation/returning enemies never touch the player's row.
    this.physics.add.overlap(
      this.enemyBullets.group, this.player.sprite,
      this.onEnemyBulletHitPlayer, undefined, this);
    this.physics.add.overlap(
      this.enemies.group, this.player.sprite,
      this.onDivingEnemyHitPlayer, undefined, this);
    // Player shots vs enemies (group vs group keeps (bullet, enemy) order).
    this.physics.add.overlap(
      this.bullets.group, this.enemies.group,
      this.onBulletHitEnemy, undefined, this);

    // Cyan pop for the player (shares the spark texture, own tint).
    this.playerFx = this.add.particles(0, 0, 'spark', {
      speed: { min: 90, max: 260 },
      lifespan: 420,
      scale: { start: 1.5, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: 0x22e6ff,
      blendMode: 'ADD',
      emitting: false,
    }).setDepth(5);

    // White half of the death burst: bigger and brighter than the cyan pop,
    // so losing a life reads as a proper explosion.
    this.deathFx = this.add.particles(0, 0, 'spark', {
      speed: { min: 120, max: 340 },
      lifespan: 520,
      scale: { start: 1.8, end: 0 },
      alpha: { start: 1, end: 0 },
      tint: 0xffffff,
      blendMode: 'ADD',
      emitting: false,
    }).setDepth(5);

    // Wrong-hue pass-through feedback: a tiny gray flicker at the impact
    // point. Deliberately weak — the bullet is NOT consumed.
    this.missFx = this.add.particles(0, 0, 'spark', {
      speed: { min: 20, max: 70 },
      lifespan: 140,
      scale: { start: 0.7, end: 0 },
      alpha: { start: 0.8, end: 0 },
      tint: 0xbfc3cc,
      blendMode: 'ADD',
      emitting: false,
    }).setDepth(5);

    this.respawnSince = null; // scene time the formation was cleared, or null
    this.sweepUntil = null; // scene time the wave-end shard sweep ends, or null
    this.invulnUntil = 0; // hits ignored until this scene time
    this.respawnAt = null; // scene time to bring the wrecked ship back
    this.stoppingAt = null; // scene time for the game-over freeze, or null
    this.diveNextAt = null; // scene time the next dive may start (see pickDiveCandidates)
    // Deterministic replay seam for tests: one entry per dive that started,
    // carrying the pure rng draws (gap + duration) that are identical for the
    // same seed regardless of frame timing (timestamps are not).
    this.diveLog = [];
    // Wave flow: 'active' while a formation fights, 'card' while the WAVE N
    // intro card is up (world frozen), 'gap' briefly after a clear.
    this.waveNumber = 0;
    this.waveCfg = waveConfig(1);
    this.waveCardStart = null; // scene time the current card appeared
    this.waveCardText = null;

    // Pause state (M6). The loop clock keeps running while paused; every
    // timestamp this scene records is shifted forward on resume so no
    // deadline fires stale (see src/logic/pause.js).
    this.gamePaused = false;
    this.pausedAt = null; // loop time the pause began, or null
    this.pauseOverlay = null; // dim + PAUSED label + menu rows + hint
    this.pauseMenuIndex = 0; // cursor into PAUSE_ITEMS while the menu is up
    this.onPauseMenuKey = null; // keydown listener, live only while paused
    // M10: QUIT TO HANGAR banks the run (shards + score via recordRunResult,
    // the same path GameOver uses) exactly ONCE per run. Leaving the scene
    // makes a later double-count impossible (GameOver can never fire after a
    // quit), and the flag guards the quit path itself.
    this.runBanked = false;
    // Physics is frozen by up to three independent holders; the world only
    // runs again when the LAST holder lets go (see syncPhysicsPause), so
    // e.g. resuming the user pause must not stomp the wave-card freeze.
    this.physicsPausedByUser = false; // P key / ?pauseat auto-pause
    this.physicsPausedByCard = false; // WAVE N card is showing
    this.physicsPausedByGameOver = false; // final-death freeze before GameOver
    // Debug seam for pause screenshots: ?pauseat=<ms> auto-pauses the Game
    // once at that scene time, then never again. The attract backdrop leaves
    // pause to the Title.
    this.autoPauseAt = this.attract ? null : pauseAtMs();
    if (!this.attract) {
      this.onPauseKey = () => this.togglePause();
      this.input.keyboard.on('keydown-P', this.onPauseKey);
      // The per-scene KeyboardPlugin drops listeners on shutdown anyway;
      // this explicit off is cheap insurance against a stale toggle.
      this.events.once('shutdown', () => {
        this.input.keyboard.off('keydown-P', this.onPauseKey);
      });
    }

    // Fullscreen: F key + on-screen corner button. The attract backdrop
    // skips it — the Title on top owns the F key exactly like M.
    wireFullscreen(this, { skip: this.attract });

    // Touch controls (v2 M2): drag-to-move + hold-to-fire in the lower base,
    // hue-flip button bottom-right, pause button top-right. Wired ONLY on
    // touch devices and never for the attract/demo autopilot — keyboard play
    // is bit-for-bit unchanged everywhere else.
    this.flipButton = null;
    this.pauseButton = null;
    if (isTouchDevice() && !this.demo) {
      const touch = wireTouchControls(this, {
        onFlip: () => {
          // A held drag can't flip (the button hit-test excludes it from
          // steering); a dead ship or the frozen upgrade screen ignores it.
          if (this.gamePaused || this.upgradeScreen || this.player.dead) return;
          this.player.flipHue();
          this.updateHueHud();
          this.tryNovaFlip(this.time.now);
        },
        onPause: () => this.togglePause(),
      });
      this.flipButton = touch.flipButton;
      this.pauseButton = touch.pauseButton;
    }

    // Lay everything out against the playfield rect and keep it there through
    // window resizes (EXPAND mode changes the canvas size live). Clear the
    // cached rect first: this scene instance survives restarts, so a stale
    // rect from the previous run must not be passed as layoutViewport's
    // "previous" rect.
    this.playfield = null;
    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());

    // ?shards=N debug seam: scatter N shard pickups across the mid-screen so
    // shard visuals can be screenshotted without killing anything.
    const debugShards = shardSpawnCount();
    if (debugShards > 0) {
      const rowY = field.y + field.height * 0.45;
      for (let i = 0; i < debugShards; i++) {
        const x = clamp(
          field.cx + (i - (debugShards - 1) / 2) * 48,
          field.x + 24, field.right - 24);
        this.shardPickups.spawn(x, rowY);
      }
    }

    this.startWave(requestedWave(), this.time.now);
  }

  /**
   * Re-place every viewport-dependent thing against the current playfield
   * rect (v3 M1a: FULL canvas width): physics bounds, HUD, ship home, and
   * every live thing that would otherwise strand off screen after a
   * mid-run resize (formation, dives, bullets, shards, drone), plus any
   * transient overlay (wave card, pause) that is up right now. Runs at
   * create and on every resize.
   */
  layoutViewport() {
    const prev = this.playfield ?? null; // rect from the previous layout call
    const field = playfieldOf(this);
    this.playfield = field;
    // Gameplay spans the FULL canvas width wherever the canvas has expanded
    // to — no safe zones, only the 16px playfield margin.
    this.physics.world.setBounds(field.x, field.y, field.width, field.height);

    // HUD: 16px margins inside the canvas edges — score pinned LEFT, lives
    // and wave pinned RIGHT, hue swatch top-center. The fullscreen button
    // lives far below all of these.
    this.scoreText.setPosition(field.x + 16, field.y + 8);
    // Shard counter sits BELOW the touch pause button (y+64..y+112 on touch
    // devices — see pauseButtonRect) so it never overlaps it on phones.
    this.shardIcon.setPosition(field.right - 38, field.y + 128);
    this.shardText.setPosition(field.right - 16, field.y + 121);
    this.livesText.setPosition(field.right - 16, field.y + 8);
    this.waveText.setPosition(field.right - 16, field.y + 34);
    this.hueLabel.setPosition(field.cx - 22, field.y + 16);
    this.hueSwatch.setPosition(field.cx - 10, field.y + 16);
    if (this.altHueTag) this.altHueTag.setPosition(field.cx + 8, field.y + 16);

    // The ship's home follows the playfield; a mid-game resize keeps the
    // ship's x (clamped into the new field) instead of teleporting it.
    const px = clamp(this.player.sprite.x, field.x + PLAYFIELD_MARGIN,
      field.right - PLAYFIELD_MARGIN);
    const py = field.bottom - 50;
    this.player.startX = px;
    this.player.startY = py;
    if (!this.player.dead) this.player.sprite.setPosition(px, py);
    // The wing drone rides the ship's offset: snap it along so it never
    // lags a frame outside the new field (updateDrone eases otherwise).
    if (this.drone) {
      this.drone.setPosition(
        this.player.sprite.x + DRONE_OFFSET.x,
        this.player.sprite.y + DRONE_OFFSET.y);
    }

    // Resize safety (v3 M1a): re-project everything in flight by the rect
    // delta — formation slots and dive control points (Enemies), in-flight
    // player + enemy bullets, and shard drops. Nothing is stranded off
    // screen when the window changes mid-run.
    this.enemies.relayout(prev, field);
    this.bullets.relayout(prev, field);
    this.enemyBullets.relayout(prev, field);
    this.shardPickups.relayout(prev, field);

    // Transient overlays follow the canvas centre too.
    if (this.waveCardText) {
      const cx = field.cx;
      const cy = field.y + field.height / 2 - 40;
      for (const layer of this.waveCardText) layer.setPosition(cx, cy);
    }
    if (this.upgradeScreen) this.upgradeScreen.relayout();
    if (this.pauseOverlay) this.layoutPauseOverlay();
  }

  /** P: toggle pause (keydown events fire even while the world is frozen).
   * Ignored while the upgrade card screen is up: the world is already frozen
   * for the pick, and stacking PAUSED over the cards would need a second
   * overlay teardown path for zero benefit (documented decision, M5). Also
   * ignored while the Settings overlay owns the screen (M10). */
  togglePause() {
    if (this.upgradeScreen) return;
    if (this.scene.isActive('Settings')) return;
    if (this.gamePaused) this.resumeFromPause();
    else this.pauseGame();
  }

  /** Freeze physics, timer events and tweens; raise the PAUSED pause menu. */
  pauseGame() {
    if (this.gamePaused) return;
    this.gamePaused = true;
    this.pausedAt = this.time.now;
    // Phaser's own bookkeeping is frozen (no drift): Clock.paused stops
    // timer events (spawn retry, flash clears) while now keeps tracking the
    // loop clock, pauseAll skips tween steps entirely, and the physics world
    // simply stops stepping. Our own loop-clock timestamps are shifted on
    // resume instead.
    this.time.paused = true;
    this.tweens.pauseAll();
    // A WAVE N card caught mid-fade would shine through the translucent dim
    // and collide with the menu rows (M11 QA): hide it while paused and let
    // resumeFromPause bring it back (the card phase itself stays frozen).
    if (this.waveCardText) {
      for (const layer of this.waveCardText) layer.setVisible(false);
    }
    this.physicsPausedByUser = true;
    this.syncPhysicsPause();
    // M10 pause MENU (was a bare label + hint): PAUSED over three items —
    // RESUME / SETTINGS / QUIT TO HANGAR. Up/down + Space/Enter walk and
    // confirm, R/Q are direct keys (src/logic/pauseMenu.js), and every row
    // is a ≥44px tap target on touch. The dim covers the WHOLE canvas; the
    // menu sits in the base centre. Everything here is destroyed on resume
    // and re-placed by layoutPauseOverlay on resize.
    const { width, height } = this.scale;
    const dim = this.add.rectangle(0, 0, width, height, 0x05010f, 0.6)
      .setOrigin(0).setDepth(30);
    const label = neonText(this, 0, 0, 'PAUSED', {
      fontSize: '40px',
      color: '#d9fbff',
      glow: '#22e6ff',
      outer: 8,
      depth: 31,
    });
    const highlight = this.add.rectangle(0, 0, 340, 52)
      .setFillStyle(0x22e6ff, 0.1)
      .setStrokeStyle(2, 0x22e6ff, 0.9)
      .setDepth(31);
    const rows = PAUSE_ITEMS.map((item, i) => {
      const text = this.add.text(0, 0, item.label, {
        fontFamily: 'monospace',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#eafeff',
      }).setOrigin(0.5).setDepth(32);
      const hit = this.add.zone(0, 0, 340, 52).setDepth(33)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        this.pauseMenuIndex = i;
        this.refreshPauseMenu();
        this.confirmPauseItem(item.id);
      });
      return { item, text, hit };
    });
    const hint = this.add.text(0, 0,
      isTouchDevice() ? 'TAP THE PAUSE BUTTON TO RESUME' : 'PRESS P TO RESUME', {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#9aa0b4',
      }).setOrigin(0.5).setDepth(31);
    this.pauseOverlay = { dim, label, hint, rows, highlight };
    this.pauseMenuIndex = 0;
    // Menu keys live only while the menu is up (removed on resume): up/down
    // move, Space/Enter confirm, R/Q act directly (src/logic/pauseMenu.js).
    this.onPauseMenuKey = (event) => this.onPauseMenuKeydown(event);
    this.input.keyboard.on('keydown', this.onPauseMenuKey);
    this.layoutPauseOverlay();
    this.refreshPauseMenu();
  }

  /**
   * Key routing while the pause menu is up. The Settings overlay owns the
   * screen when it is active (a key press there must never resume the run
   * underneath), and so does the touch pause button's own toggle.
   */
  onPauseMenuKeydown(event) {
    if (!this.gamePaused || !this.pauseOverlay) return;
    if (this.scene.isActive('Settings')) return;
    const k = event.keyCode;
    if (k === 38 || k === 87) { // ↑ / W
      this.movePauseMenu(-1);
      return;
    }
    if (k === 40 || k === 83) { // ↓ / S
      this.movePauseMenu(1);
      return;
    }
    if (k === 32 || k === 13) { // Space / Enter: confirm the cursor
      event.preventDefault?.();
      this.confirmPauseItem(PAUSE_ITEMS[this.pauseMenuIndex].id);
      return;
    }
    // R / Q: direct keys (documented in the README controls table).
    const letter = k === 82 ? 'r' : k === 81 ? 'q' : null;
    const action = letter ? quickPauseAction(letter) : null;
    if (action) this.confirmPauseItem(action);
  }

  /** Move the pause cursor (wrap-around) and repaint. */
  movePauseMenu(delta) {
    this.pauseMenuIndex = cyclePauseIndex(this.pauseMenuIndex, delta);
    playSfx('waveStart');
    this.refreshPauseMenu();
  }

  /** Light up the cursored row and ride the highlight onto it. */
  refreshPauseMenu() {
    if (!this.pauseOverlay) return;
    const { rows, highlight } = this.pauseOverlay;
    rows.forEach((row, i) => {
      row.text.setColor(i === this.pauseMenuIndex ? '#22e6ff' : '#eafeff');
    });
    const row = rows[this.pauseMenuIndex];
    highlight.setPosition(row.text.x, row.text.y);
  }

  /** Do what a pause-menu item says. */
  confirmPauseItem(id) {
    if (id === 'resume') this.resumeFromPause();
    else if (id === 'settings') this.openSettingsFromPause();
    else if (id === 'quit') this.quitToHangar();
  }

  /**
   * M10: launch the Settings overlay OVER the frozen run (scene.launch keeps
   * this scene alive underneath, still paused; the overlay's dim swallows
   * input and its BACK stops the overlay to reveal this menu again).
   */
  openSettingsFromPause() {
    playSfx('waveStart');
    this.scene.launch('Settings');
  }

  /**
   * M10 decision: quitting mid-run still BANKS the run — the shards earned
   * so far and the score fold into the save through the SAME recordRunResult
   * path GameOver uses (friendlier, consistent with "currency you keep").
   * Leaving the scene right after makes a GameOver double-count impossible;
   * the runBanked flag guards the quit path itself (one bank per run, reset
   * by create() on the next run).
   */
  quitToHangar() {
    if (this.runBanked) {
      // Guard: never bank twice; just leave.
      this.scene.start('Hangar');
      return;
    }
    this.runBanked = true;
    // Unfreeze cleanly first: destroys the menu, shifts the timestamps and
    // releases the paused clock/physics before the scene goes away.
    this.resumeFromPause();
    if (!this.attract && !this.demo) {
      const storage = browserStorage();
      const updated = recordRunResult(loadSave(storage), {
        score: this.score,
        shardsEarned: this.shardsEarned,
      });
      saveGame(storage, updated);
      // e2e seam: the save as persisted by this quit.
      this.bankedSave = updated;
    }
    playSfx('purchase');
    this.scene.start('Hangar');
  }

  /** Position the pause dim (whole canvas) and the menu (base centre). */
  layoutPauseOverlay() {
    const { dim, label, hint, rows, highlight } = this.pauseOverlay;
    const base = baseOf(this);
    const cy = base.y + base.height / 2;
    dim.setPosition(0, 0).setSize(this.scale.width, this.scale.height);
    for (const layer of label) {
      layer.setPosition(base.cx, cy - 150);
    }
    rows.forEach((row, i) => {
      const y = cy - 70 + i * 56;
      row.text.setPosition(base.cx, y);
      row.hit.setPosition(base.cx, y).setSize(340, 52);
    });
    hint.setPosition(base.cx, cy + 110);
    // The highlight rides the cursor (refreshPauseMenu keeps it in sync).
    const row = rows[this.pauseMenuIndex] ?? rows[0];
    highlight.setPosition(row.text.x, row.text.y);
  }

  /**
   * Physics runs only while NO holder needs it frozen: user pause, the
   * wave-card display and the game-over freeze each raise a flag and call
   * this; whichever releases last actually resumes the world.
   */
  syncPhysicsPause() {
    const frozen = this.physicsPausedByUser || this.physicsPausedByCard
      || this.physicsPausedByGameOver;
    if (frozen) this.physics.pause();
    else this.physics.resume();
  }

  /** Unfreeze and shift every saved timestamp past the paused window. */
  resumeFromPause() {
    if (!this.gamePaused) return;
    const delta = this.time.now - this.pausedAt;
    this.gamePaused = false;
    this.pausedAt = null;
    if (this.onPauseMenuKey && this.input && this.input.keyboard) {
      this.input.keyboard.off('keydown', this.onPauseMenuKey);
    }
    this.onPauseMenuKey = null;
    if (this.waveCardText) {
      for (const layer of this.waveCardText) layer.setVisible(true);
    }
    this.pauseOverlay.dim.destroy();
    for (const layer of this.pauseOverlay.label) layer.destroy();
    for (const row of this.pauseOverlay.rows) {
      row.text.destroy();
      row.hit.destroy();
    }
    this.pauseOverlay.highlight.destroy();
    this.pauseOverlay.hint.destroy();
    this.pauseOverlay = null;
    // Shift BEFORE unfreezing so the first resumed frame already sees the
    // shifted deadlines (dive gaps, respawns, wave card, cooldowns).
    shiftTimestamps(this.timeBookkeeping(), delta);
    // pauseGame() owns the ONLY tweens.pauseAll() call, so resumeAll() can
    // only ever undo the user pause (card/game-over freezes never pause
    // tweens) — resuming mid-card also correctly continues the card fade.
    this.tweens.resumeAll();
    this.time.paused = false;
    // Release only the user holder; the wave card or game-over freeze may
    // still need the world frozen (syncPhysicsPause decides).
    this.physicsPausedByUser = false;
    this.syncPhysicsPause();
  }

  /**
   * Every loop-clock timestamp this scene (and its live entities) keeps —
   * the targets shiftTimestamps shifts over a pause. null/undefined fields
   * are skipped by the helper.
   */
  timeBookkeeping() {
    const targets = [
      { obj: this, keys: [
        'waveCardStart', 'respawnAt', 'stoppingAt', 'invulnUntil',
        'respawnSince', 'diveNextAt', 'autoPauseAt',
        'novaReadyAt', 'droneNextShotAt', 'sweepUntil',
      ] },
      { obj: this.player, keys: ['nextFireAt', 'lastFlipAt'] },
    ];
    for (const b of this.bullets.group.getChildren()) {
      if (b.active) targets.push({ obj: b, keys: ['lastSparkAt'] });
    }
    for (const e of this.enemies.group.getChildren()) {
      if (!e.active) continue;
      targets.push({ obj: e, keys: ['settleTimeMs', 'nextShotAt'] });
      if (e.dive) targets.push({ obj: e.dive, keys: ['startedAt'] });
    }
    return targets;
  }

  /** Repaint the HUD hue swatch from the player's current hue. */
  updateHueHud() {
    this.hueSwatch.setFillStyle(this.player.hue);
  }

  /**
   * Show the "WAVE N" intro card for wave n and freeze the world; when the
   * card finishes (driven by the pure cardPhase in src/logic/waves.js) the
   * formation flies in.
   * @param {number} n 1-based wave number
   * @param {number} now scene time in ms
   */
  startWave(n, now) {
    this.waveNumber = n;
    this.waveCfg = waveConfig(n);
    this.waveText.setText(`WAVE ${n}`);
    // Aegis recharges at every wave boundary (startWave runs once per wave,
    // including the first): charges = stacks, so a fresh Aegis pick is live
    // from the next wave on (M5; the Bulwark ship reuses this in M7).
    this.aegisCharges = this.runEffects.aegis;
    this.updateAegisVisual();
    this.waveCardStart = now;
    this.physicsPausedByCard = true; // the world is frozen while the card is up
    this.syncPhysicsPause();
    if (this.attract) return; // Title backdrop: no card, no sound (M6 review)
    playSfx('waveStart');
    // M7: layered-stroke neon glow (same helper as PAUSED), no box artifact.
    const glow = hueHex(this.player.hue);
    const base = baseOf(this);
    this.waveCardText = neonText(
      this, base.cx, base.y + base.height / 2 - 40, `WAVE ${n}`, {
        fontSize: '40px',
        color: glow,
        glow,
        depth: 20,
      });
    for (const layer of this.waveCardText) layer.setAlpha(0);
    // Fade via a proxy value scaled onto each layer's designed alpha (the
    // halo layers sit at 0.3/0.55 under the core — tweening all of them to
    // 1 would make the glow fully opaque).
    const baseAlpha = [0.3, 0.55, 1];
    this.tweens.add({
      targets: { a: 0 },
      a: 1,
      duration: 250,
      yoyo: true,
      // Fade in 250 + hold + fade out 250 must total exactly WAVE_CARD_MS,
      // the duration cardPhase uses to unfreeze the world — deriving the
      // hold from it keeps the two from drifting apart (no frozen blank
      // window, no early unfreeze under a still-visible card).
      hold: WAVE_CARD_MS - 500,
      onUpdate: (_tween, target) => {
        this.waveCardText.forEach((layer, i) => {
          layer.setAlpha(baseAlpha[i] * target.a);
        });
      },
      onComplete: () => {
        if (this.waveCardText) {
          for (const layer of this.waveCardText) layer.destroy();
          this.waveCardText = null;
        }
      },
    });
  }

  /** The card is done: unfreeze and fly in this wave's formation. */
  launchWave(now) {
    this.waveCardStart = null;
    this.physicsPausedByCard = false;
    this.syncPhysicsPause();
    this.spawnFormation(now, this.waveCfg);
  }

  /** Spawn a formation and (re)arm the dive scheduler for it. */
  spawnFormation(time, cfg = this.waveCfg) {
    // The roster comes from the wave's type mix (src/logic/enemyTypes.js
    // typeMixFor via pickWaveTypes), drawn on the dedicated type-rng channel
    // so ?seed=N fixes the whole lineup without touching hue/dive streams.
    const types = pickWaveTypes(cfg.count, cfg.wave, this.typeRng);
    // Enemies.spawnFormation refuses (returns false) while a formation is
    // still alive. Rather than dropping the wave silently, retry shortly.
    if (!this.enemies.spawnFormation(cfg, this.rng, types)) {
      this.time.delayedCall(SPAWN_RETRY_MS, () => {
        this.spawnFormation(this.time.now, cfg);
      });
      return;
    }
    this.diveNextAt = time + this.waveCfg.dive.firstDelayMs;
  }

  /**
   * Bullet-vs-enemy overlap. Matching hue: pop, score, bullet consumed
   * (unless Piercing still has budget — the bullet passes on through and
   * damages each enemy at most once). Wrong hue: the bullet passes through
   * with a gray flicker at the impact point (rate-limited); with Phase
   * Rounds the SAME gate also chips 1 damage per cooldown window instead.
   */
  onBulletHitEnemy(bullet, enemy) {
    // During the game-over freeze nothing may change: the score handed to
    // GameOver must equal the score shown on the HUD.
    if (this.stoppingAt !== null) return;
    if (!bullet.active || !enemy.active || enemy.hp <= 0) return;
    if (!canDamage(bullet.hue, enemy.hue)) {
      const now = this.time.now;
      if (now - bullet.lastSparkAt >= SPARK_COOLDOWN_MS) {
        bullet.lastSparkAt = now;
        this.missFx.explode(3, bullet.x, bullet.y);
        // Subtle white flicker on the drone itself: the bullet passed, but
        // the hull acknowledges the hit. Rate gate keeps it from strobing.
        this.flashEnemy(enemy);
        // Phase Rounds (M5): wrong-hue shots chip 1 damage on the same
        // cooldown gate, so a lingering bullet can't melt a tank per frame.
        if (this.runEffects.phaseRounds) this.damageEnemy(enemy);
      }
      return; // pass-through: the bullet is NOT destroyed
    }
    // Piercing: a bullet that survived a hit must not re-chip the same enemy
    // on the next overlap frame while it is still inside it.
    if (bullet.hitSet && bullet.hitSet.has(enemy)) return;
    this.damageEnemy(enemy, bullet.dmg ?? 1);
    if (bullet.pierceLeft > 0) {
      bullet.hitSet.add(enemy);
      bullet.pierceLeft -= 1; // bullet keeps flying to the next enemy
    } else {
      bullet.destroy();
    }
  }

  /** Repaint the HUD shard count from the run counter. */
  updateShardHud() {
    this.shardsEarned = this.shardPickups.collected;
    this.shardText.setText(String(this.shardsEarned));
  }

  /**
   * M9 juice: pulse the HUD shard counter (icon + text) when a shard is
   * collected. Restart-safe: a rapid collection chain re-fires the pop
   * instead of stacking tweens.
   */
  pulseShardHud() {
    this.tweens.killTweensOf([this.shardText, this.shardIcon]);
    this.shardText.setScale(1);
    this.shardIcon.setScale(1);
    this.tweens.add({
      targets: [this.shardText, this.shardIcon],
      scale: 1.35,
      duration: 90,
      yoyo: true,
      ease: 'Quad.easeOut',
    });
  }

  /**
   * M9 juice: a small floating "+N" at a kill position (white, rises and
   * fades over SCORE_POPUP_MS; tank kills get a slightly bigger font).
   * Concurrent popups are capped at SCORE_POPUP_MAX so a 32-enemy wave
   * clearing at once can't spam the screen (the seam tests read
   * `activePopups`).
   */
  spawnScorePopup(x, y, points, type) {
    if (this.activePopups >= SCORE_POPUP_MAX) return;
    this.activePopups += 1;
    const label = this.add.text(x, y - 12, `+${points}`, {
      fontFamily: 'monospace',
      fontSize: type === 'tank' ? '18px' : '13px',
      color: '#ffffff',
    }).setOrigin(0.5).setDepth(8).setAlpha(0.95);
    this.tweens.add({
      targets: label,
      y: label.y - SCORE_POPUP_RISE,
      alpha: 0,
      duration: SCORE_POPUP_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.activePopups -= 1;
        label.destroy();
      },
    });
  }

  /**
   * M9: the ONE door to camera shake. settings.screenShake=false (the save)
   * suppresses every shake in the game — player hits, near kills, tank kills,
   * supernova booms and wave clears — while `shakeCount` (an e2e seam) only
   * counts shakes actually applied.
   */
  shake(durationMs, intensity) {
    if (!this.screenShakeEnabled) return;
    this.shakeCount += 1;
    this.cameras.main.shake(durationMs, intensity);
  }

  /**
   * Debug seam for the e2e shard tests: end the run immediately (bypasses
   * lives and ?god=1) so a spec can reach GameOver deterministically and
   * check the save was written. Returns false in attract/demo (those never
   * reach GameOver) or while the run is already ending / a card is up.
   * @returns {boolean} whether the run was ended
   */
  debugEndRun() {
    if (this.demo || this.attract) return false;
    if (this.stoppingAt !== null || this.upgradeScreen || this.player.dead) {
      return false;
    }
    this.lives = { lives: 1 };
    this.invulnUntil = 0;
    this.hitPlayer();
    return true;
  }

  /**
   * A hit landed: `dmg` hp of damage (1 base, +1 per Overcharge stack; Nova
   * Flips and Phase Rounds always chip 1). Non-fatal hits (the tank has 4)
   * flash white and award nothing; the fatal hit pops the enemy, runs the
   * nearby-kill shake and awards the type's points (enemyTypes stats).
   */
  damageEnemy(enemy, dmg = 1) {
    if (!enemy.active || enemy.hp <= 0) return;
    enemy.hp -= dmg;
    if (enemy.hp > 0) {
      // Armored, not dead: the white hit flash sells the "chipping it down".
      this.flashEnemy(enemy);
      return;
    }
    // Juice: shooting a diver down right next to the ship is a big moment —
    // a short shake for that case only (never on formation kills).
    if (enemy.state === 'diving'
      && Math.hypot(enemy.x - this.player.sprite.x, enemy.y - this.player.sprite.y)
        < SHAKE_DIVER_KILL_RADIUS) {
      this.shake(SHAKE_DIVER_KILL_MS, SHAKE_DIVER_KILL_INTENSITY);
    }
    // Captured BEFORE the kill destroys the sprite (M6 drop position/type).
    const dropX = enemy.x;
    const dropY = enemy.y;
    const dropType = enemy.type;
    this.enemies.kill(enemy);
    // Shard drop (M6): one roll on the dedicated drop-rng channel with the
    // run + permanent Scavenger/Wealth/Magnetism-free mods merged in. The
    // enemy is already destroyed, so the position/type were captured above.
    const amount = rollDrop(
      dropType, this.dropRng, mergeDropMods(this.runEffects, this.permDropMods));
    if (amount > 0) this.shardPickups.spawn(dropX, dropY, amount);
    // Kills award the type's points (diver 10, splitling 5, sniper 25, ... —
    // src/logic/enemyTypes.js; wave 1 divers score exactly the v1 10).
    this.score += statsFor(enemy.type).points;
    this.scoreText.setText(`SCORE ${this.score}`);
    // M9: floating "+N" at the kill position (bounded, white, tank bigger).
    this.spawnScorePopup(dropX, dropY, statsFor(enemy.type).points, dropType);
  }

  /**
   * Debug seam for the e2e roster tests: apply `hits` matching-hue-equivalent
   * damage hits to every alive enemy of one type (bypassing the hue check and
   * any bullets — ?god=1 keeps the player alive while it runs). Returns the
   * number of hits actually applied. Kills go through damageEnemy, so score,
   * flashes and splitter splits all behave exactly like real shots.
   * @param {string} type enemy type id
   * @param {number} [hits=1] damage per enemy
   */
  debugHitType(type, hits = 1) {
    let applied = 0;
    for (const e of [...this.enemies.group.getChildren()]) {
      if (!e.active || e.type !== type) continue;
      for (let h = 0; h < hits; h++) {
        if (!e.active || e.hp <= 0) break;
        this.damageEnemy(e);
        applied++;
      }
    }
    return applied;
  }

  /**
   * Very brief solid-white tint on an enemy (wrong-hue pass-through feedback).
   * Rate-limited by the caller's spark cooldown; the pending clear is stored
   * on the enemy so re-hits restart instead of stacking.
   */
  flashEnemy(enemy) {
    if (enemy.flashTimer) enemy.flashTimer.remove(false);
    enemy.setTintFill(0xffffff);
    enemy.flashTimer = this.time.delayedCall(WRONG_HUE_FLASH_MS, () => {
      enemy.flashTimer = null;
      if (enemy.active) enemy.clearTint();
    });
  }

  /** Enemy bullet vs ship: the bullet is eaten, then the ship is hit —
   * unless an Aegis charge blocks it (consumed, ship unharmed).
   * (overlap(group, sprite) delivers the sprite as the first argument.) */
  onEnemyBulletHitPlayer(_sprite, bullet) {
    if (!bullet || !bullet.active) return;
    if (this.player.dead || this.stoppingAt !== null) return;
    if (this.god || this.time.now < this.invulnUntil) return; // pass through
    bullet.destroy();
    if (this.consumeAegis()) return;
    this.hitPlayer();
  }

  /** Diving enemy vs ship: the enemy pops and the ship is hit — unless an
   * Aegis charge blocks it. (overlap(group, sprite) → sprite first.) */
  onDivingEnemyHitPlayer(_sprite, enemy) {
    if (!enemy || !enemy.active) return;
    if (this.player.dead || this.stoppingAt !== null) return;
    if (this.god || this.time.now < this.invulnUntil) return;
    if (enemy.state !== 'diving') return;
    // Colliding with the ship is not a kill-by-shot: no score, no shard drop
    // roll (deliberate — reaching you is the enemy's win, not your reward).
    this.enemies.kill(enemy);
    if (this.consumeAegis()) return;
    this.hitPlayer();
  }

  /**
   * Aegis (M5): consume one charge to block the hit the caller just checked
   * for. Returns whether a charge was spent. Charges refill to the Aegis
   * stack count at every wave boundary (startWave).
   */
  consumeAegis() {
    if (this.aegisCharges <= 0) return false;
    this.aegisCharges -= 1;
    this.updateAegisVisual();
    // Cyan pop + the ring itself flashing outward: the shield ate it.
    this.playerFx.explode(12, this.player.sprite.x, this.player.sprite.y);
    const ring = this.add.image(
      this.player.sprite.x, this.player.sprite.y, 'ring')
      .setTint(0xffffff).setDepth(6).setScale(1).setAlpha(0.9);
    this.tweens.add({
      targets: ring,
      scale: AEGIS_RING_SCALE * 1.4,
      alpha: 0,
      duration: 240,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
    return true;
  }

  /** Show/hide the Aegis ring around the ship from the charge count. */
  updateAegisVisual() {
    if (!this.aegisRing) return;
    this.aegisRing.setVisible(this.aegisCharges > 0 && !this.player.dead);
  }

  /** Lose a life: explode the ship, shake, flash, then respawn or end. */
  hitPlayer() {
    this.lives = loseLife(this.lives);
    this.livesText.setText(`LIVES ${this.lives.lives}`);
    // M5 juice: bigger white + cyan burst, a medium camera shake and a brief
    // red flash (the ship itself vanishes under the explosion, so the flash
    // carries the "you got hit" tint cue).
    this.playerFx.explode(24, this.player.sprite.x, this.player.sprite.y);
    this.deathFx.explode(22, this.player.sprite.x, this.player.sprite.y);
    this.shake(SHAKE_HIT_MS, SHAKE_HIT_INTENSITY);
    this.cameras.main.flash(150, 255, 70, 90);
    if (!this.attract) playSfx('playerDeath');
    // Kill any leftover invuln-blink tween so it can't write alpha back onto
    // the wrecked ship later.
    this.tweens.killTweensOf(this.player.sprite);
    this.player.die();
    if (isGameOver(this.lives)) {
      // Freeze the action briefly, then GameOver (or an attract-mode loop).
      // Pausing physics guarantees no overlap callbacks can fire during the
      // freeze, so this.score stays equal to the displayed score.
      this.physicsPausedByGameOver = true;
      this.syncPhysicsPause();
      this.stoppingAt = this.time.now + GAME_OVER_DELAY_MS;
    } else {
      this.respawnAt = this.time.now + SHIP_RESPAWN_DELAY_MS;
    }
  }

  /** Bring the ship back and blink it invulnerable for a couple of seconds. */
  respawnPlayer(time) {
    this.player.respawn();
    this.invulnUntil = time + INVULN_MS;
    const sprite = this.player.sprite;
    this.tweens.add({
      targets: sprite,
      alpha: 0.2,
      duration: INVULN_MS / 8,
      yoyo: true,
      repeat: 7, // 8 half-cycles ≈ the full invulnerability window
      onComplete: () => sprite.setAlpha(1),
    });
  }

  /** Ask the pure scheduler whether some formation enemy dives this frame.
   * Gap knobs flow from the current wave config. Draws come from the
   * scheduler's own rng channel and happen only when a dive starts, so the
   * consumed sequence is a pure function of the seed (not the frame rate). */
  maybeStartDive(time) {
    const alive = this.enemies.group.getChildren().filter((e) => e.active);
    const result = pickDiveCandidates(
      alive.map((e, i) => ({
        index: i,
        // Only 'formation'-behavior enemies join the scheduler: snipers
        // never dive (they shoot from the top row) and kamikazes launch
        // their own one-shot straight dive instead of joining the queue.
        state: e.state === 'formation' && e.diveEligible
          ? 'formation' : 'held',
      })),
      time,
      this.diveNextAt,
      {
        minGapMs: this.waveCfg.dive.minGapMs,
        maxGapMs: this.waveCfg.dive.maxGapMs,
        rng: this.diveRng,
      },
    );
    if (result.diveIndex !== null) {
      const enemy = alive[result.diveIndex];
      const started = this.enemies.beginDive(enemy, this.player.sprite.x);
      if (started) {
        this.diveNextAt = result.nextDiveAt;
        // gapMs/durationMs are the raw scheduler/visual rng draws scaled to
        // ms: identical across boots with the same seed (unlike timestamps).
        this.diveLog.push({
          gapMs: result.nextDiveAt - time,
          durationMs: enemy.dive ? enemy.dive.duration : null,
        });
      }
    }
  }

  update(time, delta) {
    // Paused: everything below is frozen. P resumes (keydown event) and M
    // still toggles mute (shared helper listens independently).
    if (this.gamePaused) return;

    // Upgrade card screen (M5): the world is frozen for the pick — no ship,
    // no dives, no overlaps, so game over can't happen here. P is ignored
    // while it is up (see togglePause); keys 1/2/3, arrows+Enter and taps
    // are handled by the card listeners, not by the world.
    // The starfield keeps drifting through cards, freezes and respawns —
    // scroll it before any early return.
    this.starfield.update(time);

    if (this.upgradeScreen) return;

    // Debug seam (?pauseat=<ms>): auto-pause once, for pause screenshots.
    if (this.autoPauseAt !== null && time >= this.autoPauseAt) {
      this.autoPauseAt = null;
      this.togglePause();
      return;
    }

    // Game-over freeze: hold the world still, then leave the scene.
    if (this.stoppingAt !== null) {
      if (time >= this.stoppingAt) {
        if (this.demo) {
          this.scene.restart(); // attract mode loops silently
        } else {
          // The run's earned shards ride along with the score so GameOver
          // folds them into the v2 save (recordRunResult shardsEarned).
          // (A quit-to-Hangar run already banked itself and left the scene —
          // see quitToHangar/runBanked — so this path can't double-count.)
          this.scene.start('GameOver', {
            score: this.score,
            shards: this.shardsEarned,
          });
        }
      }
      return;
    }

    // WAVE card: the world is frozen until the card's duration elapses,
    // then the formation launches. Driven by the pure cardPhase function.
    if (this.waveCardStart !== null) {
      const phase = cardPhase(time, this.waveCardStart, WAVE_CARD_MS);
      if (phase === 'done') this.launchWave(time);
      // 'showing': keep the frame frozen (no updates, no overlaps).
      if (phase !== 'idle') return;
    }

    // Scheduled respawn of the wrecked ship.
    if (this.respawnAt !== null && time >= this.respawnAt && this.player.dead) {
      this.respawnAt = null;
      this.respawnPlayer(time);
    }

    if (!this.player.dead) {
      if (this.demo) {
        // Threats: enemy bullets plus any diver (the autopilot dodges both).
        const threats = [
          ...this.enemyBullets.positions(),
          ...this.enemies.diverPositions(),
        ];
        const before = this.player.hue;
        this.player.autopilotUpdate(
          time, this.bullets, this.enemies.aliveTargets(), threats);
        if (this.player.hue !== before) {
          this.updateHueHud();
          this.tryNovaFlip(time);
        }
      } else {
        const before = this.player.hue;
        this.player.update(time, this.bullets);
        if (this.player.hue !== before) {
          this.updateHueHud();
          this.tryNovaFlip(time);
        }
      }
    }

    this.bullets.update(time);
    if (this.trailFx) this.trailFx.update(time);
    this.enemyBullets.update();
    this.enemies.update(time, this.player.dead ? null : this.player.sprite);
    this.maybeStartDive(time);
    this.updateDrone(time);
    // Shards (M6): spin, magnet drift and collection. The pickup radius is
    // the run's (Magnet stacks) times the SAVE's permanent Magnetism track.
    this.shardPickups.update(
      delta,
      { x: this.player.sprite.x, y: this.player.sprite.y },
      effectivePickupRadius(this.runEffects.pickupRadius, this.permMagnetismTier),
    );
    // The Aegis ring rides along with the ship (hidden while wrecked).
    this.aegisRing.setVisible(this.aegisCharges > 0 && !this.player.dead);
    if (this.aegisRing.visible) {
      this.aegisRing.setPosition(
        this.player.sprite.x, this.player.sprite.y);
    }

    // Wave loop: once the formation is cleared, start the timer; after the
    // delay the upgrade card screen comes up (M5: pick one of 3, then the
    // next wave's card). The delay lives in the pure module
    // src/logic/waves.js.
    if (this.respawnSince === null && this.enemies.isEmpty()) {
      this.respawnSince = time;
      // Soft rumble marks the wave-clear moment (not a per-kill shake).
      this.shake(SHAKE_WAVE_CLEAR_MS, SHAKE_WAVE_CLEAR_INTENSITY);
      // Sweep leftover enemy bullets so the frozen screen starts clean.
      for (const b of [...this.enemyBullets.group.getChildren()]) {
        if (b.active) b.destroy();
      }
      // Shard sweep (M6): anything left on screen flies to the player over
      // ~600ms and collects there; the upgrade screen waits for the sweep
      // (sweepUntil below), so no shard is ever stranded under the cards.
      const swept = this.shardPickups.sweep(
        this.player.sprite.x, this.player.sprite.y);
      this.sweepUntil = swept > 0 ? time + SHARD_SWEEP_MS : null;
    }
    if (shouldRespawn(time, this.respawnSince, PRE_CARD_DELAY_MS)
      && (this.sweepUntil === null || time >= this.sweepUntil)) {
      this.respawnSince = null;
      this.sweepUntil = null;
      this.showUpgradeScreen();
    }
  }

  // --- Upgrade card screen (M5) -------------------------------------------------

  /**
   * Wave cleared: freeze the world and offer 3 drafted cards (src/logic/
   * upgrades.js, drawn on the dedicated card-rng channel so ?seed=N pins the
   * sequence). ?upgrade=<id> forces that upgrade into the first card for
   * tests. The Title's attract backdrop SKIPS the screen entirely (the dimmed
   * backdrop shows action, not menus); ?demo=1 shows it and the autopilot
   * picks by itself after DEMO_PICK_DELAY_MS so attract mode never stalls.
   */
  showUpgradeScreen() {
    if (this.attract) {
      // Backdrop: no cards behind the Title — straight to the next wave.
      this.startWave(this.waveNumber + 1, this.time.now);
      return;
    }
    let cards = draftUpgrades({
      count: 3, stacks: this.runStacks, rng: this.cardRng,
    });
    if (cards.length === 0) {
      // Pool exhausted (every upgrade at max stacks — 33 picks in): the game
      // is endless, so just continue instead of freezing on an empty screen.
      this.startWave(this.waveNumber + 1, this.time.now);
      return;
    }
    const forcedId = forcedUpgrade();
    if (forcedId) {
      const def = upgradeById(forcedId);
      if (def) {
        // First card is the forced upgrade; the rest are a normal draft
        // (deduped). The draft draw still happens, so ?seed= stays
        // deterministic either way.
        const rest = draftUpgrades({
          count: 3, stacks: this.runStacks, rng: this.cardRng,
        }).filter((c) => c.id !== def.id);
        cards = [
          { id: def.id, name: def.name, rarity: def.rarity, desc: def.desc },
          ...rest,
        ].slice(0, 3);
      }
    }
    this.physicsPausedByCard = true; // the world stays frozen while picking
    this.syncPhysicsPause();
    this.upgradeScreen = showUpgradeCards(this, cards, {
      onPick: (index) => this.pickUpgrade(index),
    });
    this.cardKeyHandler = (event) => this.onCardKey(event);
    this.input.keyboard.on('keydown', this.cardKeyHandler);
    if (this.demo) {
      // Attract autopilot: pick a card by itself (rng-drawn index, so a
      // seeded demo stays deterministic) and never stall.
      this.time.delayedCall(DEMO_PICK_DELAY_MS, () => {
        if (!this.upgradeScreen) return;
        const index = Math.min(
          cards.length - 1,
          Math.floor(this.cardRng() * cards.length));
        this.pickUpgrade(index);
      });
    }
  }

  /** Keyboard routing while the card screen is up (Game owns the keys). */
  onCardKey(event) {
    if (!this.upgradeScreen) return;
    const k = event.keyCode;
    if (k === 49 || k === 50 || k === 51) { // 1 / 2 / 3: direct pick
      this.pickUpgrade(k - 49);
      return;
    }
    if (k === 32 || k === 13) { // Space / Enter: confirm the highlight
      event.preventDefault?.();
      this.pickUpgrade(this.upgradeScreen.highlight);
      return;
    }
    // Arrows / A / D move the highlight (left/up/a back, right/down fwd).
    if (k === 37 || k === 38 || k === 39 || k === 40 || k === 65 || k === 68) {
      event.preventDefault?.();
      this.upgradeScreen.move(k === 39 || k === 40 || k === 68 ? 1 : -1);
    }
  }

  /**
   * The pick: apply the card to the run stacks (takeUpgrade), recompute the
   * derived effects, fire any immediate ones (Extra Life, Wing Drone), tear
   * the screen down and start the next wave — whose WAVE card then runs on
   * its normal timing.
   * @param {number} index 0-based card index
   */
  pickUpgrade(index) {
    const screen = this.upgradeScreen;
    if (!screen) return;
    const card = screen.cards[index];
    if (!card) return;
    this.runStacks = takeUpgrade(this.runStacks, card.id);
    this.applyRunEffects();
    if (card.id === 'extraLife') {
      this.lives = gainLife(this.lives);
      this.livesText.setText(`LIVES ${this.lives.lives}`);
    }
    // Tear down before unfreezing: the screen must not outlive the pick.
    // M9: the pick flash + fade-out outro plays as a cosmetic tail while the
    // world is ALREADY unfrozen — input and the next wave never wait on it.
    this.input.keyboard.off('keydown', this.cardKeyHandler);
    this.cardKeyHandler = null;
    screen.playOutro(index);
    this.upgradeScreen = null;
    this.physicsPausedByCard = false;
    this.syncPhysicsPause();
    if (!this.attract) playSfx('upgradePick');
    this.startWave(this.waveNumber + 1, this.time.now);
  }

  /**
   * Re-derive every stat from the stacks and push them into the consumers:
   * ship speed/cooldown, bullet effects, drone existence. Called on pick and
   * never again during a run (stacks only grow here).
   */
  applyRunEffects() {
    this.runEffects = deriveEffects(this.runStacks, this.ship, this.permStats);
    this.player.speed = this.runEffects.moveSpeed;
    this.player.fireDelayMs = this.runEffects.fireCooldownMs;
    this.bullets.effects = this.runEffects;
    if (this.runEffects.wingDrone) this.ensureDrone();
  }

  /**
   * Nova Flip (M5): a hue flip emits a shockwave dealing 1 damage to every
   * enemy within NOVA_RADIUS_PX (ANY hue). Cooldown-gated (NOVA_COOLDOWN_MS)
   * so mashing the flip key can't fire one per frame.
   * @param {number} time scene time in ms
   */
  tryNovaFlip(time) {
    if (!this.runEffects.novaFlip || this.player.dead) return;
    if (time - this.novaReadyAt < NOVA_COOLDOWN_MS) return;
    this.novaReadyAt = time;
    const x = this.player.sprite.x;
    const y = this.player.sprite.y;
    // White shockwave ring expanding to exactly the damage radius.
    const ring = this.add.image(x, y, 'ring')
      .setTint(0xffffff).setDepth(6).setScale(0.5).setAlpha(0.95);
    this.tweens.add({
      targets: ring,
      scale: (NOVA_RADIUS_PX * 2) / 28, // the ring texture is 28px across
      alpha: 0,
      duration: 300,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
    for (const e of [...this.enemies.group.getChildren()]) {
      if (!e.active) continue;
      if (Math.hypot(e.x - x, e.y - y) <= NOVA_RADIUS_PX) {
        this.damageEnemy(e); // 1 chip, any hue
      }
    }
  }

  /** Create the Wing Drone sprite (idempotent: one drone max). */
  ensureDrone() {
    if (this.drone) return;
    this.drone = this.add.image(
      this.player.sprite.x + DRONE_OFFSET.x,
      this.player.sprite.y + DRONE_OFFSET.y,
      this.player.textureKey, // the drone is a miniature of the player's ship
    ).setScale(0.45).setDepth(4);
    this.droneNextShotAt = this.time.now + DRONE_FIRE_MS;
  }

  /**
   * Wing Drone (M5): follow the ship at a fixed offset and fire one
   * matching-hue bullet on the DRONE_FIRE_MS clock using the same bullet
   * rules (speed/damage/pierce/homing from the run effects; no spread fan).
   * @param {number} time scene time in ms
   */
  updateDrone(time) {
    if (!this.drone) return;
    const s = this.player.sprite;
    // Ease toward the offset slot instead of snapping (cosmetic follow).
    const tx = s.x + DRONE_OFFSET.x;
    const ty = s.y + DRONE_OFFSET.y;
    this.drone.setPosition(
      this.drone.x + (tx - this.drone.x) * 0.18,
      this.drone.y + (ty - this.drone.y) * 0.18);
    // The drone mirrors the ship: tintable hulls follow the player's hue;
    // non-tintable hulls (Prism) keep their painted colors and the drone
    // alternates hues on its OWN shot counter (never touching the main gun's
    // altHue cycle).
    if (this.player.tintable) this.drone.setTint(this.player.hue);
    if (!this.player.dead && time >= this.droneNextShotAt) {
      this.droneNextShotAt = time + DRONE_FIRE_MS;
      const droneHue = this.player.tintable
        ? this.player.hue
        : altHueForShot(this.droneShotIndex++);
      this.bullets.fire(this.drone.x, this.drone.y - 12, droneHue, {
        fan: false,
      });
    }
  }
}
