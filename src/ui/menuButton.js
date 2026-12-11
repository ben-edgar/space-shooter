// Button feel (v5-M15): hover AND press states for every menu button, plus
// the soft UI click. Hover lifts the button a little (scale + a brightness
// lift via a soft tint back to full white/bright), a press dips it, and
// every press plays the quiet 'uiClick' (a FIXED sfxParams entry — muted
// by M and scaled by the SFX volume like every other sound).
//
// Keyboard players get the same feedback where a selection exists: the
// focused target is the menu's OWN selection ring (Hangar's cursorRing,
// Ship Select's highlight ring — those scenes already move them with the
// cursor keys; this module never steals that model).
/* global Phaser */
import { playSfx } from '../audio/Sfx.js';

const HOVER_SCALE = 1.08; // a small, tidy lift
const PRESS_SCALE = 0.92; // the dip
const LIFT_MS = 90;
const PRESS_MS = 70;

/**
 * Wire hover/press feedback (+ the click sound) onto one button. Pass every
 * game object that should move together (the label text AND its tap zone);
 * the pointer listeners go on the first object that is interactive (or all
 * of them — Phaser only fires what is under the pointer, and the shared
 * state makes double-fire a no-op).
 * @param {Phaser.Scene} scene
 * @param {(Phaser.GameObjects.GameObject|Phaser.GameObjects.GameObject[])} objs
 *        the objects that make up the button
 * @param {{click?: boolean}} [opts] click=false when the action already
 *        plays its own sound (tab blips, purchase chimes) — the click would
 *        only muddy it
 * @returns {{destroy(): void}} teardown (removes the listeners)
 */
export function wireButtonFeel(scene, objs, opts = {}) {
  const list = (Array.isArray(objs) ? objs : [objs]).filter(Boolean);
  if (list.length === 0) return { destroy() {} };
  const click = opts.click !== false;
  // Base scales are re-captured whenever the button goes idle, so a scene
  // that rescales its own objects (Ship Select's selected card) never gets
  // its scale stomped by a stale base.
  let bases = list.map((o) => (Number.isFinite(o.scale) ? o.scale : 1));
  let hovered = false;
  let pressed = false;

  const captureBases = () => {
    bases = list.map((o) => (Number.isFinite(o.scale) ? o.scale : 1));
  };
  const applyScale = () => {
    const mult = pressed ? PRESS_SCALE : (hovered ? HOVER_SCALE : 1);
    list.forEach((o, i) => {
      try {
        o.setScale(bases[i] * mult);
        // Brightness lift: a soft white tint at full hover reads as the
        // button lighting up; press/unhover restores it exactly.
        if (o.setTint) {
          if (hovered && !pressed) o.setTint(0xf4f6ff);
          else o.clearTint();
        }
      } catch {
        // A frozen texture-less object degrades to no visual feedback.
      }
    });
    if (!hovered && !pressed) captureBases(); // idle: this IS the base now
  };

  const onOver = () => {
    if (!hovered) captureBases();
    hovered = true;
    applyScale();
  };
  const onOut = () => { hovered = false; pressed = false; applyScale(); };
  const onDown = () => {
    if (!hovered) captureBases(); // touch: no pointerover precedes the press
    pressed = true;
    if (click) playSfx('uiClick');
    applyScale();
  };
  const onUp = () => { pressed = false; applyScale(); };

  const events = {
    pointerover: onOver, pointerout: onOut,
    pointerdown: onDown, pointerup: onUp,
  };
  for (const o of list) {
    try {
      o.on('pointerover', onOver);
      o.on('pointerout', onOut);
      o.on('pointerdown', onDown);
      o.on('pointerup', onUp);
      o.on('pointerupoutside', onUp);
    } catch {
      // Not an event-emitting object: skip it.
    }
  }

  return {
    destroy() {
      for (const o of list) {
        try {
          for (const [name, fn] of Object.entries(events)) {
            o.off(name, fn);
          }
          o.off('pointerupoutside', onUp);
        } catch {
          // Gone already.
        }
      }
    },
  };
}

/**
 * Wire a whole list of buttons at once; returns one teardown for the scene
 * (called on shutdown so a restarted scene never stacks listeners).
 * @param {Phaser.Scene} scene
 * @param {Array<{objs: *, opts?: object}>} buttons
 */
export function wireButtonFeels(scene, buttons) {
  const teardowns = buttons.map((b) => wireButtonFeel(scene, b.objs, b.opts));
  scene.events.once('shutdown', () => {
    for (const t of teardowns) t.destroy();
  });
  return () => {
    for (const t of teardowns) t.destroy();
  };
}