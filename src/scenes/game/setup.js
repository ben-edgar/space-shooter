// Run setup extracted from Game.create (M2 split, zero behavior change):
// the seeded rng channels, the save/ship/cosmetic run state, and the world
// wiring (entities, overlaps, player, aegis ring, particle FX).
import Player from '../../entities/Player.js';
import Bullets from '../../entities/Bullets.js';
import BulletTrails from '../../entities/BulletTrails.js';
import EnemyBullets from '../../entities/EnemyBullets.js';
import Enemies from '../../entities/Enemies.js';
import Mines from '../../entities/Mines.js';
import ShardPickups from '../../entities/ShardPickups.js';
import {
  godMode, requestedShipId, runShardGrant, requestedChain,
  requestedSeed, requestedBossesStart,
} from '../../urlOptions.js';
import { shipById, STARTER_SHIP_ID } from '../../logic/ships.js';
import { createRewindRing } from '../../logic/abilities.js';
import { isSatelliteShip } from '../../logic/shipGuns.js';
import Satellites from '../../entities/Satellites.js';
import { dailyShipId, dailyKey, resolveRunSeed } from '../../logic/daily.js';
import { makeRngChannels } from '../../logic/rng.js';
import { freshRunStats } from './runstats.js';
import { cosmeticById } from '../../logic/shop.js';
import { loadSave } from '../../logic/save.js';
import { freshStacks } from '../../logic/upgrades.js';
import { permDropMods } from '../../logic/shards.js';
import { createChainState } from '../../logic/chain.js';
import { waveConfig, WAVE_CARD_MS } from '../../logic/waves.js';
import { paletteForSector } from '../../logic/sectors.js';
import { setVolume } from '../../audio/Sfx.js';
import { volumeFor, effectiveShakeStrength } from '../../logic/settings.js';
import { deriveEffects } from '../../logic/runEffects.js';
import { deriveFlipEffects } from '../../logic/flipUpgrades.js';
import { initFlipRewards } from './flipRewards.js';
import { playfieldOf } from '../../ui/viewport.js';
import { createPlayerFx } from './fx.js';
import { browserStorage } from './storage.js';

// The Aegis ring sits around the ship at this scale of the 28px ring texture.
export const AEGIS_RING_SCALE = 2.1;

/**
 * Initialize every plain state field create() starts a run with: the run
 * stacks / derived effects, the Aegis + Nova + drone bookkeeping, the
 * respawn / wave / dive-clock fields and the pause state. No side effects,
 * no display objects — just the state machine's memory (extracted from
 * Game.create unchanged — M2 split).
 * @param {import('../Game.js').default} scene
 */
export function initRunState(scene) {
  // Run upgrades (M5): stacks reset on every fresh Game start (a scene
  // restart — the demo loop and every new run — builds freshStacks()), and
  // scene.runEffects holds every derived stat (src/logic/runEffects.js).
  scene.runStacks = freshStacks();
  scene.runEffects = {
    ...deriveEffects(scene.runStacks),
    // v5-M4: the flip-reward effects ride alongside the M3-derived stats
    // (src/logic/flipUpgrades.js deriveFlipEffects — one plain object).
    flip: deriveFlipEffects(scene.runStacks),
  };
  // v5-M4 flip-reward state machines (marks, flipCharge clock, rhythm
  // streak, secondWind use, parry flip timestamp).
  initFlipRewards(scene);
  // v3-M10: the run's observables for missions + stats (runstats.js). The
  // hit/kill/clear hooks (wave.js, hits.js, combat.js, cards.js,
  // Bullets.spawnOne) feed it; the run-end fold snapshots it.
  scene.runStats = freshRunStats();
  // v5-M13: the recap's "time played" counts from here (wall clock).
  scene.runStats.startedAtMs = Date.now();
  // --- v3-M7 hue chain (src/logic/chain.js) -------------------------------
  /** The run's chain state {chain, best, volleys}; kills, wrong-hue
   *  touches, player hits and fizzles all route through it. The
   *  ?chain=N debug seam starts the chain (and the run's best) at N. */
  scene.chain = createChainState();
  const chainStart = requestedChain();
  if (chainStart > 0) {
    scene.chain.chain = chainStart;
    scene.chain.best = chainStart;
  }
  /** Scene time the next fizzle may land (FIZZLE_COOLDOWN_MS throttle). */
  scene.chainFizzleUntil = 0;
  /** Aegis shield charges left (refilled to runStacks.aegis each wave). */
  scene.aegisCharges = 0;
  /** Scene time the next Nova Flip shockwave may fire (cooldown gate). */
  scene.novaReadyAt = 0;
  // --- v3 M4 ship abilities (src/logic/abilities.js) ----------------------
  /** Scene time the ship's ability is ready again (pause-shifted). */
  scene.abilityReadyAt = 0;
  /** v4-M4: one-shot flag — a USED ability is charging, so the ready
   *  pulse + chime may fire when it turns ready again (never at run start). */
  scene.abilityChargeArmed = false;
  /** Scene time Bulwark's Aegis Wall invulnerability ends (pause-shifted). */
  scene.aegisWallUntil = 0;
  // --- v5-M9 new-ship ability state --------------------------------
  /** Scene time Lancet's Overcharge window ends (pause-shifted). */
  scene.overchargeUntil = 0;
  /** Scene time Moth's Flare decoy expires (pause-shifted). */
  scene.flareUntil = 0;
  /** The flare's position, captured at use (dives retarget it). */
  scene.flareX = null;
  scene.flareY = null;
  /** Scene time Anvil's Quake shockwave fired (drives the push curve). */
  scene.quakeStartedAt = null;
  /** e2e seam: divers the last quake stunned. */
  scene.quakeStunned = 0;
  // --- v5-M9 Task B: Echo ghost volleys + rewind ring, Halo satellites ---
  /** Booked ECHO ghost-volley repeats {at, specs, hue, volleyCount} — the
   * `at` stamps are pause-shifted via timeBookkeeping (Bullets.tickGhostVolleys). */
  scene.ghostVolleys = [];
  /** ECHO position ring buffer: [{t, x, y}] on the pause-shifted clock;
   * every sample's `t` shifts over a pause (REWIND never reads paused time). */
  scene.rewindRing = createRewindRing();
  /** e2e seam: the last REWIND actually snapped (false = no history that old). */
  scene.rewindSnapped = false;
  /** Where the last REWIND landed ({x, y}, or null). */
  scene.rewindTo = null;
  /** HALO satellite manager (src/entities/Satellites.js), or null. */
  scene.satellites = null;
  /** e2e seam: enemy bullets the satellites ate this run. */
  scene.satelliteBlocks = 0;
  /** e2e seam: bullets the last HUE NOVA converted to shards. */
  scene.hueNovaConverted = 0;
  /** e2e seam: how many abilities this run has fired. */
  scene.abilityUses = 0;
  /** Wing Drone sprite (created when the upgrade is picked), or null. */
  scene.drone = null;
  scene.droneNextShotAt = 0;
  /** Prism drone's own alternation counter (never the main gun's). */
  scene.droneShotIndex = 0;
  /** The live upgrade card screen {cards, highlight, ...}, or null. */
  scene.upgradeScreen = null;
  // --- v3 M3 card-screen shop state (src/logic/cardShop.js) --------------
  /** Drones currently on the wing (Wing Drone levels / Swarm Core). */
  scene.drones = [];
  /** Locked card id carried to the next pick screen, or null. */
  scene.lockedCardId = null;
  /** Rerolls used THIS run (the price doubles per use, resets per run). */
  scene.rerollsUsed = 0;
  /** Shards spent on rerolls/locks this run (never banked at run end). */
  scene.shardsSpent = 0;
  /** Shards granted at run start by ?runShards=N (banked like any shard). */
  scene.shardBonus = runShardGrant();
  // --- v3 M3 combat buffs (Executor / Shield Battery) --------------------
  /** Live Executor fire-rate stacks (0 without the upgrade). */
  scene.executorStacks = 0;
  /** Scene time the Executor window lapses (pause-shifted). */
  scene.executorUntil = 0;
  /** Scene time the next Shield Battery Aegis regen lands, or null. */
  scene.shieldRegenAt = null;
  /** Lives the run started with (Berserk counts the difference). */
  scene.runStartLives = null;

  scene.respawnSince = null; // scene time the formation was cleared, or null
  scene.sweepUntil = null; // scene time the wave-end shard sweep ends, or null
  scene.invulnUntil = 0; // hits ignored until this scene time
  scene.respawnShimmer = null; // v5-M11: live respawn shimmer state or null
  scene.respawnAt = null; // scene time to bring the wrecked ship back
  scene.stoppingAt = null; // scene time for the game-over freeze, or null
  scene.diveNextAt = null; // scene time the next dive may start (see pickDiveCandidates)
  // Deterministic replay seam for tests: one entry per dive that started,
  // carrying the pure rng draws (gap + duration) that are identical for the
  // same seed regardless of frame timing (timestamps are not).
  scene.diveLog = [];
  // Wave flow: 'active' while a formation fights, 'card' while the WAVE N
  // intro card is up (world frozen), 'gap' briefly after a clear.
  scene.waveNumber = 0;
  scene.waveCfg = waveConfig(1);
  scene.waveCardStart = null; // scene time the current card appeared
  scene.waveCardText = null;
  // v3-M8 endless variety: the formation shape for this wave (seeded pick
  // from wave 6 on, 'grid' before / on boss waves), the wave modifier id
  // (seeded 30% roll from wave 8 on, never on boss waves, or the ?modifier=
  // force), and the sector palette state (sector number, palette object and
  // the formation accent color the Enemies under-glow reads). startWave
  // refreshes all of them per wave; waveCardSub is the plain-string e2e seam
  // for the card's second line ('SECTOR n' / modifier name), and
  // waveCardSubText holds its live text layers.
  scene.waveShape = 'grid';
  scene.waveModifier = null;
  scene.waveBulletSpeedMul = 1;
  scene.sector = 1;
  scene.sectorPalette = paletteForSector(1);
  scene.sectorAccent = scene.sectorPalette.accent;
  scene.waveCardSub = null;
  scene.waveCardSubText = null;
  // v4-M6 boss name card: the WARNING card gains the boss NAME + hint
  // lines; the *BossName/*BossHint strings are the plain-string e2e seam
  // (boss waves only) and the *Text fields hold their live layers.
  scene.waveCardBossName = null;
  scene.waveCardBossHint = null;
  scene.waveCardNameText = null;
  scene.waveCardHintText = null;
  // v3-M6 boss waves: every 5th wave replaces the formation with a boss
  // (startWave sets waveIsBoss/waveCardMs from src/logic/bosses.js).
  scene.waveIsBoss = false;
  scene.waveCardMs = WAVE_CARD_MS; // startWave refreshes per wave
  /** The live Boss (src/entities/Boss.js) or null. */
  scene.boss = null;
  // v5-M14 codex: the fight clock (stamped by spawnBossWave, read by the
  // wave-clear branch); null until a boss actually spawns.
  scene.bossFightStartMs = null;
  // v5-M3: bosses the RUN has already passed (each boss-wave clear
  // increments it; bossHpMul scales the next boss by 1.35^this). Never
  // persisted — a fresh run (and every demo-loop restart) starts at 0.
  // The ?bosses=N debug seam seeds the counter (e.g. wave 15 + bosses=2
  // measures the fight as a real third-loop-rotation boss).
  scene.bossesPassed = requestedBossesStart();
  // v5-M3 reinforcement squads: the armed plan for the current formation
  // wave (spawnFormation arms it; tickSquads flies the squads).
  scene.squadState = null;
  scene.waveShapedCfg = null;

  // Pause state (M6). The loop clock keeps running while paused; every
  // timestamp this scene records is shifted forward on resume so no
  // deadline fires stale (see src/logic/pause.js).
  scene.gamePaused = false;
  scene.pausedAt = null; // loop time the pause began, or null
  scene.pauseOverlay = null; // dim + PAUSED label + menu rows + hint
  scene.pauseMenuIndex = 0; // cursor into PAUSE_ITEMS while the menu is up
  scene.onPauseMenuKey = null; // keydown listener, live only while paused
  // M10: QUIT TO HANGAR banks the run (shards + score via recordRunResult,
  // the same path GameOver uses) exactly ONCE per run. Leaving the scene
  // makes a later double-count impossible (GameOver can never fire after a
  // quit), and the flag guards the quit path itself.
  scene.runBanked = false;
  // Physics is frozen by up to three independent holders; the world only
  // runs again when the LAST holder lets go (see syncPhysicsPause), so
  // e.g. resuming the user pause must not stomp the wave-card freeze.
  scene.physicsPausedByUser = false; // P key / ?pauseat auto-pause
  scene.physicsPausedByCard = false; // WAVE N card is showing
  scene.physicsPausedByGameOver = false; // final-death freeze before GameOver
  // v3-M12 hit-stop: a FOURTH physics holder — a 60 ms world freeze on
  // tank/guardian/boss-part kills (scenes/game/feel.js). Loop-clock
  // timestamp; deliberately NOT pause-shifted (see feel.js for the safety
  // argument — a pause simply defers the release past the window).
  scene.hitStopUntil = null;
  // M12 review fix: reset the holder TOO — if the scene transitions inside
  // the 60 ms window (game-over freeze after a tank kill, demo restart)
  // the gate never runs to release it, and a stranded holder would wedge
  // physics paused for the whole next run.
  scene.physicsPausedByHitStop = false;
  // M12 review fix: the chain shimmer emitter belongs to the OLD scene —
  // without the reset its lazily-created instance would never be
  // re-registered in the fresh particleEmitters registry.
  scene.chainShimmerFx = null;
  // v5-M10: same story for the lazily-built muzzle spark emitter — the old
  // instance died with the OLD scene; a stale reference would write to a
  // destroyed emitter (and never re-register in the fresh registry).
  scene.muzzleFx = null;
  // v5-M10/M11 review: the e2e flare COUNTER resets with the run too —
  // it survived scene restarts before.
  scene.muzzleFlares = 0;
  /** e2e seam: hit-stops armed this run. */
  scene.hitStops = 0;
  // v3-M12 wave-clear slide: scene time the "WAVE CLEAR" slide finishes (the
  // upgrade card waits for it — pause-shifted like every deadline).
  scene.waveClearUntil = null;
  /** e2e seam: the live "WAVE CLEAR" slide layers (null when no slide). */
  scene.waveClearText = null;
  /** e2e seam: live floating damage numbers (capped, fx cap 8). */
  scene.activeDamageNumbers = 0;
  // v3-M12 frame-time sampling: fixed ring buffer, written every update
  // frame (scenes/game/feel.js noteFrameTime; perf spec reads the median).
  scene.frameTimes = new Float32Array(120);
  scene.frameTimeIndex = 0;
  scene.frameTimeCount = 0;
  /** Monotonic frame counter (the perf window's sample count). */
  scene.frameTimeTotal = 0;
  /** Every particle emitter the GLOBAL cap counts (setupWorld fills it). */
  scene.particleEmitters = [];
  // --- v4-M7 first-encounter enemy callouts (scenes/game/callouts.js) ----
  /** Queued callouts {key, x, y, hue, enemy} waiting their turn. */
  scene.calloutQueue = [];
  /** Ids marked met THIS run (dedupe across formations, per run). */
  scene.calloutSeen = new Set();
  /** The live callout {key, text, entry, label, panel, until}, or null. */
  scene.enemyCallout = null;
}

/**
 * Gameplay randomness: ?seed=N installs deterministic generator channels
 * so the same seed replays the same hues, dive schedule and dive swings.
 * One stream per domain so draws consumed in one domain never shift
 * another's sequence — together with the dive scheduler consuming draws
 * only when a dive actually starts (src/logic/dive.js), ?seed=N is
 * reproducible across frame rates. Within a domain, streams stay
 * deterministic as long as every draw is event-fixed (a fixed count per
 * event, e.g. one stagger draw per kamikaze spawn), never frame-coupled;
 * the dive-visuals channel (2) is shared by dive swing/duration draws and
 * kamikaze/splitling draws for that reason. Visual-only randomness like
 * camera shake stays on Math.random.
 * @param {import('../Game.js').default} scene
 * @returns {{enemyRng: () => number, typeRng: () => number,
 *            eliteRng: () => number, mineRng: () => number}} the channels
 *   the caller wires into Enemies (dive visuals), the roster picker, the
 *   elite rolls and the mine drifts
 */
export function installRngChannels(scene) {
  // v3-M10 daily seeding: a DAILY run with no ?seed= is seeded from the date
  // (dailySeed of the run's dailyDateKey), so every player gets the SAME run
  // that day. ?seed=N (debug/tests) still wins over the daily seed; a plain
  // run without ?seed= keeps Math.random. The selection rule itself is the
  // pure resolveRunSeed() in src/logic/daily.js (unit-tested).
  const seed = resolveRunSeed(requestedSeed(), scene.daily, scene.dailyDateKey);
  const channels = seed === null ? null : makeRngChannels(seed, 10);
  scene.rng = channels ? channels[0] : Math.random; // hue assignment etc.
  scene.diveRng = channels ? channels[1] : Math.random; // dive scheduler
  const enemyRng = channels ? channels[2] : Math.random; // dive visuals
  // Enemy TYPE picks (src/logic/roster.js pickWaveTypes) get their own
  // channel so roster rolls never shift the hue/dive streams.
  const typeRng = channels ? channels[3] : Math.random;
  // Upgrade card DRAFTS (src/logic/upgrades.js draftUpgrades) get a fifth
  // channel: ?seed=N pins the whole card sequence, picks included, without
  // touching any gameplay stream. No ?seed= → Math.random.
  scene.cardRng = channels ? channels[4] : Math.random;
  // Shard DROP rolls (economy.rollDrop) get a sixth channel (M6): exactly
  // one draw per enemy kill, so the drop sequence is a pure function of the
  // kill order under ?seed=N — and drop rolls never shift the hue/dive/
  // type/card streams above.
  scene.dropRng = channels ? channels[5] : Math.random;
  // Elite rolls (v3 M5) get a seventh channel: exactly one draw per
  // formation slot (elite or not — the count is fixed, so ?seed=N stays
  // reproducible) and the channel never shifts the streams above.
  scene.eliteRng = channels ? channels[6] : Math.random;
  // Mine sway-phase draws (v3 M5) get an eighth channel: one draw per mine
  // dropped, so mine drifts replay identically under ?seed=N.
  scene.mineRng = channels ? channels[7] : Math.random;
  // Formation SHAPES (v3-M8) get a ninth channel: exactly one draw per
  // non-boss wave from wave 6 on (pickFormationShape short-circuits with no
  // draw before wave 6), so the shape sequence replays under ?seed=N without
  // shifting any stream above.
  scene.shapeRng = channels ? channels[8] : Math.random;
  // Wave MODIFIERS (v3-M8) get a tenth channel: rollModifier draws only from
  // wave 8 on and never on boss waves (the scene skips the roll there), so
  // the modifier sequence replays under ?seed=N without touching the rest.
  scene.modifierRng = channels ? channels[9] : Math.random;
  return { enemyRng, typeRng, eliteRng: scene.eliteRng, mineRng: scene.mineRng };
}

/**
 * Load the run's save and install the derived run state: perm drop/magnet
 * mods, the shake-strength gate, the volume, the perm stat block, the ship
 * (priority: attract Whisper → launcher shipId → ?ship= → save's equipped)
 * and the equipped cosmetics.
 * @param {import('../Game.js').default} scene
 * @param {object} data scene start data ({ shipId })
 * @returns {object} the loaded save (the caller reads perm.hull for lives)
 */
export function installRunState(scene, data) {
  // Shards (M6): the run's permanent bonuses come from the SAVE (perm
  // Scavenger adds drop chance, perm Magnetism adds pickup radius); loaded
  // once at run start. localStorage is best-effort (private mode → a fresh
  // save → no perm bonuses).
  const runSave = loadSave(browserStorage());
  scene.permDropMods = permDropMods(runSave.perm);
  scene.permMagnetismTier = runSave.perm.magnetism;
  // M9/v3-M11: the save's accessibility settings gate EVERY camera shake
  // and flash in the game (player hit, near kills, tank kills, supernova,
  // wave clears): shakeStrength (0..100%) scales the magnitude everywhere,
  // reducedFlash suppresses camera flashes and clamps the shake to ≤30%.
  // colorblind (v3-M11) turns the sigil system on for the whole run. The
  // settings screen writes the fields; this read at create means a change
  // applies to the NEXT run (noted on the settings screen itself).
  scene.shakeStrength = effectiveShakeStrength(runSave);
  scene.screenShakeEnabled = scene.shakeStrength > 0;
  scene.reducedFlash = runSave.settings.reducedFlash === true;
  scene.colorblind = runSave.settings.colorblind === true;
  // v4-M9 haptics: the save's vibration flag, snapshotted at run start so a
  // Settings change applies to the NEXT run (same door as the fields above).
  // Feature detection + the demo/hidden gates live in scenes/game/haptics.js.
  scene.hapticsEnabled = runSave.settings.vibration === true;
  // M10: the saved volume scales the jsfxr-generated sound bank (Sfx
  // re-renders it on the next play if the level changed elsewhere).
  setVolume(volumeFor(runSave));
  // The full perm block feeds the derived stats (M8: Hull adds starting
  // lives, Precision shortens the fire cooldown) and the cosmetics.
  scene.permStats = runSave.perm;
  // The ship this run flies (v2 M7), in priority order:
  //   1. the attract backdrop is ALWAYS the Whisper (demo/screenshots stay
  //      deterministic and the Title's hint text matches);
  //   2. a DAILY run (v3-M10) flies TODAY'S fixed hull — ShipSelect is
  //      bypassed and nothing is persisted (all hulls count as owned FOR
  //      the daily); scene.daily is set in Game.create (data flag or the
  //      ?daily=1 URL seam);
  //   3. an explicit shipId from the launcher (ShipSelect persists it);
  //   4. the ?ship=<id> URL seam (unknown ids fall back via shipById);
  //   5. the save's equipped ship (default Whisper on a fresh save).
  scene.ship = scene.attract
    ? shipById(STARTER_SHIP_ID)
    : (scene.daily
      ? shipById(dailyShipId(scene.dailyDateKey ?? dailyKey()))
      : shipById((data && data.shipId)
        || requestedShipId()
        || runSave.equippedShip));
  scene.shipId = scene.ship.id;
  // Ship stats replace the v1 base values in the derived effects (M7),
  // and the save's permanent Precision track divides the cooldown too
  // (M8). A fresh pick re-derives through applyRunEffects, which passes
  // both this.ship and this.permStats.
  scene.runEffects = {
    ...deriveEffects(scene.runStacks, scene.ship, runSave.perm),
    flip: deriveFlipEffects(scene.runStacks),
  };
  // Equipped cosmetics (M8): looks only. The attract backdrop AND ?demo=1
  // keep the default look so demos and screenshots stay deterministic.
  const equippedCosmetics = runSave.equippedCosmetics;
  const defaultLook = scene.attract || scene.demo;
  scene.accentHex = defaultLook
    ? null
    : (cosmeticById(equippedCosmetics.color)?.hex ?? null);
  scene.boomStyle = defaultLook ? 'boom.burst' : equippedCosmetics.boom;
  return runSave;
}

/**
 * Wire the run's entities and physics: the shard pickup manager, bullets,
 * trails, enemy bullets, the Enemies manager, the player (at the ship's
 * home at the bottom of the playfield), the Aegis ring, the three overlap
 * registrations and the player-side particle emitters.
 * @param {import('../Game.js').default} scene
 * @param {{enemyRng: () => number, typeRng: () => number}} rngs
 * @param {object} runSave the save from installRunState
 */
export function setupWorld(scene, rngs, runSave) {
  scene.shardsEarned = 0;
  scene.shardPickups = new ShardPickups(scene, {
    onCollect: () => {
      scene.updateShardHud();
      scene.pulseShardHud();
    },
  });

  scene.bullets = new Bullets(scene);
  scene.bullets.effects = scene.runEffects; // run upgrades shape every shot
  // Equipped trail cosmetic (M8): fades behind every in-flight bullet.
  scene.trailFx = scene.attract
    ? null
    : new BulletTrails(scene, runSave.equippedCosmetics.trail);
  scene.enemyBullets = new EnemyBullets(scene);
  scene.enemies = new Enemies(scene, scene.enemyBullets, {
    rng: rngs.enemyRng,
    eliteRng: rngs.eliteRng,
    boomStyle: scene.boomStyle,
    // v3-M11: colorblind marks build the sigil-marked texture variants.
    colorblind: scene.colorblind,
  });
  // Mines (v3 M5): dropped by miners, hue-colored and destructible — their
  // own manager, not EnemyBullets (documented in src/entities/Mines.js).
  scene.mines = new Mines(scene, { rng: rngs.mineRng });
  // Boss parts (v3-M6): the boss entity keeps its OWN physics group (its
  // damage rules — locked core, hue inheritance, staged death — differ
  // enough from formation enemies to stay out of scene.enemies.group) and
  // the same player-bullet overlap the formation uses.
  scene.bossParts = scene.physics.add.group();
  /** Roster picks for the current/next formation (dedicated rng channel). */
  scene.typeRng = rngs.typeRng;
  // ?god=1 debug seam: the player ignores ALL enemy damage (bullets and
  // dives). Used by the e2e roster tests to survive snipers/kamikazes.
  scene.god = godMode();
  // The attract backdrop registers no player keys: the autopilot drives
  // the ship and the Title's SPACE handling stays uncontested.
  // Ship home: centre-bottom of the PLAYFIELD (re-applied on resize).
  const field = playfieldOf(scene);
  scene.player = new Player(scene, field.cx, field.bottom - 50, {
    attract: scene.attract,
    ship: scene.ship,
    accent: scene.accentHex,
  });
  // Wire the run effects into the ship (move speed, fire cooldown).
  // The effects are already ship-based (deriveEffects above); these lines
  // keep the player in sync if the two ever diverge.
  scene.player.speed = scene.runEffects.moveSpeed;
  scene.player.fireDelayMs = scene.runEffects.fireCooldownMs;

  // Aegis indicator: a white ring around the ship while charges remain
  // (hidden otherwise; follows the ship every frame in update).
  scene.aegisRing = scene.add.image(0, 0, 'ring')
    .setTint(0xffffff).setAlpha(0.45).setScale(AEGIS_RING_SCALE)
    .setDepth(4).setVisible(false);

  // v5-M9 HALO: two orbiting satellites ride the ship (Game.update flies
  // them and their block pass; null for every other hull).
  if (isSatelliteShip(scene.ship)) {
    scene.satellites = new Satellites(scene, scene.player.hue);
    scene.satelliteBlocks = 0;
  }

  // NOTE on callback arg order: for overlap(group, sprite) Phaser runs
  // collideSpriteVsGroup, whose callback receives (sprite, groupChild) —
  // swapped vs the registration order. The handlers below expect that.

  // Player deaths come from enemy bullets and from divers on contact;
  // formation/returning enemies never touch the player's row.
  scene.physics.add.overlap(
    scene.enemyBullets.group, scene.player.sprite,
    scene.onEnemyBulletHitPlayer, undefined, scene);
  scene.physics.add.overlap(
    scene.enemies.group, scene.player.sprite,
    scene.onDivingEnemyHitPlayer, undefined, scene);
  // Player shots vs enemies (group vs group keeps (bullet, enemy) order).
  scene.physics.add.overlap(
    scene.bullets.group, scene.enemies.group,
    scene.onBulletHitEnemy, undefined, scene);
  // Player shots vs boss parts (v3-M6): the hue rule + core lock live in
  // scenes/game/boss.js onBulletHitBossPart.
  scene.physics.add.overlap(
    scene.bullets.group, scene.bossParts,
    scene.onBulletHitBossPart, undefined, scene);
  // Mines (v3 M5): matching-hue shots pop them; touching the ship hurts
  // (i-frames / Aegis / dodge all apply — scenes/game/mines.js).
  scene.physics.add.overlap(
    scene.bullets.group, scene.mines.group,
    scene.onBulletHitMine, undefined, scene);
  scene.physics.add.overlap(
    scene.mines.group, scene.player.sprite,
    scene.onMineHitPlayer, undefined, scene);

  const fx = createPlayerFx(scene);
  scene.playerFx = fx.playerFx;
  scene.deathFx = fx.deathFx;
  scene.missFx = fx.missFx;

  // v3-M12 global particle budget (DESIGN: ≤150 alive): every emitter the
  // Game scene owns registers HERE, and every burst goes through
  // explodeCapped() (src/logic/particleCap.js), which sums their alive
  // counts before emitting. The lazily-built chain shimmer emitter
  // (scenes/game/chain.js) and the fps overlay register themselves.
  scene.particleEmitters.push(
    fx.playerFx, fx.deathFx, fx.missFx,
    scene.enemies.fx, scene.enemies.embers, scene.enemies.shards,
    scene.enemies.coneFx,
    scene.mines.fx,
    scene.shardPickups.fx,
  );
  if (scene.trailFx && scene.trailFx.emitter) {
    scene.particleEmitters.push(scene.trailFx.emitter);
  }
}
