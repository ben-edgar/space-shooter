# Overnight run 4: HUEBREAKER v4

You are running UNATTENDED overnight. Nobody can answer questions or approve
anything until morning. Make sensible decisions yourself, write the important
ones down in `PROGRESS.md`, and keep going. Follow `AGENTS.md` at all times:
it has the tech rules, the test tools, the definition of done, and how to use
subagents.

HUEBREAKER v3 is built, merged, and live. You are the only one who writes the
game's code (see "Who writes the code" in `README.md`). Tonight: fix five real
bugs (one found on a phone, four found in review), then make the game
friendlier, clearer and more fun to share across 12 milestones, ending with a
music overhaul. Read the top
of `PROGRESS.md`, `README.md` and `DESIGN.md` to learn what exists. Hue
matching stays the core rule.

## Step 0: Branch

- Check `git branch --show-current` says `overnight-v4`. If not,
  `git switch overnight-v4` (it already exists on origin).
- `git push -u origin overnight-v4`, then `git push` after every milestone
  commit. Never push to `main`.

## Step 1: Design (do this yourself)

Add a short "v4" section to `DESIGN.md` with concrete numbers and wording for
everything below (hint text, callout text, timings, vibration lengths). Numbers
and text go in data tables in `src/logic/`. Commit and push: "v4 design".

## Step 2: Milestones, in order

Each one uses worker → reviewer → worker, adds unit tests and `tests/e2e/`
specs, and the whole suite must pass before the commit.

### M1. The game must start at the top of the screen (most important; do not move on until it works)

**The bug.** In Firefox for Android, with a normal browser profile, the game
loads but sits too low: the HUD (SCORE, HUE, LIVES, the fullscreen and pause
buttons, the ability readout) starts about a third of the way down the screen,
with empty starfield above it, and the bottom of the play area (the ship, the
touch buttons) runs off the bottom of the screen. The Ship Select screen has
the same dead space above "SELECT SHIP". It happens on the game page itself,
in fullscreen, and when the game is shown full-window inside a same-origin
frame on the website. Chrome on the same phone is fine, and a Firefox private
window is fine, so it depends on browser state (a saved zoom level is a likely
trigger), not on the device.

**The cause.** The game's size follows the page's layout height (`100%` of
`html`/`body`, then Phaser's `Scale.EXPAND` reading its parent). In that
Firefox state the layout viewport is taller than what is actually visible, so
the canvas is laid out taller than the screen. v2 has the same sizing code, so
this is not new v3 code; it just hadn't been seen.

**What a good fix looks like.**
- The game sizes itself to what is visible: `window.visualViewport` (its
  `width`, `height`, `offsetTop`, `offsetLeft`) when it exists, falling back to
  `innerWidth`/`innerHeight`. Never larger than the window's own inner size.
- When framed by a same-origin page, also respect how much of the frame the
  parent page actually shows (the parent's visual viewport against the frame's
  position). A cross-origin parent must not throw: fall back quietly.
- It keeps up live: visual viewport `resize` and `scroll`, window `resize`,
  orientation changes, entering and leaving fullscreen, and the phone's
  toolbars showing and hiding. Sizes can settle a moment after those events,
  so re-check briefly afterwards. Nothing gets stranded off screen mid-run.
- The HUD is anchored to the top of the VISIBLE area and the ship and touch
  buttons to its bottom, at every size.
- Keep the sizing math in a pure module in `src/logic/` (no DOM), with unit
  tests: a visual viewport shorter than the window, one with an offset, a
  framed case where the parent shows only part of the frame, a hostile or
  missing parent, and tiny or zero sizes (never below 1 px).
- e2e (headless Chrome can't reproduce Firefox, so simulate it): at "phone"
  and "phone-landscape", use `eval` steps to replace `window.visualViewport`
  with a stub that reports a smaller height and an offset, fire its `resize`
  event, then check the canvas height matches the stub, the score text sits
  within 40 game pixels of the visible top, and the ship sits inside the
  visible bottom. Restore the real viewport and check it grows back.
- Don't change how Chrome, desktop or a normal phone looks: screenshot all
  three sizes before and after and compare.

### M2. Four bugs found in review (fix all four before moving on)

Each fix needs a unit test or e2e spec that fails before the fix and passes
after. Update any existing check that asserted the buggy behavior.

**a. Slow-mo runs fast.** The tutorial's slow-mo and the slow-mo beat after a
boss dies speed the world up instead of slowing it down. Arcade Physics'
`world.timeScale` is inverted: 1 is normal, 2 is half speed, 0.5 is double
speed. The code sets it straight to `TUTORIAL_TIME_SCALE` (0.4) and
`BOSS_SLOWMO_SCALE` (0.35), so the world runs about 2.5× and 2.9× too fast.
Keep those constants meaning "fraction of normal speed" and convert where they
are applied. Check `docs/phaser-3.90.0.d.ts` to confirm. The e2e checks in
`tests/e2e/m11-tutorial.json` and `tests/e2e/bosses.json` currently assert the
wrong direction; make them check that the world really is slower (e.g. an
enemy or bullet covers less distance per second during slow-mo than outside
it).

**b. Quitting mid-tutorial leaves it running.** Phaser reuses the Game scene
object across runs. If a run ends or is quit while a tutorial hint is up, the
next run (including the dimmed Title backdrop) still has the old tutorial
state: it keeps blocking dives and can call `setText` on text objects that were
destroyed with the old run. Every new run must start with no tutorial state
left over (state, bar and key handler cleared) before deciding whether to show
the tutorial. e2e: start the tutorial, quit to the Title from the pause menu,
check the Title backdrop has dives again and there are no page errors, then
start a normal run.

**c. The CHAIN counter disappears for good.** The first chain break fades the
CHAIN ×N text to alpha 0 and nothing ever brings it back, so later chains are
invisible. After the break flash ends, and whenever the chain reaches the HUD
threshold again, the text must be fully visible. e2e: build a chain past 5,
break it, build it again, and check the text is visible with alpha 1.

**d. A normal retry starts a daily run.** Game Over is also a reused scene, and
it only ever sets its daily flag to true, never back to false. After one daily
run, the next normal run's Game Over still thinks it is daily, so retry
launches a daily. Set the flag from each result every time. e2e: play a daily
to Game Over, go back to a normal run, reach Game Over, retry, and check the
run is not daily.

### M3. The tutorial teaches the ship ability

The first-run tutorial teaches move, fire and hue, but never the special
ability, so players don't know what the ✦ button does.

First, move the ability's keyboard key from E to **Z**: it's easier to press
and sits right next to X (the hue flip). Update every place that names or
handles the key (input, HUD, How to Play, README, existing specs). Then add a
fourth hint after the hue hint:
- It names the ship's own ability (DASH, HUE BURST, AEGIS WALL or HUE PULSE)
  and says what it does in a few words, e.g. "Z / TAP ✦ — DASH: A QUICK DODGE".
- It points at the controls: on touch, a pulsing arrow or ring on the ✦ button
  bottom-left; on keyboard, the Z key in the text.
- It explains the cooldown: the ring around ✦ and the top-left readout fill
  as it recharges and turn gold when ready. Briefly highlight that readout
  while the hint is up.
- Gate: wait until the ability is used once (make sure it is ready when the
  hint starts). Same skip rules, slow-mo and one-time save flag as the other
  hints; replaying from How to Play shows all four.
- How to Play gains one rules line about the ability and its cooldown.
- Unit tests for the new hint and gate; e2e on keyboard and touch that the
  hint shows, using the ability advances it, and the tutorial then finishes.

### M4. Make the ability readout and button obvious

The top-left readout is just a ring and a name (e.g. "DASH"), and looks like
something to tap. The ✦ button has no label.
- Readout: show the key with the name ("Z DASH" on keyboard, "✦ DASH" on
  touch), and while charging show the seconds left in small text; "READY" in
  gold when charged.
- Tapping the readout on touch also fires the ability, since players will try.
- The ✦ button gets a small ability name under it.
- When the ability comes off cooldown: a short gold pulse on the ring and the
  button and a soft chime (generated with jsfxr; respect the SFX volume and
  Reduced Flashing).
- Nothing may overlap the fullscreen button, the chain counter or the score at
  any size; check screenshots at all three sizes.

### M5. Show each ship's ability on Ship Select

Ship Select shows a description and stats but never mentions the ability, the
thing that makes ships feel different. For each ship, add the ability's name,
a one-line description and its cooldown in seconds (from the ability table,
not hardcoded text), and a small looping demo of it on the big hull preview
(e.g. Whisper blinks sideways, Bulwark's shield flares). Keep the layout clean
at phone and phone-landscape sizes.

### M6. Name the bosses

Boss waves open with a red "⚠ WARNING" card, but never say which boss it is.
Under the warning, show the boss's name (TWIN GATE, THE WARDEN, HIVE QUEEN)
and a one-line hint on how to beat it, in the hue-rule language the game
already uses (e.g. "BREAK BOTH PYLONS — EACH HAS ITS OWN HUE"). On a loop
(wave 20 onward) add the loop number ("HIVE QUEEN II"). The card can run a
little longer for this; keep the boss fair to fight once it ends.

### M7. Introduce new enemies the first time you meet them

The first time a save meets each enemy type that needs explaining (flinker,
guardian, miner, and the first elite), pop a short label over it with its name
and one line on how to handle it (e.g. "GUARDIAN — SHIELDS ITS NEIGHBOR. KILL
IT FIRST"). Show each one once per save (persist the list), never during the
tutorial, and never more than one at a time. Add them to How to Play as an
"ENEMIES" section that lists only the ones you've met.

### M8. Pause when the player leaves

If the tab is hidden, the phone switches apps, or the window loses focus
mid-run, open the pause menu so the player doesn't come back to a lost life.
Never auto-resume: the player resumes from the menu. Don't pause on the card
screen, the tutorial's own slow-mo, or in demo/attract mode. Pause-shifted
deadlines (ability cooldown, boss timers) must stay correct.

### M9. Haptics on phones

Short vibration (`navigator.vibrate`, feature-detected so browsers without it
are a quiet no-op) on: losing a life, a boss kill, using the ability, and the
ability coming off cooldown (a very light tick). A Settings toggle "VIBRATION
ON/OFF", saved, default on for touch devices; only shown where vibration is
supported. Never vibrate in demo/attract mode or after the page is hidden.
Unit tests for the pattern table and the gating.

### M10. Share a run

The game is meant to be shared with friends. On Game Over, add a SHARE button
(and `S` key) that shares a short text: score, wave reached, best chain, ship,
and for a daily run the date ("HUEBREAKER DAILY 2026-12-08 — WAVE 14 —
48,210"), plus the page's own address (`location.href` with no query). Use
`navigator.share` when available, otherwise copy to the clipboard and show
"COPIED!". If both fail, show the text on screen so it can be copied by hand.
No network calls. Build the text in a pure function with unit tests.

### M11. Make the Warden's safe gap clear

The Warden's sweeping wall of bullets has one moving gap to stand in, and its
marker is hard to read (it's on the known-rough list). Telegraph the gap
clearly before the wall fires: a bright outlined lane on the floor and a
matching notch along the wall, following the gap as it ping-pongs. It must be
readable with Colorblind Marks on and with Reduced Flashing, and the wall must
stay dodgeable by moving left and right.

### M12. A soundtrack that changes with the journey

Playtesting found the music isn't much fun and barely changes. Today there is
one gameplay pattern whose key shifts per sector (`SECTOR_ROOTS` in
`src/logic/music.js`), and one boss track shared by all three bosses. Make the
music something players notice and hum: each sector (the waves leading up to a
boss) should feel like a different place, and each boss should have its own
theme. Still no audio files and no libraries: Web Audio synthesis in code.

- **A theme per sector.** Each of the 4 sectors in `src/logic/sectors.js`
  (AZURE DRIFT, ROSE NEBULA, EMERALD DEPTHS, AMBER WASTES) gets its own
  original track built to match its name and palette. Make them clearly
  different, not the same song in a new key: tempo, groove and drum pattern,
  scale or mode, bass line, lead timbre (oscillator types, filter, envelope,
  detune), and a catchy lead melody (a hook) that repeats. E.g. AZURE DRIFT
  airy and floaty, AMBER WASTES driving and gritty. From sector 5 on, cycle the
  4 themes with a twist (e.g. faster, an extra layer) so loops still feel new.
- **Songs, not loops.** Each track has at least two sections (A and B, e.g. 8
  bars each) plus drum fills at phrase ends, so a few minutes of play don't
  repeat one bar. The music builds within a sector: later waves add layers
  (e.g. wave 1 of a sector is sparse, the wave before the boss is full).
  Hue-chain layers still build on top.
- **A theme per boss.** TWIN GATE, THE WARDEN and HIVE QUEEN each get their own
  intense boss track, plus a short warning sting that plays with the WARNING
  card, and a triumphant victory sting when the boss dies before the sector
  music returns.
- **Smooth changes.** Crossfade or change on a bar line at sector changes and
  into and out of boss fights; never stack two tracks or cut off mid-note. The
  wave card at a new sector shows the sector's name (e.g. "SECTOR 2 — ROSE
  NEBULA") as the new theme starts.
- **Short stings** for wave clear, a new best score and game over, in the key
  of whatever is playing. Menus keep their own track, freshened up.
- **The place, too.** Give each sector a light background motif drawn in code
  to go with its music (e.g. drifting nebula wisps, a faint grid, slow
  asteroid silhouettes, heat shimmer). It stays behind gameplay, never hurts
  readability, and respects Reduced Flashing and the particle cap.
- Keep it quiet enough under the sound effects at the default volume, and
  respect the MUSIC slider and mute.
- Data in `src/logic/`, unit-tested: track per wave (each sector, each boss),
  section order, layer counts per wave, and that every track's notes stay in
  its scale. e2e via debug seams: `?wave=1`, `6`, `11`, `16` play 4 different
  sector tracks, `?wave=5`/`10`/`15` play 3 different boss tracks, a boss kill
  returns to sector music, and only one track is ever active.
- Write a short "Soundtrack" section in `DESIGN.md` describing each theme, so
  the morning playtest knows what to listen for.

## Final QA (before the summary)

Play the whole loop with specs on desktop, phone and phone-landscape, including
the new tutorial hint, a boss kill and a share. Screenshot every screen and
gameplay at all three sizes, look at each one, and fix what's wrong. Saves from
v3 must load with nothing lost (add a migration only if the format changes).
Update `README.md`.

## Pacing a long run

- Hand reading, coding and screenshot-checking to subagents and ask for short
  reports.
- `PROGRESS.md` is your memory. If your context gets compacted, reread this file,
  `AGENTS.md` and `PROGRESS.md` first.
- Report test results as they are. "All passing" means you just ran the whole
  suite and it passed.
- Never stop early. If something is blocked, follow the stuck rule and move on.

## When you're done

Put a "Morning summary (overnight-v4)" at the top of `PROGRESS.md`: what got
built, what to try first, what's still rough, anything blocked, and 3 next ideas.
Commit and push. Then open ONE pull request, and stop:

1. Write the PR description to `shots/pr-body.md`: a short summary, the
   milestones with one line each, how it was tested (the real suite counts you
   just ran), and what's still rough.
2. `gh pr create --base main --head overnight-v4 --title "HUEBREAKER v4: <a few
   words>" --body-file shots/pr-body.md`
3. Write the PR's URL at the end of the morning summary, commit and push.

Never merge the PR or do anything else on GitHub. If `gh pr create` fails or
is blocked, note it in the summary and stop; don't retry it another way. Don't
start new features after the summary.
