# Overnight run 5: HUEBREAKER v5

You are running UNATTENDED overnight. Nobody can answer questions or approve
anything until morning. Make sensible decisions yourself, write the important
ones down in `PROGRESS.md`, and keep going. Follow `AGENTS.md` at all times:
it has the tech rules, the test tools, the definition of done, how to use
subagents, and the save rules ("Saves are sacred").

HUEBREAKER v4 is built, merged, and live. The morning playtest says it's fun,
but too easy: you get overpowered early, later waves don't push back, the
mobile pillar waves feel unfair, the wave-end sound is unpleasant, and the
music is good but plain. You are the only one who writes the game's code (see
"Who writes the code" in `README.md`). Tonight, in this order:

1. Fix nine bugs found in review (M1, M2).
2. Act on the playtest (M3 to M9): a real difficulty curve, upgrades that
   reward flipping, fair phone layouts, a nicer wave end and a much better
   soundtrack, harder enemies, five new bosses and five new ships.
3. Polish (M10 to M17): game feel, readability, run summary, codex, daily
   ghost, gamepad, menus.

Read the top of `PROGRESS.md`, `README.md` and `DESIGN.md` to learn what
exists (v3-M12 already added hit-stop, damage numbers and boss death
explosions; v4-M12 built the sector soundtrack; build on what is there
instead of redoing it). Hue matching stays the core rule.

## Rules for every milestone tonight

- **Saves are sacred.** Players have shards, ships, upgrades and cosmetics
  saved from v4. Follow `AGENTS.md` "Saves are sacred": no renamed or removed
  ids, no lowered tiers, no new save key. `tests/saveCompat.test.js` must
  pass at every commit. New ships, bosses, enemies and upgrades are added
  alongside the old ones.
- **Test scope** (`AGENTS.md` definition of done, item 3): each milestone
  runs all unit tests plus the related e2e specs, generously chosen. The
  orchestrator runs the full suite at the checkpoints after M3, M6, M9, M12
  and M15, and in Final QA. Always give a full-suite bash call
  `"timeout": 3600`.
- **Phones count as much as desktop.** Check every new enemy, boss, ship,
  upgrade and screen at 390×844 as well as desktop and phone-landscape.
- **Every new sound** respects the MUSIC and SFX sliders and mute, and every
  new flash respects Reduced Flashing.
- **Original only**: our own names, looks, sounds and patterns (see `AGENTS.md`).
- Big milestones (M3, M4, M6, M8, M9) get split into several worker tasks;
  each task still goes worker → reviewer → worker.

## Step 0: Branch and baseline

- Check `git branch --show-current` says `overnight-v5`. If not,
  `git switch overnight-v5` (it already exists on origin).
- `git push -u origin overnight-v5`, then `git push` after every milestone
  commit. Never push to `main`.
- Run the full suite once as a baseline (`node --test tests/` and the full
  e2e suite, `"timeout": 3600`) and write the result in `PROGRESS.md`, so you
  know about any failure that was there before tonight.
- Have a worker add `tests/e2e/save-compat.json`: seed localStorage
  (`"storage"`) with the contents of `tests/fixtures/save-v4.json` under
  `huebreaker.save.v2`, open the Hangar and Ship Select, and check that the
  shards (1873), all four unlocked ships, the equipped Prism, the perm tiers
  and the equipped cosmetics show up. It must pass now, on v4 code, and keep
  passing all night. Commit: "v5 baseline: save-compat e2e".

## Step 1: Design (do this yourself)

Add a "v5" section to `DESIGN.md` with concrete numbers and wording for
everything below: the difficulty curve table (enemies per wave, HP, speeds,
boss HP and target fight lengths by wave), every new upgrade, enemy, boss and
ship (stats, timings, colors, text), and the music plan per track. Numbers
and text go in data tables in `src/logic/`. Commit and push: "v5 design".

## Step 2: Milestones, in order

Each one uses worker → reviewer → worker, adds unit tests and `tests/e2e/`
specs, and its tests must pass (at the scope above) before the commit.

### M1. Four gameplay and audio bugs (fix all four before moving on)

Each fix needs a unit test or e2e spec that fails before the fix and passes
after. Update any existing check that asserted the buggy behavior.

**a. The game music can get stuck on the menu (found by Codex on PR #8).** In
`src/audio/Music.js`, `requestTrack()` returns early when the requested track
is the one already playing ("same"), without clearing an earlier pending
transition. Example: the menu track is playing, entering the Game queues
`azure` for the next bar line; going back to the Hangar before that bar line
requests `menu`, which is "same", so the queued `azure` still starts at the bar
and then plays over the Hangar indefinitely (the Hangar only asks for music in
`create()`). Codex found the same thing a second way: start a run, then pause
and open Settings before the next bar line, and the gameplay theme takes over
while Settings is open. When the latest request matches the current track, clear the
pending track and its selection. Unit test with a stubbed audio clock:
menu → azure → menu within one bar leaves nothing pending and menu still
playing after the bar line.

**b. Resuming with P skips the first-run tutorial.** During a tutorial hint,
pause (press P, or switch tabs so auto-pause opens the menu), then press P to
resume as the pause screen says. The pause toggle's `keydown-P` handler runs
before the tutorial's catch-all `keydown` handler, so by the time the tutorial
sees the key the game is no longer paused, and it treats P as "any other key":
every hint is skipped and the tutorial is saved as done. A P press that pauses
or resumes must never count as a skip (nor should Escape or any other pause-menu
key). e2e: start the tutorial, pause with P, resume with P, check the same hint
is still up and the tutorial is not saved as done.

**c. The CHAIN counter can stay grey.** If the chain breaks and climbs back to
the HUD threshold within the 350 ms break fade (e.g. a Nova Flip or Hue Pulse
multi-kill right after a wrong-hue hit), `updateChainHud` kills the fade tween,
so its `onComplete` never resets the color and the counter stays grey until the
next break. Whenever the counter is shown again it must be white at alpha 1.
e2e via the existing chain seams.

**d. The ability hint can show the wrong caption.** On touch, tap ✦ during
hints 1 to 3, then flip hue: the tutorial moves to the ability hint, but its
caption isn't repainted until the ability recharges, so for up to 12 s
(Bulwark) the bar still says "MATCH THE HUE!" while the world stays in slow-mo
and dives stay off. Show the ability hint straight away with a charging line
(e.g. "Z / TAP ✦ — DASH: CHARGING…"), switching to the normal text when ready.

### M2. Five screen, share and sizing bugs (fix all five before moving on)

Same rules as M1: a test that fails before and passes after.

**e. How to Play's ENEMIES section overflows.** Once FLINKER and GUARDIAN are
met, their 42-character lines land in the right-hand column (centered at
+140 px) and run past the edge on 540-wide portrait screens; with 9 or 10 lines
on keyboard the last row overlaps the TUTORIAL button and sits in its hit zone.
Wrap or shorten the lines and keep everything clear of the button at all three
sizes. Screenshot it with all enemies met. (M6 and M7 add more enemies: build
it so more lines still fit, e.g. pages or a scrolling list.)

**f. Cancelling the share sheet still copies.** Any rejection from
`navigator.share`, including the player's own cancel, falls through to the
clipboard, so Android shows "COPIED!" after a cancel and iOS can pop the
manual-copy box. Treat an `AbortError` as a quiet cancel; other failures still
fall back.

**g. The shared link is the bare game page.** On the website the game runs in
a same-origin frame, so `location.href` is the frame's own address
(`/games/huebreaker/v4/index.html`), not the page people should open. When
framed by a same-origin parent, share the parent page's address (no query);
otherwise the game's own address as today. A cross-origin parent must not
throw. Keep the text builder pure and unit-test both cases.

**h. VIBRATION OFF doesn't apply mid-run.** Vibration is read once at run
start, so turning it off from Pause → Settings has no effect until the next
run, and the screen's note doesn't say so. Apply the setting at once. Also
only show the row on touch devices that have `navigator.vibrate` (desktop
Chrome has the function but nothing vibrates).

**i. A pinch-zoomed parent page puts the game in the wrong place.** In
`src/logic/viewport.js`, when the parent's visible area is smaller, the shell
takes the parent's size but keeps `top`/`left` from the frame's own visual
viewport (0, 0), so with the parent zoomed and panned the game sits outside
what is visible. Use the parent's offsets in that case too (still treating
hostile values as absent). Unit tests for zoomed + panned parents.

### M3. A real difficulty curve

Playtest: "We definitely need to increase the difficulty: more enemies
spawning in waves, especially later, enemies with more health, faster, and
bosses need a lot more health in later stages." Today the formation plateaus
at 4×8 = 32 enemies from wave 7, enemy HP never grows, and bosses only gain
+30% HP per 15-wave loop (`src/logic/waves.js`, `enemyTypes.js`,
`bosses.js`). The numbers below are starting points: tune them to hit the
targets, and record the final numbers in DESIGN.

- **Waves 1 to 3 stay gentle** (new players, the tutorial). The ramp starts
  at wave 4 and keeps climbing; no plateau.
- **More enemies.** Keep growing past wave 7 with *reinforcement squads*: once
  the formation is down to 40%, a squad flies in on the existing fly-in paths
  (1 squad of 4 from wave 6, 2 squads from wave 12, 3 from wave 20, squad
  size growing to 6). Wide screens may also grow the grid to 5×10. Rough
  totals per wave: w5 ≈ 24, w10 ≈ 40, w15 ≈ 50, w20 ≈ 60, w30 ≈ 70. Narrow
  phones get their extra enemies from squads, not a wider grid.
- **Tougher enemies.** From wave 8, enemy HP × (1 + 0.08 per wave past 7),
  rounded, capped at ×3 (a 1 HP drone has 2 HP by about wave 15, 3 by about
  wave 30). Elites from wave 8 (was 10), chance rising from 12% to 30% by
  wave 30.
- **Faster.** More simultaneous divers (1 → 2 at wave 8 → 3 at wave 16 → 4 at
  wave 25), quicker dives (duration floor 1600 → 1100 ms by wave 25), faster
  formation sway, enemy bullet speed cap +40% → +70%, fire interval floor
  260 → 200 ms.
- **Pressure that follows your build.** Enemy HP also grows a little with
  the run's power: +3% per upgrade level held (cap +45%), so stacking
  upgrades early doesn't trivialize the next sector.
- **Bosses get much more HP, every time.** Base boss HP ×1.6, then +35% for
  each boss the run has already passed, and the loop step goes from +30% to
  +60%. Targets with a typical build (measure them: autopilot `?demo=1` or a
  scripted spec with `?god=1` and `?upgrade=`): a fight lasts 30–45 s at
  wave 5, 45–70 s at wave 15, 60–90 s at wave 30 and later. Write the
  measured times in `PROGRESS.md`.
- Keep the perf spec passing with the extra enemies (pooling, the particle
  cap). Seed-pinned specs whose numbers change on purpose get updated, keeping
  what they check. `waves.js` is a broad file: run the full suite (this is
  also the first checkpoint).
- Unit tests pin the curves (counts, HP, divers, boss HP by wave); an e2e at
  wave 20 on a phone and on desktop checks that squads arrive and the enemy
  count and HP match the table.

### M4. Upgrades that reward flipping

Playtest: "You can get OP pretty early with the upgrade where bullets go
toward the enemy, and the one where your bullets work on enemies that aren't
the same color. That one's kind of game breaking: you just don't have to
switch at all. It kind of sucks because I like it, but maybe we remove it."

- **Phase Rounds goes.** Wrong-hue shots never deal damage again; that is the
  core rule. In its slot in `UPGRADE_POOL` (same rarity, so the seeded drafts
  move as little as possible) add **Chromatic Mark**, which keeps what was fun
  about it but needs a flip to pay off: a wrong-hue hit leaves a mark on the
  enemy (up to 3, shown as small pips in the shot's hue); the next matching
  hit deals +1 damage per mark and clears them. Levels: max marks 1 / 2 / 3.
  Wrong-hue hits still break the chain exactly as today. Update every
  reference (How to Play, card text, tests, DESIGN, README).
- **Hue Storm** (evolution) now pairs Chromatic Mark with Nova Flip: flipping
  hue detonates every mark on screen for 1 damage each, and the nova radius
  doubles.
- **Homing Rounds** stays. With Phase Rounds gone it only helps you hit
  enemies of your current hue. If the M3 measurements show it still trivializes
  waves, trim its turn rates and note it.
- **New upgrades.** Add at least 6 of these (exact numbers in DESIGN), each
  with card text that fits on a phone, an icon, and unit tests for its math:
  - **Flip Charge** (rare): flipping within 1 s after a kill makes your next
    volley deal +1 damage (stacks to 1 / 2 / 3).
  - **Rhythm** (common): alternating kill hues (M, C, M, C…) adds +4% fire
    rate per alternation, up to +12 / 20 / 28%; two same-hue kills in a row
    reset it.
  - **Afterimage** (epic): flipping leaves a ghost turret where you were that
    fires your old hue for 1.0 / 1.5 / 2.0 s.
  - **Parry** (rare): flipping hue within 120 / 160 / 200 ms before an enemy
    bullet would hit you absorbs it.
  - **Overflow** (rare): overkill damage from a kill carries to the nearest
    enemy of the same hue (25 / 50 / 75% of it).
  - **Chain Arc** (epic): at chain 10+, kills arc 1 damage to 1 / 2 / 3 nearby
    enemies of the same hue.
  - **Glass Cannon** (epic, 1 level): +50% damage, but your lives drop to 1
    for the rest of the run.
  - **Second Wind** (epic, 1 level): once per run, a lethal hit clears every
    bullet on screen and leaves you alive with 2 s of invulnerability.
  - **Bounty** (common): elites drop a 5 s buff (+25% fire rate) and +2 / 3 / 4
    shards.
- **No speed upgrades on touch runs.** On a touch device the ship goes
  straight to the finger, so move-speed upgrades do nothing. When a run starts
  with touch controls (not demo), leave Thrust and any other upgrade whose only
  effect is move speed out of every draft and the card shop for that whole
  run; keyboard and gamepad runs keep them. The same goes for the speed stat on
  Ship Select (hide or grey it on touch). Unit test the draft filter; an e2e on
  a phone viewport drafts many seeded waves and never sees Thrust, and the same
  seeds on desktop do.
- Saves: nothing persisted refers to Phase Rounds today; check. If anything
  does (stats, missions, the codex later), old values must still load.

### M5. Fair on phones

Playtest: "On mobile it felt really, really hard on the levels with two lines
of enemies on the left and right. Maybe those enemies are partly off screen,
and there's a bit more room between you and the enemies. A laptop window has
that extra room, which helps."

That is the `pillars` formation shape (`pillarSlots` in
`src/logic/formation.js`): on a tall, narrow screen the two columns reach far
down toward the ship and pinch it from both sides.

- On every screen, guarantee room to react: the lowest formation slot sits at
  least 45% of the playfield height above the ship (all four shapes, plus the
  M3 squads). On portrait phones, pillars get shorter and wider (2 columns per
  side, fewer rows) and sit at the very edges; letting them start partly above
  or beside the visible edge and slide into view as enemies die is a good
  option if it reads clearly.
- Scale simultaneous shooters and divers to the playfield width, so a phone
  doesn't face a desktop's bullet density in a third of the width.
- Add `?shape=<grid|wedge|pillars|stagger>` to force a formation shape, list
  it in `README.md`, and add an e2e at 390×844 and 844×390 that loads each
  shape at wave 12 and checks the gap between the lowest enemy and the ship.
- Screenshot the pillars wave at 390×844 before and after and look at both.

### M6. A nicer wave end and a soundtrack that's great

Playtest: "When a level ends it makes a kind of terrible ping noise. It's not
crazy high pitched, but it doesn't sound great." And: "The music's good, but I
want it to be great. It feels kind of plain and not varied."

Split this into three worker tasks.

**Task 1: sound effects that sound the same every time, and a better wave
end.** Every jsfxr sound is made with `sfxr.generate(...)` at load
(`src/audio/Sfx.js`), which randomizes its parameters, so the sounds change on
every page load and some come out shrill. Pin every sound effect to fixed,
hand-tuned jsfxr parameters (JSON objects in a data module, played with
`sfxr.toWave(params)`; see `docs/jsfxr-README.md`), so each one is the same
every time. Then replace whatever plays at wave end (the `waveClear` sting in
`src/logic/soundtrack.js`, a bright triangle root-fifth-octave, and the
`waveStart`/`upgradePick` blips around it) with something warm and low: e.g. a
short two-chord pad swell with a soft low-passed pluck, nothing much above
2.5 kHz, a 30 ms or slower attack, quieter than an enemy kill. Unit test that
the parameters are fixed (two generations are identical).

**Task 2: a richer music engine.** Give the synth more to work with, all in
Web Audio code: chord progressions with the bass following the chords,
detuned/unison voices and filter envelopes, a reverb (a convolver with a
generated impulse) and a tempo-synced delay on a send bus, a gentle master
compressor, pads ducking on the kick, small humanized timing and velocity,
and swing per track. Reuse nodes and stop and disconnect finished ones, so the
perf spec still passes.

**Task 3: arrangements and finish.**
- Each sector and boss theme gets at least 4 distinct sections (intro, A, B,
  breakdown or bridge, A′ with a key lift or a new variation) over at least
  64 bars before any exact repeat, a chord progression under every section, 2
  or 3 hook variants plus a countermelody, and at least 3 drum patterns
  (verse, chorus, half-time breakdown, fills). Variations are seeded per wave,
  so a long run doesn't keep hearing the same 8 bars.
- The music follows the play: tension when several enemies are diving or only
  a few are left (filter opens, hats double), a short breakdown on wave clear,
  a build into the boss WARNING. The menu and game-over music get the same
  care. M8's new bosses get their own themes in this style.
- Stings (wave clear, new best, game over, boss warning, boss victory) duck
  the music for their length and bring it back smoothly (left rough in v4).
- A short low-pass "muffle" on the music while paused or in Settings, lifted
  on resume.
- The Emerald sector's grid motif scrolls slowly again, done cheaply enough
  that the perf spec still passes (v4 left it static because a scrolling
  TileSprite cost a frame).
- **Checks, since you can't listen:** unit tests on the arrangement data (no
  exact 8-bar repeat within 64 bars, at least 2 chords per section, at least 3
  drum patterns per track); an e2e that renders 20 s of every track and the new
  wave-end sting with an `OfflineAudioContext` in the page and checks no
  clipping (peak under 0.9), an even loudness band across tracks, and the
  sting's brightness (spectral centroid) under a limit.
- Update the DESIGN "Soundtrack (what to listen for)" section track by track,
  so the morning playtest knows what to listen for.
- Checkpoint after this milestone: full suite.

### M7. Harder enemy types

Playtest: "Maybe some new enemy types that are harder." Add at least three of
these (four if time allows), mixed in from mid waves and more common later,
each with its own look, death effect, sound, first-meeting callout (v4-M7)
and How to Play line. They push the hue rule and the player's reflexes.
- **BINARY**: a linked magenta + cyan pair joined by a thin beam. Kill both
  within 1.5 s or the dead one rebuilds.
- **BASTION**: an outer shell in one hue (3 HP) over a core of the other hue
  (3 HP): you have to flip mid-kill. Slow, soaks bullets, shields what's
  behind it.
- **LANCER**: fast and thin. Stops, shows a 0.5 s line telegraph, then charges
  along it at high speed.
- **WEAVER**: fires slow sine-wave bullet curtains that always leave a gap.

First seen around waves 7, 9 and 12, then in the type mix with rising weight
(scaled by M3's HP curve). Add their ids to the met-enemy list so callouts
and the M14 codex work. v4 saves keep their met list (the save-compat test).

### M8. Five new bosses, and boss fights with a sense of progress

Playtest: "It'd be cool to add another five bosses." The rotation today is
TWIN GATE (5), THE WARDEN (10), HIVE QUEEN (15), then a loop. Add five, each
with its own look, theme (M6 style), three phases with telegraphed attacks,
and a weak point you read by hue. Keep the concepts and keep them original;
refine the names if you like.

1. **ECLIPSE**: two orbs, magenta and cyan, orbiting a shared center. Only the
   orb in front takes damage; they swap every few seconds. Phase 3 merges them
   into one flickering core.
2. **THE LOOM**: stretches threads of slow bullets across the screen in both
   hues. A matching shot cuts a thread and opens a gap; the core is exposed
   while three or more threads are cut.
3. **MIRROR SENTINEL**: a crystal shield reflects wrong-hue shots back down as
   slow, dodgeable bullets; matching hits crack it. The shield's hue changes on
   a telegraph.
4. **COIL SERPENT**: a long segmented body winding across the screen,
   segments alternating hue. The head is the weak point and only takes damage
   once the segment behind it is broken; it speeds up as it shortens.
5. **THE CONDUCTOR**: its volleys land on the soundtrack's bar lines, shown by
   a visible metronome glow, and its shield changes hue every 2 bars. It must
   stay fair with the music muted: the glow carries the timing.

- New rotation: wave 5 TWIN GATE, 10 THE WARDEN, 15 HIVE QUEEN, 20 ECLIPSE,
  25 THE LOOM, 30 MIRROR SENTINEL, 35 COIL SERPENT, 40 THE CONDUCTOR; the loop
  starts at 45 ("TWIN GATE II"). Update the loop rule, the boss name cards
  and WARNING hints (v4-M6), `stats.bosses` (new ids added, old counts kept),
  and `?boss=`. Boss HP follows M3.
- **A sense of progress, for all eight bosses:** a health bar with pips at
  each phase, the boss's name above it (with the loop number from wave 45:
  "HIVE QUEEN II"). Each phase change gets a short beat: the boss flashes,
  roars (a generated sound), clears its own bullets, and the bar's next
  section lights up. No bullets during the beat; the Warden's gap telegraph
  still works; readable with Reduced Flashing.
- Fair on phones: every attack has a telegraph of at least 400 ms and a
  reachable safe spot at 390×844.
- One worker task per boss (or two small ones per task), then one for the bar.
  e2e per new boss: start it with `?boss=`, survive 20 s with `?god=1`, force
  each phase through a debug seam, check it advances; screenshot each boss at
  phone and desktop sizes.

### M9. Five new ships

Playtest: "Let's add five more ship types." There are four today (Whisper,
Wasp, Bulwark, Prism) at up to 400 shards, and long-time players have more
shards than things to buy. Add five, priced above Prism (about 600, 800,
1000, 1300 and 1600 shards), each with its own hull, stats, ability (Z / ✦ /
gamepad) and Ship Select preview. Touch steering is direct, so ships must
differ by more than speed. Keep these concepts, original names:

1. **LANCET**: slow, hard-hitting needle shots that pierce one enemy. Ability
   OVERCHARGE: 3 s of double damage.
2. **MOTH**: twin diagonal side guns plus a weak forward shot. Ability FLARE: a
   decoy that pulls the next dives toward it for 3 s.
3. **ANVIL**: heavy 2-damage shells, slow fire, 4 lives. Ability QUAKE: a
   shockwave that knocks the formation back up and stuns divers for 1.5 s.
4. **ECHO**: every 4th volley repeats as a ghost volley 150 ms later. Ability
   REWIND: snap back to where you were 2 s ago.
5. **HALO**: two orbiting satellites each block one enemy bullet (recharge
   6 s). Ability HUE NOVA: turns nearby enemy bullets into shards.

- Data in `ships.js` and `abilities.js`, never renaming the old four.
  `stats.ships` counts the new ships; old saves keep their ships, equipped
  ship and counts (save-compat test and e2e).
- The Hangar and Ship Select fit nine ships at all three sizes (pages or a
  scrolling row, keyboard and touch). How to Play and the tutorial's ability
  hint cover the new abilities.
- Checkpoint after this milestone: full suite.

### M10. Shots that feel good

Make firing and hitting satisfying without hurting readability.
- A small muzzle flash and a slight recoil kick on the ship for each volley.
- Enemies flash white for a frame or two when a matching shot lands, and
  squash a little; the last hit before a kill is punchier (bigger spark, a
  short pitch-up on the hit sound).
- A wrong-hue shot visibly glances off: it bounces away at an angle in the
  enemy's hue with a dull "tink", so the rule teaches itself (keep the chain
  rules as they are; this is feedback only; with Chromatic Mark it also
  leaves its mark pip).
- Kill sounds pitch up slightly as the chain grows, capped.
- All of it respects Reduced Flashing, Screen Shake and the particle cap, and
  stays inside the frame-time budget (the existing perf spec must still pass).

### M11. A ship that feels alive

- The ship banks (tilts a few degrees) toward the direction it moves and
  settles back, with a short thruster trail in its current hue that stretches
  with speed.
- Flipping hue plays a quick swirl on the hull and the trail changes color
  through the swirl, so a flip is visible from the corner of your eye.
- A soft shield shimmer during respawn invulnerability instead of plain
  blinking (keep it readable with Reduced Flashing).
- Each of the nine ships keeps its own look; Ship Select's preview uses the
  same banking and trail.

### M12. Readable in the busiest waves

In late waves with motifs, particles and many bullets (more of them after
M3), it's hard to see what can hurt you.
- Enemy bullets get a dark outline or core so they read against every sector's
  background motif and every particle color; player bullets stay clearly
  different.
- A diving enemy gives a short tell before it leaves formation (a glint or a
  brief wind-up), long enough to react, short enough to keep the pressure.
- Particles and background motifs dim slightly while enemy bullets are near
  the ship.
- Add an e2e check at wave 20 (phone and desktop) that samples enemy bullet
  pixels against their surroundings and asserts a minimum contrast, and keep
  the perf spec passing.
- Checkpoint after this milestone: full suite.

### M13. A run summary worth reading

Game Over shows a short recap that counts up: wave reached, kills by hue,
best chain, damage taken, upgrades taken this run (as small icons), shards
earned, and time played. A new best score gets its own fanfare (a sting plus a
short gold burst). Show progress toward the next thing to unlock in the Hangar
(e.g. "120 SHARDS TO LANCET"). Keep SHARE and RETRY reachable at every size;
add the run's ship and wave to the share text if not already there.

### M14. A codex of everything you've met

A CODEX screen reachable from the Title and How to Play: every enemy type
(including M7's), elite, boss (all eight) and run modifier, shown as a
silhouette with "???" until met (build on `metEnemies`), then drawn in its own
colors with its name, one line on how to beat it, and how many you've
destroyed. Bosses show your best kill time. Keyboard, touch and (after M16)
gamepad navigable; fits all three sizes. New save fields ride the current
format with defaults (AGENTS.md "Saves are sacred").

### M15. Race your best daily

The daily run is the same for everyone each day. Record the player's input
trace for their best daily run of the day (the save already keeps run data and
the daily seed is fixed), and on a replay of that day's daily show a
translucent ghost ship flying the recorded run, with a small "GHOST +1,240"
score difference in the HUD. The ghost never collides or scores. Store only
today's best trace and keep the save small (check the size); old traces are
dropped. A Settings toggle "DAILY GHOST ON/OFF". Unit-test the trace
record/replay determinism; e2e: play a short daily, replay it, see the ghost
move. Checkpoint after this milestone: full suite.

### M16. Gamepad support and remappable keys

- Standard gamepads work everywhere: left stick or d-pad moves, A fires (hold),
  X flips hue, B or Y uses the ability, Start pauses, and every menu is
  navigable with the d-pad and A/B. Use Phaser's gamepad plugin; check it in
  `docs/phaser-3.90.0.d.ts`.
- A CONTROLS screen in Settings to remap keyboard keys (move, fire, hue flip,
  ability, pause), saved, with a reset to defaults; no two actions on one key.
- How to Play and the tutorial show the player's actual bindings (keyboard or
  gamepad, whichever was used last).
- e2e: drive a gamepad through a stubbed `navigator.getGamepads`, and remap a
  key and use it in a run.

### M17. Menus that feel finished

- Screens change with a short transition (a quick hue wipe or fade) instead of
  a hard cut, under 250 ms, and input is ignored during it.
- Buttons have a hover and press state (scale and brightness) and a soft UI
  click sound; the focused button is obvious when using keys or a gamepad.
- The Title screen's attract demo shows off v5's features (banking ship, hit
  feedback, a boss bar, a new enemy) and the game's name pulses gently with
  the menu music.
- Fix any text that overflows or overlaps on any screen at any of the three
  sizes (screenshot every screen).

## Final QA (before the summary)

- Run the full suite (`"timeout": 3600`) and fix what fails.
- Play the whole loop with specs on desktop, phone and phone-landscape,
  including the tutorial, a late wave with squads, a boss fight start to
  finish (old and new bosses), each new ship, a daily with its ghost, a share,
  the codex and a gamepad run. Screenshot every screen and gameplay at all
  three sizes, look at each one, and fix what's wrong.
- Saves: a v4 save must load with nothing lost (`tests/saveCompat.test.js`
  and `tests/e2e/save-compat.json` pass). Then generate a populated
  `tests/fixtures/save-v5.json` from tonight's code (as `save-v4.json` was
  made from v4's) and extend the compat test to load it too, so v6 has to
  keep v5 saves working.
- Update `README.md` (new ships, bosses, enemies, upgrades, URL options).

## Pacing a long run

- This is a long run (17 milestones). That's fine: keep going until it's done.
- Hand reading, coding and screenshot-checking to subagents. Ask every
  subagent for a report under 250 words: what changed, the checks run and
  their result lines, anything left. Don't paste logs into your own context:
  read `tail` and `grep` of the log files.
- `PROGRESS.md` is your memory. If your context gets compacted, reread this
  file, `AGENTS.md` and `PROGRESS.md` first. Keep a short "where I am" line at
  the top of `PROGRESS.md` updated after every milestone.
- Report test results as they are. "All passing" means you just ran the whole
  suite and it passed; say which scope you ran (related specs or full suite).
- Never stop early. If something is blocked, follow the stuck rule and move on.

## When you're done

Put a "Morning summary (overnight-v5)" at the top of `PROGRESS.md`: what got
built, what to try first (the difficulty curve, the new bosses and ships, the
soundtrack), what's still rough, anything blocked, the measured boss fight
times, and 3 next ideas. Commit and push. Then open ONE pull request, and stop:

1. Write the PR description to `shots/pr-body.md`: a short summary, the
   milestones with one line each, how it was tested (the real suite counts you
   just ran), and what's still rough.
2. `gh pr create --base main --head overnight-v5 --title "HUEBREAKER v5: <a few
   words>" --body-file shots/pr-body.md`
3. Write the PR's URL at the end of the morning summary, commit and push.

Never merge the PR or do anything else on GitHub. If `gh pr create` fails or
is blocked, note it in the summary and stop; don't retry it another way. Don't
start new features after the summary.
