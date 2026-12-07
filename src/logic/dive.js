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
 * @param {number} [opts.minX=-Infinity] optional left horizontal bound: the
 *        control points are clamped to it, so (with the endpoints inside it)
 *        the whole bezier stays at or right of minX
 * @param {number} [opts.maxX=Infinity] optional right horizontal bound
 * @returns {{start: {x:number,y:number}, c1: {x:number,y:number},
 *            c2: {x:number,y:number}, end: {x:number,y:number},
 *            pointAt: (t: number) => {x: number, y: number}}}
 */
export function divePath(startX, startY, targetX, targetY, opts = {}) {
  const { swing = 110, side = 1, dropLead = 0.3, hook = 0.3,
    minX = -Infinity, maxX = Infinity } = opts;
  const dy = targetY - startY;
  const dir = side >= 0 ? 1 : -1;
  const clampX = (x) => Math.min(Math.max(x, minX), maxX);

  const start = { x: startX, y: startY };
  const end = { x: targetX, y: targetY };
  // A bezier stays inside the convex hull of its control points, so clamping
  // the (outward bulge) control points keeps the path within [minX, maxX].
  const c1 = { x: clampX(startX + dir * swing), y: startY + dy * dropLead };
  const c2 = { x: clampX(targetX - dir * swing * hook), y: targetY - dy * 0.15 };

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
 * Choose which way a dive should swing out: outward by default (left half
 * of the screen bulges left, right half right), but flipped inward when the
 * outward bulge would push the control point past a horizontal margin near
 * the screen edges. Callers should still clamp the path with minX/maxX for
 * full safety.
 * @param {number} startX enemy x when it breaks off
 * @param {number} width screen width in px
 * @param {number} swing how far the path would bulge sideways, in px
 * @param {object} [opts]
 * @param {number} [opts.margin=16] keep the bulge this far inside the edges
 * @returns {-1|1} -1 to swing left, +1 to swing right
 */
export function chooseDiveSide(startX, width, swing, opts = {}) {
  const { margin = 16 } = opts;
  const outward = startX < width / 2 ? -1 : 1;
  const bulge = startX + outward * swing;
  return bulge >= margin && bulge <= width - margin ? outward : -outward;
}

/**
 * The dive path patterns a wave can roll (v3-M8). 'arc' is the original
 * bezier swoop; 'sweep' crosses the screen in an S-curve; 'pincer' sends a
 * PAIR of divers converging on the ship's x from opposite sides. The scene
 * only offers the new patterns from wave 6 on and passes them as
 * `patterns` to pickDiveCandidates — with fewer than two entries the
 * scheduler treats the wave as 'arc'-only and draws NOTHING for the pattern
 * (the ?seed= stream stays untouched for early waves).
 */
export const DIVE_PATTERNS = ['arc', 'sweep', 'pincer'];

/** First wave the sweep/pincer patterns can be picked (scene-side gate). */
export const DIVE_PATTERN_FIRST_WAVE = 6;

/**
 * An SWEEP dive path (v3-M8): a horizontal S-curve from one side of the
 * screen to the other. The x traversal runs on a smoothstep (slow at both
 * ends, fast in the middle) while y falls linearly — together they read as
 * an S sweeping across the playfield. Endpoints clamp into [minX, maxX]
 * and the smoothstep is monotonic between them, so the whole path stays
 * inside the bounds.
 * @param {number} startX enemy x when it breaks off
 * @param {number} startY enemy y when it breaks off
 * @param {number} endX the far side of the screen the sweep ends at
 * @param {number} endY bottom-ish y the sweep ends at
 * @param {object} [opts]
 * @param {number} [opts.minX=-Infinity] left horizontal bound
 * @param {number} [opts.maxX=Infinity] right horizontal bound
 * @returns {{start: {x:number,y:number}, end: {x:number,y:number},
 *            pointAt: (t: number) => {x: number, y: number}}}
 */
export function sweepPath(startX, startY, endX, endY, opts = {}) {
  const { minX = -Infinity, maxX = Infinity } = opts;
  const clampX = (x) => Math.min(Math.max(x, minX), maxX);
  const start = { x: clampX(startX), y: startY };
  const end = { x: clampX(endX), y: endY };
  return {
    start,
    end,
    pointAt(t) {
      const u = Math.min(Math.max(t, 0), 1);
      const s = u * u * (3 - 2 * u); // smoothstep: the S-curve traversal
      return {
        x: start.x + (end.x - start.x) * s,
        y: start.y + (end.y - start.y) * u,
      };
    },
  };
}

/**
 * A PINCER dive path (v3-M8): the diver bulges OUTWARD (away from the
 * ship's x) first, then hooks back across so its final descent arrives at
 * the ship's x from the OPPOSITE side — paired with a diver starting on
 * the other side, the two cross over the ship (the pincer). A cubic bezier
 * clamped into [minX, maxX] like divePath, so the path stays on the field.
 * @param {number} startX enemy x when it breaks off
 * @param {number} startY enemy y when it breaks off
 * @param {number} shipX the ship's x at dive start (the converge point)
 * @param {number} endY bottom-ish y the dive ends at
 * @param {object} [opts]
 * @param {number} [opts.swing=130] how far the path bulges outward, in px
 * @param {number} [opts.hook=0.8] fraction of the swing the far control
 *        point reaches PAST the ship's x (>= 0.5 makes the approach come
 *        from the opposite side)
 * @param {number} [opts.minX=-Infinity] left horizontal bound
 * @param {number} [opts.maxX=Infinity] right horizontal bound
 * @returns {{start: {x:number,y:number}, c1: {x:number,y:number},
 *            c2: {x:number,y:number}, end: {x:number,y:number},
 *            pointAt: (t: number) => {x: number, y: number}}}
 */
export function pincerPath(startX, startY, shipX, endY, opts = {}) {
  const { swing = 130, hook = 0.8, dropLead = 0.3,
    minX = -Infinity, maxX = Infinity } = opts;
  const clampX = (x) => Math.min(Math.max(x, minX), maxX);
  // Bulge outward: a diver left of the ship swings left, right of it right.
  const outward = startX < shipX ? -1 : 1;
  const dy = endY - startY;
  const start = { x: startX, y: startY };
  const end = { x: shipX, y: endY };
  const c1 = { x: clampX(startX + outward * swing), y: startY + dy * dropLead };
  const c2 = { x: clampX(shipX - outward * swing * hook), y: endY - dy * 0.25 };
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
 * owns `nextDiveAt` (the scene time the next dive may start — the spawn time
 * plus firstDelayMs for the formation's first dive) and stores the returned
 * value. The rng is consumed ONLY when a dive actually starts: one draw picks
 * the diver, one rolls the gap to the next dive. Nothing is drawn while the
 * world waits, so the same seed produces the same dive sequence no matter
 * what frame rate or frame count the run sees.
 *
 * @param {Array<{index: number, state: string}>} aliveEnemies enemies; only
 *        those with state 'formation' are eligible to dive
 * @param {number} now scene time in ms
 * @param {number|null} nextDiveAt scene time the next dive may start, or null
 *        to disable diving entirely
 * @param {object} [opts]
 * @param {number} [opts.minGapMs=1400]
 * @param {number} [opts.maxGapMs=2600]
 * @param {() => number} [opts.rng=Math.random] uniform [0,1)
 * @param {string[]} [opts.patterns] the dive patterns this wave may roll
 *        (v3-M8, e.g. ['arc','sweep','pincer']). With fewer than two
 *        entries the wave is 'arc'-only and NO pattern draw happens; with
 *        two or more, each dive start draws one pattern, and a 'pincer'
 *        with a second eligible enemy draws one more to pick its partner
 *        (the diver on the other side of the ship it converges on).
 * @returns {{diveIndex: number|null, nextDiveAt: number|null,
 *            pattern: string, pairIndex: number|null}} the chosen
 *          enemy's index (or null), the (possibly advanced) nextDiveAt,
 *          the dive's pattern ('arc' when the wave has no pattern pool)
 *          and the pincer partner's index (or null)
 */
export function pickDiveCandidates(aliveEnemies, now, nextDiveAt, opts = {}) {
  const {
    minGapMs = 1400,
    maxGapMs = 2600,
    rng = Math.random,
    patterns = null,
  } = opts;
  const hasPatterns = Array.isArray(patterns) && patterns.length > 1;

  if (nextDiveAt === null || nextDiveAt === undefined) {
    return { diveIndex: null, nextDiveAt: nextDiveAt ?? null,
      pattern: 'arc', pairIndex: null };
  }
  const eligible = aliveEnemies.filter((e) => e && e.state === 'formation');
  if (eligible.length === 0) return { diveIndex: null, nextDiveAt,
    pattern: 'arc', pairIndex: null };
  // Not due yet: return WITHOUT drawing — per-frame draws would make the
  // consumed sequence (and therefore the replay) depend on frame count.
  if (now < nextDiveAt) return { diveIndex: null, nextDiveAt,
    pattern: 'arc', pairIndex: null };

  const pick = eligible[Math.floor(rng() * eligible.length)];
  const gap = minGapMs + rng() * Math.max(0, maxGapMs - minGapMs);
  // Pattern draw (v3-M8): only when the wave has a real pattern pool, so
  // waves without one consume exactly the two draws they always did.
  const pattern = hasPatterns
    ? patterns[Math.floor(rng() * patterns.length)]
    : 'arc';
  let pairIndex = null;
  if (pattern === 'pincer' && hasPatterns) {
    const others = eligible.filter((e) => e.index !== pick.index);
    if (others.length > 0) {
      pairIndex = others[Math.floor(rng() * others.length)].index;
    }
  }
  return { diveIndex: pick.index, nextDiveAt: now + gap, pattern, pairIndex };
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
