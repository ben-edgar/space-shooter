# HUEBREAKER

An original arcade space shooter. One screen: your ship rides the bottom edge
while waves of hue-locked drones sweep in, settle into a swaying formation and
dive at you. Your cannon fires two polarities — **magenta** and **cyan** — and
only a matching hue damages a drone. Flip your hue with one key and the whole
battle turns into a matching game played at 60 frames per second.

## Pitch

Every enemy is born magenta or cyan. Your bullets are one color at a time.
Wrong-hue shots pass straight through with a flicker of feedback — so you can
never just hold Space. You dodge dives, pick your targets, and snap your hue
under pressure. Short, punchy runs; one more try.

## The twist (and the two we didn't pick)

1. **Hue matching (PICKED).** Player toggles between magenta and cyan
   (key `X`, or `Shift`). Only matching-hue bullets damage an enemy; the other
   hue passes through with a spark. Enemy bullets are white and hurt either
   way. *Why it changes play:* every volley becomes a decision — move, aim and
   re-hue simultaneously. It makes target priority and positioning the skill,
   not reflexes alone, and it is fully readable on screen (color = rule).
2. **Cannon heat.** Firing builds heat; overheat locks the gun ~1.5 s.
   Encourages burst discipline instead of holding Space. Rejected: punishing
   the fire button mostly slows the game down rather than adding decisions.
3. **Scrap magnet.** Enemies drop scrap that vanishes fast; scoop it mid-dodge
   to build a combo multiplier. Rejected: fights with dodging for the same
   movement attention and adds drop/pickup bookkeeping for modest gain.

## Controls

| Key | Action |
|---|---|
| `←` `→` or `A` `D` | Move |
| `Space` | Fire (hold for auto-fire) |
| `X` or `Shift` | Flip hue (magenta ⇄ cyan) |
| `P` | Pause |
| `M` | Mute |

## Visual style

Glowing neon shapes on a dark starfield — everything drawn in code with Phaser
Graphics / generated textures: magenta `#ff2bd6`, cyan `#22e6ff`, white
enemy fire `#ffffff`, deep navy background `#05010f`. Parallax star layers,
particle explosions, screen shake, hit flashes. Monospace HUD. No image or
audio files; sounds are generated with jsfxr (`sfxr.generate(preset)`).

Canvas: 480×640.

## URL options

- `?demo=1` — attract-mode autopilot (ship tracks targets and fires on its own).
- `?scene=<Key>` — start directly in a scene (`Title`, `Game`, `GameOver`).
- Combine them, e.g. `?demo=1&scene=Title`.

## Milestones

Definition of done for **every** milestone: `node --test tests/` passes (with
tests for new `src/logic/` code), `scripts/shot.sh` exits 0 for the screens
touched, screenshots inspected, `PROGRESS.md` entry, and a commit.

### M1 — Core
Game config; scenes `Title`, `Game`, `GameOver` (stubs ok); `?scene=` works;
player ship moves within screen bounds and fires bullets upward that despawn
off-screen.
**Done looks like:** a screenshot of `?scene=Game` showing the neon ship at
the bottom and bullets in flight; no console errors on any scene.

### M2 — Formation
Enemies fly in along a path and settle into a grid formation that sways;
bullets destroy enemies with a small pop; score shows top-left; `?demo=1`
autopilot moves the ship under targets and fires.
**Done looks like:** demo screenshot mid-battle: formation of neon drones,
some holes punched in it, score > 0, ship beneath the action.

### M3 — Diving
Enemies break off and dive at the player along curved (bezier) paths and drop
fire; player has 3 lives, is knocked back and respawns with brief invulnerability;
losing the last life ends the run → `GameOver`. Dive path math, wave-free
spawn timing and scoring live in `src/logic/` with Node tests.
**Done looks like:** demo screenshot with at least one enemy mid-dive below
the formation and enemy bullets in flight; tests cover dive paths.

### M4 — Waves and the twist
Multiple waves with rising difficulty (more enemies, faster dives, more fire);
a "WAVE N" intro card between waves; **hue matching**: enemies spawn in both
hues, `X`/`Shift` flips the player's color, only matching bullets damage,
wrong-hue hits spark but pass. HUD shows the current hue.
**Done looks like:** demo screenshot showing both enemy hues, a matching and a
mismatching bullet interaction, and a WAVE intro; logic tests for hue rules.

### M5 — Juice
Particle explosions on kills, screen shake on player hit and big kills, hit
flashes on enemies, 2–3 layer parallax starfield, jsfxr sounds for shoot,
enemy hit, explosion, player death, wave start; `M` mutes.
**Done looks like:** demo screenshot with visible particles/explosion; audio
wired (silent in headless shots, verified in code).

### M6 — Screens
`Title`: game name + "PRESS SPACE" over the demo autopilot running behind;
`GameOver`: final score, high score persisted in `localStorage`, "SPACE to
retry"; `P` pauses with an overlay.
**Done looks like:** screenshots of Title (name + demo behind it) and GameOver
(score shown), pause overlay shot.

### M7 — Polish pass
Screenshot every scene and demo at several moments; fix overlaps, off-screen
elements, ugly colors, first-wave difficulty. Write `README.md` (what it is,
how to play, how to run).
**Done looks like:** all screenshots clean; README present; final summary in
`PROGRESS.md`.

---

# v2 — a game people come back to

Goal: currency you keep, ships to unlock, a Hangar shop, and fresh upgrade
choices every wave — while hue matching stays the core rule. Works on any
screen size with touch or keyboard. All numbers below live as plain data
tables in `src/logic/` (tunable and testable in Node).

## Balance targets

- A new player's run lasts **3–6 minutes** and reaches roughly **wave 4–6**.
- Wave 1 is trivially easy for anyone (the v1 2×4 all-magenta opener stays).
- The **first ship unlock (100 shards) is affordable after ~3 runs**: a new
  player banks ~25–40 shards per run.

## Run economy (shards)

Shards drop from destroyed enemies, are collected by flying over them (or
pulled in at wave end), and persist. Values per enemy type in
`src/logic/enemyTypes.js`; drop logic in `src/logic/economy.js`:

| Enemy | hp | points | drop chance | shard value |
|---|---|---|---|---|
| Diver (basic) | 1 | 10 | 30% | 1 |
| Splitling (from splitter) | 1 | 5 | 10% | 1 |
| Sniper (hovers, aims) | 2 | 25 | 40% | 2 |
| Kamikaze (fast straight dive) | 1 | 20 | 35% | 2 |
| Tank (armored) | 4 | 40 | 60% | 3 |
| Splitter (breaks into 2 splitlings) | 1 | 15 | 30% | 1 |

(M9 balance pass: drop chances and the late-wave type-mix caps were tuned so
the expected haul lands on the targets below — see `tests/balance.test.js`,
which pins the projection; no formation ever fields more than 8 snipers.)

Expected shards per run for a new player: ~53 kills through wave 4 ≈ **23–26**
(the all-kills bound; ramming kills drop nothing, so real runs land near the
low end). A skilled run reaching wave 10 banks ≈ **90–140**.
Three improving new-player runs (die at waves 4, 5, 6) bank ≈ **110** — the
Wasp (100) unlocks on about run 3.

## Enemy roster (data: `src/logic/enemyTypes.js`)

Every enemy spawns magenta or cyan per the wave's cyan ratio; only matching
shots hurt it. Behaviors differ by shape **and** movement:

1. **Diver** — triangle. The v1 formation diver: sways in formation, breaks
   off on bezier paths. First appearance: wave 1.
2. **Sniper** — diamond. Stays in the top formation area, never dives;
   every ~2.5 s fires one aimed white shot at the player. Wave 2+.
3. **Tank** — hexagon. Slow diver, 4 hp, flashes white on each non-fatal hit
   and speeds up slightly below half hp. Wave 3+.
4. **Splitter** — ring. On death splits into 2 **Splitlings** (small squares,
   1 hp, quick erratic dives). Wave 4+.
5. **Kamikaze** — arrow. Doesn't join the formation sway: dives immediately,
   fast and dead straight at the player's position at launch. Wave 5+.

Wave makeup is data (`waves.js` mixes types by wave); tougher types replace
basic divers gradually rather than only adding on top, so late waves stay
playable in a 4×8 grid.

## Run upgrades (data + draft: `src/logic/upgrades.js`)

After every cleared wave the game pauses and offers **3 random cards**;
pick with 1/2/3, arrows+Space, or tap. Rarities: common 60 / rare 30 /
epic 10 (weights, no duplicate within an offer, capped stacks). Upgrades
stack within a run and reset on death.

| # | Upgrade | Rarity | Max stacks | Effect |
|---|---|---|---|---|
| 1 | Rapid Fire | common | 5 | +18% fire rate per stack |
| 2 | Bullet Speed | common | 4 | +15% bullet speed per stack |
| 3 | Thrust | common | 3 | +12% move speed per stack |
| 4 | Magnet | common | 3 | +60% shard pickup radius per stack |
| 5 | Spread Shot | rare | 2 | +1 bullet per volley (fan), 2 total max |
| 6 | Phase Rounds | rare | 1 | wrong-hue shots deal 1 chip damage |
| 7 | Scavenger | rare | 3 | +10% shard drop chance per stack |
| 8 | Wealth | rare | 2 | +1 shard value on every drop per stack |
| 9 | Aegis | rare | 2 | one-hit shield, recharges after each wave |
| 10 | Homing Rounds | rare | 1 | bullets curve gently toward nearest matching-hue enemy |
| 11 | Piercing | epic | 2 | bullets pass through 1 extra enemy per stack |
| 12 | Extra Life | epic | 2 | +1 life immediately |
| 13 | Nova Flip | epic | 1 | flipping hue emits a shockwave: 1 damage to enemies within 140 px (any hue) |
| 14 | Wing Drone | epic | 1 | a drone follows you, firing matching-hue shots every 0.8 s |
| 15 | Overcharge | epic | 1 | all hits deal +1 damage (2 base) |

## Ships (data: `src/logic/ships.js`)

Different stats **and** drawing. Ship select screen before each run.

| Ship | Price | Speed | Lives | Fire cooldown | Damage | Special |
|---|---|---|---|---|---|---|
| Whisper (starter, balanced) | free | 260 | 3 | 200 ms | 1 | — |
| Wasp (fast fragile) | 100 | 350 | 2 | 160 ms | 1 | 40% smaller hitbox |
| Bulwark (slow armored) | 250 | 190 | 4 | 260 ms | 1 | starts with a 1-hit shield (Aegis rules) |
| Prism (hue-alternating) | 400 | 270 | 3 | 180 ms | 1 | shots alternate magenta/cyan per shot |

## Permanent upgrades (data: `src/logic/shop.js`)

Bought in the Hangar with shards, tiered with rising prices, kept forever.

| Track | Effect per tier | Max tiers | Prices |
|---|---|---|---|
| Hull | +1 starting life | 2 | 150, 400 |
| Precision | +8% fire rate (run start) | 3 | 100, 225, 450 |
| Magnetism | +20% pickup radius | 3 | 75, 175, 350 |
| Scavenger | +5% shard drop chance | 3 | 120, 275, 500 |

## Cosmetics (data: `src/logic/shop.js`) — looks only, from wave 1 once bought

- **Ship colors** (accent + trail tint), 6 styles: Neon (default, free),
  Amber 50, Lime 50, Ice 75, Coral 75, Void-white 150.
- **Bullet trails**, 4: Dot (default, free), Ribbon 60, Sparks 120, Plasma 200.
- **Explosion styles**, 4: Burst (default, free), Ring 80, Shatter 150, Supernova 250.

## Save format (data: `src/logic/save.js`)

One versioned object in localStorage key `huebreaker.save.v2`:

```json
{
  "version": 2,
  "shards": 0,
  "highScore": 0,
  "equippedShip": "whisper",
  "unlockedShips": ["whisper"],
  "perm": { "hull": 0, "precision": 0, "magnetism": 0, "scavenger": 0 },
  "ownedCosmetics": ["color.neon", "trail.dot", "boom.burst"],
  "equippedCosmetics": { "color": "color.neon", "trail": "trail.dot", "boom": "boom.burst" },
  "settings": { "volume": 0.8, "screenShake": true }
}
```

v1's `huebreaker.highscore` is read once and folded in, then left alone.
Missing/corrupt/old data degrades to a fresh save, never crashes.

## A new player's first runs

1. **Run 1:** wave 1 teaches hue matching (all magenta); dies around wave 3–4;
   sees the new upgrade cards; earns ~25 shards. Game Over points at the Hangar.
2. **Run 2:** buys Magnetism or Scavenger tier 1, or keeps saving; reaches wave 4–5.
3. **Run 3:** unlocks **Wasp** (100). The run loop now has a goal: ship +
   permanent tiers, then cosmetics for flair. Endless waves keep score the currency.

## Screen sizes, touch, controls (v2 interaction)

- Phaser `Scale.EXPAND`, portrait base **540×960**; all gameplay and important
  UI live inside the base area; extra space on wider/taller screens shows
  starfield only. Fullscreen via F key and an on-screen button (user gesture).
- Touch: drag lower screen to move (ship follows finger horizontally),
  auto-fire while touching, big hue-flip button bottom corner, pause button.
  Tap to start on Title and Game Over. Touch devices see touch hints.
- Keyboard keeps working exactly as in v1.
- Debug URLs added in v2: `?wave=N` (start at wave N), `?seed=N`
  (deterministic seeded RNG for dives, drops and upgrade drafts).
- Flow: Title → Hangar → ship select → Game → Game Over → Hangar or retry.
  Pause menu: resume / quit to Hangar. Settings: volume, screen shake.
  A how-to-play screen adapts hints to input device.
---

# v3 (overnight run 3)

Two playtest fixes first (full-screen-width playfield, fair enemy shots),
then depth: bigger upgrade drafts, ship abilities, new enemies, bosses,
a hue chain, endless variety, synthesized music, missions/daily/stats,
accessibility, and a feel/performance pass. The v3 numbers below are the
balance contract; data tables live in `src/logic/`.

## v3-M1: full-width playfield and fair shots

- **Playfield = full canvas width, every time.** The 540-wide "base column"
  stops constraining gameplay. A new pure module `src/logic/playfield.js`
  owns the playfield rect: width = canvas width, height = base height (960,
  centred as today). Ship, all bullets, formations, dives, kamikazes, shard
  drops, wing drone, autopilot and HUD use it. Menus and the upgrade-card
  screen stay centred in a 540-wide column (they are text, not play).
- **No safe zones:** enemies and their shots reach the far left/right edges
  (same 16 px margin as before). Formations spread wider on wide screens:
  column spacing stays **68 px**, `cols = clamp(baseCols, 4, floor(width/68))`
  where baseCols is the wave's column count (so an 8-col wave fills ≥544 px
  and a 1920 px screen fields up to 12 columns... no: the WAVE grid caps
  stays the difficulty contract; instead the formation is *centred* with
  spacing scaled: `spacing = 68 * min(2, sqrt(width/540))`, capped so the
  formation still fits its 4x8 max grid). Ship speed scales by
  `min(2, sqrt(width/540))` for keyboard and touch.
- HUD: score pinned to the **left** corner (x=16), lives to the **right**
  corner (right=width-16); hue swatch stays top-centre.
- **Resize:** on canvas resize, ship x clamps into the new playfield, the
  formation re-lays-out (targets shift by the rect delta), shards and the
  drone follow the rect, HUD re-pins, in-flight bullets clamp x. Nothing is
  stranded off screen. (v2's accepted quirks — parked kamikazes, mid-dive
  beziers — are fixed by re-projecting dive control points on resize.)
- **Fair shots** (new constants in `src/logic/fairShots.js`, pure + tested,
  used by EVERY firing path — enemies, bosses, later milestones):
  - `MIN_FIRE_Y_RATIO = 0.90`: no enemy of any kind fires from below 90% of
    playfield height (the player can't dodge shots from their own row).
    A firing enemy below the line has its muzzle clamped UP to the line.
  - `MAX_AIM_ANGLE_DEG = 60`: aimed shots are clamped to ≤60° from straight
    down (clamped, never skipped). Sweeps/radial patterns are exempt from
    the angle rule but never originate below the fire line.
- Flaky-spec fix: `tests/e2e/playthrough.json`'s 12-enemy wait timed out
  because of a real bug (found by M1c; fix lands with the milestone).

## v3-M2: file split

`src/scenes/Game.js` (~1550 lines) and `src/entities/Enemies.js` (~900) split
by responsibility into files under ~400 lines (e.g. `scenes/game/` helpers:
HUD, spawn, shards wiring; `entities/enemies/` behaviors). Zero behavior
changes; the suites must pass identically before and after.

## v3-M3: deeper run upgrades

- **Pool: 33 upgrades** (15 existing + 18 new). New ids: twinCannon,
  ricochet, slowField, heavyCaliber, greedy, frostRounds, berserk,
  thornBurst, luckyCharm, quickDraw, stormBarrel, shieldBattery,
  warpDrive, bloodOath (cursed), midasTouch (cursed), feverDream (cursed),
  kineticLeap, executor.
- **Levels I → II → III.** Every upgrade maxes at level 3 (replacing
  maxStacks). Per-level values are explicit steps in `src/logic/upgrades.js`
  (`levels: [v1, v2, v3]`); each level is a visible jump (e.g. Rapid Fire
  +18% → +40% → +70%). Cards show "Lv II" and the next-level stat.
- **Evolutions (4 pairs):** both at III ⇒ the evolved card enters the pool
  on the next draft (and only then).
  | Pair | Evolved | Effect |
  |---|---|---|
  | spread + piercing | **Prism Lance** | 3 bullets, pierce 3, +1 dmg per pierce |
  | phaseRounds + novaFlip | **Hue Storm** | wrong-hue hits chip 2; nova radius 2× |
  | wingDrone + overcharge | **Swarm Core** | 2 drones, drone shots +1 dmg |
  | magnet + scavenger | **Singularity** | pickup radius ×3; drops always |
  Cards read "evolves with X" (both partners).
- **Cursed cards** (epic, big upside / real downside): bloodOath
  (+70% fire rate, max lives 1 for the run), midasTouch (shards ×2, score
  ×0.5), feverDream (enemy bullets 30% slower, enemy fire rate +40%).
- **Rarity odds improve per wave:** weights common/rare/epic =
  `60 − min(20, wave)`, `30`, `10 + min(15, wave)` (wave 20+: 40/30/25).
- **Reroll & lock** on the card screen: REROLL costs `10 × 2^uses` shards
  in the run (10, 20, 40, 80, cap 80); LOCK (10 shards) keeps one offered
  card until the next pick screen. Both need shards; buttons + R/L keys.
- **Build panel:** the pause menu gains a BUILD section listing owned
  upgrades with levels and evolution progress.

## v3-M4: ship abilities (key E, touch button, HUD cooldown ring)

| Ship | Ability | Effect | Cooldown |
|---|---|---|---|
| Whisper | **Dash** | 240 px burst toward facing, 250 ms i-frames | 8 s |
| Wasp | **Hue Burst** | 12-shot alternating-hue fan | 10 s |
| Bulwark | **Aegis Wall** | 4 s invulnerable | 12 s |
| Prism | **Hue Pulse** | nova: 2 dmg to ALL current-hue enemies | 9 s |

- Key `E` (unused in v2); touch: round button bottom-LEFT (mirrors ◆);
  cooldown ring drawn around it and on the HUD. Hangar gains a permanent
  track **Coolant** (2 levels: −15%, −30% cooldown). The demo autopilot uses
  abilities on cooldown when a diver is close. Pure cooldown/eligibility
  math in `src/logic/abilities.js` + tests.

## v3-M5: new enemy types (data: enemyTypes.js)

| Type | Look | Behavior | hp | pts | firstWave |
|---|---|---|---|---|---|
| **Flinker** | diamond, blinking | flips hue every 2.5 s (400 ms glow telegraph) | 2 | 30 | 6 |
| **Guardian** | ringed hex | shield 2; linked ally beside it takes NO damage until guardian dies (visible link line) | 3 | 45 | 7 |
| **Miner** | wide triangle | flies to y≈35% then hovers, drops a **mine** every 1.8 s | 2 | 35 | 8 |
- **Mine:** inherits the miner's hue (matching shot destroys it, 1 hp),
  drifts down 70 px/s with ±20 px/s sway, hurts on contact, expires off
  screen. Destructible; respects the fair-fire constants.
- **Elites from wave 10:** 12% of spawns; glowing outline, hp ×2, points
  ×2, dropChance ×1.5 (cap 1), shardValue +2. Seeded rng channel.

## v3-M6: bosses (every 5th wave: 5, 10, 15, …)

Boss waves replace the formation. Warning intro 1.5 s ("⚠ WARNING"), health
bar pinned under the HUD, telegraphs (400 ms flash) before every attack, and
every attack obeys the fair-fire constants. Rotates by `(wave/5 − 1) mod 3`:

1. **Twin Gate** (wave 5): two pylons (left magenta 12 hp, right cyan 12 hp);
   the core (20 hp) is invulnerable until BOTH pylons die. Attacks: aimed
   3-shot volleys from pylons; radial 12-ring from the core every 4 s.
2. **Warden** (wave 10): a shield that cycles magenta/cyan every 2 s — only
   matching hue damages the shield (16 hp); the core (30 hp) is exposed
   while the shield is down (2 s gap after each shield break). Attacks:
   horizontal sweep volleys with a moving gap; falling columns.
3. **Hive Queen** (wave 15): armoured core (25 hp) + 4 armour segments
   (5 hp each, alternating hue) that must be destroyed to expose the core.
   Attacks: spawns splitlings every 6 s; aimed spread; hue-swap core with a
   700 ms colour-warning flash.

Each loop adds **+30% hp**. Death: staged explosions ~800 ms, slow-mo beat,
payout **25 / 35 / 45 shards** + score 500/750/1000. `?wave=5|10|15` lands
directly on each boss. Pure boss definitions in `src/logic/bosses.js` + tests.

## v3-M7: hue chain

- **Build:** +1 per kill. **Break** on exactly: (a) a player bullet touching
  an enemy whose hue does NOT match the bullet, (b) the player being hit.
  Missed shots do NOT break it (spreading fire would make it unfair), but a
  volley that hits nothing while a matching-hue enemy IS on screen and the
  volley passed the enemy rows costs the chain 2 (a "fizzle", grey puff, no
  sound) — tuned so deliberate spraying is mildly punished and normal play
  never notices.
- **Exempt from breaking:** wing-drone shots, homing curve-overshoots,
  Phase Rounds chips, and Prism's alternating gun (its off-hue bullets pass
  through without breaking — "purified"). Drone kills DO build the chain.
- **Rewards:** score multiplier `1 + 0.1 × chain`, cap ×3 (chain 20); shard
  drop chance `+1% per chain`, cap +20%. Kill sound pitch rises a semitone
  per chain step (cap +12), chain ≥ 5 adds a shimmer particle ring and a HUD
  "CHAIN ×N". Best chain shown on Game Over and saved in stats.
- Pure rules in `src/logic/chain.js` + tests.

## v3-M8: endless variety

- **Sectors:** sector = `ceil(wave / 5)`, cycling 4 palettes (bg tint, star
  tint, formation tint) — `SECTOR` name on the wave card at each boundary.
- **New formations (3):** wedge (V pointing down), pillars (2 vertical
  columns), stagger (checkerboard offset rows). Chosen by seeded rng from
  wave 6+. **New dive patterns (2):** sweep (S-curve across the screen) and
  pincer (paired divers converge on the ship's x).
- **Continued growth:** past the v2 plateau (wave 7): dive gap ×0.97/wave
  (floor 600 ms), fire interval ×0.98/wave (floor 260 ms), enemy bullet
  speed +1%/wave (cap +40%). Reaches final values ≈ wave 25 and stays.
- **Wave modifiers from wave 8:** 30% chance/wave (seeded channel), one at
  a time, announced on the wave card: **Swift Winds** (dives 40% faster),
  **Mirror Hue** (the wave's hue roles swap mid-formation: enemies start the
  wave on the OPPOSITE hue of the previous wave), **Shard Rush** (drops ×2),
  **Iron Rain** (enemy fire +50% but drops ×1.5). Pure data + tests.

## v3-M9: music (Web Audio, in code)

- Hand-rolled Web Audio synth (no libs, no files): a lookahead scheduler
  (25 ms tick, 100 ms horizon) driving oscillators + noise; patterns are
  pure data in `src/logic/music.js` (bass/arp/drum step patterns, tested).
- **Tracks:** Menu — 92 bpm ambient pad + sparse bell; Game — 128 bpm bass +
  arp + hats, key follows the sector; Boss — 140 bpm driving bass + toms.
  **Chain layer:** at chain ≥ 5 an extra octave arp joins, ≥ 10 a shimmer.
- Music/sfx sliders in Settings (music default 0.6, sfx default 0.8), saved.
  `M` mutes both. Start only after a user gesture; `visibilitychange` hides
  → suspend; scene changes stop the previous scheduler (never stack).

## v3-M10: missions, daily run, stats

- **Missions:** pool of 12 (reach wave N with ship X, chain ≥ C, beat a boss
  untouched, kill K of a type in one run, collect S shards in a run…). Always
  **3 active**, shard rewards 15–40, completed ones replaced by a seeded draw
  (no same-day repeat until pool exhausted). Progress persists in the save
  and shows in the Hangar; completions flash on Game Over.
- **Daily run:** seed = `hash(YYYY-MM-DD)`; one ship fixed per day
  (`dayOfYear % 4` of the 4 hulls, all owned for the daily); its own best
  score saved per date (last 7 kept); launched from the Title (`D` key).
- **Stats screen** from the Title (`T`): runs, best wave, bosses beaten,
  favourite ship, best chain. Saved counters.

## v3-M11: first-run + accessibility

- **Tutorial:** first Game ever shows 3 gated hints in wave 1 (move → fire →
  "flip hue to match!"), each waits for the input, world runs slow (0.4×)
  during hints; skippable with any key/tap; saved flag `tutorialDone`.
  Replayable via a TUTORIAL button on How to Play.
- **Colorblind marks** (setting): enemies get shape sigils (magenta ▲,
  cyan ●) on body and bullets, player hull gets the same sigil, HUD hue
  swatch gets letters. Hue is never colour-only.
- **Reduced flashing:** disables camera flashes and big shakes. **Shake
  strength:** slider 0–100% (default 80%), replaces the on/off toggle
  (on = 80%). All saved; save format bumps to v3 with migration.

## v3-M12: feel + performance

- Hit-stop 60 ms on tank/guardian/boss kills; damage numbers on 4+ hp
  enemies and bosses; low-life (1 left) red pulse + heartbeat vignette;
  wave-clear burst + "WAVE CLEAR" slide; boss death = staged explosions +
  500 ms slow-mo.
- `?fps=1` overlay. E2E spec: wave 20 with spread III + drone, 390×844,
  assert median frame time ≤ 20 ms over 5 s. Bullet/shard/popup pooling,
  particle caps (≤150 alive), score popups capped (already 12).
- Difficulty pass: balance test projects waves 1–25 — waves 1–3 ≈ 0 deaths
  for a casual player, boss waves ≈ one life, a good player dies ~wave
  15–25.

## v3 URL options (additions)

`?fps=1` (frame overlay), `?daily=1` (launch today's daily), `?chain=N`
(start a run with chain N for testing), `?boss=N` (start at boss N). All
existing options keep working; README lists them all.

## v3 save format

Bump to v3: adds `settings.musicVolume`, `settings.shakeStrength` (number),
`settings.colorblind`, `settings.reducedFlash`, `tutorialDone`, `stats {}`,
`missions {}` (active ids + progress), `dailyBests {}` (last 7), `bestChain`.
v2 saves migrate on load; nothing is lost.

---

# v4 (overnight run 4)

Bug-fix night plus a friendliness pass: visible-viewport sizing (the Firefox
top-of-screen bug), four review bugs, ability teaching and readout, boss and
enemy name callouts, auto-pause, haptics, share, a clearer Warden gap, and a
full soundtrack overhaul. Numbers and text below are the contract; data tables
live in `src/logic/` and are Node-tested. Hue matching stays the core rule.

## v4-M1: the game starts at the top of what is VISIBLE

The sizing follows `window.visualViewport` when it exists (its `width`,
`height`, `offsetTop`, `offsetLeft`), else `innerWidth`/`innerHeight`, and is
never larger than the window's own inner size. Framed same-origin pages also
respect the parent's visual viewport against the frame's own position
(cross-origin access throws → fall back quietly to the numbers above).

- Pure module `src/logic/viewport.js`, no DOM: `visibleViewport(win, vv,
  parent)` → `{ width, height, top, left }`. Rules: every input clamped to
  ≥ 1 px (hostile/NaN/zero values are treated as absent); the result is
  clamped to `innerWidth`×`innerHeight`; `top`/`left` come from the visual
  viewport's offsets (0 when absent; negative overscroll offsets clamp to 0).
  When framed, the parent's visible
  intersection wins only if it is strictly smaller in both axes.
  Accepted simplification (v4 review): the framed math assumes the frame
  FILLS the parent document (the website's full-window embed), so the
  parent's visible rect is compared without iframe-position coordinate
  math; a partially-offscreen frame is not yet handled.
- The scene listens to: visual viewport `resize` + `scroll`, window
  `resize`, `orientationchange`, `fullscreenchange`, and re-checks at
  +100 ms and +400 ms after each event (toolbars settle late).
- HUD (SCORE / HUE / LIVES / ability readout / buttons) anchors to the top
  of the visible area; ship limits and touch buttons anchor to its bottom.
  Same rule at every size, so nothing is ever stranded off screen.

## v4-M2: four review bugs (numbers unchanged, behavior fixed)

- **a. Slow-mo inversion.** `TUTORIAL_TIME_SCALE = 0.4` and
  `BOSS_SLOWMO_SCALE = 0.35` keep meaning "fraction of normal speed"; the
  scene applies `world.timeScale = 1 / fraction` (0.4 → 2.5, 0.35 → ≈2.857).
- **b. Tutorial reset.** Every `Game` scene init (a reused object) resets
  the full tutorial state, bar and key handler before deciding whether to
  show it; the Title backdrop never inherits dive-blocking.
- **c. CHAIN text.** After the chain-break fade flash ends, and every time
  the chain crosses back over the HUD threshold (5), the CHAIN ×N text is
  set back to alpha 1.
- **d. GameOver daily flag.** Every run result sets `isDaily` from the run
  itself (true OR false); retry relaunches the same kind of run.

## v4-M3: the tutorial teaches the ability (key E → Z)

The ability key moves from `E` to **`Z`** everywhere (input, HUD text, How to
Play, README, autopilot docs, specs). A fourth gated hint joins the tutorial:

| Ability | Hint text |
|---|---|
| DASH | `Z / TAP ✦ — DASH: A QUICK DODGE` |
| HUE BURST | `Z / TAP ✦ — HUE BURST: A 12-SHOT FAN` |
| AEGIS WALL | `Z / TAP ✦ — AEGIS WALL: 4S OF SAFETY` |
| HUE PULSE | `Z / TAP ✦ — HUE PULSE: HITS EVERYTHING` |

- Gate: the ability must be READY when the hint arms (it always is — nothing
  spends it before), and the hint completes the first time the ability is
  USED during the tutorial.
- On touch, a pulsing gold ring on the ✦ button: radius 40→52 px and alpha
  0.4→1.0, 700 ms per pulse, looping. On keyboard, the Z key is in the text.
- While the hint is up, the ability readout gets a gold glow pulse every
  900 ms, and the hint's second line explains: "THE RING FILLS AS IT
  RECHARGES — GOLD MEANS READY".
- Same skip rules, slow-mo and one-time save flag; How to Play replay shows
  all four hints. How to Play gains the rules line: "EVERY SHIP HAS ONE
  ABILITY (Z / ✦) ON A COOLDOWN — THE RING BY THE SHIP SHOWS WHEN IT'S
  READY."

## v4-M4: the ability readout and button, made obvious

- Readout layout (top-left, below LIVES): `Z DASH` on keyboard / `✦ DASH`
  on touch, 16 px monospace; while charging, the seconds left in small
  (11 px) text under the name, one decimal ("6.4s"); at full charge the word
  `READY` in gold `#ffd75e` replaces the countdown.
- Tapping the readout on touch fires the ability (same as ✦).
- The ✦ button gains the ability's name (9 px caps) under the glyph.
- Off cooldown: 300 ms gold pulse (ring + button scale 1.0→1.15→1.0) and a
  soft chime (jsfxr `abilityReady`, respects SFX volume; the pulse respects
  Reduced Flashing by being a scale/tint change, not a flash).
- No overlap with the fullscreen button, CHAIN counter or SCORE at 480×960,
  390×844 or 844×390.

## v4-M5: Ship Select shows each ship's ability

Per ship card and the big preview: ability name (from the ability table),
one-line description and cooldown from the table (never hardcoded):

| Ship | Ability line | One-liner |
|---|---|---|
| Whisper | `DASH — CD 8s` | `A QUICK DODGE WITH BRIEF INVULNERABILITY` |
| Wasp | `HUE BURST — CD 10s` | `A 12-SHOT FAN OF ALTERNATING HUES` |
| Bulwark | `AEGIS WALL — CD 12s` | `4 SECONDS OF INVULNERABILITY` |
| Prism | `HUE PULSE — CD 9s` | `DAMAGES EVERY ENEMY OF YOUR HUE` |

The big hull preview loops a small demo of the ability every 2.4 s (Whisper
blinks 60 px sideways with a ghost trail; Wasp fires an 8-shot fan; Bulwark's
shield ring flares; Prism emits a nova ring). Layout stays clean at
390×844 and 844×390.

## v4-M6: boss name cards

The WARNING card gains two lines under "⚠ WARNING": the boss name (24 px)
and a hint (12 px) in the hue-rule language, plus a loop suffix from wave 20
on (`HIVE QUEEN II`, `TWIN GATE II`, `III`, …):

| Boss | Hint |
|---|---|
| TWIN GATE | `BREAK BOTH PYLONS — EACH HAS ITS OWN HUE` |
| THE WARDEN | `WAIT FOR THE SHIELD TO DROP — THEN MATCH AND FIRE` |
| HIVE QUEEN | `MATCH THE GLOW — EACH SEGMENT FLIPS ITS OWN HUE` |

Card duration 1.5 s → 2.6 s (only the card; the boss itself still waits for
it to end before its first attack).

## v4-M7: new-enemy callouts

First time a save meets each type, a label pops over the enemy: name + one
handling line, shown 2.2 s, one at a time, never during the tutorial:

| Type | Callout |
|---|---|
| flinker | `FLINKER — IT FLIPS HUE. SHOOT ON THE MATCH` |
| guardian | `GUARDIAN — SHIELDS ITS ALLY. KILL IT FIRST` |
| miner | `MINER — DROPS MINES. KEEP MOVING` |
| first elite | `ELITE — TOUGHER AND FASTER. IT'S WORTH IT` |

Persisted per save as `metEnemies: []` (rides the v3 payload; sanitizes to
known ids). How to Play gains an "ENEMIES" section listing only met types
(plus the starters) with the same lines.

## v4-M8: auto-pause when the player leaves

`visibilitychange` (hidden) or window `blur` during a live run opens the
pause menu; the game stops, deadlines are pause-shifted as always (ability
cooldown, boss timers ride the existing pause machinery). Never auto-resume.
Suppressed in: demo/attract mode, the Title backdrop run, and while an
upgrade-draft card screen is open (it is already a modal stop). Pure gate in
`src/logic/pause.js` (`shouldAutoPause(context)`), unit-tested.

## v4-M9: haptics on phones

`navigator.vibrate` when feature-detected and the setting is on. Patterns
(ms arrays), data in `src/logic/haptics.js`:

| Event | Pattern |
|---|---|
| ability used | `[30]` |
| ability ready | `[12]` |
| life lost | `[0, 70, 50, 70]` |
| boss kill | `[0, 100, 50, 100, 50, 140]` |

Settings gains "VIBRATION ON/OFF" (saved, default ON on touch devices, row
only rendered when `navigator.vibrate` exists). Never vibrates in
demo/attract mode or when the page is hidden.

## v4-M10: share a run

Game Over gains a SHARE button and `S` key (S was unused there). Text
built by a pure function `shareText(result, href)` in
`src/logic/share.js`:

- Normal: `HUEBREAKER — WAVE 14 — 48,210 PTS — BEST CHAIN ×9 — WASP`
- Daily: `HUEBREAKER DAILY 2026-12-08 — WAVE 14 — 48,210 PTS — BEST CHAIN
  ×9 — WASP`
- followed by a newline and `location.href` with the query stripped.

Order: `navigator.share` → clipboard write + `COPIED!` toast (1.6 s) →
fallback shows the text in a selectable box. No network calls.

## v4-M11: the Warden's safe gap, telegraphed

Before each wall sweep the gap gets: a bright outlined LANE on the floor —
3 px gold `#ffd75e` outline, translucent fill alpha 0.12, width equal to the
gap (~96 px) — and a matching NOTCH (3 px outline, same width) in the wall
itself, both tracking the gap as it ping-pongs. No flashing: the lane is
steady, the notch bobs ±3 px once per sweep period. Reads with Colorblind
Marks (the lane carries a ▲ glyph) and Reduced Flashing (nothing blinks).
The wall stays dodgeable: gap width and sweep speed unchanged.

## v4-M12: a soundtrack that changes with the journey

Data in `src/logic/soundtrack.js` (pure, Node-tested); synthesis stays Web
Audio in code. Each sector track: its own tempo, mode, bass, lead timbre
and hook; A/B sections of 8 bars each (A → B → A′), drum fills in the last
bar of every phrase; layers build within a sector — wave s·1: drums+bass,
wave s·2: +arpeggio, wave s·3: +lead hook, wave s·4: +pad/percussion.
Hue-chain layers still ride on top.

| Sector | Theme | BPM | Mode/scale | Character |
|---|---|---|---|---|
| AZURE DRIFT | "Azure Drift" | 112 | A aeolian | airy, floaty; half-time kick, detuned-saw pads, wide reverb-ish delay, sparse bell-like hook |
| ROSE NEBULA | "Rose Pulse" | 124 | F# dorian | warm pulse; 8th-note bass, 16th arp, soft square lead, swung hats |
| EMERALD DEPTHS | "Emerald Deep" | 96 | C phrygian | deep and dark; sub bass, off-beat snares, plucked minor-second hook, murky filter |
| AMBER WASTES | "Amber Grind" | 138 | D minor | driving, gritty; galloping 16ths, distorted-ish saw bass, punchy square lead, four-on-floor |

Sectors 5+: cycle the 4 themes at +8 BPM with one extra layer (loop runs
feel new).

Boss themes (140→ intense, each its own):

| Boss | Theme | BPM | Character |
|---|---|---|---|
| TWIN GATE | "Gatekeeper" | 148 | twin alternating-hue motifs, march-like |
| THE WARDEN | "Iron Choir" | 152 | chugging minor riff, tolling low hits |
| HIVE QUEEN | "Queen's Swarm" | 156 | restless 16th-note swarm arp, rising lines |

Stings: warning sting 1.2 s with the WARNING card; victory sting 1.8 s when
a boss dies (then sector music returns); short stings for wave clear, new
best and game over, built in the key of what's playing. Menus keep their
track, freshened. Track changes happen on a bar line with a 250 ms
crossfade — never stacked, never mid-note. The wave card announces the
sector name ("SECTOR 2 — ROSE NEBULA") as its theme starts.

Each sector also gets a light background motif drawn in code (AZURE: slow
nebula wisps; ROSE: drifting petal dots; EMERALD: faint grid + bubbles;
AMBER: heat-shimmer bands + asteroid silhouettes). Behind gameplay, ≤ 20
extra particles, respects Reduced Flashing and the 150-particle cap.

## v4 save format

No version bump: `metEnemies` (array of known ids) and
`settings.vibration` (boolean) ride the v3 payload with per-field
sanitization, like v3-M10's blocks did. v3 saves load with nothing lost.

## v4 URL options

No new options; existing `?wave`, `?seed`, `?daily`, `?scene`, `?demo`,
`?god`, `?fps`, `?boss`, `?chain`, `?ship`, `?touch`, `?shards`,
`?upgrade` all keep working. README keeps the list.

## Soundtrack (what to listen for) — v5-M6 arrangements

All synthesis is in code (no files, no libraries). Voice/timbre data in
`src/logic/soundtrack.js`, the ARRANGEMENTS in `src/logic/arrangementData.js`
(model + selectors in `src/logic/arrangements.js`), engine in `src/audio/`.

Every theme (and the menu) is now a 64-BAR ARRANGEMENT: 8 phrases × 8 bars over
FIVE sections — intro (no hook) → A (the v4 hook, 2 phrases with different
progressions) → B (hook variant 2, arp an octave up, busier CHORUS kit) →
bridge (half-time kit, no hook, the COUNTERMELODY carries it) → A′ (the hook
back an OCTAVE UP over faster chord motion). No two 8-bar phrases in a
cycle are identical, a chord progression sits under EVERY phrase (the bass
follows the chords), each theme has 3 hook variants (h1 is the v4 hook you
know; h2 sequences its opening riff upward, h3 drops every odd bar —
call-and-response) and 4 drum patterns (verse / chorus / half-time /
fill; the fill rolls the last bar of every phrase). Layers still build inside
a sector (wave 1 drums+bass → 2 +arp → 3 +hook → 4 +pad, shimmer +8 BPM from
sector 5), and the arrangement is SEEDED PER WAVE: which chord rotation and
which hook variant you hear shifts every wave, so a long run never loops the
same 8 bars.

WHAT FOLLOWS THE PLAY (pure rule: `musicflow.intensityFor`):
- several enemies diving at once, or only the last quarter of the formation
  left → TENSE: the filters open and the hats double;
- the moment a wave clears → a short BREAKDOWN (kick + hats, the pads carry);
- the ⚠ WARNING card → a BUILD: the snare fill rolls every bar into the
  boss theme's bar-line crossfade.

- **AZURE DRIFT — "Azure Drift"** (sector 1, 112 BPM, A aeolian): airy and
  floaty — half-time-feel kick, wide detuned chord pads, the sparse bell-like
  hook with long tails in the intro-to-A walk, a slow counter line under the
  bridge. Listen for: the space between the notes, and the A′ lift.
- **ROSE NEBULA — "Rose Pulse"** (sector 2, 124 BPM, F# dorian, SWUNG):
  warm pulse — chord-root bass under a swung-hat 16th arp; the chorus kit
  goes to 16ths, the bridge drops to half-time so the swing disappears with
  it. Listen for: the swing in the hats, then its absence in the bridge.
- **EMERALD DEPTHS — "Emerald Deep"** (sector 3, 96 BPM, C phrygian): deep
  and dark — sub bass following i–iv–VI–v, off-beat snares, the plucked
  minor-second hook; the half-time bridge is nearly empty (kick, snare on 3,
  sparse hats). Listen for: the weight, and how quiet the breakdown gets.
  The grid motif behind it SCROLLS slowly now (moved objects, not a
  TileSprite — the perf spec still passes).
- **AMBER WASTES — "Amber Grind"** (sector 4, 138 BPM, D minor): driving and
  gritty — four-on-floor gallop in the verses, the chorus adds an extra kick
  and 16th hats, the counter line walks down under the bridge. Listen for:
  the gallop, then the double-time feel of the chorus.
- **Bosses**: TWIN GATE — "Gatekeeper" (148, march-like; the chorus adds
  8th hats over the snare march); THE WARDEN — "Iron Choir" (152, chugging
  riff under tolling low hits; its half-time bridge is just tolls); HIVE
  QUEEN — "Queen's Swarm" (156, restless swarm arp; the chorus kicks push
  around the bar). All three get the WARNING build into their first bar.
- **MENU (Title / Hangar / Settings / Game Over)**: same arrangement care —
  64 bars, five sections, progressions under every phrase, three bell-hook
  variants and a counter line — but drumless, ambient by design; the chord
  pads breathe i–III–VI–v style instead of the old two-tone swell.
- **Stings**: warning (with the ⚠ card), victory (boss death), wave clear
  (the warm pad swell), new best, game over — each now DUCKS the music for
  its length on ramps and brings it back smoothly (v4's duck was a rough
  step). The wave-clear swell stays dark: low-passed at 1.5 kHz (its
  spectral centroid measures ~1.2 kHz against ~2–3 kHz for the bright
  stings — pinned by tests/e2e/m6b-offline.json).
- **Pause & Settings**: a low-pass muffles the music while paused or in
  Settings (source-set held: pause AND Settings can overlap), lifted with a
  ramp on resume.
- **The place**: each sector adds a quiet code-drawn motif behind the
  starfield — azure wisps, rose petals, emerald grid + bubbles, amber heat
  bands + asteroid silhouettes (≤ 20 objects, Reduced-Flashing safe).

# v5 (overnight run 5)

The balance-and-juice night. The morning playtest called v4 fun but too easy
(overpowered early, late waves don't push back, phone pillar waves feel
unfair, the wave-end ping is unpleasant, the music is plain) and asked for
harder enemies, five more bosses and five more ships. Hue matching stays the
absolute core rule: v5 REMOVES the one upgrade that let players ignore it.
Numbers and text below are the contract; data tables live in `src/logic/`
and are Node-tested.

## v5-M1/M2: review and playtest bugs

Behavior fixes only (details in the commits); the pinned rules:

- **a.** A track request that matches the CURRENT track cancels any pending
  flip — `menu → azure → menu` inside one bar leaves nothing pending.
- **b.** A P (or Escape) press that pauses or resumes NEVER counts as a
  tutorial skip, whatever handler order it goes through.
- **c.** The CHAIN counter is always shown white at alpha 1 whenever it is
  shown, even if the chain recrosses the threshold inside the 350 ms break
  fade.
- **d.** The ability hint shows its real caption (charging line until the
  ability is ready) the moment the tutorial moves to it.
- **e.** How to Play's ENEMIES section wraps/scrolls and never overlaps the
  TUTORIAL button at any of the three sizes, however many lines it holds.
- **f.** A cancelled `navigator.share` (AbortError) is a quiet cancel — no
  clipboard write, no COPIED! toast. Other share failures still fall back.
- **g.** Shared links: when framed by a same-origin parent, share the PARENT
  page's address (no query); otherwise the game's own address. Cross-origin
  parents fall back quietly. `shareText` stays pure; the parent href is
  resolved by the caller.
- **h.** VIBRATION applies at once (the run reads the live setting per
  vibration, not a snapshot), and the Settings row only shows on touch
  devices that actually have `navigator.vibrate`.
- **i.** A pinch-zoomed/panned same-origin parent: the shell takes the
  parent's visible size AND the parent's offsets (hostile values still
  treated as absent).

## v5-M3: a real difficulty curve

Waves 1–3 stay gentle; the ramp starts at wave 4 and never plateaus.
Data: `src/logic/waves.js` (counts, dives, fire), `enemyTypes.js` (HP
curve, elites), `bosses.js` (boss HP). All multipliers are pure functions
of the wave, pinned by unit tests.

### Formation size (no plateau)

| wave | narrow (< 620 px playfield) | wide (≥ 620 px) |
|---|---|---|
| 1 | 2×4 = 8 | 2×4 = 8 |
| 2 | 3×4 = 12 | 3×4 = 12 |
| 3 | 3×5 = 15 | 3×5 = 15 |
| 4 | 3×6 = 18 | 3×6 = 18 |
| 5 | 4×6 = 24 | 4×6 = 24 |
| 6 | 4×7 = 28 | 4×7 = 28 |
| 7–11 | 4×8 = 32 | 4×8 = 32 |
| 12–15 | 4×8 = 32 | 4×9 = 36 |
| 16–19 | 4×8 = 32 | 5×9 = 45 |
| 20+ | 4×8 = 32 | 5×10 = 50 |

Narrow phones get their extra enemies from REINFORCEMENT SQUADS, never a
wider grid.

### Reinforcement squads

A squad is 4–6 extra enemies that fly in on the existing fly-in paths when
the standing formation drops to the squad's trigger share of the wave's
base count. Triggers per squad slot: 40%, 22%, 8% (a squad only flies when
the one before it has arrived). Squad caps by wave: 1 from wave 6, 2 from
wave 10, 3 from wave 20, 4 from wave 28. Squad size: 4 (waves 6–11), 5
(waves 12–27), 6 (wave 28+). Squads count toward the wave's enemy total and
follow the same HP curve; they never roll as splitters' parents.
(v5 implementation note: the caps/sizes moved from the first draft — 2 from
10 not 12, size 5 from 12 not 16 — because those breakpoints land every
expected total below EXACTLY; the totals are the contract.)

Expected totals (base grid + full squad spend): w5 = 24, w10 = 40,
w15 = 42, w20 = 47 narrow / 65 wide, w30 = 56 narrow / 74 wide. (The w15
target was ≈50; narrow screens deliberately land at 42 — the extra push at
w15 comes from the HP curve and dive pressure instead, and squashing 50
enemies onto a 390 px phone reads as noise, not difficulty.)

### Tougher enemies

- **HP curve**: from wave 8, every enemy's hp is rounded to the nearest
  integer of `hp × min(3, 1 + 0.08 × (wave − 7))` (per-enemy product
  rounding). Checkpoints for a 1 HP diver: 2 HP by wave 14 (1.56 → 2),
  3 HP by wave 26 (2.52 → 3); the ×3 cap holds from wave 32. (First-draft
  checkpoints of 15/22 were unreachable under the 0.08/wave step.)
- **Build pressure**: enemy hp ALSO × `min(1.45, 1 + 0.03 × levelsHeld)`,
  where `levelsHeld` is the total upgrade LEVELS the run holds at spawn
  time. Stacking upgrades early raises the pressure that follows you.
- **Elites**: from wave 8 (was 10); chance lerps 12% → 30% between wave 8
  and wave 30 (cap 30%).

### Faster, more pressure

- Simultaneous divers: 1 (w < 8) → 2 (w 8) → 3 (w 16) → 4 (w 25).
- Dive duration floor: 1600 ms at wave 7, lerping to 1100 ms at wave 25
  (floor holds after).
- Formation sway: amplitude and frequency +1.5% per wave past 7, capped
  +45% at wave 30.
- Enemy bullet speed cap: +40% → **+70%** (step stays +1%/wave).
- Fire interval floor: 260 → **200 ms** (decay stays ×0.98/wave).

### Bosses get much more HP, every time

`bossHpMul(wave) = 1.6 × 1.35^(bossesPassedThisRun) × (1 + 0.60 × (loop − 1))`

- Base boss HP ×1.6 for every boss.
- +35% per boss the run has ALREADY passed (the 4th boss of a run is 4×
  tougher than the first).
- The loop step (wave 45+, "… II") rises +30% → **+60%** per loop.
- Targets (typical build): 30–45 s at wave 5, 45–70 s at wave 15, 60–90 s
  at wave 30+. Measured times are recorded in PROGRESS.md — see there for
  the method, the variance warning and the open pacing question.

## v5-M4: upgrades that reward flipping

**Phase Rounds is REMOVED** (its slot in `UPGRADE_POOL`, same rarity — the
seeded drafts move as little as possible). Wrong-hue shots NEVER damage
again; that is the core rule. Nothing persisted refers to `phaseRounds`
(checked: no save field, mission or stat names it), so no migration.

### Chromatic Mark (replaces Phase Rounds' slot: rare, maxLevel 3)

A wrong-hue hit leaves a MARK on the enemy (up to `maxMarks` = 1 / 2 / 3,
shown as small pips in the shot's hue). The next MATCHING hit deals +1
damage per mark and clears them. Wrong-hue hits still break the chain
exactly as today. Card text: "Wrong-hue hits mark a foe — your next matching
hit hits +1 per mark". **Hue Storm** (evolution, pair now
chromaticMark + novaFlip): flipping detonates EVERY mark on screen for 1
damage each and the nova radius doubles.

**Homing Rounds stays** — with Phase Rounds gone it only helps you hit
enemies of your current hue. (M3 measurements decide whether its turn rates
need a trim.)

### New upgrades (all with icon + phone-width card text)

| id | rarity | max | effect per level |
|---|---|---|---|
| flipCharge | rare | 3 | Flipping within 1 s after a kill: next volley deals +1/+2/+3 damage (one volley) |
| rhythm | common | 3 | Alternating kill hues (M,C,M,C…) adds +4%/fire-rate per alternation, capped +12/+20/+28%; two same-hue kills in a row reset it |
| afterimage | epic | 3 | Flipping leaves a ghost turret at your old spot firing your old hue for 1.0/1.5/2.0 s (one shot per 250 ms) |
| parry | rare | 3 | Flipping within 120/160/200 ms before an enemy bullet would hit you absorbs it (chain-safe) |
| overflow | rare | 3 | Overkill damage from a kill carries 25/50/75% of itself to the nearest same-hue enemy |
| chainArc | epic | 3 | At chain 10+, kills arc 1 damage to the 1/2/3 nearest same-hue enemies |
| glassCannon | epic | 1 | +50% damage, but max lives drop to 1 for the rest of the run |
| secondWind | epic | 1 | Once per run: a lethal hit clears every enemy bullet and leaves you alive with 2 s invulnerability |
| bounty | common | 3 | Elite kills drop +2/+3/+4 bonus shards and a 5 s buff (+25% fire rate) |

### No speed upgrades on touch runs

`thrust` is flagged `speedOnly: true` (its only effect is move speed). When
a run starts with TOUCH controls (not demo), every `speedOnly` upgrade is
excluded from all drafts and the card shop for that whole run; keyboard
runs keep them. Ship Select hides the SPEED stat bar on touch.

## v5-M5: fair on phones (the pillar fix)

- **Reaction gap, every shape**: the LOWEST formation slot (and every squad
  slot) sits at least **45% of the playfield height** above the ship's row —
  `minSlotY = shipY − 0.45 × fieldHeight`. All four shapes clamp to it
  (pillars compress; grid/wedge/stagger never reach it anyway at their
  row counts, but the clamp is asserted for all).
- **Portrait pillars** (playfield < 500 px wide): 2 columns PER SIDE (4
  total), rows compressed into the band between the top margin and the
  reaction gap; the pillars sit at the very edges and may start partly
  above the visible top, sliding into view.
- **Width-scaled bullet density**: simultaneous shooters and divers scale
  with playfield width: `widthScale = clamp(width / 540, 0.55, 1)`; enemy
  fire intervals × `1 / widthScale` and the diver cap × widthScale (min 1)
  on narrow screens, so a phone doesn't face a desktop's bullet density in
  a third of the width.
- **`?shape=<grid|wedge|pillars|stagger>`** forces the formation shape
  (listed in README).

## v5-M6: sound — fixed SFX, a richer engine, real arrangements

### Task 1: pinned SFX + a warm wave end

Every effect moves from randomized `sfxr.generate()` to FIXED hand-tuned
jsfxr parameter objects in `src/logic/sfxParams.js`, played with
`sfxr.toWave(params)` — identical on every load. The wave-clear sting is
rebuilt as a **two-chord pad swell** (a warm low-passed pluck over it):
nothing much above 2.5 kHz, attack ≥ 30 ms, quieter than an enemy kill.
The waveStart/upgradePick blips are re-tuned to sit under it.

### Task 2: the engine

Chord progressions with the bass following the chords; detuned/unison
voices; filter envelopes; a generated-impulse convolver reverb and a
tempo-synced delay on send buses; a gentle master compressor; pads ducking
on the kick; humanized timing/velocity; per-track swing. Voices are reused
and finished ones disconnected (the perf spec is the guard).

### Task 3: arrangements

Every sector and boss theme gets ≥ 4 distinct sections (intro, A, B,
breakdown/bridge, A′ with a lift) over ≥ 64 bars before an exact repeat, a
chord progression under every section, 2–3 hook variants + a countermelody,
and ≥ 3 drum patterns (verse / chorus / half-time / fills), seeded per wave.
The music reacts: filter opens + hats double when ≥ 2 enemies dive or ≤ 3
enemies remain; a short breakdown on wave clear; a build into the boss
WARNING. Stings duck the music and restore it. Pause/Settings low-pass the
music. The Emerald grid motif scrolls again, cheaply (perf-spec guarded).
DESIGN "Soundtrack" is updated track by track.

## v5-M7: harder enemy types

Four new types (data: `enemyTypes.js`; ids added — v4 ids untouched):

| id | look | hp | behavior | first wave |
|---|---|---|---|---|
| binary | two linked orbs (M+C) joined by a thin beam | 2 each | Kill both within 1.5 s or the dead one REBUILDS at 1 hp | 7 |
| bastion | hex shell (one hue) over a core (other hue) | shell 3 + core 3 | Slow, soaks bullets, shields what's behind it; you must flip mid-kill | 9 |
| lancer | fast thin dart | 1 | Flies to a stop, 0.5 s line telegraph, then charges along it at 3× speed | 12 |
| weaver | broad slow moth | 2 | Fires slow sine-wave bullet curtains that always leave a gap | 14 |

Weights ramp in like v3-M5's types and cap two waves later; their hp rides
the M3 curve. All four join `metEnemies` callouts and the M14 codex.

## v5-M8: five new bosses + a progress bar

Rotation (wave = 5k): 5 TWIN GATE, 10 THE WARDEN, 15 HIVE QUEEN, 20
**ECLIPSE**, 25 **THE LOOM**, 30 **MIRROR SENTINEL**, 35 **COIL SERPENT**,
40 **THE CONDUCTOR**; the loop starts at 45 with the " II" suffix. Boss hp
follows v5-M3. Every boss (all eight) gets: a health bar with a pip at each
phase, the name above it, and a phase-change beat (flash, roar, own-bullet
clear, next bar section lights up; no bullets during the beat;
Reduced-Flashing safe). Every attack telegraphs ≥ 400 ms with a reachable
safe spot at 390×844.

1. **ECLIPSE** — two orbs (M and C) orbit a shared center; only the FRONT
   orb takes damage; they swap every 4 s (telegraphed). Phases: 1 single-
   orb duels, 2 faster swaps + radial bursts, 3 merged flickering core
   (hp = sum), alternating-hue pulses. Parts: orb 14/14 + core 22 (pre-M3
   base, before the ×1.6).
2. **THE LOOM** — threads of slow bullets stretch across the field in both
   hues; a MATCHING shot cuts a thread and opens a gap; the core is exposed
   while ≥ 3 threads are cut (then they re-grow every 6 s). Parts: loom
   frame 10 + core 26.
3. **MIRROR SENTINEL** — a crystal shield reflects WRONG-hue shots back
   down as slow dodgeable bullets; matching hits crack it (12 hp); the
   shield's hue changes on a 700 ms telegraph. Core 24 behind the shield.
4. **COIL SERPENT** — a segmented body (7 segments, alternating hues)
   winds across the screen; the head is the weak point and only takes
   damage once the segment behind it is broken; it speeds up as it
   shortens. Segments 4 hp each, head 16.
5. **THE CONDUCTOR** — its volleys land on the soundtrack's BAR LINES,
   shown by a visible metronome glow; its shield changes hue every 2 bars.
   Fair with music muted: the glow carries the timing. Shield 14 (cycling),
   core 24.

Payouts scale with the new curve: 45/50/55/60/65 shards, score
1000/1100/1200/1300/1400.

## v5-M9: five new ships

Data: `ships.js` + `abilities.js`. Old four ids never change. Touch
steering is direct, so the five differ by more than speed. Prices above
Prism:

| id | name | price | lives | speed | cooldown | dmg | ability |
|---|---|---|---|---|---|---|---|
| lancet | LANCET | 600 | 3 | 200 | 300 | 2 (pierce 1) | OVERCHARGE: 3 s of double damage (18 s CD) |
| moth | MOTH | 800 | 3 | 280 | 190 | 1 (twin diagonal + weak forward) | FLARE: a decoy pulls the next dives for 3 s (16 s CD) |
| anvil | ANVIL | 1000 | 4 | 170 | 420 | 2 shells | QUAKE: shockwave knocks the formation up, stuns divers 1.5 s (20 s CD) |
| echo | ECHO | 1300 | 3 | 260 | 200 | 1 (every 4th volley repeats as a ghost volley 150 ms later) | REWIND: snap back to where you were 2 s ago (14 s CD) |
| halo | HALO | 1600 | 3 | 250 | 210 | 1 (two orbiting satellites each block one enemy bullet, 6 s recharge) | HUE NOVA: nearby enemy bullets become shards (18 s CD) |

Hangar and Ship Select fit NINE ships at all three sizes (paged rows).
`stats.ships` counts the new ships; old saves keep theirs.

## v5-M10…M15: polish contracts (short form)

- **M10**: muzzle flash + recoil per volley; enemies flash white 1–2 frames
  and squash on a matching hit, punchier kill (bigger spark + pitch-up);
  wrong-hue shots visibly GLANCE off (bounce in the enemy's hue, dull
  "tink" — feedback only, chain rules unchanged; with Chromatic Mark the
  mark pip still lands); kill sounds pitch up with the chain (capped). All
  respect Reduced Flashing, Screen Shake, particle cap, perf spec.
- **M11**: ship banks toward its move direction and settles; thruster trail
  in the current hue, stretches with speed; a flip swirls the hull and the
  trail recolors through it; respawn shimmer instead of plain blink
  (Reduced-Flashing safe); Ship Select previews use banking + trail.
- **M12**: enemy bullets get a dark outline/core (contrast e2e at wave 20,
  phone + desktop); divers give a short pre-dive tell; particles and motifs
  dim while enemy bullets are near the ship; perf spec still passes.
- **M13**: Game Over counts up wave reached, kills by hue, best chain,
  damage taken, upgrade icons, shards earned, time played; a new best gets
  a sting + gold burst; "N SHARDS TO <next unlock>" toward the Hangar;
  SHARE/RETRY reachable at every size; ship + wave in the share text (the
  ship already is; wave already is).
- **M14**: CODEX screen from Title and How to Play: every enemy (incl.
  M7's), elite, boss (all eight) and run modifier — "???" silhouette until
  met (built on `metEnemies` + new `metBosses`/`metModifiers` save fields
  riding the current format with defaults), then colors, name, one-line
  counter, kill count; bosses show best kill time. Keyboard + touch, three
  sizes.
- **M15**: screen transitions < 250 ms (input ignored during); button hover/
  press states + soft UI click + obvious keyboard focus; Title attract demo
  shows v5 features and the name pulses with the menu music; every screen
  screenshotted at three sizes with overflow fixed.
