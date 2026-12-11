# HUEBREAKER

A small original arcade space shooter that runs in the browser. Your ship rides
the bottom edge while waves of hue-locked drones sweep in, settle into a
swaying formation and dive at you. Everything is drawn in code — neon shapes on
a parallax starfield, no image or audio files — and sound effects are generated
at runtime with jsfxr.

## Who writes the code

Only my local model, Qwen 4 35B A3B, edits the game's production code. It runs
unattended overnight in the pi harness, one `OVERNIGHT*.md` prompt per version,
each on its own `overnight-vN` branch. Other tools and models can review the
code, build test tooling and help with setup, but they don't change the game
itself: bugs they find go into the next overnight prompt.

## How to play

Your cannon fires one of two polarities — **magenta** or **cyan** — and only a
bullet whose hue **matches** the drone damages it. Wrong-hue shots pass
straight through with a flicker, so you can't just hold Space: move, aim and
flip your hue at the same time. Enemy bullets are white and hurt either way.
You have lives (3 on the starter ship — see Ships below); clearing a formation
starts the next (bigger, faster, more mixed-hue) wave.

### Hue chain

Clean hue play is rewarded with a **chain**: every kill adds +1 (drone kills
and boss part kills count too). The chain pays while it lives:

- **Score multiplier** `×1.1 … ×3` (1 + 0.1 per chain, capped at chain 20) —
  it rides the score and the `+N` popups.
- **Shard drops** get `+1%` chance per chain (cap +20%).
- The **kill sound** climbs a semitone per chain step (cap +12).
- From chain 5 the HUD shows **CHAIN ×N** under the score, and kills add a
  shimmer ring.

**What breaks it — exactly two things:**

1. Your bullet **touching an enemy whose hue does NOT match the bullet**
   (the gray pass-through flicker).
2. **The player being hit** (an Aegis block or a dodge does not count).

**Exempt from breaking:** wing-drone shots, homing curve-overshoots, and
Prism's alternating gun — its off-hue bullets pass through "purified".
Missed shots never break the chain either,
but a **fizzle** stings: a volley that hits *nothing* while a matching-hue
enemy is on screen, after the bullets have passed the enemy rows, costs the
chain 2 (a gray puff, no sound). Deliberate spraying is mildly punished;
normal aimed play never notices it.

The run's **best chain** shows on the Game Over screen (`BEST CHAIN ×N`) and
persists in the save as the all-time best. Game Over also **recaps the run**,
counting up line by line: wave reached, kills by hue, the run's best chain,
damage taken, the upgrades taken (as card glyphs), shards earned and the
time played — plus a line tracking the next Hangar unlock (`45 SHARDS TO
MAGNETISM` / `READY TO UNLOCK …` / `ALL UNLOCKED`).

### The flow

Every screen leads somewhere; there are no dead ends.

```
Title ──Space / tap──▶ Ship Select ──START──▶ Game ──run ends──▶ Game Over
  │                        │ Esc/P/BACK ◀───────────────────────    │ │
  │                        └──────────▶ Title              retry ──┘ └──H/tap──▶ Hangar
  ├──H──▶ Hangar ──LAUNCH / Enter──▶ Game                            ▲
  ├──D──▶ Game (today's DAILY run)                                  │
  ├──T──▶ Stats ──H/Esc/BACK──▶ Title                               │
  ├──C──▶ Codex ──H/Esc/BACK──▶ Title                               │
  ├──S──▶ Settings (BACK returns to the Title)                      │
  └──?──▶ How to Play (Esc/H returns to the Title)                  │
            └──CODEX──▶ Codex (BACK returns to How to Play)  paused run:
                            Game ──P / ▮▮──▶ Pause menu ──QUIT──▶ Hangar ──H──▶ Title
```

- **Title**: `Space`/tap → ship select; `H`/HANGAR → Hangar; `D`/DAILY RUN →
  today's daily run (see below); `T`/STATS → the career stats screen;
  `C`/CODEX → the codex of everything you've met (see below);
  `S`/SETTINGS → settings; `?`/HOW TO PLAY → the rules screen. The attract-mode
  game plays behind it all — it opens at wave 4 so the demo shows off the v5
  features fast (the banking ship and hit feedback from frame one, the boss
  bar on wave 5, M7's enemies from wave 7), and the HUEBREAKER name pulses
  gently on the menu music's bar grid (steady under Reduced Flashing, and
  still pulsing with the music muted). Every screen change is a quick fade
  (under 250 ms, input ignored while it runs), every button lifts on hover
  and dips on press with a soft UI click (mute + SFX volume apply), and the
  keyboard cursor's target is ringed (Hangar rows, Ship Select cards).
- **Ship Select**: `←→`/`AD` or tap picks a ship, `Space`/`Enter`/START
  equips and flies it; `Esc`/`P`/BACK returns to the Title.
- **Game**: `P` (or the touch ▮▮ button) opens the **pause menu**.
- **Game Over**: `Space`/tap retries with the SAME ship (straight into a
  run — ship select is the Title's job); `H`/HANGAR spends the loot;
  `S`/SHARE posts the run for friends — `HUEBREAKER — WAVE N — 48,210 PTS —
  BEST CHAIN ×N — SHIP` plus the page address, via the system share sheet
  when available, else copied to the clipboard (COPIED! toast), else shown
  in a selectable box to copy by hand. A new
  high score **counts its score up** with a warm sting chime, a gold particle
  shimmer and one soft gold bloom behind a **NEW BEST!** flare (the shimmer,
  bloom and flourish respect Reduced Flashing; the sting obeys mute/sliders
  like every sound).
- **Hangar**: `Enter`/LAUNCH flies the equipped ship; `H`/`Esc`/BACK returns
  to the Title.

### Boss waves

Every 5th wave (5, 10, 15, 20, …) is a **boss wave**: the formation is
replaced by a boss that appears behind a 2.6 s red "⚠ WARNING" card — the
card names the boss (with a loop number like "HIVE QUEEN II" from wave 45
on) and a one-line hint on how to beat it — which then flies in and holds
the top third of the screen while it sways side-to-side. A segmented
health bar pinned under the HUD shows the boss's total hp across its
parts, each segment colored by part, with the boss NAME above it and a
**pip at each of its three phase boundaries**: crossing a phase starts a
short **beat** — the boss glows, roars, clears its own bullets (nothing
spawns for ~600 ms) and the bar's next section lights up. Every attack is
telegraphed with a 400 ms flash before it fires, and every shot obeys the
fair-fire rules (above the fire line, aimed shots inside the 60° cone).

Bosses rotate **Twin Gate (5) → Warden (10) → Hive Queen (15) → Eclipse
(20) → The Loom (25) → Mirror Sentinel (30) → Coil Serpent (35) → The
Conductor (40)** — eight bosses, and the loop starts at **wave 45** ("TWIN
GATE II"). Each completed loop adds **+60% hp** (wave 45 is loop 2's Twin
Gate at ×1.6).

- **Twin Gate** (wave 5): two pylons — left **magenta** 12 hp, right
  **cyan** 12 hp — flank a 20 hp core that is **invulnerable** (attacks on
  it spark gray) until BOTH pylons die. The pylons fire staggered aimed
  3-shot volleys; the core fires a radial 12-ring every 4 s. When the core
  unlocks it inherits the hue of the **last pylon killed** — the hue rule
  is the boss mechanic, so watch which gate you break last. Kill it for
  **25 shards + 500 score** in a staged-explosion, slow-mo finale.
- **The Warden** (wave 10): a ringed core wrapped in a big shield arc that
  **cycles magenta/cyan every 2 s** — only a shot matching the shield's
  CURRENT colour chips it (16 hp). Break the shield and the hue-less core
  (30 hp) is **exposed for a 2 s window** where any hue hurts it — then the
  arc recolors and resumes at full hp. Its attacks: horizontal **sweep
  walls** of falling bullets with one **moving gap** to stand in, and
  **falling columns** from fixed x positions, both telegraphed (the
  columns by faint warning strips). Kill it for **35 shards + 750 score**.
- **Hive Queen** (wave 15): a bulky hexagonal body with **4 orbiting
  armour segments** (5 hp each) in **alternating hues** — magenta, cyan,
  magenta, cyan around the core. The 25 hp core stays locked until every
  segment is destroyed (each pop opens a weak point). Once exposed, the
  core **swaps hue every 3 s** with a 700 ms white warning flash — re-flip
  or stop damaging. It also **broods splitlings every 6 s** from its orbit
  ports and fires aimed spreads. Kill it for **45 shards + 1000 score**.
- **Eclipse** (wave 20): **two orbs — magenta and cyan — orbit a shared
  22 hp core**, and **only the orb in FRONT takes damage**: any-hue shots
  pass straight through the dimmed back one (the bright, large orb is the
  target). They **swap every 6 s — 2.5 s once wounded — telegraphed by a
  600 ms wind-up shimmer** and the incoming orb brightening. The front orb
  fires aimed duel volleys; once the pair is spent a quarter it speeds up
  and adds a **slow 8-way radial burst**; when the first orb falls the two
  **MERGE into one flickering core** (hp = the sum of the remaining part
  hp) firing **alternating-hue pulses**. Kill it for **45 shards + 1000
  score**.
- **The Loom** (wave 25): it **stretches threads of slow bullets across the
  field in both hues** (four curtains, magenta/cyan, drifting down). A
  **matching shot cuts a thread** and snaps its whole line open — a wrong
  hue passes through. **Three cut threads expose the 26 hp core** (any hue
  hurts it); cut threads **re-grow 6 s** after their cut. The 10 hp frame
  is only ever hurt by cuts (1 hp each) — when it falls the loom enrages
  and a slow radial joins its aimed pulses and telegraphed shuttle runs.
  Kill it for **50 shards + 1100 score**.
- **Mirror Sentinel** (wave 30): a **crystal shield** (12 hp) rides in
  front of a **24 hp gem core** — and it is the hue rule's one honest
  exception: a **wrong-hue shot does not pass through, it REFLECTS** back
  down at you as a **slow bullet** you can still step around. **Matching
  shots crack the shield**, whose **hue changes on a 700 ms telegraph**
  (the rim glows the incoming hue first) — faster once cracked. When the
  shield falls the core is **exposed to any hue**. Kill it for **55
  shards + 1200 score**.
- **Coil Serpent** (wave 35): a **seven-segment body** (4 hp each,
  alternating hues) **winds across the upper field on a sine coil** — the
  **head (16 hp) is the weak point and only takes damage once the segment
  directly behind it is broken**, and the serpent **speeds up as it
  shortens**. Kill it for **60 shards + 1300 score**.
- **The Conductor** (40) is in: it fights with the eight-boss rotation,
  the shared health-bar/phase system and the v5-M8 payout (65 shards);
  its bar-line metronome behavior lands in the rest of M8.

Debug: `?wave=5` (or 10, 15, …) lands directly on a boss, or
`?boss=<key>` starts the run at a boss's own wave (`twin`, `warden`,
`queen`, `eclipse`, `loom`, `mirror`, `coil`, `conductor`);
combine with `?holdcard=1` to hold the WARNING card on screen.

### Endless variety (sectors, formations, dive patterns, modifiers)

Difficulty used to plateau at wave 7; from M8 on an endless run keeps
changing shape, look and pressure:

- **Sectors** — `sector = ceil(wave / 5)`, and four palettes cycle through
  the sectors forever (sector 5 looks like sector 1 again): **Azure
  Drift**, **Rose Nebula**, **Emerald Depths** and **Amber Wastes**. Each
  palette tints the background, the starfield and a subtle under-glow
  under the formation. At every sector boundary the WAVE card gains a
  second line — `SECTOR <n>` (and the palette changes with it). Boss waves
  keep their own look — the red "⚠ WARNING" card and the boss itself are
  untouched — but the sector palette still applies around them.
- **Formations** — waves 1–5 always fly the classic swaying grid. From
  wave 6 the seeded RNG picks the shape per wave: **grid**, **wedge** (a V
  pointing down), **pillars** (two vertical columns at the field edges)
  or **stagger** (checkerboard-offset rows). Every shape keeps the wave's
  enemy count.
- **Dive patterns** — from wave 6 the dive scheduler also rolls each
  dive's pattern on its seeded channel: the original side-swooping **arc**,
  a **sweep** (an S-curve that crosses from one side of the screen to the
  other) or a **pincer** — a PAIR of divers that bulge outward and then
  converge on the ship's x from opposite sides. Divers always rejoin the
  formation after.
- **Continued growth** — past the wave-7 plateau the pressure keeps
  climbing: dive gaps shrink ×0.97 per wave (floor 600 ms, reached around
  wave 21), the enemy fire interval shrinks ×0.98 per wave (floor 260 ms,
  around wave 25) and enemy bullets fly +1 % faster per wave (capped at
  +40 %). Waves 1–7 keep their exact original numbers.
- **Wave modifiers** — from wave 8 each wave has a 30 % chance (seeded) to
  run with ONE twist, announced under the WAVE card's label:
  - **Swift Winds** — dives run 40 % faster.
  - **Mirror Hue** — the wave's hue roles swap: the cyan ratio inverts, so
    the formation comes in on the opposite mix.
  - **Shard Rush** — shard drops ×2.
  - **Iron Rain** — enemy fire rate +50 %, but drops ×1.5.

  Boss waves never get a modifier. The pure rules live in
  `src/logic/sectors.js`, `src/logic/modifiers.js`, the shape math in
  `src/logic/formation.js` and the patterns in `src/logic/dive.js` — all
  seeded (`?seed=N` covers them) and unit-tested.

Debug: `?shape=wedge` (or `pillars`/`stagger`/`grid`) forces the formation
shape, `?modifier=swiftWinds` (or `mirrorHue`/`shardRush`/`ironRain`)
forces the wave modifier — both skip the seeded roll and work on any wave.

### Pause menu

`P` (or the touch pause button) freezes the world and raises a menu:
**RESUME**, **SETTINGS** and **QUIT TO HANGAR**. The game also pauses
**itself** when you leave mid-run — tab hidden, app switch or window blur —
so you never come back to a lost life (it never auto-resumes; you resume
from the menu; never in demo mode or over the upgrade cards). Keyboard: `↑`/`↓` (`W`/`S`)
move the cursor, `Space`/`Enter` confirms, or use the direct keys **`R`
(resume)** and **`Q` (quit)**; `P` still toggles. On touch, every row is a
≥44 px tap target. **Quitting mid-run still banks the run**: the shards
collected so far and the score (as a possible high score) fold into the save
through the same path Game Over uses — currency you keep even if you walk
away — and the run is banked exactly once per run. The paused screen also
shows the run at a glance: **SCORE · ◆ shards · WAVE · LIVES** under PAUSED.

### Settings

From the Title press **`S`** (or tap SETTINGS), or pick **SETTINGS** in the
pause menu. Five rows — six where the browser has the Vibration API — all
keyboard- and touch-operable:

- **SFX VOLUME (0–100 %)** — `←`/`→` steps by 10 %, or tap the slider to
  set it; a test chime plays on every change so the level is audible. The
  volume scales the jsfxr-generated sound bank (it re-renders at the new
  level on the next sound) and persists immediately.
- **MUSIC VOLUME (0–100 %)** — the same controls for the Web Audio music
  engine (see [Music](#music)); the bus level changes live and persists
  immediately (default 60 %).
- **SHAKE STRENGTH (0–100 %)** — `←`/`→` steps by 10 %, or tap the slider to
  set any value. It scales **every** camera shake in the game (player hits,
  near misses on divers, tank kills, supernova booms, wave clears); 0 % turns
  shake off entirely (the v3-M11 replacement for the old on/off switch).
- **COLORBLIND MARKS ON/OFF** — draws a **▲** (magenta) / **●** (cyan) sigil
  on every enemy body, enemy bullet, the player hull and the HUD hue swatch,
  so hue is never colour-only. Default off; marks off leaves the classic look.
- **REDUCED FLASHING ON/OFF** — suppresses every full-screen camera flash
  (player hit, boss death, the wave-start flash) while keeping small enemy-local
  flashes, and clamps shake to at most 30 %. The GameOver new-best moment
  stays calm too (count-up without the shimmer). Default off.
- **VIBRATION ON/OFF** (phones with `navigator.vibrate` only) — short
  buzzes on losing a life, a boss kill, using your ability and the ability
  coming off cooldown. Default on; never in demo/attract mode or while the
  page is hidden.

All three apply to the **next run** (the volumes apply immediately) — noted
on screen. BACK (`Esc`/`H` or the button) returns to whatever opened it.

### Accessibility

The three accessibility rows above cover the main needs: **shake strength**
(for motion sensitivity — 0 % disables screen shake completely), **colorblind
marks** (a shared ▲/● glyph system so magenta and cyan never rely on hue
alone) and **reduced flashing** (no full-screen flashes, shake capped at
30 %). The **first-run tutorial** (below) teaches the hue rule before the
first wave can hurt you, and a new high score counts its score up gently
instead of relying on the flare alone. Every screen is fully keyboard- and
touch-operable with ≥44 px targets.

### Music

The soundtrack is **synthesized in code with the Web Audio API** — no audio
files, no libraries. A lookahead scheduler runs every track's step patterns
(pure data in `src/logic/soundtrack.js`, with the menu's in
`src/logic/music.js`) through oscillators, filters and a noise buffer. Each
run's track follows the journey:

- **A theme per sector** — AZURE DRIFT (airy, 112 bpm, A aeolian), ROSE
  NEBULA (warm pulse, 124, F♯ dorian), EMERALD DEPTHS (deep and dark, 96,
  C phrygian), AMBER WASTES (driving and gritty, 138, D minor). Each has
  its own groove, bass, lead timbre and a repeating hook, in **A → B → A′
  sections** (8 bars each) with drum fills at phrase ends. From sector 5 on
  the four themes cycle **+8 bpm with an extra layer**, so loops still feel
  new. The track **builds within a sector**: wave 1 is drums+bass, later
  waves add the arp, the lead hook and the pad. Each sector also gets a
  quiet code-drawn background motif (wisps, petals, grid+bubbles, heat
  bands) behind the starfield.
- **A theme per boss** — TWIN GATE ("Gatekeeper", 148), THE WARDEN ("Iron
  Choir", 152), HIVE QUEEN ("Queen's Swarm", 156), ECLIPSE ("Twin
  Umbra", 144), THE LOOM ("Warp Bound", 150), MIRROR SENTINEL ("Silver
  Answer", 128) and COIL SERPENT ("Copper Coil", 158), each a full
  64-bar arrangement, with a **warning sting**
  on the ⚠ card and a **victory sting** when the boss dies.
- **Stings** for wave clear, a new best score and game over, always in the
  key of whatever is playing.
- **Menu** (92 bpm) — ambient pad + bells under the Title and every menu
  screen.
- **Chain layers** ride on top of the run's track: at **chain ≥ 5** an extra
  octave arp joins, at **chain ≥ 10** a shimmer floats on top (both drop out
  the instant the chain breaks).

Track changes land **on a bar line with a 250 ms crossfade** — never two
tracks stacked, never a note cut off mid-way. Audio starts only after your
first key press or tap (browsers block sound before a user gesture), the
music **suspends when the tab is hidden**, and **`M` mutes both** the music
and the sound effects. `window.__musicState()` exposes the active track /
pending track / layers / stings / mute as an e2e seam.

### How to play screen

Press **`?`** (Shift + `/` — it collides with no other key) or tap **HOW TO
PLAY** on the Title. One screen, drawn in code: the rules (hue matching
first) plus the controls for your device — the keyboard table
(`←→`/`AD`, `Space`, `X`/`Shift`, `Z`, `P`, `M`, `F`) on non-touch devices,
the touch hints (drag, hold, ◆, ✦, ▮▮, tap) on touch devices (`?touch=1`
counts as touch). `Esc`/`H` or a tap closes it. The screen also has a
**TUTORIAL** row (or press **`T`**) that replays the first-run hints from
wave 1 (see below) without touching the rest of the save.

### First-run tutorial

The first time you start a run (fresh save), wave 1 teaches the four core
inputs with a caption bar under the play field: **MOVE** (until you steer
30 px), **FIRE** (until you shoot), **MATCH THE HUE** (until you flip) and
**USE YOUR ABILITY** (until the ship's ability fires — `Z` on keyboard, the
**✦** button on touch; a pulsing gold ring points at the ✦ button and the
hint's second line explains the readiness ring).
While a hint is waiting, the world runs at **0.4× speed** — bullets crawl
and no new dives start — and hands back to full speed the moment the hint
is done. **Any other key or tapping SKIP** dismisses every hint at once.
Finishing or skipping sets `tutorialDone` in the save, so it never plays
again on its own; **TUTORIAL** on the How to Play screen (or `T`) replays it
any time. `?tutorial=0` opts out entirely (used by the test suite).

### Abilities

Every ship has one **active ability** on a cooldown, fired with **`Z`** (or
the **✦ button** bottom-left on touch). A cooldown ring around the indicator
under SCORE (and around the touch button) fills as it recharges — gold when
ready. The ability never fires while the world is frozen (pause menu, upgrade
cards, WAVE card) and the demo autopilot uses it too, when a diver closes in.

| Ship | Ability | Effect | Cooldown |
| --- | --- | --- | --- |
| **Whisper** | **Dash** | 240 px burst toward your facing, 250 ms of i-frames | 8 s |
| **Wasp** | **Hue Burst** | 12-shot fan alternating magenta/cyan | 10 s |
| **Bulwark** | **Aegis Wall** | 4 s invulnerable (shield ring up) | 12 s |
| **Prism** | **Hue Pulse** | nova dealing 2 damage to ALL current-hue enemies | 9 s |
| **Lancet** | **Overcharge** | 3 s of DOUBLE damage | 18 s |
| **Moth** | **Flare** | a decoy that pulls the next DIVES toward it for 3 s | 16 s |
| **Anvil** | **Quake** | shockwave: the formation is knocked back UP, divers stunned 1.5 s | 20 s |
| **Echo** | **Rewind** | snap back to where you were 2 s ago | 14 s |
| **Halo** | **Hue Nova** | nearby enemy bullets BECOME SHARDS that fly to you | 18 s |

The Hangar's permanent **Coolant** track (2 tiers) shortens every ability's
coldown by 15% / 30%. The e2e tests fast-forward a cooldown with the
in-scene `debugAbilityRecharge()` method (it just stamps
`abilityReadyAt` to now).

### Choosing a ship

Pressing **Space** (or tapping) on the Title opens the **ship select** screen
before every fresh run. All ships are shown — PAGED four per page (v5-M9:
**‹ ›** or the arrows walk all of them and the page follows; tap **‹ ›** or a
ship card on touch) — with their stats (speed,
lives, fire rate as bars), a description and a price; **← →** or **A D** (or
tap **‹ ›** / tap a ship) moves the highlight and **Space / Enter** (or tap
**START**) equips and starts the run with the highlighted ship. Locked ships
show their shard price and cannot start — confirming one flashes *"LOCKED —
earn shards in the Hangar"*. **Esc**/**P** (or tap **BACK**) returns to the
Title. Your choice is saved as the equipped ship, and **retrying from Game
Over goes straight back into a run with the same ship** (ship select is the
Title's job — faster loop).

### The Hangar (the shop)

Press **H** on the Title (or tap **HANGAR**), or press **H** on Game Over (or
tap **HANGAR TO SHOP**), to open the **Hangar** between runs. Your shard
balance (◆) is shown top-right at all times. Four tabs — **1 SHIPS**,
**2 UPGRADES**, **3 COSMETICS**, **4 MISSIONS** — switch with **1 / 2 / 3 / 4**
(or **Tab**, or tapping a tab header); arrows move a cursor; **Space** buys/equips the
cursored item; **Enter** (or the **LAUNCH** button) starts a run with the
equipped ship; **H**/**Esc** (or **BACK**) returns to the Title. On touch, a
tap on any item buys/equips it directly and every target is ≥44 px.

- **Ships** — unlock (BUY) and equip the ships with shards (nine pages
  included, v5-M9; the SHIPS tab pages four rows at a time — **‹ ›**, the
  cursor or **PageUp/PageDown**); a fresh unlock is equipped immediately.
  LAUNCH flies the equipped ship.
- **Upgrades** — the five permanent tracks (data in `src/logic/shop.js`):
  **Hull** (+1 starting life per tier — the run starts with
  `ship.lives + tier`), **Precision** (+8% fire rate per tier, folded into
  the fire cooldown), **Magnetism** (+20% shard pickup radius),
  **Scavenger** (+5% shard drop chance) and **Coolant** (−15% ship-ability
  cooldown per tier, −30% at II). Tier pips and the next-tier price
  are shown per track; maxed tracks read MAX.
- **Cosmetics** — looks only, never gameplay: **color** paints a small
  accent stripe on the ship's tail (the magenta/cyan hull is never
  recoloured, so hue readability is untouched), **trail** changes the
  player-shot trail (dot / ribbon / sparks / plasma) and **boom** changes
  the enemy explosion (burst / ring / shatter / supernova — supernova adds
  a flash and a camera shake). Buying a cosmetic equips it; owned ones can
  be re-equipped any time. The attract/demo backdrop always keeps the
  default look.

The roster (data in `src/logic/ships.js`):

| Ship | Price | Feel |
| --- | --- | --- |
| **Whisper** | free | Balanced triangle. 3 lives, 260 speed, 200 ms shots. |
| **Wasp** | 100 ◆ | Narrow dart, tiny hitbox (0.6×). Fast (350) and fragile (2 lives), 160 ms shots. |
| **Bulwark** | 250 ◆ | Wide hexagonal hull (bigger hitbox, 1.2×). Slow (190) but 4 lives **and starts each wave with an Aegis shield charge**. |
| **Prism** | 400 ◆ | Two-tone diamond. Its gun **alternates magenta/cyan shot by shot** regardless of your hue — the flip key is decorative for its gun (the HUD shows an `ALT` tag). |
| **Lancet** | 600 ◆ | Long needle. Slow, hard-hitting: **2 damage per shot, and every shot pierces ONE enemy**. Ability: OVERCHARGE. |
| **Moth** | 800 ◆ | Twin-antenna hull. **Diagonal side guns every volley plus a weak forward shot at half cadence**. Ability: FLARE — a decoy the divers chase. |
| **Anvil** | 1000 ◆ | Heavy slab. **Slow 2-damage shells** (bigger, slower bolts), 4 lives. Ability: QUAKE — a shockwave that knocks the formation back up and stuns divers. |
| **Echo** | 1300 ◆ | Layered chevrons. **Every 4th volley repeats 150 ms later as a translucent GHOST VOLLEY** that damages and chains like the real one. Ability: REWIND — snap back to where you were 2 s ago (a position ring buffer watches your path). |
| **Halo** | 1600 ◆ | Ring-and-dots hull flown with **two orbiting satellites, each of which blocks ONE enemy bullet then recharges 6 s later** (individually). Ability: HUE NOVA — nearby enemy bullets convert to shard pickups that scatter to you. |

From wave 2 on, the formation mixes a widening roster — shape and behavior
go together (data in `src/logic/enemyTypes.js`): **triangles** are basic
 Divers, **diamonds** are Snipers that hold the top row and fire aimed shots,
**big hexagons** are 4-hp Tanks that flash when chipped and speed up when hurt,
**rings** are Splitters that burst into two quick **square** Splitlings on
death, and **darts** are Kamikazes that skip the formation and dive at you
dead straight. Three late arrivals join from wave 6: **hollow diamonds** are
Flinkers that flip hue every 2.5 s (a glow swells just before each flip);
**ringed hexagons** are Guardians whose 2-hp shield soaks hits first and
whose linked row-neighbor takes NO damage until the Guardian dies (follow
the link line); **wide triangles** are Miners that hover high and drop hue
carrying **mines** — shoot a mine in ITS hue to pop it, any other hue
passes through. Four more arrive from wave 7 (data in
`src/logic/v5enemies.js`): **ringed orbs** fly in MAGENTA+CYAN **Binaries**
joined by a thin beam — kill both within 1.5 s or the dead one REBUILDS at
1 hp; **hex shells** are slow **Bastions** whose shell hue soaks hits (like
a Guardian shield) over a core in the other hue, so you must flip hue
mid-kill; **thin darts** are **Lancers** that park, draw a 0.5 s LINE
TELEGRAPH and charge along it at ~3× cruise speed — see the line, get off
it; and **broad moths** are **Weavers** that fire slow sine-wave bullet
curtains that ALWAYS leave a gap you fit through (drift with it). From
wave 8, elite spawns ramp from 12% to 30% (by wave 30):
**Elites**: a pulsing white outline, double hp, double points, +50% drop
chance and +2 shard value. Kills score by type (10 / 25 / 40 / 15 / 20 / 5 /
30 / 45 / 35 / 30 / 50 / 20 / 35 points, elites ×2); the high score is kept
locally.

| Key | Action |
| --- | --- |
| `←` `→` or `A` `D` | Move |
| `Space` | Fire (hold for auto-fire) |
| `X` or `Shift` | Flip hue (magenta ⇄ cyan) |
| `Z` | Ship ability (see Abilities; cooldown ring under SCORE) |
| `P` | Pause (opens the pause menu; `P` again resumes) |
| `R` / `Q` | While paused: resume / quit to the Hangar (banks the run) |
| `↑` `↓` + `Space` | While paused: walk the pause menu and confirm |
| `M` | Mute |
| `F` | Toggle fullscreen (or tap the corner button) |
| `H` | Open the Hangar (from the Title and Game Over) |
| `S` | Share the run (from Game Over; on the Title `S` is Settings) |
| `D` | Start today's DAILY run (from the Title) |
| `T` | Open the STATS screen (from the Title); replay the tutorial on the How-to-play screen |
| `C` | Open the CODEX screen (from the Title and the How-to-play screen) |
| `←` `→` / `↑` `↓` | On the CODEX: walk the entries (pages follow) / flip pages; `‹` `›` taps and a drag flick page on touch |
| `S` | Settings (from the Title) |
| `?` | How-to-play screen (from the Title) |

In the pause menu: `↑` `↓` move, `Space`/`Enter` act, `R` resumes, `Q` quits
to the Hangar, `P` also resumes. In settings: `↑` `↓` move between rows,
`←` `→` adjust volume / toggle shake, `Space` acts, `Esc` goes back.

In the Hangar: `1` `2` `3` `4` (or `Tab`) switch tabs, arrows move the cursor,
`Space` buys/equips, `Enter` launches a run, `H`/`Esc` go back to the Title.
On the MISSIONS tab there is nothing to buy — the rows are read-only.

### Missions, daily runs and stats

**Missions (v3-M10).** The Hangar's **4 MISSIONS** tab always shows exactly
**three active missions** drawn from a pool of twelve
(`src/logic/missions.js`). Each row shows the goal, a progress bar and the
shard reward (◆ 15–40). Progress accrues **across runs** and persists in the
save: "reach wave 5" missions keep your best, "destroy 10 tanks"-style
missions add up. When a mission crosses 100 % the reward is paid **once**, at
the end of the run that completed it (Game Over lists every finished mission
under **MISSION COMPLETE** with its exact shard line — the bonus is already
inside TOTAL; the Hangar shows a "MISSION COMPLETE — +N ◆ BANKED" flash when
you arrive from a run that finished missions). A completed mission is then
replaced by a seeded draw of an unowned one, so no mission repeats until the
whole pool has been cycled.

**Daily run.** Press **D** (or tap **DAILY RUN**) on the Title — or load
`?daily=1` — to fly **today's fixed ship** (one of the hulls, chosen by
day of year; every hull counts as owned for the daily, nothing is equipped or
unlocked). Ship select is skipped; retry from Game Over re-flies the same
daily. A daily's score never touches the global high score — it competes
against its own **DAILY BEST** (shown on Game Over in place of the high
score), and the last **seven** daily records are kept in the save
(`dailyBests`, keyed `YYYY-MM-DD`). Sharing a daily (Game Over `S`/SHARE)
labels it `HUEBREAKER DAILY YYYY-MM-DD — …` with that date key. Dailies DO
count toward the stats and the run count, like any other run.

**Stats screen.** Press **T** (or tap **STATS**) on the Title to see the
career readout (`src/scenes/Stats.js`): runs played, best wave reached,
bosses beaten (one row per boss of the rotation), favourite ship (most-played
hull) and best hue chain. `H`/`Esc`/BACK returns to the Title. The numbers
live in the save's `stats` block and are folded in at every run end.

**Codex screen.** Press **C** (or tap **CODEX**) on the Title — or the
CODEX button on How to Play — to open the catalog of everything you've met
(`src/scenes/Codex.js`, rules in `src/logic/codex.js`): every enemy type
(including the M7 four), the elite, all eight bosses and the four wave
modifiers, six per page (`←` `→`/`AD` walk, `↑` `↓` page, `‹` `›` taps or a
drag flick on touch). Entries you haven't met are darkened silhouettes
named **???**; met ones show their colors, name, the one line on how to beat
them and your kill count — bosses also show your **best kill time**. Kill
counts ride the save's `kills` map (folded in at every run end); beaten
bosses and seen modifiers are recorded the moment they happen
(`metBosses`/`metModifiers`/`bossBestTimes`). `H`/`Esc`/BACK returns.

### Upgrade cards

Every time you clear a formation the world freezes and **3 upgrade cards**
appear — pick one to continue into the next wave. Cards show a name, a
rarity (COMMON grey, RARE cyan, EPIC magenta), a **Lv** badge when you already
own the upgrade (the line below shows the NEXT level's numbers) and a one-line
effect; the pool lives in `src/logic/upgrades.js` (43 cards — 39 base +
4 evolutions, weighted 60/30/10, levels 0–III), derived stats in
`src/logic/runEffects.js` and the flip-reward upgrades (v5-M4:
**Chromatic Mark**, **Flip Charge**, **Rhythm**, **Parry**, **Overflow**,
**Chain Arc**, **Second Wind** — math in `src/logic/flipUpgrades.js`).
Picking a card whose two halves both sit at III offers its **EVOLVED** card
instead (gold frame). Wrong-hue shots **never** deal damage: with
**Chromatic Mark** a wrong-hue hit leaves a mark (hue-coloured pips) and
your next MATCHING hit deals +1 per mark — and the **Hue Storm** evolution
(chromaticMark + novaFlip) makes flipping detonate every mark on screen.
On a TOUCH run the move-speed-only cards (Thrust) never appear in a draft
or the card shop — the ship goes straight to the finger.
**Cursed cards** (☠, red panel) carry a big upside and a
permanent downside line. Pick with **`1` `2` `3`** directly, or move the
highlight with **arrows / `A` `D`** and confirm with **`Space` / `Enter`**;
on touch, **tap a card**. The card screen doubles as a small shop: **`R`**
rerolls the non-locked cards and **`L`** locks the highlighted card so it
rides to your NEXT pick screen — each costs run shards (◆; reroll price climbs
10 → 20 → 40 → 80 per run, capped at 80, lock is 10) and both have on-screen buttons on touch;
tap **LOCK** then tap a card to lock there. Upgrades stack for the rest of
the run (fire rate, bullet speed, spread, piercing, a shield, wing drones,
extra lives, crits, ricochets, ...) and reset when the run ends; unspent run
shards are banked at run end, spent ones are not. `P` is ignored while the
cards are up (the world is already frozen for the pick); the attract-mode
backdrop skips the screen, while `?demo=1` shows it and the autopilot picks
by itself.

### Feel & performance (v3-M12)

- **Hit-stop**: killing a TANK, a GUARDIAN or a boss part freezes the world
  for 60 ms (a dedicated physics-pause holder + a loop-clock window in the
  update loop — it can't disturb the pause bookkeeping or the fair-fire /
  dive deadlines; see `src/scenes/game/feel.js` for the full safety
  argument). The boss's own death does NOT hit-stop — it owns a slow-mo
  beat instead.
- **Damage numbers**: non-fatal hits on 4+ max-hp enemies (tanks and their
  elite doubles) and every landed boss-part hit float a small white "-N"
  (capped at 8 concurrent, white so it never carries hue meaning).
- **Low life**: at 1 life left the LIVES readout turns red and pulses
  slowly, and a soft red vignette fades in around the screen edges. Under
  **Reduced flashing** both become a static dim — same cue, no motion.
- **Wave clear**: clearing a formation bursts a ring and slides "WAVE
  CLEAR" across the screen; the upgrade card waits for the slide to finish
  so the two never overlap. On boss waves the slide only starts after the
  boss's death sequence completed.
- **Boss finale**: the core death keeps its staged explosions and gets a
  second 500 ms slow-mo on the FINAL blast (the opening impact already plays
  one), then the shard payout and the wave-clear slide.
- **Particles are budgeted**: every burst goes through a global cap of 150
  alive particles (`src/logic/particleCap.js`), score popups stay capped at
  12, damage numbers at 8, and bullets / enemy bullets / mines / shards /
  trail ghosts are all pooled.

### Touch controls

On touch devices (or with `?touch=1`) the keyboard controls keep working and
these are added:

- **Drag anywhere in the lower ~45% of the play area** to steer: the ship
  follows your finger horizontally. The first finger to touch down owns the
  movement; extra fingers are ignored for steering.
- **Hold** that finger down to auto-fire (same cooldown as Space); releasing
  stops.
- **◆ button** (bottom-right) flips the hue — works while another finger
  drags.
- **✦ button** (bottom-left) fires the ship's **ability** — the cooldown
  ring draws around it (see Abilities).
- **Pause button** (top-right) opens the pause menu (tap RESUME, or the
  button again, to carry on; tap QUIT TO HANGAR to bank and leave).
- **Tap anywhere** (outside the buttons) to continue on the Title (it opens
  ship select) and to retry on Game Over.
- Touch devices see touch hints ("DRAG TO MOVE", "HOLD TO FIRE", "TAP ◆ TO
  FLIP") instead of the keyboard table.

The fullscreen button lives in the starfield margin right of the play area on
wide screens, and falls back to the top-left of the play area (under the score)
on exact-fit screens, so it never collides with the flip button.

## Run it

No build step, no dependencies — it's plain ES modules. From the repo root:

```sh
python3 -m http.server 8080
```

Then open <http://localhost:8080>.

### URL options

- `?demo=1` (or `?demo=true`) — skip the Title and start the Game scene
  playing itself on autopilot (used for screenshots). The Title screen runs
  its own attract-mode backdrop internally; it doesn't need this flag.
- `?scene=<Key>` — start directly in a scene: `Title`, `ShipSelect`, `Hangar`,
  `Game`, `GameOver`, `Stats`, `Settings`, `HowTo` or `Codex`
  (case-insensitive). Settings and
  HowTo are overlay scenes normally reached from the Title or the pause menu;
  booted directly, their BACK falls through to the Title.
- `?pauseat=<ms>` — debug seam: auto-pause the Game once at that scene time.
- `?wave=N` — start the Game at wave N (clamped to 1..999). Multiples of 5
  from wave 5 on are boss waves (see "Boss waves" below).
- `?bosses=N` — debug seam: seed the run's bosses-passed counter at N
  (clamped to 0..99), so the next boss fight scales as if the run had
  already passed N bosses (e.g. `?scene=Game&wave=15&bosses=2`).
- `?boss=<key>` — debug seam (v5-M8): start the run AT a boss's rotation
  wave — keys `twin` (5), `warden` (10), `queen` (15), `eclipse` (20),
  `loom` (25), `mirror` (30), `coil` (35), `conductor` (40). Wins over
  `?wave=` when both are present; unknown keys are ignored.
- `?holdcard=1` — debug seam: stretch the WAVE / "⚠ WARNING" intro card to
  8 s so the frozen-world intro can be screenshotted or asserted on.
- `?seed=N` — deterministic randomness: gameplay randomness (enemy hue
  assignment, enemy type picks, dive swings, durations, scheduling, shard
  drop rolls and the upgrade card drafts) comes from seeded PRNG channels,
  so the same seed replays the same run at any frame rate.
- `?upgrade=<id>` — debug seam: the next upgrade screen offers the pool
  upgrade with that id as its FIRST card (unknown ids are ignored), so tests
  and screenshots can pick a known effect, e.g. `?upgrade=spread`. It also
  accepts a comma list, and each entry may be `id` or `id:level`:
  `?upgrade=spread:3,piercing:3` SEEDS the run owning spread at III and
  piercing at III from the first frame (the pause BUILD panel and the derived
  stats see it), which opens the Prism Lance evolution on the very first
  card screen; bare `id` entries also force that card onto the first screen
  the old way (`?upgrade=rapidFire` still works).
- `?offer=<id,id,id>` — debug seam: the next upgrade screen offers exactly
  these cards in this order (pinned verbatim, no draft), e.g.
  `?offer=spread,midasTouch,prismLance` for a screenshot showing a level-up,
  a cursed card and an evolution side by side. Combine with `?upgrade=` to
  seed levels under the pinned offer.
- `?runShards=N` — debug seam: start the run with N unspent run shards
  (clamped to 0..999), the currency the card screen's REROLL and LOCK buy
  (spend is deducted from the run's banked shards at run end), e.g.
  `?runShards=55` to watch the reroll price climb 10 → 20 → 40 → 80 (cap 80).
- `?god=1` (or `god=true`) — debug seam: the player ignores all enemy damage
  (bullets, dives and mines). Used by the e2e roster tests to check tough
  waves; combined with the in-scene `debugHitType(type, hits[, filter])`
  helper the tests can damage or kill specific enemy types (or one specific
  enemy, via a filter predicate) without shooting them. The in-scene
  `debugEndRun()` method ends the run immediately (bypasses lives and god
  mode) so specs can reach GameOver deterministically.
- `?shards=N` — debug seam: spawn N shard pickups (clamped to 1..40) in a row
  across the mid-screen at Game start, for shard screenshots without killing
  anything.
- `?ship=<id>` — start the Game with that ship (`whisper`, `wasp`, `bulwark`,
  `prism`, `lancet`, `moth`, `anvil`, `echo` or `halo`; unknown ids fall back
  to the save's equipped ship). Boots the
  run directly, skipping ship select — used by the e2e specs and ship
  screenshots, e.g. `?scene=Game&ship=prism`. Without it, a run started from
  ship select (or from a Game Over retry) flies the save's equipped ship;
  the attract/demo backdrop is always the Whisper.
- `?chain=N` — debug seam: start the run with the hue chain already at N
  (clamped to 0..50), for capturing the CHAIN HUD / shimmer without grinding
  a chain first, e.g. `?scene=Game&chain=8`.
- `?shape=<id>` — debug seam: force the formation shape (`grid`, `wedge`,
  `pillars` or `stagger`) for every non-boss wave instead of the seeded
  pick (unknown ids are ignored), e.g. `?scene=Game&wave=12&shape=wedge`.
- `?modifier=<id>` — debug seam: force the wave modifier (`swiftWinds`,
  `mirrorHue`, `shardRush` or `ironRain`) for every non-boss wave instead
  of the seeded 30 % roll (unknown ids are ignored), e.g.
  `?scene=Game&wave=12&modifier=ironRain`.
- `?daily=1` (or `daily=true`) — skip the Title and ship select and launch
  **today's daily run** directly (the same run the Title's `D` key / DAILY RUN
  button starts): the fixed hull of the day, the score banking into
  `dailyBests` instead of the global high score. The run's randomness is
  seeded from the date (every player gets the same daily that day); `?seed=`
  overrides that seed. Combines with `?wave=` etc. like any other run.
- `?fps=1` (or `fps=true`) — v3-M12: a small frame-time overlay under the
  right-edge HUD (current ms · median ms, refreshed 4×/s). The underlying
  frame-time ring buffer is always sampled, which is also how the perf
  e2e spec works: `tests/e2e/perf.json` runs wave 20 with Spread III +
  Wing Drone at 390×844 and asserts the MEDIAN frame time stays ≤ 20 ms
  over 5 s of busy play (`scene.measureFrameTimes(ms)` is the seam).
- `?touch=1` (or `?touch=true`) — force touch mode (touch UI, drag controls
  and touch hints) on any device. Used by the e2e specs and screenshots;
  real touch devices are detected automatically.
- `?tutorial=0` (or `?tutorial=false`) — never start the first-run
  tutorial, even on a fresh save. The e2e suite uses it so wave-1 specs test
  wave mechanics, not the hints.
- Options combine, e.g. `?demo=1&scene=Title`.

## Saving

Progress is stored locally in one versioned JSON object under the
localStorage key **`huebreaker.save.v2`** (the key keeps its historical name
on purpose; the payload's `version` field is authoritative — it is **3**
since v3-M11). Code in `src/logic/save.js`. It holds: shards, high score,
best hue chain (`bestChain`), equipped/unlocked ships, permanent upgrade
tiers, owned/equipped cosmetics, **`stats`** (runs, best wave, bosses beaten
per type, plays per ship), **`missions`** (the three active missions, their
progress and the completed list), **`dailyBests`** (up to seven dated
daily-run records), **`tutorialDone`** (v3-M11) and **settings** — sfx
volume, music volume, **`shakeStrength`** (0–100, v3-M11), **`colorblind`**
and **`reducedFlash`** (both default off, v3-M11).
The v5-M14 codex fields ride the same format with per-field defaults: the
beaten-boss list (**`metBosses`**, like `metEnemies`), the wave modifiers
seen (**`metModifiers`**), the lifetime kill counts per enemy id
(**`kills`**, folded in from every run's kill tallies at each run end) and
the best boss kill time in seconds per boss id (**`bossBestTimes`**, absent
= never beaten, recorded the moment a boss fight is won).
The Hangar's purchases (and ship/cosmetic equips) are saved immediately via
the pure transitions in `src/logic/hangar.js`.
The save is stamped with a `version` number; saves from an older version are
migrated on load (v1's `huebreaker.highscore` key is folded in once, then
left untouched), and an unknown future version is never overwritten by a
downgrade. Missing, corrupt or hostile data degrades to a fresh save — it
never crashes or throws.

**Screen shake setting:** `settings.shakeStrength` (default `80`) scales
every camera shake in the game — player hits, near misses on divers, tank
kills, supernova booms and the wave-clear rumble — and 0 % gates it out
entirely; Reduced Flashing clamps it to at most 30 % for the run. The Game
reads it when a run is created, so shake changes apply to the next run while
the volumes apply immediately (the sound bank re-renders at the new level,
the music bus gain follows live). **v2 → v3 migration:** a v2 save's
`settings.screenShake` folds in losslessly — `false` becomes 0, `true` (or
missing/hostile) becomes 80 — the legacy field is dropped, and a migrating
player is treated as having seen the tutorial (`tutorialDone: true`). **Music volume:** `settings.musicVolume` (default `0.6`,
v3-M9 — rides the v2 format, no version bump) scales the Web Audio music bus
(see [Music](#music)); saves without the field default to it.

## Development

- Tests (Node's built-in runner, no packages): `node --test tests/`
- Headless screenshots: `scripts/shot.sh "?demo=1" shots/demo.png 9000`
  (prints `OK <path>`; exit code 2 means the page threw JavaScript errors).
- When unsure of a Phaser 3 API, `docs/phaser-3.90.0.d.ts` has it all.
