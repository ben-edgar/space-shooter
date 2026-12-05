// Pure dive math: bezier dive paths plus the scheduling of who dives, when,
// and when a diver fires. No Phaser here so it can be tested in Node.
// All randomness is injected (opts.rng) so tests are deterministic.

/**
 * Evaluate one axis of a cubic bezier at t.
 * @param {number} a start
 * @param {number} b control point 1
 * @param {number} c control point 2
 * @param {number} d end
 * @param {number} t 0..1
 */
function cubic(a, b, c, d, t) {
  const mt = 1 - t;
  return mt * mt * mt * a + 3 * mt * mt * t * b + 3 * mt * t * t * c + t * t * t * d;
}

/**
 * Build a dive path: a cubic bezier from the enemy's position to a point near
 * the player that first swings out to the side, then curves back in at the
 * target — a classic arcade "break off and swoop" shape.
 *
 * The returned object exposes the control points (for debugging/drawing) and
 * a `pointAt(t)` sampler; callers drive `t` from 0 to 1 over the dive
 * duration (apply their own easing if they want acceleration).
 *
 * @param {number} startX enemy x when it breaks off
 * @param {number} startY enemy y when it breaks off
 * @param {number} targetX player x (the point the dive curves into)
 * @param {number} targetY bottom-ish y the dive ends at
 * @param {object} [opts]
 * @param {number} [opts.swing=110] how far the path bulges sideways, in px
 * @param {number} [opts.side=1] -1 to swing out to the left, +1 to the right
 * @param {number} [opts.dropLead=0.3] fraction of the vertical distance at
 *        which control point 1 sits (early sideways push)
 * @param {number} [opts.hook=0.3] fraction of the swing by which control
 *        point 2 hooks back on the far side of the target, so the final
 *        segment curves into the player instead of arriving straight
 * @returns {{start: {x:number,y:number}, c1: {x:number,y:number},
 *            c2: {x:number,y:number}, end: {x:number,y:number},
 *            pointAt: (t: number) => {x: number, y: number}}}
 */
export function divePath(startX, startY, targetX, targetY, opts = {}) {
  const { swing = 110, side = 1, dropLead = 0.3, hook = 0.3 } = opts;
  const dy = targetY - startY;
  const dir = side >= 0 ? 1 : -1;

  const start = { x: startX, y: startY };
  const end = { x: targetX, y: targetY };
  const c1 = { x: startX + dir * swing, y: startY + dy * dropLead };
  const c2 = { x: targetX - dir * swing * hook, y: targetY - dy * 0.15 };

  return {
    start,
    c1,
    c2,
    end,
    pointAt(t) {
      const u = Math.min(Math.max(t, 0), 1);
      return {
        x: cubic(start.x, c1.x, c2.x, end.x, u),
        y: cubic(start.y, c1.y, c2.y, end.y, u),
      };
    },
  };
}

/**
 * Which enemy dives this frame? Scheduling is purely functional: the caller
 * owns `lastDiveAt` (the scene time of the previous dive, or the time the
 * formation settled for the first dive) and replaces it with the returned
 * value. The gap between dives is random within [minGapMs, maxGapMs] using
 * the injected rng; the very first dive uses `firstDelayMs` when the caller
 * passes `first: true`.
 *
 * @param {Array<{index: number, state: string}>} aliveEnemies enemies; only
 *        those with state 'formation' are eligible to dive
 * @param {number} now scene time in ms
 * @param {number|null} lastDiveAt scene time of the last dive (or formation
 *        settle time when `first`), or null to disable diving entirely
 * @param {object} [opts]
 * @param {boolean} [opts.first=false] use firstDelayMs instead of a random gap
 * @param {number} [opts.firstDelayMs=2200]
 * @param {number} [opts.minGapMs=1400]
 * @param {number} [opts.maxGapMs=2600]
 * @param {() => number} [opts.rng=Math.random] uniform [0,1)
 * @returns {{diveIndex: number|null, lastDiveAt: number|null}} the chosen
 *          enemy's index (or null) and the updated lastDiveAt
 */
export function pickDiveCandidates(aliveEnemies, now, lastDiveAt, opts = {}) {
  const {
    first = false,
    firstDelayMs = 2200,
    minGapMs = 1400,
    maxGapMs = 2600,
    rng = Math.random,
  } = opts;

  if (lastDiveAt === null || lastDiveAt === undefined) {
    return { diveIndex: null, lastDiveAt: lastDiveAt ?? null };
  }
  const eligible = aliveEnemies.filter((e) => e && e.state === 'formation');
  if (eligible.length === 0) return { diveIndex: null, lastDiveAt };

  const delay = first
    ? firstDelayMs
    : minGapMs + rng() * Math.max(0, maxGapMs - minGapMs);
  if (now - lastDiveAt < delay) return { diveIndex: null, lastDiveAt };

  const pick = eligible[Math.floor(rng() * eligible.length)];
  return { diveIndex: pick.index, lastDiveAt: now };
}

/**
 * How many enemy-bullet shots a diver has fired-due by `elapsedMs` since the
 * dive began: one at firstShotMs, then one every intervalMs, capped at
 * maxShots. The caller tracks how many it has actually fired and fires the
 * difference, which keeps the schedule deterministic.
 *
 * @param {number} elapsedMs ms since the dive started
 * @param {object} [opts]
 * @param {number} [opts.firstShotMs=400]
 * @param {number} [opts.intervalMs=600]
 * @param {number} [opts.maxShots=4]
 * @returns {number} shots due (>= 0)
 */
export function diveShotsDue(elapsedMs, opts = {}) {
  const { firstShotMs = 400, intervalMs = 600, maxShots = 4 } = opts;
  if (elapsedMs < firstShotMs) return 0;
  return Math.min(maxShots, 1 + Math.floor((elapsedMs - firstShotMs) / intervalMs));
}