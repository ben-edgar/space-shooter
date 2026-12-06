// Pure player-lives rules. No Phaser here so it can be tested in Node.

/** Lives every new run starts with. */
export const STARTING_LIVES = 3;

/**
 * Fresh lives state for a new run.
 * @param {number} [startLives=STARTING_LIVES]
 * @returns {{lives: number}}
 */
export function createLivesState(startLives = STARTING_LIVES) {
  return { lives: Math.max(0, startLives) };
}

/**
 * Lose one life. Returns a NEW state object (the input is not mutated),
 * clamped at zero.
 * @param {{lives: number}} state
 * @returns {{lives: number}}
 */
export function loseLife(state) {
  return { lives: Math.max(0, state.lives - 1) };
}

/**
 * Gain one life (the Extra Life run upgrade). Returns a NEW state object,
 * never mutating the input.
 * @param {{lives: number}} state
 * @returns {{lives: number}}
 */
export function gainLife(state) {
  return { lives: Math.max(0, state.lives) + 1 };
}

/**
 * True when the run is over: no lives left.
 * @param {{lives: number}} state
 */
export function isGameOver(state) {
  return state.lives <= 0;
}
