// Game over screen (M6): GAME OVER + final score, the persisted high score
// from the v2 save (src/logic/save.js, storage injected so the logic stays
// pure; the v1 'huebreaker.highscore' key is folded in once on load) with a
// NEW HIGH SCORE flourish, SPACE-to-retry and the shared M-mute toggle — all
// over the same drifting starfield the Game uses.
// v5-M13: the run RECAP counts up line by line (wave reached, kills by hue,
// run best chain, damage taken, upgrade icons, shards earned, time played —
// src/logic/recap.js is pure and tested), the new-best fanfare gained a warm
// FIXED-params sting + a single soft gold bloom, and a line tracks progress
// toward the next Hangar unlock ("N SHARDS TO <NAME>" / "ALL UNLOCKED").
/* global Phaser */
import Starfield from '../entities/Starfield.js';
import { initSfx, playSfx } from '../audio/Sfx.js';
import { initMusic, setTrack, playSting, setPlayTension } from '../audio/Music.js';
import { trackForScene } from '../logic/music.js';
import { wireMuteToggle } from '../audio/muteKey.js';
import { wireFullscreen } from '../ui/fullscreen.js';
import { isTouchDevice } from '../ui/touch.js';
import { baseOf, onViewportResize } from '../ui/viewport.js';
import { loadSave, saveGame, foldRun } from '../logic/save.js';
import { dailyKey } from '../logic/daily.js';
import { neonText } from '../ui/neonText.js';
import { shareRun, layoutShare, destroyCopyBox } from '../ui/shareFlow.js';
import { ICON_GLYPHS } from '../ui/upgradeCards.js';
import { upgradeById } from '../logic/upgrades.js';
import { buildRecap, recapTextAt, nextUnlockLine } from '../logic/recap.js';
// v5-M15: guarded transitions + button hover/press feel.
import { changeScene } from '../ui/sceneFlow.js';
import { wireButtonFeel } from '../ui/menuButton.js';

// Space-hold arming: a SPACE held during the final explosion must not skip
// straight past this screen.
const ARM_DELAY_MS = 400;

// v5-M13 recap count-up timing: the first line lands 250 ms after the
// screen appears, one line every 380 ms, each counting up for 320 ms — the
// whole summary (8 lines + the unlock line) is on screen in ~3.7 s.
const RECAP_START_MS = 250;
const RECAP_STEP_MS = 380;
const RECAP_COUNT_MS = 320;

/** window.localStorage when usable, else null (headless, private mode). */
function persistentStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Touching localStorage can throw in some privacy modes.
  }
  return null;
}

export default class GameOver extends Phaser.Scene {
  constructor() { super('GameOver'); }

  create(data) {
    const score = data && typeof data.score === 'number' ? data.score : 0;
    // Shards earned this run (M6): the Game hands over its real counter;
    // absent/hostile values degrade to 0.
    const shardsEarned = data && typeof data.shards === 'number'
      && Number.isFinite(data.shards) && data.shards > 0
      ? Math.floor(data.shards) : 0;
    // Best hue chain this run (v3-M7): same defensive read.
    const bestChain = data && typeof data.bestChain === 'number'
      && Number.isFinite(data.bestChain) && data.bestChain > 0
      ? Math.floor(data.bestChain) : 0;
    // v3-M10: the run's observables (missions/stats fold) and the daily
    // flag/key (recordDailyBest instead of the global high score). Absent
    // fields degrade to "a normal run with no observables" — the save.json
    // specs start GameOver directly with just score/shards.
    const runStats = data && typeof data.runStats === 'object'
      && data.runStats !== null ? data.runStats : undefined;
    const daily = Boolean(data && data.daily);
    // v4-M2: GameOver is a REUSED scene object — the flag must be set from
    // this run's result EVERY time (true OR false). Only ever setting it to
    // true once left a later normal run's retry launching a daily.
    this.isDaily = daily;

    // v3-M10 defensive: a daily started WITHOUT a key ({daily:true} only) would
    // otherwise read dailyBestKey as undefined below and display "DAILY BEST 0"
    // while foldRun banks the score under TODAY's dailyKey() — default the key
    // here too so the fold and the display always agree.
    const dailyDateKey = data && typeof data.dailyKey === 'string'
      ? data.dailyKey : (daily ? dailyKey() : undefined);
    initSfx();
    // v3-M9: game over settles back onto the menu track.
    initMusic();
    setTrack(trackForScene('GameOver'));
    // v5-M6 Task 3: the run's play tension ends with the run — the menu
    // track plays its base groove under the game-over sting (whose duck
    // rides playSting's central ramp).
    setPlayTension('normal');
    // v4-M12: the game-over sting, transposed into the key of whatever is
    // still PLAYING (the menu flip is pending, so this sounds in the game
    // theme's key — DESIGN: "in the key of what's playing"; recorded in
    // the seam even without audio).
    playSting('gameOver');
    // Touch devices get the touch retry hint and tap-to-retry (M2).
    this.touch = isTouchDevice();
    this.starfield = new Starfield(this); // keep the neon-night consistency
    wireMuteToggle(this);
    wireFullscreen(this);

    // Fold this run into the save and persist it (maybe beating the high
    // score, maybe finishing missions) before rendering anything.
    // loadSave handles missing storage and the v1 high-score key; saveGame
    // only stamps the current version. foldRun ALSO reports the missions
    // completed this run and their shard bonus — the bonus is already
    // inside updated.shards (no double count: the display lines below show
    // the run haul and the mission rewards separately, and TOTAL reads the
    // folded save).
    const storage = persistentStorage();
    const loaded = loadSave(storage);
    const folded = foldRun(loaded, {
      score, shardsEarned, bestChain, runStats, daily, dailyKey: dailyDateKey,
    });
    const updated = folded.save;
    const completedMissions = folded.completedMissions;
    saveGame(storage, updated);
    // Exposed for e2e/debug: the save as persisted after this run.
    this.saveData = updated;
    this.completedMissions = completedMissions;
    const displayScore = Number.isFinite(score) && score > 0 ? Math.floor(score) : 0;
    // v3-M10 daily bookkeeping: today's key and the record before/after
    // this run (the per-date DAILY BEST — daily runs never touch the
    // global high score, so the HIGH SCORE line becomes the DAILY BEST).
    const dailyBestKey = daily ? dailyDateKey : null;
    // v4-M10 fix: update()'s SPACE retry needs the key too (it used to
    // reference the create() local and would throw on a daily keyboard
    // retry) — carry it on the scene.
    this.runDailyKey = dailyBestKey;
    const prevDailyBest = dailyBestKey
      ? (loaded.dailyBests?.[dailyBestKey] ?? 0) : 0;
    const newDailyBest = dailyBestKey
      ? (updated.dailyBests?.[dailyBestKey] ?? 0) : 0;
    const result = {
      score: displayScore,
      highScore: updated.highScore,
      // Dailies never claim the NEW HIGH SCORE flourish (their record is
      // the per-date DAILY BEST line below).
      isNewHighScore: !daily && updated.highScore > loaded.highScore
        && displayScore > 0,
    };
    // e2e seam: this run beat the previous global best.
    this.newBest = result.isNewHighScore;
    // v3-M11: Reduced Flashing (the save, folded below) keeps the new-best
    // moment calm — the score still counts up, but no shimmer particles and
    // no pulsing flourish.
    this.reducedFlash = loaded.settings.reducedFlash === true;
    /** e2e seam: the count-up tween has finished (or never ran). */
    this.scoreCountDone = true;
    // Reviewer fix: reset the shimmer latch too, or a SECOND new-best in
    // the same page session (play again → beat the new record) would show
    // no shimmer.
    this.shimmerEmitted = false;

    // M7: layered-stroke glow instead of a shadow blur (no box artifact).
    // All positions are re-applied against the base rect on every resize.
    this.title = neonText(this, 0, 0, 'GAME OVER', {
      fontSize: '38px',
      color: '#ffd9f4',
      glow: '#ff2bd6',
      outer: 8,
    });

    this.scoreText = this.add.text(0, 0, `FINAL SCORE ${result.score}`, {
      fontFamily: 'monospace',
      fontSize: '20px',
      color: '#ffffff',
    }).setOrigin(0.5);

    // v3-M11 new-high-score effects: the score number COUNTS UP from 0 to
    // the run's score (a ~1s tween), and when it lands a small particle
    // shimmer bursts around it (skipped under Reduced Flashing). A run that
    // didn't beat the best keeps the old instant reveal — the flourish is
    // for records only.
    if (result.isNewHighScore) {
      this.scoreCountDone = false;
      this.scoreText.setText('FINAL SCORE 0');
      const counter = { v: 0 };
      this.tweens.add({
        targets: counter,
        v: result.score,
        duration: 1000,
        ease: 'Cubic.easeOut',
        onUpdate: () => {
          this.scoreText.setText(`FINAL SCORE ${Math.round(counter.v)}`);
        },
        onComplete: () => {
          this.scoreText.setText(`FINAL SCORE ${result.score}`);
          this.scoreCountDone = true;
          // v4-M12: the new-best sting lands WITH the flourish when the
          // count-up finishes (the record moment, in the menu key).
          playSting('newBest');
          // v5-M13: the fanfare's own warm sting (FIXED sfxParams entry —
          // muted by the M toggle / sliders like every sfx) plus ONE soft
          // gold bloom behind the score (Reduced Flashing skips the burst
          // AND the bloom — a single fade, never a strobe).
          playSfx('newBestSting');
          if (!this.reducedFlash) {
            this.burstShimmer();
            this.burstBloom();
          }
        },
      });
    }

    this.highText = this.add.text(0, 0, `HIGH SCORE ${result.highScore}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#9aa0b4',
    }).setOrigin(0.5);
    // v3-M10 daily: the HIGH SCORE line becomes TODAY'S per-date record.
    if (daily) {
      this.highText.setText(`DAILY BEST ${newDailyBest}`);
    }

    // v3-M7: the best hue chain ever (the save's stat AFTER this run's
    // fold-in — a record run shows its own chain).
    this.chainText = this.add.text(0, 0, `BEST CHAIN ×${updated.bestChain}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#9aa0b4',
    }).setOrigin(0.5);

    // M6 currency lines: what THIS run earned and the running total after
    // the fold-in above (gold, matching the pickup color).
    this.shardText = this.add.text(0, 0, `SHARDS EARNED +${shardsEarned}`, {
      fontFamily: 'monospace',
      fontSize: '18px',
      color: '#ffd23f',
    }).setOrigin(0.5);
    this.shardTotalText = this.add.text(0, 0, `TOTAL: ${updated.shards}`, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#9aa0b4',
    }).setOrigin(0.5);

    // v5-M13: THE RUN RECAP. The pure line builder (src/logic/recap.js)
    // gets the run's payload; the shards/total lines REUSE the two texts
    // above (their exact strings are asserted by the shards/missions e2e
    // specs the instant GameOver appears), everything else gets a new text.
    // Lines start hidden and land in sequence (staggered count-up, total
    // under ~4 s); a GameOver launched bare (?scene=GameOver with no run
    // payload) shows no recap — recapping zeros recaps nothing.
    this.recapDone = true;
    this.recap = [];
    this.recapByKey = {};
    const rs = data && typeof data.runStats === 'object'
      && data.runStats !== null ? data.runStats : null;
    if (rs) {
      const rows = buildRecap({
        wave: rs.bestWave,
        bestChain,
        killsByHue: rs.killsByHue,
        livesLost: rs.livesLost,
        picks: rs.picks,
        shardsEarned,
        totalShards: updated.shards,
        runSeconds: rs.runSeconds,
      }, {
        // The recap's upgrade icons REUSE the card glyphs from
        // src/ui/upgradeCards.js so a picked card looks like its card.
        iconFor: (id) => {
          const u = upgradeById(id);
          const glyph = u && ICON_GLYPHS[u.icon];
          return typeof glyph === 'string' ? glyph : null;
        },
      });
      const textFor = {
        shards: this.shardText,
        total: this.shardTotalText,
      };
      const entries = [];
      // The reused shards lines start hidden too so they LAND in sequence
      // like the rest (their TEXT is final from frame one — the shards and
      // missions specs read it the instant the scene appears).
      this.shardText.setAlpha(0);
      this.shardTotalText.setAlpha(0);
      for (const row of rows) {
        let text = textFor[row.key];
        if (!text) {
          text = this.add.text(0, 0, row.text, {
            fontFamily: 'monospace',
            fontSize: '15px',
            color: '#c8cde2',
          }).setOrigin(0.5).setAlpha(0);
          textFor[row.key] = text;
        }
        entries.push({ row, text });
        this.recap.push({ key: row.key, text: row.text });
        this.recapByKey[row.key] = text;
      }
      // The Hangar progress line lands last, after the recap.
      this.unlockText = this.add.text(0, 0, nextUnlockLine(updated), {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(0.5).setAlpha(0);
      entries.push({ row: { key: 'unlock', text: this.unlockText.text, static: true }, text: this.unlockText });
      this.recap.push({ key: 'unlock', text: this.unlockText.text });

      this.recapDone = false;
      entries.forEach((entry, i) => {
        const at = RECAP_START_MS + i * RECAP_STEP_MS;
        this.time.delayedCall(at, () => {
          if (!entry.text.active) return;
          entry.text.setAlpha(1);
          const animated = !entry.row.static
            && Array.isArray(entry.row.numbers) && entry.row.numbers.length > 0;
          if (!animated) return;
          const counter = { v: 0 };
          entry.text.setText(recapTextAt(entry.row, 0));
          this.tweens.add({
            targets: counter,
            v: 1,
            duration: RECAP_COUNT_MS,
            ease: 'Cubic.easeOut',
            onUpdate: () => entry.text.setText(recapTextAt(entry.row, counter.v)),
            onComplete: () => entry.text.setText(entry.row.text),
          });
        });
      });
      // e2e seam: the last line's count-up has landed (or never ran).
      const last = entries[entries.length - 1];
      this.time.delayedCall(
        RECAP_START_MS + (entries.length - 1) * RECAP_STEP_MS + RECAP_COUNT_MS,
        () => { if (last.text.active) this.recapDone = true; },
      );
    } else {
      // Bare launch: nothing to recap, but the shards lines and the unlock
      // line still belong on screen (the save is real even here).
      this.shardText.setAlpha(1);
      this.shardTotalText.setAlpha(1);
      this.unlockText = this.add.text(0, 0, nextUnlockLine(updated), {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(0.5);
    }

    if (result.isNewHighScore || (daily && newDailyBest > prevDailyBest
      && displayScore > 0)) {
      // New record: a gold pulse flourish (the daily's own record when a
      // daily beat today's best).
      // Same-hue stroke glow on a single object: the pulse tween scales
      // this text, so it can't use the multi-layer helper.
      this.flourish = this.add.text(0, 0,
        daily ? 'NEW DAILY BEST!' : 'NEW HIGH SCORE!', {
          fontFamily: 'monospace',
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#ffd23f',
        }).setOrigin(0.5);
      // v3-M11 Reduced Flashing: the flourish stays VISIBLE but does not
      // pulse (no strobe) — the count-up is the record's whole effect.
      if (!this.reducedFlash) {
        this.tweens.add({
          targets: this.flourish,
          scale: 1.12,
          duration: 350,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
    }

    // v3-M10: MISSION COMPLETE lines for the missions finished this run.
    // The rewards are ALREADY inside the folded save (updated.shards), so
    // the shard lines above/below stay exact: EARNED is the run's own haul,
    // each mission line names its reward, TOTAL is the save's balance.
    this.missionTexts = [];
    if (completedMissions.length > 0) {
      this.missionHeaderText = this.add.text(0, 0,
        'MISSION COMPLETE', {
          fontFamily: 'monospace',
          fontSize: '16px',
          fontStyle: 'bold',
          color: '#22e6ff',
        }).setOrigin(0.5);
      this.missionTexts.push(this.missionHeaderText);
      for (const m of completedMissions) {
        const line = this.add.text(0, 0, `${m.text}  +${m.reward} \u25C6`, {
          fontFamily: 'monospace',
          fontSize: '15px',
          color: '#ffd23f',
        }).setOrigin(0.5);
        this.missionTexts.push(line);
      }
    }

    this.prompt = this.add.text(0, 0,
      this.touch ? 'TAP TO RETRY' : 'PRESS SPACE TO RETRY', {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: '#22e6ff',
      }).setOrigin(0.5);
    this.tweens.add({
      targets: this.prompt,
      alpha: 0.25,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });

    // M8: spend the loot before flying again — H or a tap opens the Hangar
    // (the tap-anywhere retry below excludes it via its hit-test).
    this.hangarButton = this.add.text(0, 0,
      this.touch ? 'TAP HANGAR TO SHOP' : 'H  HANGAR — SPEND SHARDS', {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffd23f',
      }).setOrigin(0.5).setDepth(2).setInteractive({ useHandCursor: true });
    this.hangarHit = this.add.zone(0, 0, 240, 48).setDepth(2)
      .setInteractive({ useHandCursor: true });
    const openHangar = () => this.openHangar();
    this.hangarButton.on('pointerdown', openHangar);
    this.hangarHit.on('pointerdown', openHangar);
    // v5-M15: hover/press + the soft uiClick on the HANGAR button.
    wireButtonFeel(this, [this.hangarButton, this.hangarHit]);

    // v4-M10 SHARE: the run's one-line brag (src/logic/share.js, pure) —
    // S / the SHARE button copies or posts it. The result carries the ship
    // id and the wave reached from the run's stats snapshot; a GameOver
    // launched directly (e2e goto) simply degrades (share.js handles that).
    this.shareResult = {
      score: displayScore,
      wave: runStats && typeof runStats.bestWave === 'number'
        ? runStats.bestWave : undefined,
      bestChain,
      shipId: runStats && typeof runStats.shipId === 'string'
        ? runStats.shipId : undefined,
      daily,
      dailyKey: dailyDateKey,
    };
    this.shareButton = this.add.text(0, 0,
      this.touch ? 'TAP TO SHARE RUN' : 'S  SHARE RUN', {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffffff',
      }).setOrigin(0.5).setDepth(2).setInteractive({ useHandCursor: true });
    this.shareHit = this.add.zone(0, 0, 240, 48).setDepth(2)
      .setInteractive({ useHandCursor: true });
    const doShare = () => shareRun(this);
    this.shareButton.on('pointerdown', doShare);
    this.shareHit.on('pointerdown', doShare);
    // v5-M15: hover/press on SHARE (the toast is its feedback; a quiet
    // click rides under it).
    wireButtonFeel(this, [this.shareButton, this.shareHit]);

    this.layoutViewport();
    onViewportResize(this, () => this.layoutViewport());

    this.spaceKey = this.input.keyboard.addKey('SPACE');
    this.hangarKey = this.input.keyboard.addKey('H');
    // v4-M10: S shares the run (S on the Title is Settings — a different
    // scene; nothing else on this screen uses S).
    this.shareKey = this.input.keyboard.addKey('S');
    // JustDown on the Key object avoids a second Phaser reference; the armed
    // timestamp keeps a held Space from skipping this screen.
    this.armedAt = this.time.now + ARM_DELAY_MS;

    // Touch (M2): tapping anywhere outside the buttons retries, the same
    // job SPACE does for keyboard players. The arm delay also absorbs a
    // finger that was still down when the run ended.
    if (this.touch) {
      this.onTapRetry = (pointer) => {
        if (this.time.now < this.armedAt) return;
        if (this.input.hitTestPointer(pointer).length > 0) return; // a button
        // Daily runs retry as dailies (same fixed ship of the day).
        this.retryRun();
      };
      this.input.on('pointerdown', this.onTapRetry);
      this.events.once('shutdown', () => {
        this.input.off('pointerdown', this.onTapRetry);
      });
    }
    // The manual-copy box (if shown) is a DOM element; the scene switch
    // away from here (retry, Hangar) must not leave it floating.
    this.events.once('shutdown', () => destroyCopyBox(this));
  }

  /**
   * v5-M15: open the Hangar with the run's mission completions riding along
   * (guarded transition; also the H-key path in update()).
   */
  openHangar() {
    changeScene(this, 'Hangar', {
      // v3-M10: hand the run's mission completions to the Hangar so it can
      // flash the claim on the MISSIONS tab.
      completedMissions: this.completedMissions ?? [],
    });
  }

  /** v5-M15: retry straight back into a run (guarded transition). */
  retryRun() {
    // A daily retries AS a daily (fixed ship of the day again); the flag is
    // explicit so a previous start payload never lingers otherwise.
    changeScene(this, 'Game', this.isDaily
      ? { daily: true, dailyKey: this.runDailyKey ?? undefined } : {});
  }

  /**
   * v3-M11: the new-best particle shimmer — a short gold burst around the
   * score line when the count-up lands. One-shot, bounded (30 particles),
   * skipped entirely under Reduced Flashing (the caller gates it).
   */
  burstShimmer() {
    if (this.shimmerEmitted || !this.scoreText) return;
    this.shimmerEmitted = true;
    if (!this.textures.exists('goSpark')) {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0xffffff, 1);
      g.fillCircle(2, 2, 2);
      g.generateTexture('goSpark', 4, 4);
      g.destroy();
    }
    const emitter = this.add.particles(this.scoreText.x, this.scoreText.y,
      'goSpark', {
        speed: { min: 40, max: 140 },
        lifespan: 650,
        scale: { start: 1, end: 0 },
        quantity: 30,
        emitting: false,
        tint: [0xffd23f, 0xffffff, 0x22e6ff],
      }).setDepth(3);
    emitter.explode(30);
    this.time.delayedCall(900, () => {
      if (emitter && !emitter.destroyed) emitter.destroy();
    });
  }

  /**
   * v5-M13: the new-best fanfare's GOLD BURST — one soft bloom: a single
   * gold glow swells behind the score and fades, once. No repeat, no pulse,
   * no strobe (the caller gates this behind Reduced Flashing entirely).
   */
  burstBloom() {
    if (!this.scoreText || this.scoreText.destroyed) return;
    if (!this.textures.exists('goGlow')) {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      // A soft dot from stacked translucent discs: dense gold center,
      // feathered edge (no image assets, per the repo's rules).
      for (let i = 10; i > 0; i -= 1) {
        g.fillStyle(0xffd23f, 0.07);
        g.fillCircle(32, 32, i * 3.2);
      }
      g.generateTexture('goGlow', 64, 64);
      g.destroy();
    }
    const bloom = this.add.image(this.scoreText.x, this.scoreText.y,
      'goGlow').setDepth(2).setScale(0.4).setAlpha(0.65);
    this.tweens.add({
      targets: bloom,
      scale: 3.2,
      alpha: 0,
      duration: 700,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (bloom && !bloom.destroyed) bloom.destroy();
      },
    });
  }

  /** Place every element against the base rect (centred in the canvas).
   *  v5-M13: the recap stack (8 lines + the unlock line) lives between the
   *  all-time chain line and the mission block; everything still fits the
   *  540x960 base, which the harness scales into every viewport size
   *  (desktop 1280x800, phone 390x844, landscape 844x390). */
  layoutViewport() {
    const base = baseOf(this);
    // Mission lines (when any) push the flourish/prompt/hangar stack down
    // so nothing overlaps; without them the buttons sit at their base spots.
    const extra = this.missionTexts ? this.missionTexts.length * 24 : 0;
    for (const layer of this.title) layer.setPosition(base.cx, base.y + 120);
    this.scoreText.setPosition(base.cx, base.y + 200);
    this.highText.setPosition(base.cx, base.y + 250);
    this.chainText.setPosition(base.cx, base.y + 276);
    // The recap lines land top-to-bottom in contract order.
    const recapOrder = ['wave', 'kills', 'chain', 'damage', 'upgrades',
      'shards', 'total', 'time'];
    recapOrder.forEach((key, i) => {
      const text = this.recapByKey && this.recapByKey[key];
      if (text && !text.destroyed) {
        text.setPosition(base.cx, base.y + 312 + i * 27);
      }
    });
    // v5-M15 sweep fix: a BARE launch (?scene=GameOver, no run payload)
    // has no recap rows — but the two shards lines still belong on screen,
    // and they were riding half off-screen at (0,0). Give them their home
    // where the recap's first rows would sit.
    if (!this.recapByKey || !this.recapByKey.wave) {
      this.shardText.setPosition(base.cx, base.y + 312);
      this.shardTotalText.setPosition(base.cx, base.y + 340);
    }
    if (this.unlockText && !this.unlockText.destroyed) {
      this.unlockText.setPosition(base.cx, base.y + 534);
    }
    if (this.missionTexts) {
      this.missionTexts.forEach((text, i) => {
        text.setPosition(base.cx, base.y + 568 + i * 24);
      });
    }
    if (this.flourish) {
      this.flourish.setPosition(base.cx, base.y + 568 + extra);
    }
    this.prompt.setPosition(base.cx, base.y + 690 + extra);
    this.hangarButton.setPosition(base.cx, base.y + 740 + extra);
    this.hangarHit.setPosition(base.cx, base.y + 740 + extra);
    // v4-M10: SHARE row + toast + copy box (src/ui/shareFlow.js).
    layoutShare(this, base, extra);
  }

  update(time) {
    this.starfield.update(time);
    // Phaser 3.90 removed the Key.justDown property; the JustDown() function
    // is the supported one-shot press check (consumed on read).
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.hangarKey)) {
      // M8: H routes to the Hangar to spend the run's shards; Space/tap
      // still retries straight into a run. v3-M10: the mission completions
      // ride along for the Hangar's claim flash.
      this.openHangar();
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.shareKey)) {
      // v4-M10: S shares the run (button for touch); never retries.
      shareRun(this);
      return;
    }
    if (time >= this.armedAt && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Retry goes STRAIGHT back into a run with the SAME ship (M7 decision:
      // a faster loop — ship select is the Title's job, and the run's ship
      // is the save's equipped ship, which ShipSelect persisted on start).
      // A daily retries AS a daily (fixed ship of the day again); the flag
      // is explicit so a previous start payload never lingers otherwise.
      this.retryRun();
    }
  }
}
