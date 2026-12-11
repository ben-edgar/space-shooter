# Overnight run 6: HUEBREAKER v6

You are running UNATTENDED overnight. Nobody can answer questions or approve
anything until morning. Make sensible decisions yourself, write the important
ones down in `PROGRESS.md`, and keep going. Follow `AGENTS.md` at all times:
it has the tech rules, the test tools, the definition of done, how to use
subagents, and the save rules ("Saves are sacred").

HUEBREAKER v5 is built, merged, and live. You are the only one who writes the
game's code (see "Who writes the code" in `README.md`). Tonight, in this order:

1. Stop older versions on the website from wiping v5 progress (M1). This is
   the most important thing tonight: players are losing ships they paid for.
2. Fix six bugs found in review (M2, M3).
3. Two features cut from v5 for time: race your best daily (M4), and gamepad
   support with remappable keys (M5).

Read the top of `PROGRESS.md`, `README.md` and `DESIGN.md` to learn what
exists, and build on what is there instead of redoing it. Hue matching stays
the core rule.

## Rules for every milestone tonight

- **Saves are sacred.** Follow `AGENTS.md` "Saves are sacred". M1 adds a
  second storage key on purpose; that is the one exception to "no new save
  key" tonight, and `SAVE_KEY` itself never changes. `tests/saveCompat.test.js`
  must load both `save-v4.json` and `save-v5.json` with nothing lost at every
  commit.
- **Test scope** (`AGENTS.md` definition of done, item 3): each milestone
  runs all unit tests plus the related e2e specs, generously chosen. The
  orchestrator runs the full suite at the checkpoints after M2 and M4, and in
  Final QA. Always give a full-suite bash call `"timeout": 3600`.
- **Phones count as much as desktop.** Check every change at 390×844 as well
  as desktop and phone-landscape.
- **Every new sound** respects the MUSIC and SFX sliders and mute, and every
  new flash respects Reduced Flashing.
- **Original only**: our own names, looks, sounds and patterns (see `AGENTS.md`).
- Big milestones (M1, M4, M5) get split into several worker tasks; each task
  still goes worker → reviewer → worker.

## Step 0: Branch and baseline

- Check `git branch --show-current` says `overnight-v6`. If not,
  `git switch overnight-v6` (it already exists on origin).
- `git push -u origin overnight-v6`, then `git push` after every milestone
  commit. Never push to `main`.
- Run the full suite once as a baseline (`node --test tests/` and the full
  e2e suite, `"timeout": 3600`) and write the result in `PROGRESS.md`, so you
  know about any failure that was there before tonight.

## Step 1: Design (do this yourself)

Add a "v6" section to `DESIGN.md` with the save backup format and merge
rules (M1), the ghost trace format and its size budget (M4), and the default
key and gamepad bindings (M5). Numbers and text go in data tables in
`src/logic/`. Commit and push: "v6 design".

## Step 2: Milestones, in order

Each one uses worker → reviewer → worker, adds unit tests and `tests/e2e/`
specs, and its tests must pass (at the scope above) before the commit. Each
bug fix needs a unit test or e2e spec that fails before the fix and passes
after; update any existing check that asserted the buggy behavior.

### M1. Older versions must not wipe newer progress

The website plays every version (v1 to v5, soon v6) on one origin, and they
all share `huebreaker.save.v2`. v5 added fields without bumping
`SAVE_VERSION`, so v4 (and v3) read a v5 save as their own: their `sanitize()`
keeps only the fields they know, and their next save writes that back. A
review proved it with v4's code: play v5, then finish a run, change a setting
or buy something in v4, then open v5 again, and these are gone:

- `unlockedShips` loses LANCET, MOTH, ANVIL, ECHO and HALO (5,300 shards of
  ships; the shards stay spent), and `equippedShip` resets to Whisper.
- `metEnemies` loses binary, bastion, lancer and weaver; `metBosses`,
  `metModifiers`, `bossBestTimes` and every `kills` count reset to empty.
- `stats.bosses` for the five new bosses and `stats.ships` for the five new
  ships go to zero.

Older versions can't be changed, so the newest version has to protect itself:

- **A backup key.** Every time the game saves, also write the full save to a
  second key that older versions never touch, e.g. `huebreaker.save.backup`
  (same JSON). `SAVE_KEY` stays exactly as it is, and the main key is still
  written exactly as today, so older versions keep working.
- **Merge on load.** When loading, read both keys and merge them, so anything
  an older version dropped comes back:
  - union of `unlockedShips`, `ownedCosmetics`, `metEnemies`, `metBosses`,
    `metModifiers`, missions done, and any other "owned" or "met" list;
  - per-id maximum for kill counts, stats counters and perm tiers;
  - per-id minimum for `bossBestTimes`;
  - `equippedShip`: if the main key shows the starter ship but the backup's
    ship is still unlocked after the merge, restore the backup's choice;
  - shards, high score and settings come from the main key, because an
    older version may have legitimately spent shards or changed a setting
    since the backup was written. Note this rule in DESIGN.
  - A missing, empty or corrupt backup is simply ignored; a corrupt main key
    with a good backup loads the backup.
- Keep the merge pure (`src/logic/`) with unit tests for each rule above, and
  build a test that reproduces the review: load `save-v5.json`, run it through
  a copy of v4's `sanitize` (take it from git, commit `acb0d6e`, into a test
  fixture module; don't import old code from the live tree), then check the
  merge with the backup restores every field listed above.
- e2e: seed both keys as a v4 session would leave them (main key stripped,
  backup full) and check Hangar, Ship Select and the Codex show the five new
  ships, the equipped ship, the met lists and the kill counts.
- This also protects v6's own new fields (M4, M5) from v5, which drops
  unknown fields the same way. Data a v4 session already wiped before tonight
  can't come back; say so in the morning summary.

### M2. Four pause and menu bugs (fix all four before moving on)

**a. Pausing in a new boss fight fires a burst of shots on resume.** In
`src/scenes/game/pause.js` (around line 421), the pause bookkeeping shifts
only the v3/v4 boss timers. The v5 bosses' attack clocks are never shifted:
COIL SERPENT `nextFanAt`/`nextSpitAt` (`bossCoil.js`), MIRROR SENTINEL
`nextFanAt` (`bossMirror.js`), ECLIPSE `nextDuelAt`/`nextBurstAt`/
`nextPulseAt` (`bossEclipse.js`), THE LOOM `nextPulseAt`/`nextShuttleAt` plus
each thread's `regrowAt`/`reweaveAt` (`bossLoom.js`), and check THE CONDUCTOR
and any other v5 timer the same way. Each attack catches up one interval per
frame, so after a 30 s pause COIL SERPENT fired 24 aimed shots in about 0.2 s.
Auto-pause on hide makes this common on phones. Shift every one of them, and
add a test that walks every boss kind's state for timestamp keys so a new
boss can't miss this again.

**b. Opening the Codex from How To Play kills the Title's attract backdrop.**
`src/scenes/Codex.js` (around line 260) stops `Game` whenever it's running.
From Title → How To Play → Codex, that `Game` is the Title's attract demo, so
closing back to the Title leaves it with no backdrop. Only stop `Game` when
the Codex isn't opened over How To Play from the Title (or relaunch the attract
when the Title resumes). e2e: Title → How To Play → Codex → back → back, the
attract is running.

**c. Boss best times count time spent paused.** `scene.bossFightStartMs`
(`src/scenes/game/boss.js`, read in `src/scenes/game/codex.js`) isn't in the
pause bookkeeping, so a pause during a boss inflates the recorded best time,
and best times only improve, so it sticks. Shift it with the other timestamps.

**d. Quit to Hangar can bank a run and then keep playing it.** In
`pause.js` `quitToHangar` (around line 299), the run is marked banked,
resumed and saved before `changeScene`. If the transition lock is held (about
160 ms after an overlay opened, e.g. Settings just closed), `changeScene`
returns false and the run carries on unpaused; its eventual Game Over banks
the shards and score a second time. Only bank once the scene change is
accepted (or retry the change once the lock frees), and never bank twice.

### M3. Two placement bugs

**e. A pinch-zoomed website page puts the game one header too low.** v5's
`src/logic/viewport.js` (around line 97) uses the parent page's visual
viewport offsets when the parent is zoomed, assuming the frame fills the whole
parent page. On the website the frame sits below a header bar, so with the
page pinch-zoomed the game sits about one header-height too low and its
bottom is cut off. Measure where the frame sits in the parent (the frame
element's rect in the parent, when same-origin and readable) and subtract it,
still treating hostile or unreadable values as absent and a cross-origin
parent as unframed. Unit tests: zoomed + panned parent with the frame at
top 0 and at top 56.

**f. A diver's target can go stale.** If the formation rotates while a diver
is in its pre-dive tell, its `targetX` is computed before the rotation and
the dive aims at where the player used to be (noted in v5's known issues).
Recompute the target at launch. Unit test on the dive logic.

### M4. Race your best daily

The daily run is the same for everyone each day. Record the player's input
trace for their best daily run of the day (the daily seed is fixed), and on a
replay of that day's daily show a translucent ghost ship flying the recorded
run, with a small "GHOST +1,240" score difference in the HUD. The ghost never
collides or scores. Store only today's best trace, keep it small (measure it
and set a budget in DESIGN), and drop old traces. A Settings toggle "DAILY
GHOST ON/OFF". It rides the save with per-field defaults and is covered by
M1's backup. Unit-test that recording and replaying a trace is deterministic;
e2e: play a short daily, replay it, see the ghost move. Checkpoint after this
milestone: full suite.

### M5. Gamepad support and remappable keys

- Standard gamepads work everywhere: left stick or d-pad moves, A fires
  (hold), X flips hue, B or Y uses the ability, Start pauses, and every menu
  (Codex and the paged Hangar/Ship Select included) is navigable with the
  d-pad and A/B, with the focused button obvious. Use Phaser's gamepad plugin;
  check it in `docs/phaser-3.90.0.d.ts`.
- A CONTROLS screen in Settings to remap keyboard keys (move, fire, hue flip,
  ability, pause), saved, with a reset to defaults; no two actions on one key.
  Pause-menu keys must still never count as a tutorial skip (v5-M1b).
- How to Play and the tutorial show the player's actual bindings (keyboard or
  gamepad, whichever was used last).
- e2e: drive a gamepad through a stubbed `navigator.getGamepads`, and remap a
  key and use it in a run.

## Final QA (before the summary)

- Run the full suite (`"timeout": 3600`) and fix what fails. v5's timing
  specs flaked under load; if one fails, rerun it alone, and if it is a real
  timing assumption in the spec (not the game), make the wait robust.
- Play the whole loop with specs on desktop, phone and phone-landscape:
  the tutorial, a late wave, a pause and resume in each new boss fight, a
  daily with its ghost, a gamepad run, a remapped key, the codex. Screenshot
  every screen at all three sizes, look at each one, and fix what's wrong.
- Saves: v4 and v5 saves load with nothing lost; M1's v4-wipe test passes.
  Generate a populated `tests/fixtures/save-v6.json` from tonight's code and
  extend the compat test to load it too.
- Update `README.md` (controls, gamepad, ghost, URL options).

## Pacing a long run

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

Put a "Morning summary (overnight-v6)" at the top of `PROGRESS.md`: what got
built, what to try first (an older version then v6 to see the save come
back, a daily with its ghost, a gamepad), what's still rough, anything
blocked, and 3 next ideas. Commit and push. Then open ONE pull request, and
stop:

1. Write the PR description to `shots/pr-body.md`: a short summary, the
   milestones with one line each, how it was tested (the real suite counts you
   just ran), and what's still rough.
2. `gh pr create --base main --head overnight-v6 --title "HUEBREAKER v6: <a few
   words>" --body-file shots/pr-body.md`
3. Write the PR's URL at the end of the morning summary, commit and push.

Never merge the PR or do anything else on GitHub. If `gh pr create` fails or
is blocked, note it in the summary and stop; don't retry it another way. Don't
start new features after the summary.
