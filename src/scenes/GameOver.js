// Game over screen. M1: stub; M6 adds score, high score and retry.
/* global Phaser */
export default class GameOver extends Phaser.Scene {
  constructor() { super('GameOver'); }

  create() {
    const { width, height } = this.scale;

    this.add.text(width / 2, height / 2, 'GAME OVER', {
      fontFamily: 'monospace',
      fontSize: '36px',
      color: '#ff2bd6',
    }).setOrigin(0.5);
  }
}