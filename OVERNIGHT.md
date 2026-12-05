# Overnight run: build the first version

You are running UNATTENDED overnight. Nobody can answer questions or approve
anything until morning. Make sensible decisions yourself, write down the
important ones in `PROGRESS.md`, and keep going. Follow `AGENTS.md` at all
times; it has the tech rules, the definition of done and how to use subagents.

Goal: by morning, a complete, polished first version of an original arcade
space shooter that is fun to play for a few minutes.

## Step 1: Write DESIGN.md (do this yourself, no subagents)

1. Come up with three different twists that would make this game feel fresh
   compared to a standard formation-and-diving space shooter. Each must be
   simple enough to build in one milestone and must change how the player plays,
   not just how it looks. Pick the one you think is most fun, and record all
   three and why you picked it.
2. Give the game an original name.
3. Write `DESIGN.md` with: name, one-paragraph pitch, the twist, controls
   (keyboard: arrows or A/D to move, Space to fire, P to pause, M to mute), the
   visual style (glowing neon shapes on a dark starfield, all drawn in code),
   and the milestones below, each with what "done" looks like on screen.
4. Commit: "Add design".

## Step 2: Build the milestones in order

Each milestone uses the subagent chain worker → reviewer → worker, then you
check it against the definition of done in `AGENTS.md`, update `PROGRESS.md`
and commit.

1. **Core**: game config, scenes (Title, Game, GameOver), `?scene=<Key>`,
   player ship that moves and fires, bullets, screen bounds.
2. **Formation**: enemies fly in and settle into a swaying formation; bullets
   destroy enemies; score on screen. Add `?demo=1` autopilot (ship follows
   targets and fires on its own).
3. **Diving**: enemies break off and dive along curved paths, fire back; the
   player has lives, gets hit, respawns; game over when out of lives. Dive paths
   are computed in `src/logic/` with tests.
4. **Waves and the twist**: wave progression with rising difficulty, a short
   "WAVE N" intro between waves, and the twist from `DESIGN.md`.
5. **Juice**: particle explosions, screen shake, hit flashes, a parallax
   starfield, sound effects from jsfxr for shooting, hits, explosions, player
   death and wave start; M mutes.
6. **Screens**: title screen with the game name over the demo autopilot running
   in the background and "Press Space"; game over screen with score and a high
   score saved in localStorage; P pauses.
7. **Polish pass**: screenshot every scene and the demo mode at a few moments.
   Fix anything that looks off: overlapping text, things off screen, ugly
   colors, too easy or too hard in the first wave. Write `README.md`: what the
   game is, how to play, how to run it locally.

## When you're done (or if you run out of ideas)

Put a "Morning summary" at the top of `PROGRESS.md`: what got built, how to
play it, what's still rough, anything blocked, and the 3 things you'd do next.
Commit it. Then stop. Do not start new features after the summary.
