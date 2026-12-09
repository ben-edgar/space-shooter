# Overnight run 5: HUEBREAKER v5

You are running UNATTENDED overnight. Nobody can answer questions or approve
anything until morning. Make sensible decisions yourself, write the important
ones down in `PROGRESS.md`, and keep going. Follow `AGENTS.md` at all times:
it has the tech rules, the test tools, the definition of done, and how to use
subagents.

HUEBREAKER v4 is built, merged, and live, and the morning playtest liked it.
You are the only one who writes the game's code (see "Who writes the code" in
`README.md`). Tonight: fix nine bugs found in review, then polish across 12
milestones so the game feels better in the hand, reads better in a busy wave,
and gives players more reasons to come back. Read the top of `PROGRESS.md`,
`README.md` and `DESIGN.md` to learn what exists (v3-M12 already added hit-stop,
damage numbers and boss death explosions; build on what is there instead of
redoing it). Hue matching stays the core rule.

## Step 0: Branch

- Check `git branch --show-current` says `overnight-v5`. If not,
  `git switch overnight-v5` (it already exists on origin).
- `git push -u origin overnight-v5`, then `git push` after every milestone
  commit. Never push to `main`.

## Step 1: Design (do this yourself)

Add a short "v5" section to `DESIGN.md` with concrete numbers and wording for
everything below (timings, sizes, colors, text). Numbers and text go in data
tables in `src/logic/`. Commit and push: "v5 design".

## Step 2: Milestones, in order

Each one uses worker → reviewer → worker, adds unit tests and `tests/e2e/`
specs, and the whole suite must pass before the commit.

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
sizes. Screenshot it with all enemies met.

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

### M3. Shots that feel good

Make firing and hitting satisfying without hurting readability.
- A small muzzle flash and a slight recoil kick on the ship for each volley.
- Enemies flash white for a frame or two when a matching shot lands, and
  squash a little; the last hit before a kill is punchier (bigger spark, a
  short pitch-up on the hit sound).
- A wrong-hue shot visibly glances off: it bounces away at an angle in the
  enemy's hue with a dull "tink", so the rule teaches itself (keep the chain
  rules as they are; this is feedback only).
- Kill sounds pitch up slightly as the chain grows, capped.
- All of it respects Reduced Flashing, Screen Shake and the particle cap, and
  stays inside the frame-time budget (the existing perf spec must still pass).

### M4. A ship that feels alive

- The ship banks (tilts a few degrees) toward the direction it moves and
  settles back, with a short thruster trail in its current hue that stretches
  with speed.
- Flipping hue plays a quick swirl on the hull and the trail changes color
  through the swirl, so a flip is visible from the corner of your eye.
- A soft shield shimmer during respawn invulnerability instead of plain
  blinking (keep it readable with Reduced Flashing).
- Each of the four ships keeps its own look; Ship Select's preview uses the
  same banking and trail.

### M5. Readable in the busiest waves

In late waves with motifs, particles and many bullets, it's hard to see what
can hurt you.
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

### M6. Bosses with a sense of progress

- Boss health bar with pips marking each phase, the boss's name above it.
- Each phase change gets a short beat: the boss flashes, roars (a generated
  sound), clears its own bullets on screen, and the bar's next section lights
  up. Readable with Reduced Flashing.
- On the loop (wave 20+), the bar shows the loop number ("HIVE QUEEN II").
- The fight stays fair: no bullets fired during the beat, and the Warden's gap
  telegraph still works.

### M7. A run summary worth reading

Game Over shows a short recap that counts up: wave reached, kills by hue,
best chain, damage taken, upgrades taken this run (as small icons), shards
earned, and time played. A new best score gets its own fanfare (a sting plus a
short gold burst). Show progress toward the next thing to unlock in the Hangar
(e.g. "120 SHARDS TO BULWARK"). Keep SHARE and RETRY reachable at every size;
add the run's ship and wave to the share text if not already there.

### M8. A codex of everything you've met

A CODEX screen reachable from the Title and How to Play: every enemy type,
elite, boss and run modifier, shown as a silhouette with "???" until met
(build on `metEnemies`), then drawn in its own colors with its name, one line
on how to beat it, and how many you've destroyed. Bosses show your best kill
time. Keyboard, touch and (after M10) gamepad navigable; fits all three sizes.

### M9. Race your best daily

The daily run is the same for everyone each day. Record the player's input
trace for their best daily run of the day (the save already keeps run data and
the daily seed is fixed), and on a replay of that day's daily show a
translucent ghost ship flying the recorded run, with a small "GHOST +1,240"
score difference in the HUD. The ghost never collides or scores. Store only
today's best trace and keep the save small (check the size); old traces are
dropped. A Settings toggle "DAILY GHOST ON/OFF". Unit-test the trace
record/replay determinism; e2e: play a short daily, replay it, see the ghost
move.

### M10. Gamepad support and remappable keys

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

### M11. Menus that feel finished

- Screens change with a short transition (a quick hue wipe or fade) instead of
  a hard cut, under 250 ms, and input is ignored during it.
- Buttons have a hover and press state (scale and brightness) and a soft UI
  click sound; the focused button is obvious when using keys or a gamepad.
- The Title screen's attract demo shows off v5's features (banking ship, hit
  feedback, a boss bar) and the game's name pulses gently with the menu music.
- Fix any text that overflows or overlaps on any screen at any of the three
  sizes (screenshot every screen).

### M12. Audio finish

- Stings (wave clear, new best, game over, boss warning, boss victory) duck the
  music for their length and bring it back smoothly (this was left rough in
  v4).
- The Emerald sector's grid motif scrolls slowly again, done cheaply enough
  that the perf spec still passes (v4 left it static because a scrolling
  TileSprite cost a frame).
- A short low-pass "muffle" on the music while paused or in Settings, lifted on
  resume.
- Respect the MUSIC and SFX sliders and mute everywhere, including the new
  sounds from M3, M6 and M11.

## Final QA (before the summary)

Play the whole loop with specs on desktop, phone and phone-landscape, including
the tutorial, a boss fight start to finish, a daily with its ghost, a share,
the codex and a gamepad run. Screenshot every screen and gameplay at all three
sizes, look at each one, and fix what's wrong. Saves from v4 must load with
nothing lost (add a migration only if the format changes). Update `README.md`.

## Pacing a long run

- Hand reading, coding and screenshot-checking to subagents and ask for short
  reports.
- `PROGRESS.md` is your memory. If your context gets compacted, reread this file,
  `AGENTS.md` and `PROGRESS.md` first.
- Report test results as they are. "All passing" means you just ran the whole
  suite and it passed.
- Never stop early. If something is blocked, follow the stuck rule and move on.

## When you're done

Put a "Morning summary (overnight-v5)" at the top of `PROGRESS.md`: what got
built, what to try first, what's still rough, anything blocked, and 3 next ideas.
Commit and push. Then open ONE pull request, and stop:

1. Write the PR description to `shots/pr-body.md`: a short summary, the
   milestones with one line each, how it was tested (the real suite counts you
   just ran), and what's still rough.
2. `gh pr create --base main --head overnight-v5 --title "HUEBREAKER v5: <a few
   words>" --body-file shots/pr-body.md`
3. Write the PR's URL at the end of the morning summary, commit and push.

Never merge the PR or do anything else on GitHub. If `gh pr create` fails or
is blocked, note it in the summary and stop; don't retry it another way. Don't
start new features after the summary.
