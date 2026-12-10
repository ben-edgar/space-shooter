// Menu pagination (v5-M9): pure math for fitting the nine-ship roster into
// the 540-px base rect on every screen (Ship Select's card row, the Hangar's
// SHIPS tab). The base rect is a fixed 540 px wide at every viewport size
// (Scale.EXPAND centers it — src/logic/layout.js), so one page size serves
// desktop and phones alike; the pages are what keep nine ships readable.
// Phaser-free and unit-tested in Node.

/** Ships per page on the menus (4 fit the 540-px base cleanly, as the
 * original four-card row did). */
export const MENU_PAGE_SIZE = 4;

/**
 * How many pages `total` items need at `perPage` per page. Hostile inputs
 * degrade to one page (never zero, never NaN).
 * @param {number} total item count (e.g. SHIPS.length)
 * @param {number} perPage items per page
 * @returns {number} >= 1
 */
export function pageCount(total, perPage) {
  const t = Number.isFinite(total) && total > 0 ? Math.ceil(total) : 0;
  const p = Number.isFinite(perPage) && perPage > 0 ? Math.floor(perPage) : 1;
  return Math.max(1, Math.ceil(t / p));
}

/**
 * The page an item index belongs to (0-based). Hostile indices clamp to 0.
 * @param {number} index 0-based item index
 * @param {number} perPage items per page
 * @returns {number} >= 0
 */
export function pageOfIndex(index, perPage) {
  const p = Number.isFinite(perPage) && perPage > 0 ? Math.floor(perPage) : 1;
  const i = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0;
  return Math.floor(i / p);
}

/**
 * The page a screen should show for a given cursor/highlight index: the
 * item's page, clamped into the roster's page range. This is what makes
 * arrow keys page-follow — the cursor walks all nine ships and the visible
 * page tracks it.
 * @param {number} index the cursor/highlight index
 * @param {number} perPage items per page
 * @param {number} total total item count
 * @returns {number} a valid page index
 */
export function followPage(index, perPage, total) {
  const pages = pageCount(total, perPage);
  return Math.min(pages - 1, Math.max(0, pageOfIndex(index, perPage)));
}

/**
 * The [from, to) item-index range a page shows (the last page is short).
 * @param {number} page 0-based page
 * @param {number} perPage items per page
 * @param {number} total total item count
 * @returns {{from: number, to: number}}
 */
export function pageRange(page, perPage, total) {
  const p = Number.isFinite(perPage) && perPage > 0 ? Math.floor(perPage) : 1;
  const t = Number.isFinite(total) && total > 0 ? Math.ceil(total) : 0;
  const pages = pageCount(t, p);
  const pg = Math.min(pages - 1, Math.max(0, Math.floor(page) || 0));
  const from = pg * p;
  return { from, to: Math.min(t, from + p) };
}

/**
 * Is item `index` visible on `page`? (layoutRows/card layout hide the rest)
 * @param {number} index
 * @param {number} page
 * @param {number} perPage
 * @param {number} total
 * @returns {boolean}
 */
export function onVisiblePage(index, page, perPage, total) {
  const { from, to } = pageRange(page, perPage, total);
  return index >= from && index < to;
}