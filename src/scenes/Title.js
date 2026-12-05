// Title screen. M1: stub with the game name; M6 adds the demo background
// and "PRESS SPACE".
/* global Phaser */
export default class Title extends Phaser.Scene {
  constructor() { super('Title'); }

  create() {
    const { width, height } = this.scale;

    this.add.text(width / 2, height / 2 - 40, 'HUEBREAKER', {
      fontFamily: 'monospace',
      fontSize: '44px',
      color: '#22e6ff',
    }).setOrigin(0.5);

    this.add.text(width / 2, height / 2 + 20, 'coming soon', {
      fontFamily: 'monospace',
      fontSize: '18px',
      color: '#ff2bd6',
    }).setOrigin(0.5);
  }
}