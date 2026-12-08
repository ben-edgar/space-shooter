// window.localStorage access (extracted from src/scenes/Game.js unchanged —
// M2 split). Shared by the run-state setup and the quit-to-Hangar bank.

/** window.localStorage when usable, else null (headless, private mode). */
export function browserStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Touching localStorage can throw in some privacy modes.
  }
  return null;
}