# space-shooter (HUEBREAKER)

An original arcade space shooter in the browser. The player's ship moves along
the bottom, enemy waves fly in formation and dive at the player, and hue matching
is the core rule: enemies are magenta or cyan, and only a matching shot damages
them. The concept and design are in `DESIGN.md`. It's meant to feel polished,
to be played for fun and shared with friends, on desktop and on phones.

## Keep it original

The genre is the inspiration, not any one game. Use our own name, ship and enemy
designs, sounds, and wave patterns. Never copy another game's name, characters,
art, music or levels.

## Tech (fixed: don't change it)

- Phaser 3.90.0, loaded globally from `vendor/phaser-3.90.0.min.js`. Use the
  Phaser **3** API.
- jsfxr for sound effects, loaded globally from `vendor/sfxr.js`. Generate sounds
  in code (`sfxr.generate("laserShoot")` etc.); see `docs/jsfxr-README.md`.
- Game code is ES modules in `src/`, entry `src/main.js`, loaded by `index.html`.
- No npm packages, no build step, no CDNs, no internet. Everything needed is in
  this repo. Don't install anything.
- Draw everything in code (shapes, Phaser graphics, particles, generated
  textures). There are no image or audio files.

**When unsure of a Phaser API, look it up, don't guess:**
`grep -n "methodName" docs/phaser-3.90.0.d.ts` has every class, method and
config option with its doc comment. Never grep `vendor/`: it's minified, and one
match prints a huge line.

## Code layout

Small files by area: `src/main.js` (game config), `src/scenes/` (one file per
scene), `src/entities/`, `src/audio/`, `src/ui/`. Keep game rules and data
(waves, enemy stats, upgrades, prices, save format, scoring) in plain modules
under `src/logic/` that don't use Phaser, so they can be tested in Node.

Keep files under about 500 lines. When a file you're working on grows past
that, split it by responsibility in the same milestone.

Keep `window.game` (the Phaser game) exposed; the test tools rely on it.

## Commands

- Unit tests: `node --test tests/` (Node's built-in runner, no packages).
  Fast (under a second): run all of them whenever you test.
- Related e2e specs: `node scripts/related-specs.mjs --since <ref>` prints the
  specs related to what changed since `<ref>` (plus uncommitted files), with
  the reason for each on stderr, ready to pass to play.mjs:
  `node scripts/play.mjs $(node scripts/related-specs.mjs --since abc123)
  >shots/e2e-related.log 2>&1; tail -1 shots/e2e-related.log`. It's a
  heuristic: add any other spec you think could be affected. If it prints
  `FULL SUITE RECOMMENDED`, run the full suite instead.
- The full e2e suite (`tests/e2e/*.json`) takes 20+ minutes. pi kills a bash
  call with no `timeout` after 900 s, so always pass `"timeout": 3600` when
  you run it.
- Always redirect long test output to a log file and grep/read it instead of
  scrolling or re-running, e.g. `node scripts/play.mjs tests/e2e/*.json
  >shots/e2e.log 2>&1; tail -1 shots/e2e.log` then
  `grep -B2 -A8 FAIL shots/e2e.log` to inspect failures.
- Scratch files (logs, diagnostic specs, probe scripts) go in `shots/`, which
  git ignores; overwrite them instead of deleting. Never put a diagnostic spec
  in `tests/e2e/`: everything there runs in the full suite.
- Syntax check a file: `node --check src/path/file.js`. There is no linter in
  this repo; don't run `npx` anything.
- Input and UI tests: `node scripts/play.mjs tests/e2e/<spec>.json` (or several
  specs, or `tests/e2e/*.json`). It starts its own headless Chrome and server,
  sets the screen size, presses keys, taps and drags, reads game state and checks
  it. Run `node scripts/play.mjs --help` for the spec format, and copy from the
  existing specs in `tests/e2e/`. Exit codes: 0 pass, 1 a check failed, 2 the page
  threw JavaScript errors (fix those first), 3 the tool itself had a problem.
  Once the game scales to the screen, tap in game coordinates
  (`{"tap":{"gx":270,"gy":900}}`) or tap the object itself
  (`{"tapObject":"window.game.scene.getScene('Hangar').buyButton"}`), not CSS
  pixels. `{"resize":"phone-landscape"}` changes the screen size mid-spec. To
  prove a scene ended, use `waitForNotScene`, since a scene can keep running as
  another one's background.
- Screenshot: `scripts/shot.sh [query] [out.png] [wait_ms] [WxH]`, for example
  `scripts/shot.sh "demo=1" shots/m3-demo.png 6000 390x844`. It prints
  `OK <path>`; exit code 2 means JavaScript errors, which it prints. Then open the
  PNG with the read tool and look at it.
- Run it yourself: `python3 -m http.server 8080`, then http://localhost:8080.

`shots/` is ignored by git on purpose. Never `git add` it; screenshots are for
looking at, not committing.

## Saves are sacred (backward compatibility)

Players' shards, unlocks and settings live in their browser's localStorage
under `huebreaker.save.v2` (`src/logic/save.js`), and every version on the
website shares that key. Each new version must load every older save with
nothing lost: shards, high score, unlocked and equipped ships, permanent
upgrade tiers, cosmetics, settings, stats, missions and daily bests.

- Never change `SAVE_KEY`. Never rename or remove an id that a save stores
  (ships, perm tracks, cosmetics, bosses, enemy types, missions), and never
  lower a perm track's `maxTier`: `sanitize` drops unknown ids and clamps
  tiers, so a rename silently deletes something the player paid for. To
  retire something, keep its id loadable, or refund its shards in a migration.
- New fields ride the current format with per-field defaults (the v3/v4
  pattern). Bump `SAVE_VERSION` only when an existing field changes meaning,
  and then add a `migrateVn` with unit tests.
- `tests/saveCompat.test.js` loads `tests/fixtures/save-v4.json`, a populated
  save exactly as the live v4 game writes it. It must pass at every commit.
  Never edit the fixture or weaken that test to make it pass; fix the loader.
- An older version that loads a newer save must not overwrite it (`saveGame`
  refuses to write over a higher version). Keep it that way.

## URL options (keep them working, add more as needed)

- `?demo=1`: the game plays itself, like an arcade attract mode. Used for
  screenshots and as the title-screen background.
- `?scene=<Key>`: start directly in that scene, so any screen can be tested.
- Add more debug options whenever they make testing easier, e.g. `?wave=N`,
  `?seed=N` for deterministic randomness, or starting with currency or upgrades.
  List every option in `README.md`.

## Definition of done for every milestone

1. `node --test tests/` passes, with tests for any new `src/logic/` code.
2. Every input the milestone adds or changes (keys, taps, drags, buttons, menus)
   has a `tests/e2e/` spec that actually presses it and checks the result. Last
   time a "press Space to start" screen shipped where Space did nothing, because
   nothing pressed it. A screenshot is not an input test.
3. Tests pass at the right scope. The full e2e suite is too slow to run after
   every change, so:
   - **Every milestone commit:** all unit tests (`node --test tests/`) plus the
     related e2e specs (see Commands): every spec the milestone added or
     changed, everything `related-specs.mjs` picks, and any other spec that
     could even possibly be affected. When in doubt, include it.
   - **The full suite** (`node --test tests/` and
     `node scripts/play.mjs tests/e2e/*.json`) runs when `related-specs.mjs`
     says `FULL SUITE RECOMMENDED`, at the orchestrator's checkpoints (after
     every third milestone), and in Final QA before the pull request. Fix a
     checkpoint failure before the next milestone starts.
   - Workers run the related specs; the orchestrator runs checkpoints and the
     final suite. Reviewers don't run the full suite.
   If a change breaks an existing test or spec, change the test only when the
   behavior was meant to change (e.g. a new screen size or save format), and keep
   what it checks. Never delete or weaken a check just to make it pass.
4. You took screenshots of the screens the milestone touched, at desktop and
   phone sizes, opened them, and they show what the milestone promised. For
   anything that changes gameplay or the HUD, also screenshot a busy late wave
   on a phone (e.g. `scripts/shot.sh "scene=Game&wave=12&god=1&seed=3"
   shots/busy.png 9000 390x844`) and check that nothing overlaps the HUD.
5. `PROGRESS.md` has an entry (written by the orchestrator): milestone, what was
   done, how it was checked, known issues.
6. A commit naming the milestone, then `git push`. In this repo, committing and
   pushing the current feature branch after each finished milestone is expected
   without asking. Stage files by name (`git add src/x.js tests/x.test.js`),
   not whole folders, so a commit only holds its own milestone.

## Editing safely

- Read a file before you edit or rewrite it, every time. Prefer small edits over
  rewriting whole files; a rewrite last time silently dropped bullet collisions.
- Never throw away uncommitted work: no `git checkout <file>`, `git restore`,
  `git reset` or `git stash drop`. Commit before you start debugging ("wip" commits
  are fine), and remove debug code with an edit. Last time `git checkout` of one file wiped a whole
  milestone's work.
- If a command is blocked by the safety rules, take a different approach. Don't
  reword the same command to get past the block.
- Kill only processes you started, by PID. Never `pkill` or `killall`.

## Working as the main agent (orchestrator)

- Work through the milestones in order. Don't start extras until every milestone
  is done; polish beats new features.
- Build each milestone with the subagent chain worker → reviewer → worker. Give
  each subagent everything it needs in its task: the milestone text, the design
  details it needs, the files to touch, and the definition of done above.
  Subagents remember nothing between tasks.
- Split big milestones into several worker tasks rather than one huge one.
- Never run two subagents that edit the same file at the same time. Run at most
  4 subagents at once.
- You own `PROGRESS.md`; subagents don't edit it.
- Check each milestone against the definition of done yourself before moving on:
  run the suites and look at the screenshots, don't take a subagent's word for it.
- Stuck rule: after 3 failed attempts at the same problem, write it up in
  `PROGRESS.md` under "Blocked", work around it or skip it, and move on.

## Working as a subagent

- Do only the task you were given. Don't start subagents of your own, and don't
  edit `PROGRESS.md`.
- Report what you changed, which checks you ran and their actual output.
- Stay on your task. If a test fails for a reason outside it (a flaky test,
  timing, the test tools), try twice, then stop and report it back with what
  you found. The orchestrator decides what to do; don't spend hours on it.
- When you fix a reviewer's findings, check each claim against the code first.
  Reviewers are sometimes wrong; if a claim is wrong, say so and don't change the
  code for it.

## Never

- Delete files (the safety rules block it). Overwrite them, or leave them and
  note it in `PROGRESS.md`.
- Edit `vendor/`, `docs/` or `scripts/` (the test tools). You may add and edit
  specs in `tests/e2e/`. If a tool seems broken, note it in `PROGRESS.md` and work
  around it.
- Push to `main`, force-push, rewrite git history, merge pull requests, or install
  anything.
- Open a pull request except the one the overnight prompt's final step asks for.
