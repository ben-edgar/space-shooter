# Overnight run 3: HUEBREAKER v3

You are running UNATTENDED overnight. Nobody can answer questions or approve
anything until morning. Make sensible decisions yourself, write the important
ones down in `PROGRESS.md`, and keep going. Follow `AGENTS.md` at all times:
it has the tech rules, the test tools, the definition of done, and how to use
subagents.

HUEBREAKER v2 is built, merged, and fun to play. Tonight: fix two problems found
by playing it, then make it deeper, harder and more polished across 12
milestones. This is a big, ambitious run; pace yourself and keep going. Read the top of `PROGRESS.md`, `README.md`
and `DESIGN.md` to learn what exists. Hue matching stays the core rule.

## Step 0: Branch

- Check `git branch --show-current` says `overnight-v3`. If not,
  `git switch -c overnight-v3`.
- `git push -u origin overnight-v3`, then `git push` after every milestone
  commit. Never push to `main`.

## Step 1: Design (do this yourself)

Add a short "v3" section to `DESIGN.md` with concrete numbers for everything
below. Numbers go in data tables in `src/logic/`. Commit and push: "v3 design".

## Step 2: Milestones, in order

Each one uses worker → reviewer → worker, adds unit tests and `tests/e2e/`
specs, and the whole suite must pass before the commit.

### M1. Fixes from playtesting (most important; do not move on until it works)

**a. Use the whole screen width.** On a laptop in fullscreen, the ship can only
use the middle third: all gameplay is locked to the 540-wide base column. The
playfield must be the full width of the canvas at every size: ship movement
(keyboard and touch), player and enemy bullets, formations, dive paths,
kamikazes, shard drops, the wing drone, the autopilot, and HUD placement (score
and lives toward the corners). Height stays as it is; menus can stay centered.
- Nowhere on screen may be a safe zone: enemies and their shots must reach the
  far left and right.
- Formations spread wider on wide screens, so the sides aren't empty.
- Scale ship speed on wide screens so crossing is not tedious: multiply by
  `min(2, sqrt(width / 540))`.
- Must survive a mid-run window resize or fullscreen toggle: nothing stranded
  off screen.
- e2e at "desktop" and "phone-landscape": hold left until the ship stops and
  check it is within 30 game pixels of the left edge; same for right. Same check
  with a touch drag. Check again after a `resize` step.

**b. No unfair shots from low on the screen.** The player only moves left and
right, so a shot fired near their height can't be dodged.
- No enemy of any type (current or new, including bosses) may fire from the
  bottom 10% of the playfield. One constant in `src/logic/`, used by every
  firing path.
- Aimed shots may be at most 60 degrees from straight down (a tunable
  constant). Steeper shots still sweep across the screen and must be dodged,
  but nothing comes in nearly sideways, which matters more now that the screen
  is wide. Shots aimed past the limit get clamped to it, not skipped.
- Unit tests for both rules, and a spec that runs several waves with `?seed=`
  and `?god=1`, records where every enemy bullet was created and its velocity,
  and fails if any breaks a rule.

**c. Fix the flaky test.** The phone playthrough spec in
`tests/e2e/playthrough.json` fails more often than it passes: a `waitFor` for 12
or more active enemies times out after 25 s. Find the real cause. If it's a game
bug, fix the game. Don't just raise the timeout. Run it 5 times in a row; all
must pass.

### M2. Split the big files

`src/scenes/Game.js` is about 1550 lines and `src/entities/Enemies.js` about 900.
Split them by responsibility into files under about 400 lines each. No behavior
changes: all tests and specs pass before and after, without editing what they
check. Do this before adding more features.

### M3. Deeper run upgrades

The pick-1-of-3 cards are the heart of a run; make every wave's choice matter.
- Grow the pool to at least 30 upgrades, so two runs feel different.
- Levels: picking a card you already own levels it up (I → II → III, shown on
  the card), with a clear stat jump each level.
- Evolutions: at least 4 pairs of upgrades that, when both reach level III,
  offer a special evolved card on the next pick (e.g. spread shot + piercing
  becomes something new). Show "evolves with X" on cards.
- Tradeoff cards: a few "cursed" picks with a big upside and a real downside.
- Rarity odds improve as waves go up.
- Reroll (costs shards, price rises each use in a run) and lock one card to
  keep it for the next pick.
- A small in-run panel (pause menu) showing your current build.

### M4. Ship abilities

Each ship gets an active ability on a cooldown, with its own key (E or C on
desktop) and a touch button, plus a cooldown ring on the HUD. Make each fit its
ship, e.g. a short dash with invulnerability frames, a screen-clearing hue
pulse, a temporary shield, a burst of alternating-hue shots. Abilities can be
upgraded in the Hangar. The demo autopilot uses them too.

### M5. New enemy types

At least 3 more types that push hue play: one that switches hue on a visible
timer, a shielded escort that protects a neighbor until it's destroyed, and one
that drops slow mines that drift down. Also elite versions of existing types
(rarer, glowing outline, more hp, more shards) from wave 10. Mixed into waves as
data, with tests.

### M6. Boss fights

Every 5th wave is a boss. At least 3 distinct bosses that rotate, each drawn in
code with its own shape and attack pattern. All use the hue rule in an
interesting way: e.g. a shield that cycles magenta/cyan, side parts of different
hues that must be destroyed first, a core that swaps hue with a visible warning.
Health bar, warning intro, telegraphed attacks that are always dodgeable by
moving left and right, a big death effect, and a shard payout. `?wave=5`, `10`,
`15` reach each one.

### M7. Hue chain

Reward skillful hue play. Consecutive kills without a wrong-hue hit or a missed
shot build a chain that multiplies score and shard drop chance; show it clearly
with a rising pitch and a visual flourish. Define exactly what breaks it, and
make sure spread shot, piercing, the drone and the Prism ship's alternating gun
don't break it unfairly. Show best chain on Game Over.

### M8. Endless variety

Difficulty currently stops rising at wave 7. Make later waves stay interesting:
a sector every 5 waves with its own background colors and starfield; at least 3
new formation shapes and 2 new dive patterns; slow continued difficulty growth
with sensible caps; and from wave 8, occasional wave modifiers announced on the
wave card (e.g. faster dives, mirrored hues, a shard-rich wave).

### M9. Music and sound

No audio files and no libraries: synthesize with the Web Audio API in code.
Original, loopable tracks for menus, gameplay and boss fights, with a layer that
builds as the hue chain rises. Separate music and effects volume sliders in
Settings, saved; M mutes both. Audio starts only after a user gesture, stops
when the tab is hidden, and never stacks two tracks.

### M10. Missions and daily run

- Missions: always 3 active (e.g. "reach wave 8 with Wasp", "chain 25",
  "beat a boss without being hit"), with shard rewards, shown in the Hangar
  and on Game Over when completed, then replaced.
- Daily run: one seed per day from the date, a fixed ship, its own best score
  saved per day, reached from the Title.
- A stats screen: runs, best wave, bosses beaten, favorite ship, best chain.

### M11. First-run experience and accessibility

- A short first-run tutorial in the first wave (move, shoot, flip hue to match)
  that only shows once, can be replayed from How to play, and works with touch.
- Colorblind support: a setting that adds shape marks to magenta vs cyan (enemies,
  bullets, the ship and HUD) so hue is never color-only.
- Settings for reduced flashing and screen shake strength. All saved.

### M12. Feel and performance

- Juice: brief hit-stop on big kills, damage numbers on tanks and bosses, a low-
  life warning, a satisfying wave-clear and boss-kill moment.
- Performance: busy late waves (wave 20+, many bullets and particles) must hold
  a smooth frame rate on a phone-sized screen. Add an `?fps=1` overlay, measure
  frame time in a spec at wave 20 with spread + drone, and pool or cap anything
  that gets created every frame.
- A difficulty pass: tune waves 1–25 so wave 1–3 stay easy, bosses are a real
  test, and a good player dies somewhere around wave 15–25.

## Final QA (before the summary)

Play the whole loop with specs on desktop, phone and phone-landscape, including a
boss kill. Screenshot every screen and gameplay at all three sizes, look at each
one, and fix what's wrong. Old saves from v2 must load with nothing lost. Update
`README.md`.

## Pacing a long run

- Hand reading, coding and screenshot-checking to subagents and ask for short
  reports.
- `PROGRESS.md` is your memory. If your context gets compacted, reread this file,
  `AGENTS.md` and `PROGRESS.md` first.
- Report test results as they are. "All passing" means you just ran the whole
  suite and it passed.
- Never stop early. If something is blocked, follow the stuck rule and move on.

## When you're done

Put a "Morning summary (overnight-v3)" at the top of `PROGRESS.md`: what got
built, what to try first, what's still rough, anything blocked, and 3 next ideas.
Commit, push, and stop. Don't open a pull request and don't start new features.
