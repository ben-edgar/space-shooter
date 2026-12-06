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