// The P-key pause: menu construction, key routing, item confirmation,
// layout, quit-to-Hangar banking and resume (extracted from
// src/scenes/Game.js unchanged — M2 split). The scene owns the pause STATE
// (gamePaused, pausedAt, physicsPausedByUser) and the loop-clock timestamp
// bookkeeping; everything visual and menu-related lives here.
import { PAUSE_ITEMS, cyclePauseIndex, quickPauseAction } from '../../logic/pauseMenu.js';
import { playSfx } from '../../audio/Sfx.js';
import { muffleMusic } from '../../audio/Music.js';
import { isTouchDevice } from '../../ui/touch.js';
import { baseOf } from '../../ui/viewport.js';
import { neonText } from '../../ui/neonText.js';
import { loadSave, saveGame, recordRunResult } from '../../logic/save.js';
import { runStatsSnapshot } from './runstats.js';
import { runShardBalance } from './hud.js';
import { shiftTimestamps, shouldAutoPause } from '../../logic/pause.js';
// v5-M15: guarded overlay open + screen change (the pause flow itself —
// freeze, resume, respawn — never goes through here, so it is untouched).
import { openOverlay, changeScene } from '../../ui/sceneFlow.js';
import { UPGRADE_POOL } from '../../logic/upgrades.js';
import { romanNumeral } from '../../logic/cards.js';
import { browserStorage } from './storage.js';

/**
 * Freeze physics, timer events and tweens; raise the PAUSED pause menu.
 * @param {import('../Game.js').default} scene
 */
export function pauseGame(scene) {
  if (scene.gamePaused) return;
  scene.gamePaused = true;
  scene.pausedAt = scene.time.now;
  // v5-M6 Task 3: muffle the music while the pause menu is up (the
  // Settings overlay holds its own muffle underneath — the low-pass only
  // lifts when the LAST holder releases, see Music.muffleMusic).
  muffleMusic('pause', true);
  // Phaser's own bookkeeping is frozen (no drift): Clock.paused stops
  // timer events (spawn retry, flash clears) while now keeps tracking the
  // loop clock, pauseAll skips tween steps entirely, and the physics world
  // simply stops stepping. Our own loop-clock timestamps are shifted on
  // resume instead.
  scene.time.paused = true;
  scene.tweens.pauseAll();
  // A WAVE N card caught mid-fade would shine through the translucent dim
  // and collide with the menu rows (M11 QA): hide it while paused and let
  // resumeFromPause bring it back (the card phase itself stays frozen).
  for (const key of ['waveCardText', 'waveCardNameText', 'waveCardHintText',
      'waveCardSubText']) {
    if (scene[key]) {
      for (const layer of scene[key]) layer.setVisible(false);
    }
  }
  scene.physicsPausedByUser = true;
  scene.syncPhysicsPause();
  buildPauseOverlay(scene);
}

/**
 * v4-M8: auto-pause when the player leaves mid-run. While the Game scene
 * lives, a visibilitychange to hidden (tab hidden, phone switched apps)
 * or a window blur opens the pause menu via the SAME pauseGame() path as
 * the P key — every deadline (ability cooldown, boss timers, callout
 * expiry, ...) rides the existing shiftTimestamps bookkeeping on resume.
 * NEVER auto-resumes: the player comes back to the menu and resumes from
 * there. The pure gate lives in src/logic/pause.js (shouldAutoPause) —
 * demo/attract runs and the upgrade-draft card screen are suppressed
 * there; the tutorial is NOT suppressed (pausing during its slow-mo is
 * safe: physics freezes wholesale, its world.timeScale is untouched and
 * finishTutorial restores 1× after the resume, on the next tutorialTick).
 * Listeners die with the scene (shutdown), so the Title's backdrop run
 * keeps them until it stops too — the gate suppresses it either way.
 * @param {import('../Game.js').default} scene
 */
export function wireAutoPause(scene) {
  const check = (pageHidden, focused) => {
    if (shouldAutoPause({
      sceneKey: scene.sys.isActive() ? 'Game' : '',
      running: scene.sys.isActive() && !scene.gamePaused
        && scene.stoppingAt === null,
      attract: Boolean(scene.attract),
      demo: Boolean(scene.demo),
      cardsOpen: Boolean(scene.upgradeScreen),
      pageHidden,
      focused,
    })) {
      pauseGame(scene);
    }
  };
  const onVisibilityChange = () => {
    // Only the HIDDEN edge acts; becoming visible again never touches the
    // pause (auto-resume is forbidden — the player resumes from the menu).
    const hidden = typeof document !== 'undefined' && document.hidden === true;
    if (hidden) check(true, true);
  };
  const onBlur = () => {
    const hidden = typeof document !== 'undefined' && document.hidden === true;
    check(hidden, false);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  window.addEventListener('blur', onBlur);
  scene.events.once('shutdown', () => {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    window.removeEventListener('blur', onBlur);
  });
}

/**
 * Raise the pause menu: dim + PAUSED label + RESUME/SETTINGS/QUIT rows +
 * hint, plus the menu keydown listener (live only while paused). Called by
 * the scene after it freezes the clock/physics and hides any wave card.
 * @param {import('../Game.js').default} scene
 */
export function buildPauseOverlay(scene) {
  // M10 pause MENU (was a bare label + hint): PAUSED over three items —
  // RESUME / SETTINGS / QUIT TO HANGAR. Up/down + Space/Enter walk and
  // confirm, R/Q are direct keys (src/logic/pauseMenu.js), and every row
  // is a ≥44px tap target on touch. The dim covers the WHOLE canvas; the
  // menu sits in the base centre. Everything here is destroyed on resume
  // and re-placed by layoutPauseOverlay on resize.
  const { width, height } = scene.scale;
  const dim = scene.add.rectangle(0, 0, width, height, 0x05010f, 0.6)
    .setOrigin(0).setDepth(30);
  const label = neonText(scene, 0, 0, 'PAUSED', {
    fontSize: '40px',
    color: '#d9fbff',
    glow: '#22e6ff',
    outer: 8,
    depth: 31,
  });
  const highlight = scene.add.rectangle(0, 0, 340, 52)
    .setFillStyle(0x22e6ff, 0.1)
    .setStrokeStyle(2, 0x22e6ff, 0.9)
    .setDepth(31);
  const rows = PAUSE_ITEMS.map((item, i) => {
    const text = scene.add.text(0, 0, item.label, {
      fontFamily: 'monospace',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#eafeff',
    }).setOrigin(0.5).setDepth(32);
    const hit = scene.add.zone(0, 0, 340, 52).setDepth(33)
      .setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => {
      scene.pauseMenuIndex = i;
      refreshPauseMenu(scene);
      confirmPauseItem(scene, item.id);
    });
    return { item, text, hit };
  });
  // v3-M11 pause polish: the run's numbers at a glance — score, shards,
  // wave and lives — in one line under PAUSED (the HUD underneath is dimmed
  // away by the overlay, so the pause menu carries the state itself).
  const status = scene.add.text(0, 0,
    `SCORE ${scene.score}  \u00B7  \u25C6 ${runShardBalance(scene)}`
    + `  \u00B7  WAVE ${scene.waveNumber}  \u00B7  LIVES ${scene.lives.lives}`, {
      fontFamily: 'monospace',
      fontSize: '15px',
      color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(31);
  const hint = scene.add.text(0, 0,
    isTouchDevice() ? 'TAP THE PAUSE BUTTON TO RESUME' : 'PRESS P TO RESUME', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#9aa0b4',
    }).setOrigin(0.5).setDepth(31);
  // v3 M3 BUILD panel: the run's owned upgrades as compact "Name II" lines
  // under the menu (e2e seam: pauseOverlay.build.rows). Scroll-free by
  // design — >10 entries split into two columns.
  const build = buildBuildPanel(scene);
  scene.pauseOverlay = { dim, label, hint, rows, highlight, build, status };
  scene.pauseMenuIndex = 0;
  // Menu keys live only while the menu is up (removed on resume): up/down
  // move, Space/Enter confirm, R/Q act directly (src/logic/pauseMenu.js).
  scene.onPauseMenuKey = (event) => onPauseMenuKeydown(scene, event);
  scene.input.keyboard.on('keydown', scene.onPauseMenuKey);
  layoutPauseOverlay(scene);
  refreshPauseMenu(scene);
}

/**
 * The BUILD panel (v3 M3): "Name II" lines for every owned upgrade, in
 * pool order, split into two columns past 10 rows (37 cards never all get
 * owned; two columns of 10+ fit the base without scrolling). Returns null
 * when nothing is owned yet (a fresh run pauses to an unchanged menu).
 * @param {import('../Game.js').default} scene
 * @returns {?{label: Phaser.GameObjects.Text, rows:
 *             Array<Phaser.GameObjects.Text>, twoCol: boolean}}
 */
function buildBuildPanel(scene) {
  const levels = scene.runEffects?.levels ?? {};
  const owned = [];
  for (const u of UPGRADE_POOL) {
    const lvl = levels[u.id] ?? 0;
    if (lvl > 0) owned.push(`${u.name} ${romanNumeral(lvl)}`);
  }
  if (owned.length === 0) return null;
  const twoCol = owned.length > 10;
  const perCol = twoCol ? Math.ceil(owned.length / 2) : owned.length;
  const label = scene.add.text(0, 0, 'BUILD', {
    fontFamily: 'monospace',
    fontSize: '14px',
    fontStyle: 'bold',
    color: '#9aa0b4',
  }).setOrigin(0.5).setDepth(31);
  const rows = owned.slice(0, perCol * 2).map((line, i) => {
    const col = twoCol ? Math.floor(i / perCol) : 0;
    const text = scene.add.text(0, 0, line, {
      fontFamily: 'monospace',
      fontSize: '13px',
      color: '#d5d9e6',
    }).setOrigin(col === 0 ? 0 : 1, 0.5).setDepth(31);
    return text;
  });
  return { label, rows, twoCol, perCol };
}

/**
 * Key routing while the pause menu is up. The Settings overlay owns the
 * screen when it is active (a key press there must never resume the run
 * underneath), and so does the touch pause button's own toggle.
 */
export function onPauseMenuKeydown(scene, event) {
  if (!scene.gamePaused || !scene.pauseOverlay) return;
  if (scene.scene.isActive('Settings')) return;
  const k = event.keyCode;
  if (k === 38 || k === 87) { // ↑ / W
    movePauseMenu(scene, -1);
    return;
  }
  if (k === 40 || k === 83) { // ↓ / S
    movePauseMenu(scene, 1);
    return;
  }
  if (k === 32 || k === 13) { // Space / Enter: confirm the cursor
    event.preventDefault?.();
    confirmPauseItem(scene, PAUSE_ITEMS[scene.pauseMenuIndex].id);
    return;
  }
  // R / Q: direct keys (documented in the README controls table).
  const letter = k === 82 ? 'r' : k === 81 ? 'q' : null;
  const action = letter ? quickPauseAction(letter) : null;
  if (action) confirmPauseItem(scene, action);
}

/** Move the pause cursor (wrap-around) and repaint. */
export function movePauseMenu(scene, delta) {
  scene.pauseMenuIndex = cyclePauseIndex(scene.pauseMenuIndex, delta);
  playSfx('waveStart');
  refreshPauseMenu(scene);
}

/** Light up the cursored row and ride the highlight onto it. */
export function refreshPauseMenu(scene) {
  if (!scene.pauseOverlay) return;
  const { rows, highlight } = scene.pauseOverlay;
  rows.forEach((row, i) => {
    row.text.setColor(i === scene.pauseMenuIndex ? '#22e6ff' : '#eafeff');
  });
  const row = rows[scene.pauseMenuIndex];
  highlight.setPosition(row.text.x, row.text.y);
}

/** Do what a pause-menu item says. */
export function confirmPauseItem(scene, id) {
  if (id === 'resume') scene.resumeFromPause();
  else if (id === 'settings') openSettingsFromPause(scene);
  else if (id === 'quit') quitToHangar(scene);
}

/**
 * M10: launch the Settings overlay OVER the frozen run (scene.launch keeps
 * this scene alive underneath, still paused; the overlay's dim swallows
 * input and its BACK stops the overlay to reveal this menu again).
 */
export function openSettingsFromPause(scene) {
  playSfx('waveStart');
  // v5-M15: the overlay fades in over the frozen run (a launch, never a
  // scene stop — the pause flow underneath is untouched).
  openOverlay(scene, 'Settings');
}

/**
 * M10 decision: quitting mid-run still BANKS the run — the shards earned
 * so far and the score fold into the save through the SAME recordRunResult
 * path GameOver uses (friendlier, consistent with "currency you keep").
 * Leaving the scene right after makes a GameOver double-count impossible;
 * the runBanked flag guards the quit path itself (one bank per run, reset
 * by create() on the next run).
 */
export function quitToHangar(scene) {
  if (scene.runBanked) {
    // Guard: never bank twice; just leave.
    changeScene(scene, 'Hangar');
    return;
  }
  scene.runBanked = true;
  // Unfreeze cleanly first: destroys the menu, shifts the timestamps and
  // releases the paused clock/physics before the scene goes away.
  scene.resumeFromPause();
  if (!scene.attract && !scene.demo) {
    const storage = browserStorage();
    const updated = recordRunResult(loadSave(storage), {
      score: scene.score,
      shardsEarned: scene.shardsEarned,
      // v3-M7: the run's best hue chain banks like the score does.
      bestChain: scene.chain ? scene.chain.best : 0,
      // v3-M10: missions + stats fold exactly like the GameOver path.
      runStats: runStatsSnapshot(scene),
      daily: scene.daily,
      dailyKey: scene.dailyDateKey,
    });
    saveGame(storage, updated);
    // e2e seam: the save as persisted by this quit.
    scene.bankedSave = updated;
  }
  playSfx('purchase');
  changeScene(scene, 'Hangar');
}

/** Position the pause dim (whole canvas) and the menu (base centre). */
export function layoutPauseOverlay(scene) {
  const { dim, label, hint, rows, highlight, build } = scene.pauseOverlay;
  const base = baseOf(scene);
  const cy = base.y + base.height / 2;
  dim.setPosition(0, 0).setSize(scene.scale.width, scene.scale.height);
  for (const layer of label) {
    layer.setPosition(base.cx, cy - 150);
  }
  // v3-M11: the at-a-glance run stats ride between PAUSED and the rows.
  if (scene.pauseOverlay.status) {
    scene.pauseOverlay.status.setPosition(base.cx, cy - 106);
  }
  rows.forEach((row, i) => {
    const y = cy - 70 + i * 56;
    row.text.setPosition(base.cx, y);
    row.hit.setPosition(base.cx, y).setSize(340, 52);
  });
  hint.setPosition(base.cx, cy + 110);
  // BUILD panel (v3 M3): under the hint, inside the base.
  if (build) {
    build.label.setPosition(base.cx, cy + 148);
    build.rows.forEach((text, i) => {
      const col = build.twoCol ? Math.floor(i / build.perCol) : 0;
      const rowIndex = build.twoCol ? i % build.perCol : i;
      text.setPosition(
        col === 0 ? base.cx - 150 : base.cx + 150,
        cy + 174 + rowIndex * 21);
    });
  }
  // The highlight rides the cursor (refreshPauseMenu keeps it in sync).
  const row = rows[scene.pauseMenuIndex] ?? rows[0];
  highlight.setPosition(row.text.x, row.text.y);
}

/**
 * Every loop-clock timestamp this scene (and its live entities) keeps —
 * the targets shiftTimestamps shifts over a pause. null/undefined fields
 * are skipped by the helper.
 * @param {import('../Game.js').default} scene
 */
export function timeBookkeeping(scene) {
  const targets = [
    { obj: scene, keys: [
      'waveCardStart', 'respawnAt', 'stoppingAt', 'invulnUntil',
      'respawnSince', 'diveNextAt', 'autoPauseAt',
      'novaReadyAt', 'droneNextShotAt', 'sweepUntil',
      'shieldRegenAt', // Shield Battery (v3 M3)
      'executorUntil', // Executor buff window (v3 M3)
      'abilityReadyAt', // ship ability cooldown (v3 M4)
      'aegisWallUntil', // Bulwark Aegis Wall invulnerability (v3 M4)
      'overchargeUntil', // Lancet Overcharge window (v5-M9)
      'flareUntil', // Moth Flare decoy window (v5-M9)
      'quakeStartedAt', // Anvil Quake shockwave start (v5-M9)
      'chainFizzleUntil', // hue-chain fizzle cooldown (v3 M7)
      'waveClearUntil', // v3-M12: the upgrade card waits out the slide
    ] },
    // The live enemy callout's expiry (v4 M7) — pause-shifted like every
    // other deadline so a paused label keeps its remaining time.
    { obj: scene.enemyCallout, keys: ['until'] },
    { obj: scene.player, keys: ['nextFireAt', 'lastFlipAt'] },
  ];
  for (const b of scene.bullets.group.getChildren()) {
    if (b.active) targets.push({ obj: b, keys: ['lastSparkAt'] });
  }
  for (const e of scene.enemies.group.getChildren()) {
    if (!e.active) continue;
    // frostUntil: the Frost Rounds chill deadline (v3 M3).
    // nextDropAt: the miner's mine-drop clock (v3 M5).
    targets.push({ obj: e, keys: ['settleTimeMs', 'nextShotAt', 'frostUntil', 'nextDropAt', 'stunUntil'] });
    if (e.dive) targets.push({ obj: e.dive, keys: ['startedAt'] });
  }
  for (const m of scene.mines.group.getChildren()) {
    if (!m.active) continue;
    // bornAt: the mine's drift clock — the closed-form drift reads
    // (now - bornAt), so it must shift over a pause like every deadline.
    targets.push({ obj: m, keys: ['bornAt'] });
  }
  // v5-M9 Task B: the Echo's booked ghost volleys (Bullets.tickGhostVolleys
  // spawns them off `at`), the Echo's rewind position ring ("2 s ago" must
  // never reach into a paused stretch) and the Halo satellites' individual
  // recharge stamps all ride the same shift.
  for (const g of scene.ghostVolleys ?? []) {
    targets.push({ obj: g, keys: ['at'] });
  }
  for (const s of scene.rewindRing ?? []) {
    targets.push({ obj: s, keys: ['t'] });
  }
  for (const sat of scene.satellites?.items ?? []) {
    targets.push({ obj: sat, keys: ['downUntil'] });
  }
  if (scene.boss) {
    // v3-M6: every boss attack deadline is a raw loop-clock timestamp
    // (fly-in, staggered volley clocks, the core's radial ring, the
    // Warden's sweep/column/shield-cycle/exposure clocks, the Queen's
    // brood/spread/hue-swap clocks) plus the due time of each queued
    // volley shot and pending column telegraph — all shift over a pause.
    // shiftTimestamps skips keys a given boss kind never sets.
    const b = scene.boss;
    targets.push({ obj: b, keys: [
      'enterStartAt', 'fightStartAt',
      'nextVolleyLeftAt', 'nextVolleyRightAt', 'nextRadialAt',
      'nextSweepAt', 'nextColumnsAt', 'shieldCycleAt', 'exposureEndsAt',
      'nextSplitAt', 'nextSpreadAt', 'nextSwapAt',
    ] });
    for (const v of b.volleyQueue) {
      targets.push({ obj: v, keys: ['nextAt'] });
    }
    if (b.columnEvent) {
      targets.push({ obj: b.columnEvent, keys: ['at'] });
    }
    // v4-M11: the Warden sweep-lane telegraphs ride the same clock —
    // their fire time and retire time shift over a pause like every
    // other deadline (non-Warden bosses hold an empty sweepLanes).
    for (const lane of b.sweepLanes ?? []) {
      targets.push({ obj: lane, keys: ['at', 'clearAt'] });
    }
  }
  return targets;
}

/** Unfreeze and shift every saved timestamp past the paused window. */
export function resumeFromPause(scene) {
  if (!scene.gamePaused) return;
  const delta = scene.time.now - scene.pausedAt;
  scene.gamePaused = false;
  scene.pausedAt = null;
  // Lift the pause muffle (Settings' own hold, if still up, keeps its own).
  muffleMusic('pause', false);
  if (scene.onPauseMenuKey && scene.input && scene.input.keyboard) {
    scene.input.keyboard.off('keydown', scene.onPauseMenuKey);
  }
  scene.onPauseMenuKey = null;
  for (const key of ['waveCardText', 'waveCardNameText', 'waveCardHintText',
      'waveCardSubText']) {
    if (scene[key]) {
      for (const layer of scene[key]) layer.setVisible(true);
    }
  }
  scene.pauseOverlay.dim.destroy();
  for (const layer of scene.pauseOverlay.label) layer.destroy();
  for (const row of scene.pauseOverlay.rows) {
    row.text.destroy();
    row.hit.destroy();
  }
  scene.pauseOverlay.highlight.destroy();
  scene.pauseOverlay.hint.destroy();
  if (scene.pauseOverlay.status) scene.pauseOverlay.status.destroy();
  if (scene.pauseOverlay.build) {
    scene.pauseOverlay.build.label.destroy();
    for (const text of scene.pauseOverlay.build.rows) text.destroy();
  }
  scene.pauseOverlay = null;
  // Shift BEFORE unfreezing so the first resumed frame already sees the
  // shifted deadlines (dive gaps, respawns, wave card, cooldowns).
  shiftTimestamps(timeBookkeeping(scene), delta);
  // pauseGame() owns the ONLY tweens.pauseAll() call, so resumeAll() can
  // only ever undo the user pause (card/game-over freezes never pause
  // tweens) — resuming mid-card also correctly continues the card fade.
  scene.tweens.resumeAll();
  scene.time.paused = false;
  // Release only the user holder; the wave card or game-over freeze may
  // still need the world frozen (syncPhysicsPause decides).
  scene.physicsPausedByUser = false;
  scene.syncPhysicsPause();
}