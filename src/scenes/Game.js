/* global Phaser */
// The core game scene orchestrator: create/update/layout and the state
// machine around them. ?demo=1 drives the autopilot (src/logic/autopilot.js)
// and loops silently; { attract: true } (from the Title) doubles as its
// dimmed backdrop (no HUD, no keys). Pieces live in ./game/: setup.js
// (rng channels, run state, world wiring), hud.js, fx.js, combat.js
// (bullet↔enemy), hits.js (player↔enemy + Aegis + lives), wave.js (WAVE N
// card + formation spawn), cards.js (upgrade screen), drone.js, dive.js
// (dive scheduling), pause.js (the pause menu), input.js (keys/touch) and
// storage.js (best-effort localStorage).
import Starfield from '../entities/Starfield.js';
import { isDemoMode, isDailyMode, requestedWave, requestedBossStart } from '../urlOptions.js';
import { dailyKey } from '../logic/daily.js';
import { startLives } from '../logic/ships.js';
import { initSfx } from '../audio/Sfx.js';
import { initMusic, playSting } from '../audio/Music.js';
import { syncMusic } from './game/music.js';
import { updateSectorMotif } from './game/backdropMotif.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { onViewportResize, playfieldOf } from '../ui/viewport.js';
import { clamp } from '../logic/layout.js';
import { PLAYFIELD_MARGIN } from '../logic/playfield.js';
import { shouldRespawn, cardPhase, WAVE_CARD_MS } from '../logic/waves.js';
import { DRONE_OFFSET } from '../logic/runEffects.js';
import {
  effectivePickupRadius, SHARD_SWEEP_MS,
} from '../logic/shards.js';
import { createLivesState } from '../logic/lives.js';
import {
  installRngChannels, initRunState, installRunState, setupWorld,
} from './game/setup.js';
import {
  buildHud, layoutHud, updateHueHud, updateShardHud, pulseShardHud,
  runShardBalance, updateChainHud,
} from './game/hud.js';
import { tickExecutor } from './game/fire.js';
import {
  scatterDebugShards, showWaveClear,
} from './game/fx.js';
import {
  onBulletHitEnemy, debugHitType, debugKillN, debugWrongHueTouch, tryNovaFlip,
} from './game/combat.js';
import { noteBulletMiss } from './game/chain.js';
import { onBulletHitMine, onMineHitPlayer } from './game/mines.js';
import {
  onPlayerFlip, syncMarkPips, spendFlipCharge,
} from './game/flipRewards.js';
import { isTouchDevice } from '../ui/touch.js';
import {
  onEnemyBulletHitPlayer, onDivingEnemyHitPlayer, consumeAegis,
  debugEndRun, respawnPlayer, hitPlayer, updateAegisVisual,
} from './game/hits.js';
import { startWave, launchWave, tickSquads } from './game/wave.js';
import { noteWaveCleared, runStatsSnapshot } from './game/runstats.js';
import { noteCodexBossVictory } from './game/codex.js';
import { bossBlocksWaveClear, onBulletHitBossPart } from './game/boss.js';
import { showUpgradeScreen, applyForcedStacks } from './game/cards.js';
import { updateDrone } from './game/drone.js';
import { tickCallouts } from './game/callouts.js';
import { maybeStartDive } from './game/dive.js';
import { updateReadability } from './game/readability.js';
import { pauseGame, resumeFromPause, layoutPauseOverlay, wireAutoPause } from './game/pause.js';
import { wireSceneInput } from './game/input.js';
import {
  updateAbilityHud, maybeAutoUseAbility, debugAbilityRecharge,
  tryUseAbility, recordRewindSample,
} from './game/ability.js';
import {
  maybeStartTutorial, tutorialTick, resetTutorial,
} from './game/tutorial.js';
import {
  hitStopGate, noteFrameTime, tickFpsOverlay, buildFpsOverlay,
  layoutFpsOverlay, medianFrameTime, measureFrameTimes, debugLowLife,
} from './game/feel.js';
// v5-M15: the guarded scene change (GameOver gets a fade, never a cut).
import { changeScene } from '../ui/sceneFlow.js';

// Beat between a cleared formation and the next wave's card (ms).
const PRE_CARD_DELAY_MS = 300;
// v5-M15: the Title's attract demo opens here (see create()): wave 5 is
// the first BOSS (bar + warning), wave 7 brings M7's BINARY pair, and the
// banking ship + hit feedback show from frame one.
const ATTRACT_START_WAVE = 4;
// Juice tuning (M5).
const SHAKE_WAVE_CLEAR_MS = 150; // formation cleared: soft rumble
const SHAKE_WAVE_CLEAR_INTENSITY = 0.005;

export default class Game extends Phaser.Scene {
  constructor() { super('Game'); }

  create(data) {
    // Attract mode: launched by the Title as its dimmed backdrop (no HUD,
    // no keyboard, no P/M keys). ?demo=1 also runs the autopilot, but keeps
    // the HUD — it's a full game the viewer watches.
    this.attract = Boolean(data && data.attract);
    this.demo = this.attract || isDemoMode();
    // v3-M10 daily run: launched by the Title's D key / DAILY button with
    // { daily: true }, or directly by ?daily=1. The ship is fixed by the
    // day (installRunState) and the record goes to dailyBests, not the
    // global high score (GameOver / recordRunResult read this flag).
    this.daily = Boolean(data && data.daily) || isDailyMode();
    /** The 'YYYY-MM-DD' key this run banks its daily record under. */
    this.dailyDateKey = dailyKey();
    this.score = 0;

    // Gameplay randomness: ?seed=N installs deterministic generator
    // channels (src/scenes/game/setup.js installRngChannels).
    const rngs = installRngChannels(this);

    // Every plain state field the run starts with (setup.js initRunState).
    initRunState(this);

    // v5-M4 touch runs: when the run STARTS with touch controls (a touch
    // device or ?touch=1, never the demo/attract autopilot), every
    // speedOnly upgrade (Thrust) stays out of every draft and the card
    // shop for the WHOLE run — draftFilter in src/logic/upgrades.js does
    // the excluding; this flag is the run's answer to "is this a touch
    // run?". Keyboard runs keep them.
    this.touchRun = isTouchDevice() && !this.demo;

    // M5 juice: parallax starfield behind everything (depth < 0) and audio
    // setup (gesture-gated; sounds render on the first play after a gesture,
    // silent no-ops before that and in headless/broken audio).
    this.starfield = new Starfield(this);
    // v4-M12 sector backdrop motif: rebuilt from scratch on every create
    // (scene restarts keep the instance but destroy its objects), first
    // built by setSectorMotif via startWave -> applySectorPalette below.
    // Seams: motifId / motif.items / motifOutgoing (e2e + screenshots).
    this.motif = null;
    this.motifOutgoing = null;
    this.motifId = null;
    this.motifLast = undefined;
    initSfx();
    // v3-M9: the music engine (gesture-gated; the track itself follows the
    // wave via syncMusic polled in update — the attract backdrop never owns
    // the track, the Title's menu music plays under it).
    initMusic();

    const field = playfieldOf(this);

    // Save/perm/ship/cosmetic run state (setup.js installRunState).
    const runSave = installRunState(this, data);
    /** e2e seam: count of camera shakes ACTUALLY applied (0 while disabled). */
    this.shakeCount = 0;
    /** e2e seam: count of camera flashes ACTUALLY applied (0 under
     * Reduced Flashing — v3-M11). */
    this.flashCount = 0;
    /** e2e seam: live score popups (bounded by SCORE_POPUP_MAX). */
    this.activePopups = 0;
    /** Shards collected this run (the HUD counter; handed to GameOver). */
    this.shardsEarned = 0;

    // Hull perm track (M8): starting lives are the ship's own plus one per
    // Hull tier. Berserk (v3 M3) counts the difference from this baseline.
    this.lives = createLivesState(startLives(this.ship, runSave.perm.hull));
    this.runStartLives = this.lives.lives;

    // HUD (v3 M1a): score pinned to the LEFT canvas edge, lives/wave to the
    // RIGHT canvas edge, hue swatch top-center — all with 16px margins and a
    // 960-tall full-width playfield. Positions are re-applied on every resize
    // (see layoutViewport).
    buildHud(this, field);

    // M toggles mute (shared helper, M6). The attract backdrop deliberately
    // does NOT wire it: the Title on top owns the M key, so a single press
    // can never toggle twice.
    if (!this.attract) wireMuteToggle(this);

    // Entities, overlaps, the player and the particle emitters (setup.js
    // setupWorld, in the original creation order).
    setupWorld(this, rngs, runSave);
    // Defensive reset (v3-M6): a boss slow-mo beat sets the physics time
    // scale; a scene restart mid-beat (the demo loop) must never inherit it.
    this.physics.world.timeScale = 1;
    // v3 M3 debug seams: ?upgrade=id:level seeds the run stacks BEFORE the
    // first frame plays (the pause BUILD panel and derived stats see it);
    // ?runShards=N already rode through initRunState.
    applyForcedStacks(this);
    this.updateHueHud();
    // Paint the chain counter once at start: the ?chain=N debug seam
    // (v3-M7) can seed the chain at or above the HUD threshold.
    updateChainHud(this);
    // Paint the shard counter once at start: the ?runShards=N debug grant
    // (v3 M3 card-shop tests) is spendable from the first card screen.
    this.updateShardHud();

    // P key, ?pauseat seam, fullscreen and touch controls (input.js).
    wireSceneInput(this);

    // v4-M8: auto-pause when the player leaves (tab hidden / window blur)
    // mid-run — demo/attract and the card screen are suppressed in the
    // pure gate (src/logic/pause.js shouldAutoPause).
    wireAutoPause(this);

    // Lay everything out against the playfield rect and keep it there through
    // window resizes (EXPAND mode changes the canvas size live). Clear the
    // cached rect first: this scene instance survives restarts, so a stale
    // rect from the previous run must not be passed as layoutViewport's
    // "previous" rect.
    this.playfield = null;
    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());

    // ?shards=N debug seam (fx.js scatterDebugShards).
    scatterDebugShards(this, field);

    // ?boss=<key> (v5-M8) wins over ?wave= when both are present: the run
    // starts AT the named boss's rotation-slot wave (eclipse → 20).
    // v5-M15: the Title's attract backdrop opens at wave 4 (unless a wave
    // was explicitly requested) so the showcase reaches its features fast:
    // the banking ship + hit feedback run from frame one, the BOSS BAR
    // lands on wave 5, and M7's enemies (BINARY from wave 7) follow. The
    // WAVE card is suppressed in attract, so the jump is invisible.
    const startWaveN = requestedBossStart() ?? requestedWave();
    this.startWave(this.attract && startWaveN === 1 ? ATTRACT_START_WAVE
      : startWaveN, this.time.now);

    // v3-M11 first-run tutorial: a fresh save (tutorialDone false) runs the
    // three gated hints during wave 1 — the pure state machine and the bar
    // live in src/scenes/game/tutorial.js; ?tutorial=0 opts out for tests
    // and screenshots. v4-M2: EVERY run first wipes any tutorial leftovers
    // (a run quit mid-hint must not leak state into this one or the Title's
    // attract backdrop) before the show/skip decision.
    resetTutorial(this);
    maybeStartTutorial(this, runSave);

    // v3-M12: the ?fps=1 frame-time overlay (top-right under the HUD,
    // refreshed 4x/s). The frame-time ring buffer it reads is sampled
    // every frame regardless (noteFrameTime, update) — the perf e2e spec
    // (tests/e2e/perf.json) measures through measureFrameTimes().
    buildFpsOverlay(this, field);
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

    // HUD (hud.js layoutHud): 16px margins inside the canvas edges.
    layoutHud(this, field);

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
    this.mines.relayout(prev, field);
    // The boss re-anchors itself (parts every frame, health bar here).
    if (this.boss) this.boss.relayout(prev, field);

    // Transient overlays follow the canvas centre too.
    if (this.waveCardText) {
      const cx = field.cx;
      const cy = field.y + field.height / 2 - 40;
      for (const layer of this.waveCardText) layer.setPosition(cx, cy);
      // The v3-M8 sub-line (SECTOR / modifier) rides 44 px under the label.
      if (this.waveCardSubText) {
        for (const layer of this.waveCardSubText) {
          layer.setPosition(cx, cy + 44);
        }
      }
      // v4-M6 boss name card: name 48 px under the label, hint 78 px
      // under it (startWave placed them at field-centre +8 / +38).
      if (this.waveCardNameText) {
        for (const layer of this.waveCardNameText) {
          layer.setPosition(cx, cy + 48);
        }
      }
      if (this.waveCardHintText) {
        for (const layer of this.waveCardHintText) {
          layer.setPosition(cx, cy + 78);
        }
      }
    }
    if (this.upgradeScreen) this.upgradeScreen.relayout();
    if (this.pauseOverlay) layoutPauseOverlay(this);
    layoutFpsOverlay(this, field);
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
    else pauseGame(this);
  }

  /**
   * Physics runs only while NO holder needs it frozen: user pause, the
   * wave-card display and the game-over freeze each raise a flag and call
   * this; whichever releases last actually resumes the world.
   */
  syncPhysicsPause() {
    const frozen = this.physicsPausedByUser || this.physicsPausedByCard
      || this.physicsPausedByGameOver || this.physicsPausedByHitStop;
    if (frozen) this.physics.pause();
    else this.physics.resume();
  }

  /** Unfreeze and shift every saved timestamp past the paused window. */
  resumeFromPause() {
    resumeFromPause(this);
  }

  /**
   * M9/v3-M11: the ONE door to camera shake. The save's shakeStrength
   * (0..100%, Reduced-Flashing-clamped to ≤30% at run start) scales EVERY
   * shake's magnitude — player hits, near kills, tank kills, supernova
   * booms and wave clears — and 0% (or an unreadable save) suppresses it
   * entirely, while `shakeCount` (an e2e seam) only counts shakes actually
   * applied.
   */
  shake(durationMs, intensity) {
    const factor = (this.shakeStrength ?? 80) / 100;
    if (factor <= 0) return;
    this.shakeCount += 1;
    this.cameras.main.shake(durationMs, intensity * factor);
  }

  /**
   * v3-M11: the ONE door to full-screen camera flashes. Reduced Flashing
   * suppresses every camera flash (player hit, boss death) — small
   * enemy-local flashes (tint pops, sparks) are unaffected. `flashCount`
   * (an e2e seam) only counts flashes actually applied.
   * @param {number} durationMs
   * @param {number} r 0..255
   * @param {number} g 0..255
   * @param {number} b 0..255
   */
  flash(durationMs, r, g, b) {
    if (this.reducedFlash) return;
    this.flashCount += 1;
    this.cameras.main.flash(durationMs, r, g, b);
  }

  /**
   * Nova Flip (M5): a hue flip emits a shockwave dealing 1 damage to every
   * enemy within NOVA_RADIUS_PX (ANY hue) (combat.js tryNovaFlip).
   * @param {number} time scene time in ms
   */
  tryNovaFlip(time) {
    tryNovaFlip(this, time);
  }

  /**
   * v5-M4: the ONE seam every hue flip rides through (the update loop's
   * hue-delta detection AND the touch flip button): HUD repaint, the
   * flip-reward bookkeeping (parry timestamp, flipCharge arming) and the
   * nova (which detonates every mark under Hue Storm).
   * @param {number} time scene time in ms
   */
  noteHueFlip(time) {
    this.updateHueHud();
    // v5-M9 HALO: the satellite dots follow the ship's hue like its ring.
    if (this.satellites) this.satellites.setHue(this.player.hue);
    onPlayerFlip(this, time);
    this.tryNovaFlip(time);
  }

  /**
   * v5-M4: spend the armed Flip Charge bonus (Bullets.fire calls it once
   * the armed volley has actually fired — one volley only).
   */
  spendFlipCharge() { spendFlipCharge(this); }

  update(time, delta) {
    // v3-M12: sample EVERY frame (fixed ring buffer, no allocations) before
    // any early return, and keep the ?fps=1 overlay ticking — even frozen
    // frames are frames for the perf measurement.
    noteFrameTime(this, delta);
    tickFpsOverlay(this, time);
    // v5-M15: the attract/demo showcase seams (e2e watches these flags).
    if (this.demo) this.tickDemoFeatures();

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
    // v4-M12: the sector backdrop motif drifts on the same clock as the
    // starfield — through the WAVE cards and the upgrade screen, frozen
    // only by a real pause (the early return above).
    updateSectorMotif(this, time);

    // v3-M11 first-run tutorial: advance the current hint's gate against
    // the ship's live state (move distance / shots / hue) every frame.
    tutorialTick(this);

    // v3-M9 music (v4-M12: the soundtrack follows the wave via
    // trackForRunWave): the track follows the wave (boss theme on the ⚠
    // WARNING card), the layers follow the wave-in-sector and the chain
    // layers follow the chain. Polled here — never from events — so the
    // pause→Settings overlay (menu track) hands the game track back on the
    // first resumed frame, and switching can never stack two tracks (the
    // engine flips pending tracks at the bar line).
    if (!this.attract) syncMusic(this);

    // v4-M12: the music poll KEEPS RUNNING under the upgrade cards — a
    // boss kill must hand the run back to the next wave's sector theme
    // while the player is still picking (the engine crossfades at the
    // bar line). Everything below stays frozen.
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
          // v5-M15: the guarded fade — a death never hard-cuts to GameOver.
          changeScene(this, 'GameOver', {
            score: this.score,
            shards: this.shardsEarned,
            // v3-M7: the run's best hue chain rides along so GameOver
            // shows it and folds it into the save's bestChain stat.
            bestChain: this.chain ? this.chain.best : 0,
            // v3-M10: the run's observables ride along for the missions /
            // stats fold, and the daily flag + key route the record.
            runStats: runStatsSnapshot(this),
            daily: this.daily,
            dailyKey: this.dailyDateKey,
          });
        }
      }
      return;
    }

    // WAVE card: the world is frozen until the card's duration elapses,
    // then the formation (or the boss, v3-M6) launches. Driven by the pure
    // cardPhase function; the WARNING card runs longer (waveCardMs).
    if (this.waveCardStart !== null) {
      const phase = cardPhase(time, this.waveCardStart,
        this.waveCardMs ?? WAVE_CARD_MS);
      if (phase === 'done') launchWave(this, time);
      // 'showing': keep the frame frozen (no updates, no overlaps).
      if (phase !== 'idle') return;
    }

    // v3-M12 hit-stop: a tank/guardian/boss-part kill froze the world for
    // 60 ms (physics paused by a dedicated holder, see scenes/game/feel.js
    // for the full safety argument). Skip the whole world section while the
    // window is open; the first frame past it releases the holder.
    if (hitStopGate(this, time)) return;

    // Scheduled respawn of the wrecked ship.
    if (this.respawnAt !== null && time >= this.respawnAt && this.player.dead) {
      this.respawnAt = null;
      respawnPlayer(this, time);
    }

    if (!this.player.dead) {
      if (this.demo) {
        // Threats: enemy bullets, mines and any diver (the autopilot
        // dodges all three; mines drift, so they join the threat list).
        const divers = this.enemies.diverPositions();
        const threats = [
          ...this.enemyBullets.positions(),
          ...this.mines.positions(),
          ...divers,
        ];
        // v3-M6: boss parts join the target list (the locked core is
        // already excluded); boss shots are regular enemy bullets, so the
        // threat list above already covers the radial rings and volleys.
        const targets = this.boss && !this.boss.cleared
          ? [...this.enemies.aliveTargets(), ...this.boss.targets()]
          : this.enemies.aliveTargets();
        const before = this.player.hue;
        this.player.autopilotUpdate(
          time, this.bullets, targets, threats);
        if (this.player.hue !== before) {
          this.noteHueFlip(time);
        }
        // v3 M4: the demo uses its ability when a diver closes in (the
        // pure rule lives in src/logic/abilities.js autoUseAbility).
        maybeAutoUseAbility(this, time, divers);
      } else {
        const before = this.player.hue;
        this.player.update(time, this.bullets);
        if (this.player.hue !== before) {
          this.noteHueFlip(time);
        }
      }
    }

    this.bullets.update(time);
    if (this.trailFx) this.trailFx.update(time);
    this.enemyBullets.update();
    // v5-M12: the proximity dim — particles and the sector motif ease down
    // while enemy bullets fly near the ship (bullets themselves never dim).
    updateReadability(this);
    // v5-M9 HALO: fly the orbiting satellites and run their block pass
    // (hidden while the ship is wrecked; they pop back on respawn).
    if (this.satellites) {
      if (!this.player.dead) {
        this.satellites.update(time, this.player.sprite.x,
          this.player.sprite.y, this.enemyBullets);
      } else {
        this.satellites.setVisible(false);
      }
    }
    // Mines (v3 M5): closed-form drift + off-screen expiry.
    this.mines.update();
    // Executor (v3 M3): the kill-buff window lapses on this clock (its
    // deadline is pause-shifted via timeBookkeeping).
    tickExecutor(this, time);
    // Shield Battery (v3 M3): regen one Aegis charge every shieldRegenMs
    // while the shield is below its cap (startWave arms the first tick).
    if (this.shieldRegenAt !== null && time >= this.shieldRegenAt) {
      if (this.aegisCharges < this.runEffects.aegis) {
        this.aegisCharges += 1;
        updateAegisVisual(this);
      }
      this.shieldRegenAt = time + this.runEffects.shieldRegenMs;
    }
    this.enemies.update(time, this.player.dead ? null : this.player.sprite);
    // v5-M9 Echo: one rewind position sample per live frame (no-op for
    // every other hull — the ring is empty and the ability never reads it).
    recordRewindSample(this, time);
    // v5-M4 Chromatic Mark: the mark pips ride above their enemy every
    // frame (flipRewards.syncMarkPips — no-op while nothing is marked).
    syncMarkPips(this);
    // v5-M3 reinforcement squads: fly the next squad in when the standing
    // formation drops to its trigger share (src/scenes/game/wave.js).
    tickSquads(this);
    // The boss (v3-M6): fly-in, sway, telegraphed attacks, health bar.
    if (this.boss) {
      this.boss.update(time, this.player.dead ? null : this.player.sprite);
    }
    maybeStartDive(this, time);
    updateDrone(this, time);
    // v4-M7 first-encounter enemy callouts: expire/follow the live label,
    // show the next queued one when free.
    tickCallouts(this, time);
    // Shards (M6): spin, magnet drift and collection. The pickup radius is
    // the run's (Magnet stacks) times the SAVE's permanent Magnetism track.
    this.shardPickups.update(
      delta,
      { x: this.player.sprite.x, y: this.player.sprite.y },
      effectivePickupRadius(this.runEffects.pickupRadius, this.permMagnetismTier),
    );
    // The Aegis ring rides along with the ship (hidden while wrecked). It
    // also shows for Bulwark's Aegis Wall (v3 M4) while aegisWallUntil is
    // in the future, even at zero charges.
    const aegisWallActive = this.aegisWallUntil > time;
    this.aegisRing.setVisible(
      (this.aegisCharges > 0 || aegisWallActive) && !this.player.dead);
    if (this.aegisRing.visible) {
      this.aegisRing.setPosition(
        this.player.sprite.x, this.player.sprite.y);
    }
    // v3 M4: the ability HUD ring + touch-button cooldown arc.
    updateAbilityHud(this, time);

    // Wave loop: once the formation is cleared, start the timer; after the
    // delay the upgrade card screen comes up (M5: pick one of 3, then the
    // next wave's card). The delay lives in the pure module
    // src/logic/waves.js. On a boss wave (v3-M6) the formation is empty by
    // design, so the boss's own death sequence gates the clear instead.
    if (this.respawnSince === null && this.enemies.isEmpty()
      && !bossBlocksWaveClear(this)) {
      this.respawnSince = time;
      // v3-M10: the wave cleared — count it for the missions/stats (clean
      // clears, boss tallies); runs through here exactly once per clear.
      noteWaveCleared(this);
      // v5-M14 codex: a boss fight just won — mark it met and record the
      // best kill time in the save immediately (attract/demo never record).
      if (this.waveIsBoss) noteCodexBossVictory(this);
      // v5-M3: a boss the run just beat raises the next boss's hp
      // (bossHpMul ×1.35^bossesPassed). Not persisted — reset per run.
      if (this.waveIsBoss) this.bossesPassed += 1;
      // v4-M12: the wave-clear sting, in the key of what's playing. Boss
      // waves skip it — their celebration is the victory sting at death.
      // Attract/demo backdrops stay silent.
      if (!this.attract && !this.waveIsBoss) playSting('waveClear');
      // Soft rumble marks the wave-clear moment (not a per-kill shake).
      this.shake(SHAKE_WAVE_CLEAR_MS, SHAKE_WAVE_CLEAR_INTENSITY);
      // v3-M12: burst + "WAVE CLEAR" slide; the upgrade card below waits
      // for the slide (scene.waveClearUntil) so the two never overlap. On
      // a boss wave this point is only reached after the death sequence
      // finished (bossBlocksWaveClear), so the finale owns its own beat.
      showWaveClear(this, time);
      // Greed (v3 M3): the wave-clear bonus shards drop AT the player —
      // inside the pickup radius, so the sweep below collects them like
      // any other drop (and the HUD counter stays the single source).
      const greedy = this.runEffects.waveShardBonus ?? 0;
      for (let i = 0; i < greedy; i++) {
        this.shardPickups.spawn(
          this.player.sprite.x + (i - (greedy - 1) / 2) * 18,
          this.player.sprite.y - 24, 1);
      }
      // Sweep leftover enemy bullets AND mines so the frozen screen starts
      // clean (a mine must never outlive the formation that dropped it).
      for (const b of [...this.enemyBullets.group.getChildren()]) {
        if (b.active) b.destroy();
      }
      this.mines.sweep();
      // Shard sweep (M6): anything left on screen flies to the player over
      // ~600ms and collects there; the upgrade screen waits for the sweep
      // (sweepUntil below), so no shard is ever stranded under the cards.
      const swept = this.shardPickups.sweep(
        this.player.sprite.x, this.player.sprite.y);
      this.sweepUntil = swept > 0 ? time + SHARD_SWEEP_MS : null;
    }
    if (shouldRespawn(time, this.respawnSince, PRE_CARD_DELAY_MS)
      && (this.sweepUntil === null || time >= this.sweepUntil)
      && (this.waveClearUntil === null || time >= this.waveClearUntil)) {
      this.respawnSince = null;
      this.sweepUntil = null;
      this.waveClearUntil = null;
      showUpgradeScreen(this);
    }
  }

  // --- Thin delegates keeping the scene's public methods/seams intact ----
  // (bodies live in src/scenes/game/; M2 split moved code, not behavior.)

  /** Repaint the HUD hue swatch from the player's current hue. */
  updateHueHud() { updateHueHud(this); }

  /** Repaint the HUD shard count from the run counter. */
  updateShardHud() { updateShardHud(this); }

  /** Pulse the HUD shard counter on collection (hud.js). */
  pulseShardHud() { pulseShardHud(this); }

  /** Show the "WAVE N" intro card for wave n (wave.js). */
  startWave(n, now) { startWave(this, n, now); }

  /**
   * v5-M15: the attract/demo showcase seam. Latches one-way flags for the
   * v5 features the Title's attract demo shows off — the M11 banking ship,
   * the M10 hit feedback (any enemy's white flash), and the M8 boss bar —
   * so the e2e specs can wait for "the demo shows X" without watching
   * pixels. Cheap: at most a handful of enemies scanned per frame, and the
   * flags never reset (a demo loop that showed the feature keeps it).
   */
  tickDemoFeatures() {
    const f = this.demoFeatures
      ?? (this.demoFeatures = { banking: false, hitFeedback: false,
        bossBar: false });
    if (!f.banking && this.player && !this.player.dead
      && Math.abs(this.player.bankDeg) > 2) {
      f.banking = true;
    }
    if (!f.hitFeedback && this.enemies) {
      for (const enemy of this.enemies.group.getChildren()) {
        if (enemy.active && enemy.flashTimer) { f.hitFeedback = true; break; }
      }
    }
    if (!f.bossBar && this.boss && !this.boss.cleared) {
      f.bossBar = true; // the bar draws from the first fight frame on
    }
  }

  /** Bullet-vs-enemy overlap handler (combat.js). */
  onBulletHitEnemy(bullet, enemy) { onBulletHitEnemy(this, bullet, enemy); }

  /** Player bullet vs boss part (boss.js; v3-M6). */
  onBulletHitBossPart(bullet, part) {
    onBulletHitBossPart(this, bullet, part);
  }

  /** Enemy bullet vs ship (hits.js). */
  onEnemyBulletHitPlayer(_sprite, bullet) {
    onEnemyBulletHitPlayer(this, _sprite, bullet);
  }

  /** Player bullet vs mine (mines.js). */
  onBulletHitMine(bullet, mine) { onBulletHitMine(this, bullet, mine); }

  /** Mine vs ship (mines.js). */
  onMineHitPlayer(_sprite, mine) { onMineHitPlayer(this, _sprite, mine); }

  /** Diving enemy vs ship (hits.js). */
  onDivingEnemyHitPlayer(_sprite, enemy) {
    onDivingEnemyHitPlayer(this, _sprite, enemy);
  }

  /** Spend an Aegis charge to block a hit (hits.js; e2e seam). */
  consumeAegis() { return consumeAegis(this); }

  /**
   * The run's spendable shard balance (v3 M3 card-shop): collected + the
   * ?runShards grant, minus reroll/lock spends (hud.js runShardBalance).
   * @returns {number}
   */
  runShards() { return runShardBalance(this); }

  /**
   * Spend run shards on card-screen rerolls/locks (v3 M3): the spend is
   * tracked separately from collections so the run-end bank only ever
   * carries the NET balance. False (no spend) when unaffordable.
   * @param {number} n shards to spend
   * @returns {boolean} whether the spend went through
   */
  spendRunShards(n) {
    if (runShardBalance(this) < n) return false;
    this.shardsSpent += n;
    this.updateShardHud();
    return true;
  }

  /** Lose a life: explode the ship, shake, flash, respawn or end (hits.js;
   * called directly by the m9 shake-strength e2e specs). */
  hitPlayer() { hitPlayer(this); }

  /** Debug seam: end the run immediately (hits.js; e2e seam). */
  debugEndRun() { return debugEndRun(this); }

  /**
   * v3-M12 debug seam: force the low-life state (1 life, invulnerable) so
   * specs and screenshots can check the red pulse + vignette (feel.js).
   */
  debugLowLife() { return debugLowLife(this); }

  /**
   * v3-M12 perf seam: the MEDIAN frame time (ms) of the recent ring
   * buffer (0 when nothing recorded yet).
   */
  medianFrameTime() { return medianFrameTime(this); }

  /**
   * v3-M12 perf seam: sample frame times for `ms` and resolve with
   * {median, samples, windowMs} (feel.js). The perf e2e spec awaits this.
   * @param {number} ms
   */
  measureFrameTimes(ms) { return measureFrameTimes(this, ms); }

  /** Debug seam: damage every alive enemy of one type (combat.js; e2e).
   * Optional `filter` predicate narrows it to specific enemies. */
  debugHitType(type, hits = 1, filter = null) {
    return debugHitType(this, type, hits, filter);
  }

  /** Debug seam: kill up to n individual enemies via the real pipeline. */
  debugKillN(n = 1) { return debugKillN(this, n); }

  /**
   * v3-M7 debug seam: fire one real wrong-hue bullet into an alive enemy
   * (combat.js) to exercise the chain break — or its exemption — through
   * the real pass-through path.
   * @param {{drone?: boolean}} [opts] drone=true fires a chainSafe
   *        wing-drone shot instead
   */
  debugWrongHueTouch(opts) { return debugWrongHueTouch(this, opts); }

  /**
   * v3-M7 hue chain: a player bullet left the screen (Bullets despawn
   * path) — resolve its volley's fizzle question (chain.js).
   * @param {Phaser.GameObjects.Sprite} bullet
   */
  notePlayerBulletMiss(bullet) { noteBulletMiss(this, bullet); }

  /**
   * v3 M4: fire the ship's ability if it is ready (Z key / touch button
   * go through the same gate). Returns whether it fired.
   * @param {number} [time] scene time in ms
   */
  tryUseAbility(time) { return tryUseAbility(this, time ?? this.time.now); }

  /**
   * v3 M4 debug seam: fast-forward the ability cooldown (stamps
   * abilityReadyAt to now) so e2e specs can watch the ring flip ready
   * again without waiting out the 8–12s cooldown.
   */
  debugAbilityRecharge() { debugAbilityRecharge(this); }
}
