// Shared tuning constants for the enemy formation/dive behaviors
// (extracted from src/entities/Enemies.js unchanged — M2 split).

// Grid math (sway room, formation width) still uses the basic 22px cell; the
// per-type texture sizes vary around it (the tank is bigger, splitlings tiny).
export const ENEMY_W = 22;

// Formation tuning. Rows/cols come from the wave config; these are the caps.
// v3 M1a: sizes are tuned against the FULL-WIDTH playfield (src/logic/
// playfield.js). The column spacing scales with the width (68 * speedScale)
// and is capped so the grid still fits its margins even at the 4x8 max.
export const SPACING_Y = 46;
export const TOP_Y = 110; // y of the first row once settled (relative to field top)

// Sway tuning (seconds / px).
export const SWAY_AMPLITUDE = 34;
export const SWAY_FREQUENCY = 0.35; // Hz
export const SWAY_PHASE_STEP = 0.35; // radians per column
export const SWAY_RAMP_S = 0.75; // seconds to ease into full sway after settling

// Fly-in tuning (ms).
export const FLY_IN_DURATION = 900;
export const FLY_IN_STAGGER = 110;

// Dive tuning (ms / px). The duration/gap numbers come from the wave config;
// these are the non-scaling bits. Durations get per-dive jitter in beginDive()
// (via mgr.rng, so ?seed=N makes dives reproducible).
export const DIVE_SWING_MIN = 80;
export const DIVE_SWING_JITTER = 60;
export const DIVE_MARGIN = 16; // keep dive paths this far inside the field edges
export const RETURN_SPEED = 380; // px/s back to the formation slot
// Tanks are heavy: their swoop is a tighter arc (swing scaled by this).
export const TANK_SWING_FACTOR = 0.5;

// Frost Rounds (v3 M3): chilled enemies tint ice-blue while the chill
// stands (cleared again when frostUntil lapses; flashEnemy re-checks).
export const FROST_TINT = 0x8fd8ff;
// Slow floor: enemySlow + frost can stack, but enemies never crawl below
// this fraction of normal speed (a full stop would stall wave cleanup).
export const MIN_SLOW_FACTOR = 0.35;
// Frame-delta clamp (ms) for the slow accumulators: a frame hitch (or a
// freeze/resume jump) must never teleport a diver or snap a sway phase.
export const MAX_STEP_MS = 64;