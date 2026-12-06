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