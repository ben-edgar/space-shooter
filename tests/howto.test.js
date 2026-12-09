// M10 how-to content (src/logic/howto.js): the rules are device-independent
// and lead with hue matching; the controls block is the keyboard table or the
// touch hints, and the two lists never mix.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  HOWTO_RULES, KEYBOARD_CONTROLS, TOUCH_CONTROLS,
  howToControls, howToLines,
} from '../src/logic/howto.js';

const joined = (lines) => lines.join('\n');

test('rules: present for both devices, hue matching first, mention shards', () => {
  for (const touch of [true, false]) {
    const { rules } = howToLines(touch);
    assert.deepEqual(rules, HOWTO_RULES, 'rules are device-independent');
    const text = joined(rules).toUpperCase();
    assert.match(text, /MAGENTA/);
    assert.match(text, /CYAN/);
    assert.match(text, /MATCH/);
    assert.match(text, /HANGAR/);
    // v4-M3: the ability rules line (Z / ✦ on a cooldown, ring = ready).
    assert.match(text, /ONE ABILITY \(Z \/ ✦\) ON A COOLDOWN/);
    assert.match(text, /THE RING BY THE SHIP SHOWS WHEN IT'S READY\./);
  }
});

test('keyboard controls cover every wired key and no touch gestures', () => {
  const text = joined(howToControls(false)).toUpperCase();
  for (const needle of ['A D', 'SPACE', 'X / SHIFT', 'Z', 'P', 'M', 'F']) {
    assert.match(text, new RegExp(needle), `${needle} documented`);
  }
  assert.match(joined(howToControls(false)), /Z\s+SHIP ABILITY/,
    'the ability key is Z (v4-M3), not E');
  assert.doesNotMatch(joined(howToControls(false)), /^E\s/m);
  assert.doesNotMatch(text, /DRAG/);
  assert.doesNotMatch(text, /TAP/);
});

test('touch controls cover the touch UI and no keyboard keys', () => {
  const text = joined(howToControls(true)).toUpperCase();
  for (const needle of ['DRAG', 'HOLD', '◆', '❚❚', 'TAP']) {
    assert.match(text, new RegExp(needle), `${needle} documented`);
  }
  assert.doesNotMatch(text, /ARROWS/);
  assert.doesNotMatch(text, /FULLSCREEN/);
});

test('howToControls hands back copies (callers cannot mutate the tables)', () => {
  const a = howToControls(true);
  a.push('BOGUS');
  assert.deepEqual(howToControls(true), TOUCH_CONTROLS);
  const b = howToLines(false);
  b.rules.push('BOGUS');
  b.controls.push('BOGUS');
  assert.deepEqual(howToLines(false).rules, HOWTO_RULES);
  assert.deepEqual(howToLines(false).controls, KEYBOARD_CONTROLS);
});