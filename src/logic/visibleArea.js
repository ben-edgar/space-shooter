// Pure math for the size of the screen area the game can actually be seen in.
// Firefox for Android can lay a page out taller than the screen (its viewport
// height units, full-height fixed boxes and fullscreen elements come out too
// tall under some zoom and toolbar settings), so the game's own page can be
// taller than what is visible. When the game runs in a same-origin frame (the
// site's player page), the parent window's visual viewport says what is really
// on screen; the frame's own size is only an upper bound. No DOM here so it
// can be tested in Node.

/**
 * The visible size of the game's window, in CSS px.
 * @param {{width: number, height: number}} own the window's own inner size
 * @param {{width: number, height: number, offsetLeft?: number, offsetTop?: number}|null} [parentViewport]
 *   the parent window's visual viewport, when it can be read
 * @param {{left: number, top: number}|null} [frameRect] the frame element's
 *   rect in the parent, when it can be read
 * @returns {{width: number, height: number}} never larger than `own`, never
 *   smaller than 1 px on either axis
 */
export function visibleArea(own, parentViewport = null, frameRect = null) {
  let width = own.width;
  let height = own.height;
  if (parentViewport && frameRect
      && parentViewport.width > 0 && parentViewport.height > 0) {
    const right = (parentViewport.offsetLeft || 0) + parentViewport.width;
    const bottom = (parentViewport.offsetTop || 0) + parentViewport.height;
    const seenW = right - frameRect.left;
    const seenH = bottom - frameRect.top;
    // Only ever shrink: a parent that reads oddly must not push the game
    // past its own window.
    if (seenW > 0) width = Math.min(width, seenW);
    if (seenH > 0) height = Math.min(height, seenH);
  }
  return {
    width: Math.max(1, Math.floor(width)),
    height: Math.max(1, Math.floor(height)),
  };
}
