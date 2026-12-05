# PROGRESS

Log of the overnight build. Most recent at the bottom (summary goes on top when the run ends).

## Decisions

- Game name: **HUEBREAKER**. Twist: hue matching (magenta/cyan), see `DESIGN.md`.
- Working on branch `overnight-v1`, not main.
- Canvas fixed at 480×640 to match `scripts/shot.sh` window size.

## Milestones

### M1 — Core ✅ (commits db885a9, b62ed36)
- What: real Phaser config in `src/main.js` (480×640, #05010f, arcade physics); scenes
  `Title`/`Game`/`GameOver`; `?scene=<Key>` (case-insensitive, explicit key map) starts a
  scene directly; `src/entities/Player.js` (code-drawn neon cyan ship, arrows/AD move,
  world-bounds clamped, Space hold-to-autofire 220 ms) and `src/entities/Bullets.js`
  (upward bolts, despawn off-screen, safe double-destroy guard).
- Checked: `node --test tests/` passes; shot.sh exits 0 for Title/Game/GameOver (incl.
  lowercase `scene=game`); opened PNGs — ship renders bottom-center, no page errors.
- Reviewer pass done (worker → reviewer → worker chain); review fixes applied.
- Known issues: firing can't be shown in a static headless shot (no keypresses); M2's
  `?demo=1` screenshot must prove bullets in flight. No bullet pooling yet (fine at M1
  rates; revisit if M4+ shows churn).