// Boot scene placeholder: proves Phaser, jsfxr and the screenshot script work.
// Replace with the real game.
class Boot extends Phaser.Scene {
  constructor() { super('Boot'); }
  create() {
    const { width, height } = this.scale;
    this.add.text(width / 2, height / 2, 'BOOT OK', { fontFamily: 'monospace', fontSize: '32px', color: '#33ff99' }).setOrigin(0.5);
    const sfxOk = typeof window.sfxr?.generate === 'function' || typeof window.jsfxr?.sfxr?.generate === 'function';
    this.add.text(width / 2, height / 2 + 40, `phaser ${Phaser.VERSION} · sfxr ${sfxOk ? 'ok' : 'MISSING'}`, { fontFamily: 'monospace', fontSize: '16px', color: '#ffffff' }).setOrigin(0.5);
  }
}

new Phaser.Game({ type: Phaser.AUTO, width: 480, height: 640, backgroundColor: '#05010f', scene: [Boot] });
