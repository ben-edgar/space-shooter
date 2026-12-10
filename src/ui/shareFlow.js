// v4-M10 share flow (GameOver): the SHARE plumbing split out of the scene so
// GameOver.js stays a screen. Same helper style as the rest of src/ui/ —
// functions take the scene, keep the Phaser object state on it (scene.toastText,
// scene.copyBoxEl) and are safe to call when the piece was never shown.
import { shareText, pickShareHref } from '../logic/share.js';
import { baseOf } from './viewport.js';

/**
 * Share one finished run: navigator.share when available. The player's OWN
 * cancel (an AbortError rejection) is a QUIET cancel — no clipboard write, no
 * COPIED! toast (Android showed "COPIED!" after a cancel; iOS could pop the
 * manual-copy box). Every OTHER share failure still falls through to the
 * clipboard like any other unavailable share. Clipboard success flashes a
 * COPIED! toast; if that fails too, an on-screen selectable box holds the
 * text to copy by hand. Never throws, no network calls.
 * @param {import('../scenes/GameOver.js').default} scene
 */
export function shareRun(scene) {
  const href = shareHrefFor();
  const text = shareText(scene.shareResult, href);
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  if (typeof nav.share === 'function') {
    try {
      const p = nav.share({ text });
      if (p && typeof p.catch === 'function') {
        // v5-M2f: the user's own cancel is not an error worth a fallback.
        p.catch((err) => {
          if (err && err.name === 'AbortError') return;
          copyFallback(scene, text);
        });
        return;
      }
      return; // resolved without a promise: assume it worked
    } catch {
      // Sync throw (some browsers gate share behind user activation on
      // odd paths): fall through to the clipboard.
    }
  }
  copyFallback(scene, text);
}

/**
 * The page address a SHARE should carry (v5-M2g): on the website the game
 * runs in a SAME-ORIGIN frame, so location.href is the frame's own address
 * — not the page people should open. When framed by a same-origin parent,
 * share the PARENT page's address instead (shareText strips its query);
 * a cross-origin parent read throws and quietly falls back to our own.
 * The picking rule is pure (pickShareHref, src/logic/share.js); only the
 * guarded read lives here.
 * @returns {string}
 */
export function shareHrefFor() {
  const own = typeof location !== 'undefined' ? location.href : '';
  try {
    if (typeof window !== 'undefined' && window.parent
      && window.parent !== window) {
      // Throws for a cross-origin parent: fall back to our own address.
      return pickShareHref(own, window.parent.location.href);
    }
  } catch {
    // Cross-origin: the own address stands.
  }
  return own;
}

/** Clipboard write with a COPIED! toast, manual box as the last resort. */
export function copyFallback(scene, text) {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      const p = nav.clipboard.writeText(text);
      if (p && typeof p.then === 'function') {
        p.then(() => showToast(scene))
          .catch(() => showManualCopyBox(scene, text));
        return;
      }
      showToast(scene); // non-promise writeText: assume it worked
      return;
    } catch {
      // Clipboard refused (permissions, insecure origin): hand-copy box.
    }
  }
  showManualCopyBox(scene, text);
}

/** Transient confirmation near the SHARE button (COPIED!), e2e seam. */
export function showToast(scene, msg = 'COPIED!') {
  // The share promise can settle after the user left Game Over; never touch
  // a stopped scene's display list or tween manager.
  if (!scene.sys.isActive()) return;
  if (scene.toastText && !scene.toastText.destroyed) {
    scene.toastText.destroy();
  }
  scene.toastText = scene.add.text(0, 0, msg, {
    fontFamily: 'monospace',
    fontSize: '16px',
    fontStyle: 'bold',
    color: '#22e6ff',
  }).setOrigin(0.5).setDepth(4);
  layoutShare(scene);
  scene.tweens.add({
    targets: scene.toastText,
    alpha: 0,
    delay: 900,
    duration: 400,
    onComplete: () => {
      if (scene.toastText && !scene.toastText.destroyed) {
        scene.toastText.destroy();
      }
      scene.toastText = null;
    },
  });
}

/** Last-resort fallback: the share text in a selectable textarea over
 *  the canvas (Phaser text is not selectable) — copy it by hand. */
export function showManualCopyBox(scene, text) {
  // Same race guard as showToast: no orphan textarea from a dead scene.
  if (!scene.sys.isActive()) return;
  destroyCopyBox(scene);
  const el = document.createElement('textarea');
  el.value = text;
  el.readOnly = true;
  el.rows = 3;
  el.setAttribute('aria-label', 'Share text — select and copy by hand');
  Object.assign(el.style, {
    position: 'fixed',
    transform: 'translateX(-50%)',
    boxSizing: 'border-box',
    maxWidth: '92vw',
    background: '#0a0618',
    border: '1px solid #22e6ff',
    borderRadius: '6px',
    color: '#ffffff',
    font: '13px monospace',
    padding: '8px',
    textAlign: 'center',
    zIndex: '99',
    userSelect: 'text',
    resize: 'none',
    pointerEvents: 'auto',
  });
  document.body.appendChild(el);
  scene.copyBoxEl = el;
  layoutCopyBox(scene);
}

/** Place the manual-copy box under the SHARE button (CSS pixels). */
export function layoutCopyBox(scene) {
  if (!scene.copyBoxEl) return;
  const base = baseOf(scene);
  const extra = scene.missionTexts ? scene.missionTexts.length * 24 : 0;
  const rect = scene.game.canvas.getBoundingClientRect();
  const sx = rect.width / scene.scale.width;
  const sy = rect.height / scene.scale.height;
  scene.copyBoxEl.style.left = `${rect.left + base.cx * sx}px`;
  scene.copyBoxEl.style.top = `${rect.top + (base.y + 828 + extra) * sy}px`;
  scene.copyBoxEl.style.width = `${Math.min(rect.width - 16, 460)}px`;
}

/** Remove the manual-copy box (the scene switch must not orphan it). */
export function destroyCopyBox(scene) {
  if (scene.copyBoxEl) {
    scene.copyBoxEl.remove();
    scene.copyBoxEl = null;
  }
}

/**
 * Place the SHARE row + toast against the base rect (the scene's
 * layoutViewport calls this). The 48px hit zones stay clear: the Hangar
 * zone ends at +764, SHARE starts at +768.
 * @param {import('../scenes/GameOver.js').default} scene
 * @param {{cx: number, y: number}} base the base rect
 * @param {number} extra mission-line offset (missionTexts.length * 24)
 */
export function layoutShare(scene, base, extra) {
  // Defaults so callers like showToast can place the toast without a
  // layout pass (was: base.cx of undefined → TypeError on success).
  base = base ?? baseOf(scene);
  extra = extra ?? (scene.missionTexts ? scene.missionTexts.length * 24 : 0);
  scene.shareButton.setPosition(base.cx, base.y + 792 + extra);
  scene.shareHit.setPosition(base.cx, base.y + 792 + extra);
  if (scene.toastText && !scene.toastText.destroyed) {
    scene.toastText.setPosition(base.cx, base.y + 838 + extra);
  }
  layoutCopyBox(scene);
}