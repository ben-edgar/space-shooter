# space-shooter

An original arcade space shooter in the browser: one screen, the player's ship
moves along the bottom, enemy waves fly in formation and dive at the player.
The concept, twist and milestones are in `DESIGN.md`. It's a small game meant to
feel polished, to be played for fun and shared with friends.

## Keep it original

The genre is the inspiration, not any one game. Use our own name, ship and enemy
designs, sounds, and wave patterns. Never copy another game's name, characters,
art, music or levels.

## Tech (fixed: don't change it)

- Phaser 3.90.0, loaded globally from `vendor/phaser-3.90.0.min.js`. Use the
  Phaser **3** API.
- jsfxr for sound effects, loaded globally from `vendor/sfxr.js`. Generate sounds in code
  (`sfxr.generate("laserShoot")` etc.); see `docs/jsfxr-README.md`.
- Game code is ES modules in `src/`, entry `src/main.js`, loaded by `index.html`.
- No npm packages, no build step, no CDNs, no internet. Everything needed is in
  this repo. Don't install anything.
- Draw everything in code (shapes, Phaser graphics, particles, generated
  textures). There are no image or audio files.

**When unsure of a Phaser API, look it up, don't guess:**
`grep -n "methodName" docs/phaser-3.90.0.d.ts` has every class, method and
config option with its doc comment.

## Code layout

Small files by area: `src/main.js` (game config), `src/scenes/` (one file per
scene: title, game, game over), and modules for player, enemies, waves, effects
and audio. Keep game rules (wave layouts, dive paths, scoring, difficulty) in
plain modules under `src/logic/` that do not use Phaser, so they can be tested
in Node.

## Commands

- Tests: `node --test tests/` (Node's built-in runner, no packages).
- Screenshot: `scripts/shot.sh [query] [out.png] [wait_ms]`, for example
  `scripts/shot.sh "demo=1" shots/m3-demo.png 6000`. It prints `OK <path>`.
  Exit code 2 means the page threw JavaScript errors, which it prints: fix
  them before anything else. Then open the PNG with the read tool and look at it.
- Run it yourself: `python3 -m http.server 8080`, then http://localhost:8080.

## Required URL options (build these early)

- `?demo=1`: the game plays itself (the ship moves and fires on its own), like an
  arcade attract mode. Used for screenshots and as the title-screen background.
- `?scene=<Key>`: start directly in that scene (e.g. `?scene=GameOver`), so
  any screen can be screenshotted.

## Definition of done for every milestone

1. `node --test tests/` passes, with tests for any new `src/logic/` code.
2. `scripts/shot.sh` exits 0 for the screens the milestone touched.
3. You opened those screenshots and they show what the milestone promised.
4. `PROGRESS.md` has an entry: milestone, what was done, how it was checked,
   known issues.
5. A commit with a message naming the milestone. In this repo, committing after
   each finished milestone is expected without asking. Never push.

## Working as the main agent (orchestrator)

- Work through `DESIGN.md` milestones in order. Don't start extras until every
  milestone is done; polish beats new features.
- Build each milestone with the subagent chain worker → reviewer → worker. Give
  each subagent everything it needs in its task: the milestone text from
  `DESIGN.md`, the files to touch, and the definition of done above. Subagents
  remember nothing between tasks.
- Never run two subagents that edit the same file at the same time. Run at most
  4 subagents at once.
- Check each milestone against the definition of done yourself before moving on.
- Stuck rule: after 3 failed attempts at the same problem, write it up in
  `PROGRESS.md` under "Blocked", work around it or skip it, and move on.

## Working as a subagent

Do only the task you were given and report what you changed and how you checked
it. Don't start subagents of your own.

## Never

- Delete files (the safety rules block it). Overwrite them, or leave them and
  note it in `PROGRESS.md`.
- Edit `vendor/`, `docs/` or `scripts/shot.sh`.
- Push, rewrite git history, or install anything.
