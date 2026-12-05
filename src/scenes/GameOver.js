// Game over screen: final score from the run and SPACE-to-retry, which drops
// straight back into the Game scene. (M6 adds high score persistence.)
/* global Phaser */
export default class GameOver extends Phaser.Scene {
  constructor() { super('GameOver'); }

  create(data) {
    const { width, height } = this.scale;
    const score = data && typeof data.score === 'number' ? data.score : 0;

    this.add.text(width / 2, height / 2 - 60, 'GAME OVER', {
      fontFamily: 'monospace',
      fontSize: '36px',
      color: '#ff2bd6',
    }).setOrigin(0.5);

    this.add.text(width / 2, height / 2, `FINAL SCORE ${score}`, {
      fontFamily: 'monospace',
      fontSize: '20px',
      color: '#ffffff',
    }).setOrigin(0.5);

    const prompt = this.add.text(width / 2, height / 2 + 60, 'PRESS SPACE TO RETRY', {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#22e6ff',
    }).setOrigin(0.5);
    this.tweens.add({
      targets: prompt,
      alpha: 0.25,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });

    this.spaceKey = this.input.keyboard.addKey('SPACE');
    // Small arming delay so a Space held during the final explosion doesn't
    // skip straight past this screen. JustDown on the Key object avoids a
    // second Phaser reference.
    this.armedAt = this.time.now + 400;
  }

  update() {
    if (this.time.now >= this.armedAt && this.spaceKey.justDown) {
      this.scene.start('Game');
    }
  }
}