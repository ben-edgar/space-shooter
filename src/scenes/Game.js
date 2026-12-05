// The core game scene: player ship near the bottom, bullets fired upward.
// Enemies, waves and the hue twist come in later milestones.
/* global Phaser */
import Player from '../entities/Player.js';
import Bullets from '../entities/Bullets.js';

export default class Game extends Phaser.Scene {
  constructor() { super('Game'); }

  create() {
    this.bullets = new Bullets(this);
    this.player = new Player(this, this.scale.width / 2, this.scale.height - 50);
  }

  update(time) {
    this.player.update(time, this.bullets);
    this.bullets.update();
  }
}