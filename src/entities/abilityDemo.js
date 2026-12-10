// v4-M5: the small LOOPING ability demo on the Ship Select hull preview.
// Every 2.4 s the highlighted ship performs a tiny decorative version of its
// ability — Whisper blinks ~60 px sideways with a ghost trail, Wasp fires an
// 8-shot fan, Bulwark's shield ring flares, Prism emits a nova ring. Nothing
// here touches game state: the shots are plain pooled sprites, no damage, no
// bullets group. All tweens are owned here and killed by stop() (called on
// selection change, on resize and on scene shutdown), so cycling ships can
// never leak a tween or an orphaned sprite.
/* global Phaser */
import { abilityFor, hueBurstAngles, hueBurstHues } from '../logic/abilities.js';
import { HUE_CYAN, HUE_MAGENTA } from '../logic/hues.js';

const LOOP_MS = 2400; // DESIGN v4-M5: demo fires every 2.4 s
const FIRST_DELAY_MS = 400; // first fire shortly after a ship is selected
const DASH_PX = 60; // DESIGN: Whisper blinks ~60 px sideways

/** Bulwark flare / Prism nova use the shared 28px 'ring' texture. */
const RING_BASE_SCALE = 4;

export default class AbilityDemo {
  /**
   * @param {Phaser.Scene} scene the ShipSelect scene (owns the tweens)
   */
  constructor(scene) {
    this.scene = scene;
    this.shipId = null;
    this.getPos = null;
    this.timers = [];
    this.baseX = null; // the hull's undashed x, restored by stop()
    this.dashing = false;
    this.pulseIndex = 0; // alternates the Prism nova colour each fire

    // Pool: two dash ghosts, eight fan shots, one flare/nova ring.
    this.ghosts = [];
    for (let i = 0; i < 2; i++) {
      this.ghosts.push(scene.add.image(0, 0, 'ship_whisper')
        .setVisible(false).setDepth(27));
    }
    this.shots = [];
    for (let i = 0; i < 8; i++) {
      this.shots.push(scene.add.image(0, 0, 'bullet')
        .setVisible(false).setScale(0.8).setDepth(28));
    }
    this.ring = scene.add.image(0, 0, 'ring')
      .setVisible(false).setDepth(28);
  }

  /**
   * Point the demo at a ship and (re)start its loop. Stops any running demo
   * first, so switching ships never mixes tweens.
   * @param {string} shipId a SHIPS id
   * @param {() => {x: number, y: number}} getPos the preview hull's position
   */
  setShip(shipId, getPos) {
    this.stop();
    this.shipId = abilityFor(shipId) ? shipId : null;
    this.getPos = getPos;
    if (!this.shipId) return;
    this.timers.push(this.scene.time.delayedCall(FIRST_DELAY_MS, () => {
      this.fire();
      this.timers.push(this.scene.time.addEvent({
        delay: LOOP_MS, loop: true, callback: () => this.fire(),
      }));
    }));
  }

  /** Fire one demo beat for the current ship (no-op without one). */
  fire() {
    if (!this.shipId || !this.getPos) return;
    switch (this.shipId) {
      case 'whisper': this.dash(); break;
      case 'wasp': this.fan(); break;
      case 'bulwark': this.flare(); break;
      case 'prism': this.nova(); break;
      case 'lancet': this.needle(); break;
      case 'moth': this.sides(); break;
      case 'anvil': this.shock(); break;
      case 'echo': this.echoBeat(); break;
      case 'halo': this.orbit(); break;
      default: break;
    }
  }

  /** Lancet (v5-M9): one fast needle shot straight up — the pierce gun. */
  needle() {
    const { x, y } = this.getPos();
    const shot = this.shots[0];
    shot.setTexture('bullet').setTint(HUE_MAGENTA).setAlpha(1)
      .setRotation(0).setScale(0.7, 1.4).setPosition(x, y - 26)
      .setVisible(true);
    this.scene.tweens.add({
      targets: shot, y: y - 170, alpha: 0,
      duration: 340, ease: 'Quad.easeIn',
      onComplete: () => { shot.setVisible(false); shot.setScale(0.8); },
    });
  }

  /** Moth (v5-M9): the twin diagonal side guns, one beat each fire. */
  sides() {
    const { x, y } = this.getPos();
    this.shots.slice(0, 2).forEach((shot, i) => {
      const a = i === 0 ? -0.38 : 0.38; // ±22°: the shipGuns splay
      shot.setTexture('bullet').setTint(HUE_MAGENTA).setAlpha(1)
        .setRotation(a).setScale(0.8).setPosition(x, y - 26)
        .setVisible(true);
      this.scene.tweens.add({
        targets: shot,
        x: x + Math.sin(a) * 120, y: y - 26 - Math.cos(a) * 120, alpha: 0,
        duration: 480, ease: 'Quad.easeOut',
        onComplete: () => shot.setVisible(false),
      });
    });
  }

  /** Anvil (v5-M9): a heavy white shockwave ring rolls out under the hull. */
  shock() {
    const { x, y } = this.getPos();
    this.ring.setTexture('ring').setTint(0xffffff).setPosition(x, y)
      .setScale(0.8).setAlpha(0.85).setVisible(true);
    this.scene.tweens.add({
      targets: this.ring, scale: 7, alpha: 0, duration: 560,
      ease: 'Quad.easeOut',
      onComplete: () => this.ring.setVisible(false),
    });
  }

  /**
   * Echo (v5-M9): the ghost volley — one shot flies up, and a translucent
   * copy repeats the same flight 150 ms later (the ship's own cadence rule,
   * decorative). The second shot rides the delayed tween; stop()/relayout()
   * kill it with the rest of the pool.
   */
  echoBeat() {
    const { x, y } = this.getPos();
    const fly = (shot, alpha, delay) => {
      shot.setTexture('bullet').setTint(HUE_MAGENTA).setAlpha(alpha)
        .setRotation(0).setScale(0.8).setPosition(x, y - 26)
        .setVisible(true);
      this.scene.tweens.add({
        targets: shot,
        y: y - 26 - 150, alpha: 0,
        duration: 420, delay, ease: 'Quad.easeOut',
        onComplete: () => shot.setVisible(false),
      });
    };
    fly(this.shots[0], 1, 0);      // the real volley
    fly(this.shots[1], 0.55, 150); // ...and its ghost, 150 ms behind
  }

  /**
   * Halo (v5-M9): the two satellites sweep one orbit around the hull ring —
   * two dots on opposite sides, then a small nova ring closes the beat.
   */
  orbit() {
    const { x, y } = this.getPos();
    this.ring.setTexture('ring').setTint(HUE_MAGENTA).setPosition(x, y)
      .setScale(1.6).setAlpha(0.9).setVisible(true);
    const dots = [this.shots[0], this.shots[1]];
    dots.forEach((dot, i) => {
      const a0 = i * Math.PI;
      dot.setTexture('ring').setTint(0xffffff).setScale(0.22).setAlpha(0.95)
        .setPosition(x + Math.cos(a0) * 34, y + Math.sin(a0) * 34)
        .setVisible(true);
      const proxy = { a: a0 };
      this.scene.tweens.add({
        targets: proxy, a: a0 + Math.PI * 2, duration: 900,
        ease: 'Sine.inOut',
        onUpdate: () => {
          dot.setPosition(
            x + Math.cos(proxy.a) * 34,
            y + Math.sin(proxy.a) * 34);
        },
        onComplete: () => dot.setVisible(false),
      });
    });
    this.scene.tweens.add({
      targets: this.ring, scale: 3.4, alpha: 0, duration: 900,
      ease: 'Quad.easeOut', delay: 60,
      onComplete: () => this.ring.setVisible(false),
    });
  }

  /** Whisper: blink 60 px right with a two-step ghost trail, then settle. */
  dash() {
    const big = this.scene.big;
    const { x, y } = this.getPos();
    if (!this.dashing) this.baseX = x;
    this.dashing = true;
    const tw = this.scene.tweens;
    this.ghosts.forEach((ghost, i) => {
      ghost.setTexture(big.texture.key).setScale(big.scaleX)
        .setTint(big.tintTopLeft).setAlpha(0.45 - i * 0.15)
        .setPosition(x + DASH_PX * (i + 0.5) * 0.5, y).setVisible(true);
      tw.add({
        targets: ghost, alpha: 0, duration: 480, delay: 60,
        onComplete: () => ghost.setVisible(false),
      });
    });
    tw.add({
      targets: big, x: `+=${DASH_PX}`, duration: 110, ease: 'Quad.easeOut',
      onComplete: () => tw.add({
        targets: big, x: `-=${DASH_PX}`, duration: 220, delay: 320,
        ease: 'Quad.easeInOut',
        onComplete: () => { this.dashing = false; },
      }),
    });
  }

  /** Wasp: an 8-shot decorative fan (alternating hues, no game state). */
  fan() {
    const { x, y } = this.getPos();
    const angles = hueBurstAngles(8);
    const hues = hueBurstHues(8, HUE_MAGENTA);
    this.shots.forEach((shot, i) => {
      const a = angles[i];
      shot.setTexture('bullet').setTint(hues[i]).setAlpha(1).setRotation(a)
        .setPosition(x, y - 26).setVisible(true);
      this.scene.tweens.add({
        targets: shot,
        x: x + Math.sin(a) * 130,
        y: y - 26 - Math.cos(a) * 130,
        alpha: 0, // fades along the path: decorative, never crowds the cards
        duration: 520, ease: 'Quad.easeOut',
        onComplete: () => shot.setVisible(false),
      });
    });
  }

  /** Bulwark: the shield ring flares up around the hull and fades. */
  flare() {
    const { x, y } = this.getPos();
    this.ring.setTexture('ring').setTint(0xffffff).setPosition(x, y)
      .setScale(RING_BASE_SCALE * 0.6).setAlpha(0).setVisible(true);
    this.scene.tweens.add({
      targets: this.ring, alpha: 0.9, scale: RING_BASE_SCALE,
      duration: 180, ease: 'Quad.easeOut',
      onComplete: () => this.scene.tweens.add({
        targets: this.ring, alpha: 0, scale: RING_BASE_SCALE * 1.35,
        duration: 420, ease: 'Quad.easeIn',
        onComplete: () => this.ring.setVisible(false),
      }),
    });
  }

  /** Prism: a nova ring sweeps out, alternating magenta/cyan each fire. */
  nova() {
    const { x, y } = this.getPos();
    const tint = this.pulseIndex % 2 === 0 ? HUE_MAGENTA : HUE_CYAN;
    this.pulseIndex += 1;
    this.ring.setTexture('ring').setTint(tint).setPosition(x, y)
      .setScale(1).setAlpha(0.85).setVisible(true);
    this.scene.tweens.add({
      targets: this.ring, scale: 9, alpha: 0, duration: 620,
      ease: 'Quad.easeOut',
      onComplete: () => this.ring.setVisible(false),
    });
  }

  /**
   * Stop the loop entirely and kill every demo tween: pooled sprites are
   * hidden and the preview hull is restored. Safe to call any time
   * (idempotent). Called on ship change and on scene shutdown.
   */
  stop() {
    for (const t of this.timers) t.remove(false);
    this.timers = [];
    this.resetVisuals();
    this.shipId = null;
  }

  /**
   * Kill the running tweens and reset the pooled sprites / preview hull,
   * but KEEP the loop running (a resize re-lays-out the hull mid-demo).
   */
  relayout() {
    this.resetVisuals();
  }

  /** Kill demo tweens, hide the pool, restore the hull's undashed x. */
  resetVisuals() {
    const tw = this.scene.tweens;
    tw.killTweensOf(this.ghosts);
    tw.killTweensOf(this.shots);
    tw.killTweensOf(this.ring);
    tw.killTweensOf(this.scene.big);
    for (const o of [...this.ghosts, ...this.shots, this.ring]) {
      o.setVisible(false);
    }
    if (this.scene.big) {
      // The dash moved the preview hull; restore it unless layoutViewport
      // is about to reposition it anyway (it calls this right after).
      if (this.baseX != null) this.scene.big.setX(this.baseX);
      this.scene.big.setAlpha(1);
    }
    this.baseX = null;
    this.dashing = false;
  }
}