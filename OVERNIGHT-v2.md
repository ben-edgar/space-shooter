# Overnight run 2: HUEBREAKER v2

You are running UNATTENDED overnight. Nobody can answer questions or approve
anything until morning. Make sensible decisions yourself, write the important
ones down in `PROGRESS.md`, and keep going. Follow `AGENTS.md` at all times:
it has the tech rules, the test tools, the definition of done, and how to use
subagents.

Last night you built HUEBREAKER v1 in under two hours, and it was great. The one
bug that slipped through (Space did nothing on the Title screen) happened
because nothing ever pressed a key. You now have `scripts/play.mjs`, which can
press keys, tap, drag, resize the screen and check results. Use it on every
milestone.

Tonight's goal is much bigger: turn HUEBREAKER into a game people come back to.
It should work on any screen size, on phones with touch, and have a reason to
play again: currency you keep, ships to unlock, a shop, and a fresh set of
upgrade choices every wave. Hue matching stays the core rule: every enemy is
magenta or cyan, and only a matching shot damages it.

## Step 0: Branch

- You should already be on the `overnight-v2` branch (check with
  `git branch --show-current`). If not, `git switch -c overnight-v2`.
- `git push -u origin overnight-v2` right away, then `git push` after every
  milestone commit. Never push to `main`.

## Step 1: Design (do this yourself, no subagents)

Add a "v2" section to `DESIGN.md` covering everything below in concrete terms:
the enemy roster, the run upgrade pool, the ship roster, permanent upgrades,
cosmetics, prices and drop rates, and how a new player's first few runs go.
Write the actual numbers (stats, costs, drop rates) as data tables in
`src/logic/` so they're easy to tune and test. Then commit and push: "v2 design".

Balance targets: the first ship unlock is affordable after about 3 runs; a run
for a new player lasts 3 to 6 minutes; wave 1 is easy for anyone.

## Step 2: Milestones, in order

Each milestone uses the worker → reviewer → worker chain, then you check it
against the definition of done in `AGENTS.md`, update `PROGRESS.md`, commit and
push. Every milestone adds or extends `tests/e2e/` specs for what it built, and
the whole suite (`node --test tests/` and `node scripts/play.mjs tests/e2e/*.json`)
must pass before each commit, so earlier features don't break.

1. **Any screen size.** Switch to `Phaser.Scale.EXPAND` with a portrait base
   size of 540×960: the base area is always fully visible and holds all gameplay
   and important UI; extra space on wider or taller screens shows starfield.
   Fullscreen toggle: F key plus a small on-screen button (Fullscreen only works
   from a user gesture). Rework the HUD so nothing clips at any size. Add debug
   URL options `?wave=N` (start at wave N) and `?seed=N` (deterministic
   randomness) for testing. e2e specs at the "small", "desktop", "phone" and
   "phone-landscape" viewports, with screenshots you look at.
2. **Touch controls.** When the device has touch: drag anywhere in the lower
   part of the screen to move (the ship follows your finger horizontally),
   auto-fire while touching, a big hue-flip button in a bottom corner where a
   thumb reaches, and a pause button. Tap to start on Title and Game Over.
   Show touch hints instead of keyboard hints on touch devices. Keyboard play
   must keep working exactly as before. e2e: a phone spec that taps to start,
   drags to move the ship and taps the flip button to change hue.
3. **Save system.** `src/logic/save.js`: one versioned save object in
   localStorage (currency, unlocked ships, permanent upgrades, owned and equipped
   cosmetics, high score, settings). Keep v1's existing high score. Survive
   missing, corrupt or old-version data without crashing. Unit tests for all of
   that; an e2e spec that seeds a save, reloads and checks it's still there.
4. **Enemy roster.** At least 5 enemy types that differ by shape and behavior,
   each spawning magenta or cyan: the basic diver, a sniper that hovers and aims
   at you, an armored tank that takes several hits and flashes when hit, a
   splitter that breaks into two small enemies when destroyed, and a kamikaze
   that dives straight and fast. Waves mix them, with tougher types appearing as
   waves go up. Stats and wave makeup are data in `src/logic/`, with tests.
5. **Upgrade choice every wave.** After each wave cleared, the game pauses and
   shows 3 random upgrade cards with rarities (common, rare, epic); pick one with
   1/2/3, arrows + Space, or a tap. A pool of at least 12 upgrades, including
   ones that play with hue: e.g. faster fire, spread shot, piercing shots, bullet
   speed, extra life, a one-hit shield, wrong-hue shots deal a little damage, a
   shockwave when you flip hue, a small helper drone. They stack within a run and
   reset next run. Selection logic in `src/logic/upgrades.js` with seeded tests.
6. **Currency.** Destroyed enemies sometimes drop shards (tougher enemies drop
   more). Fly over them to collect; anything left is pulled in at wave end.
   Shards are saved. The Game Over screen shows shards earned this run and your
   total.
7. **Ships.** At least 4 ship types with clearly different stats and feel, each
   drawn differently: a balanced starter, a fast fragile one, a slow armored one
   with a shield, and one whose shots alternate hues. Unlocked with shards. A
   ship select screen before each run.
8. **Hangar (the shop).** A Hangar scene between runs, reached from Title and
   Game Over, with tabs: Ships (unlock and choose), Upgrades (permanent bonuses
   in tiers with rising prices, e.g. start with +1 life), and Cosmetics (ship
   colors, bullet trails, explosion styles — looks only, usable from wave 1 once
   bought). Works fully with keyboard and with touch. Purchases are saved.
9. **Juice and feel.** Distinct death effects per enemy type, card reveal
   animations, a shard pickup sound and sparkle, score popups, and a balance pass
   over waves 1–15 and the economy against the targets in Step 1.
10. **Menus and settings.** Flow: Title → Hangar → ship select → Game → Game Over
    → Hangar or retry. A pause menu (resume, quit to Hangar), settings (sound
    volume, screen shake on/off), and a how-to-play screen that shows keyboard or
    touch controls depending on the device. Update `README.md`.
11. **Full playthrough QA.** Write e2e specs that play the whole loop on desktop
    and on a phone: start, survive a few waves with `?seed=`, pick upgrades, earn
    shards, die, buy something in the Hangar, reload the page and check the
    purchase is still there. Fix everything they find. Screenshot every screen at
    "phone" and "desktop" sizes and fix anything that looks off.

## Pacing a long run

This is a much bigger job than last night, so keep your own context lean:

- Hand the reading, coding and screenshot-checking to subagents, and ask them for
  short reports. Don't read big files yourself unless you need to.
- `PROGRESS.md` is your memory. Keep it current after every milestone: what's
  done, decisions made, what's next. If your context gets compacted, reread
  `OVERNIGHT-v2.md`, `AGENTS.md` and `PROGRESS.md` before doing anything else.
- Never stop early. If something is blocked, follow the stuck rule and move on to
  the next milestone.

## When you're done (or if you run out of ideas)

Put a "Morning summary" at the top of `PROGRESS.md`: what got built, how to play
it on desktop and on a phone, what's still rough, anything blocked, and the 3
things you'd do next. Commit, push the branch, and stop. Don't open a pull
request and don't start new features after the summary.
