#!/usr/bin/env node
// play.mjs - drive the game in headless Chrome (Chrome DevTools Protocol) and
// check its behavior with real key presses, taps and drags. No dependencies.
//
// Usage:  node scripts/play.mjs [options] <spec.json> [more-specs.json ...]
//   node scripts/play.mjs tests/e2e/*.json
// Options: --help  --console (echo page console output)  --root <dir>
//          --chrome <path> 
// Env:     CHROME_PATH overrides the Chrome binary.
//
// How it works: starts its own static server for the repo root (random port),
// launches its OWN headless Chrome per spec (fresh temp profile, so localStorage
// starts empty unless the spec seeds it), runs the steps in real time, and
// always cleans up (Chrome, server, temp dir) on exit/failure/Ctrl-C.
//
// Exit codes: 0 all passed | 1 an assertion failed | 2 the page threw/logged
// errors (takes precedence over 1: fix the errors first) | 3 tool problem
// (Chrome/server failed, bad spec file).
//
// SPEC FORMAT (JSON; every field optional except steps):
//   { "name": "title to game",
//     "viewport": "phone",     // phone 390x844 | phone-landscape 844x390 |
//                              // tablet 820x1180 | desktop 1280x800 |
//                              // small 480x640 (default) | "WxH" | {"width":W,"height":H}
//     "mobile": false,         // touch + phone user agent; default true for phone*/tablet
//     "dpr": 2,                // device pixel ratio (default 2 if mobile else 1)
//     "query": "scene=Title",  // URL query for index.html (leading ? is stripped)
//     "storage": {"k": "v"},   // localStorage seeded BEFORE the page loads
//     "allowErrors": false,    // true: page errors do not fail the spec
//     "steps": [ ... ] }
// STEPS (each step is one object with exactly one action key):
//   {"wait": 500}                              sleep ms
//   {"press": "Space"}  {"press":"A","ms":150} keyDown, hold (default 100 ms), keyUp
//   {"hold": "ArrowLeft", "ms": 400}           same as press with a longer hold
//   {"keyDown": "Shift"} {"keyUp": "Shift"}    manual key control (for combos)
//   {"tap": {"x":100,"y":500}}                 touch tap (mobile) or mouse click; optional "ms"
//   {"tap": {"gx":270,"gy":900}}               tap in GAME coordinates (see below)
//   {"drag": {"from":[240,600],"to":[100,600],"ms":300,"holdMs":0}}
//   {"drag": {"gfrom":[270,800],"gto":[100,800],"ms":300}}   same, in game coordinates
//   {"tapObject": "window.game.scene.getScene('Shop').buyButton", "ms": 60}
//        taps the centre of a Phaser GameObject (any JS expression that returns one)
//   {"resize": "phone-landscape"}              change the viewport mid-spec (same presets /
//        "WxH" as "viewport"; keeps the spec's mobile and dpr), then waits 300 ms
//   {"eval": "js expr", "expect": {...}}       runs in the page (await ok); prints value.
//        expect: equals | notEquals | lt | lte | gt | gte | truthy (true/false) | contains
//   {"waitFor": "js expr", "timeout": 3000}    poll until the expression is truthy
//   {"expectScene": "Game"}  {"expectNotScene": "Title"}
//   {"waitForScene": "Game", "timeout": 3000}  {"waitForNotScene": "Title", "timeout": 3000}
//        (active scenes = window.game.scene.getScenes(true) keys. NOTE: Title keeps
//         Game running as a backdrop, so use waitForNotScene Title to prove Title ended.)
//   {"shot": "shots/e2e-name.png"}             viewport PNG (path relative to repo root)
//   {"expectStorage": {"key":"k","exists":true,"equals":"5","contains":"x"}}
//   {"clearStorage": true}   {"reload": true}   {"goto": "scene=GameOver"}
// Keys: Space Enter Escape Tab Backspace Shift Control Alt ArrowLeft ArrowRight
//   ArrowUp ArrowDown, letters A-Z, digits 0-9. Coordinates are CSS pixels of
//   the viewport. After every load the tool also checks the Phaser loop is
//   advancing (window.game.loop.frame increases), so a dead game fails fast.
// GAME vs CSS coordinates: plain x/y are CSS pixels of the viewport. Once the game
//   scales (Phaser.Scale FIT / EXPAND / RESIZE, or a phone viewport smaller than the
//   canvas) CSS pixels no longer equal game pixels, so use gx/gy (game coords, the
//   same numbers as pointer.x / this.scale.width) or tapObject instead of
//   converting by hand. Conversion: canvas.getBoundingClientRect() plus
//   game.scale.baseSize. tapObject uses obj.getBounds() (or x/y) -> the scene's main
//   camera (scroll, zoom, scrollFactor) -> game coords -> CSS, and FAILS with a clear
//   message if the expression returns nothing, the object (or a parent container)
//   is hidden / alpha 0, or its centre is off the camera, the canvas or the viewport.
// Mobile note: in mobile mode, a page wider than the viewport makes Chrome zoom the
//   layout out (window.innerWidth > viewport width; screen.width stays exact).
//   To detect horizontal overflow eval: document.documentElement.scrollWidth <= screen.width
// If the game does not expose window.game, play.mjs captures the Phaser.Game
//   instance itself, but keep window.game exposed anyway.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class ToolError extends Error {}   // Chrome/server/CDP problem -> exit 3
class StepFail extends Error {}   // a step failed with a clear message
class SpecError extends Error {}   // bad spec file -> exit 3

// ---------------------------------------------------------------- cleanup ---
const cleanups = new Set(); // sync functions, each idempotent
function cleanupSync() {
  for (const fn of [...cleanups]) {
    try { fn(); } catch { /* best effort */ }
  }
}
process.on('exit', cleanupSync);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    console.error(`\nplay.mjs: caught ${sig}, cleaning up`);
    cleanupSync();
    process.exit(130);
  });
}
process.on('uncaughtException', (e) => {
  console.error(`play.mjs: tool crashed: ${e && e.stack || e}`);
  cleanupSync();
  process.exit(3);
});
process.on('unhandledRejection', (e) => {
  console.error(`play.mjs: tool crashed: ${e && e.stack || e}`);
  cleanupSync();
  process.exit(3);
});

// ----------------------------------------------------------------- server ---
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

function startServer(root) {
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/__blank') {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
        res.end('<!doctype html><title>blank</title>');
        return;
      }
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.resolve(root, '.' + rel);
      if (file !== root && !file.startsWith(root + path.sep)) {
        res.writeHead(403); res.end('forbidden'); return;
      }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        res.end(req.method === 'HEAD' ? undefined : data);
      });
    } catch (e) {
      res.writeHead(500); res.end(String(e));
    }
  });
  const closeSync = () => { try { server.closeAllConnections(); server.close(); } catch { /* ignore */ } };
  cleanups.add(closeSync);
  return new Promise((resolve, reject) => {
    server.once('error', (e) => reject(new ToolError(`static server failed: ${e.message}`)));
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, closeSync }));
  });
}

// ----------------------------------------------------------------- chrome ---
async function launchChrome(chromePath) {
  if (!fs.existsSync(chromePath)) {
    throw new ToolError(`Chrome not found at ${chromePath} (set CHROME_PATH or --chrome <path>)`);
  }
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'play-chrome-'));
  const args = [
    '--headless=new', `--user-data-dir=${userDataDir}`, '--remote-debugging-port=0',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio',
    '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--window-size=1280,800',
    'about:blank',
  ];
  // detached: own process group, so we can kill Chrome plus its helpers (and
  // only those) without touching any other Chrome on the machine.
  const child = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-3000); });
  let exited = false;
  child.on('exit', () => { exited = true; });
  const handle = { child, userDataDir, exited: () => exited, stderr: () => stderr };
  handle.killSync = () => {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
    fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  cleanups.add(handle.killSync);
  handle.dispose = () => cleanups.delete(handle.killSync);

  // Read OUR Chrome's debug port from OUR profile dir (never another Chrome's).
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + 20000;
  while (!fs.existsSync(portFile)) {
    if (exited) throw new ToolError(`Chrome exited during startup. stderr tail: ${stderr.trim() || '(none)'}`);
    if (Date.now() > deadline) throw new ToolError(`Chrome did not write DevToolsActivePort within 20 s. stderr tail: ${stderr.trim() || '(none)'}`);
    await sleep(50);
  }
  let lines;
  for (let i = 0; i < 40; i++) { // file may be mid-write
    lines = fs.readFileSync(portFile, 'utf8').split('\n');
    if (lines[0] && lines[1]) break;
    await sleep(50);
  }
  handle.wsUrl = `ws://127.0.0.1:${lines[0]}${lines[1]}`;
  return handle;
}

async function stopChrome(h, cdp) {
  try { if (cdp) await cdp.send('Browser.close', {}, { timeout: 2000 }); } catch { /* ignore */ }
  for (let i = 0; i < 40 && !h.exited(); i++) await sleep(50);
  h.killSync(); // also reaps helper processes in the group, removes the profile
  h.dispose();
}

// -------------------------------------------------------------------- cdp ---
class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.handlers = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => reject(new ToolError(`could not connect to Chrome DevTools at ${this.wsUrl}`)));
      ws.addEventListener('close', () => {
        for (const p of this.pending.values()) p.reject(new ToolError('Chrome connection closed unexpectedly'));
        this.pending.clear();
      });
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id !== undefined) {
          const p = this.pending.get(msg.id);
          if (!p) return;
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new ToolError(`CDP ${p.method} failed: ${msg.error.message}`));
          else p.resolve(msg.result);
        } else {
          for (const h of this.handlers) h(msg);
        }
      });
    });
  }
  on(fn) { this.handlers.push(fn); }
  send(method, params = {}, { sessionId = this.sessionId, timeout = 30000 } = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ToolError(`CDP ${method} timed out after ${timeout} ms`));
      }, timeout);
      this.pending.set(id, {
        method,
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      try {
        this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      } catch (e) { clearTimeout(timer); this.pending.delete(id); reject(new ToolError(String(e))); }
    });
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

// ------------------------------------------------------------------- keys ---
const NAMED_KEYS = {
  space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  escape: { key: 'Escape', code: 'Escape', vk: 27 },
  tab: { key: 'Tab', code: 'Tab', vk: 9 },
  backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  shift: { key: 'Shift', code: 'ShiftLeft', vk: 16, mod: 8 },
  control: { key: 'Control', code: 'ControlLeft', vk: 17, mod: 2 },
  alt: { key: 'Alt', code: 'AltLeft', vk: 18, mod: 1 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
};
const KEY_ALIASES = { esc: 'escape', return: 'enter', left: 'arrowleft', right: 'arrowright', up: 'arrowup', down: 'arrowdown', ' ': 'space', spacebar: 'space', ctrl: 'control' };

function lookupKey(name) {
  const raw = String(name);
  const lower = raw.toLowerCase();
  const n = KEY_ALIASES[lower] || lower;
  if (NAMED_KEYS[n]) return NAMED_KEYS[n];
  if (/^[a-z]$/.test(n)) return { key: n, code: `Key${n.toUpperCase()}`, vk: n.toUpperCase().charCodeAt(0), text: n };
  if (/^[0-9]$/.test(n)) return { key: n, code: `Digit${n}`, vk: n.charCodeAt(0), text: n };
  return null;
}


// Injected before any page script: if the game forgot to expose window.game,
// capture the Phaser.Game instance so specs (and the loop check) still work.
const GAME_HOOK = `(() => {
  let P;
  Object.defineProperty(window, 'Phaser', {
    configurable: true, enumerable: true,
    get() { return P; },
    set(v) {
      P = v;
      if (v && typeof v.Game === 'function' && !v.Game.__playHooked) {
        const Orig = v.Game;
        const Wrapped = new Proxy(Orig, { construct(t, a, nt) {
          const inst = Reflect.construct(t, a, nt === Wrapped ? t : nt);
          if (!window.game) window.game = inst;
          return inst;
        } });
        Wrapped.__playHooked = true;
        v.Game = Wrapped;
      }
    },
  });
})();`;

// ------------------------------------------------------------------ specs ---
const PRESETS = {
  phone: { width: 390, height: 844, mobile: true },
  'phone-landscape': { width: 844, height: 390, mobile: true },
  tablet: { width: 820, height: 1180, mobile: true },
  desktop: { width: 1280, height: 800, mobile: false },
  small: { width: 480, height: 640, mobile: false },
};
const ACTIONS = ['wait', 'press', 'hold', 'keyDown', 'keyUp', 'tap', 'drag', 'eval', 'waitFor',
  'expectScene', 'expectNotScene', 'waitForScene', 'waitForNotScene', 'shot',
  'expectStorage', 'clearStorage', 'reload', 'goto', 'tapObject', 'resize'];

function resolveViewport(spec, where) {
  const base = parseSize(spec.viewport === undefined ? 'small' : spec.viewport, where);
  const mobile = spec.mobile === undefined ? base.mobile : Boolean(spec.mobile);
  const dpr = Number(spec.dpr) > 0 ? Number(spec.dpr) : (mobile ? 2 : 1);
  return { width: base.width, height: base.height, mobile, dpr };
}

/** Preset name, "WxH" or {width,height} -> {width, height, mobile (preset default)}. */
function parseSize(v, where) {
  let base;
  if (typeof v === 'string') {
    const m = /^(\d+)x(\d+)$/i.exec(v);
    if (m) base = { width: +m[1], height: +m[2], mobile: false };
    else if (PRESETS[v]) base = PRESETS[v];
    else throw new SpecError(`${where}: unknown viewport "${v}" (use ${Object.keys(PRESETS).join(', ')}, "WxH" or {"width":W,"height":H})`);
  } else if (v && typeof v === 'object' && Number(v.width) > 0 && Number(v.height) > 0) {
    base = { width: Number(v.width), height: Number(v.height), mobile: false };
  } else throw new SpecError(`${where}: bad viewport ${JSON.stringify(v)}`);
  return base;
}

function validateSpec(spec, file, index) {
  const where = `${file}${index !== null ? `[${index}]` : ''}`;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new SpecError(`${where}: spec must be a JSON object`);
  if (!Array.isArray(spec.steps) || spec.steps.length === 0) throw new SpecError(`${where}: "steps" must be a non-empty array`);
  spec.name = spec.name || path.basename(file, '.json');
  spec.vp = resolveViewport(spec, where);
  spec.steps.forEach((step, i) => {
    const sw = `${where} step ${i + 1}`;
    if (!step || typeof step !== 'object') throw new SpecError(`${sw}: step must be an object`);
    const found = ACTIONS.filter((a) => a in step);
    if (found.length !== 1) {
      throw new SpecError(`${sw}: needs exactly one action key from [${ACTIONS.join(', ')}], got [${Object.keys(step).join(', ')}] in ${JSON.stringify(step)}`);
    }
    const a = found[0];
    if (['press', 'hold', 'keyDown', 'keyUp'].includes(a) && !lookupKey(step[a])) {
      throw new SpecError(`${sw}: unknown key "${step[a]}" (use Space, Enter, Escape, Shift, ArrowLeft/Right/Up/Down, A-Z, 0-9)`);
    }
    if (a === 'tap') {
      const t = step.tap || {};
      const css = Number.isFinite(+t.x) && Number.isFinite(+t.y) && t.x !== undefined && t.y !== undefined;
      const game = Number.isFinite(+t.gx) && Number.isFinite(+t.gy) && t.gx !== undefined && t.gy !== undefined;
      if (!css && !game) throw new SpecError(`${sw}: tap needs {"x":..,"y":..} (CSS px) or {"gx":..,"gy":..} (game coords)`);
    }
    if (a === 'drag') {
      const d = step.drag || {};
      const css = point(d.from) && point(d.to);
      const game = point(d.gfrom) && point(d.gto);
      if (!css && !game) throw new SpecError(`${sw}: drag needs {"from":[x,y],"to":[x,y],"ms":300} (CSS px) or {"gfrom":[x,y],"gto":[x,y],"ms":300} (game coords)`);
    }
    if (a === 'tapObject' && typeof step.tapObject !== 'string') throw new SpecError(`${sw}: tapObject needs a JavaScript expression string that returns a Phaser GameObject`);
    if (a === 'resize') parseSize(step.resize, sw);
    if ((a === 'eval' || a === 'waitFor') && typeof step[a] !== 'string') throw new SpecError(`${sw}: ${a} needs a JavaScript expression string`);
    if (a === 'expectStorage' && !(step.expectStorage && typeof step.expectStorage.key === 'string')) {
      throw new SpecError(`${sw}: expectStorage needs {"key":"..."} plus exists/equals/contains`);
    }
  });
}

function point(p) {
  if (Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(+n))) return { x: +p[0], y: +p[1] };
  if (p && Number.isFinite(+p.x) && Number.isFinite(+p.y)) return { x: +p.x, y: +p.y };
  return null;
}

function loadSpecs(files) {
  const specs = [];
  for (const f of files) {
    let data;
    try { data = JSON.parse(fs.readFileSync(f, 'utf8')); }
    catch (e) { throw new SpecError(`cannot read spec ${f}: ${e.message}`); }
    const list = Array.isArray(data) ? data : [data];
    list.forEach((s, i) => { validateSpec(s, f, Array.isArray(data) ? i : null); specs.push(s); });
  }
  return specs;
}

// ------------------------------------------------------------- spec runner ---
const short = (v, n = 200) => {
  let s; try { s = v === undefined ? 'undefined' : JSON.stringify(v); } catch { s = String(v); }
  if (s === undefined) s = String(v);
  return s.length > n ? s.slice(0, n) + '...' : s;
};

const PNG_DIMS = (buf) => `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;

class Runner {
  constructor(ctx, spec) {
    this.ctx = ctx; this.spec = spec; this.errors = []; this.cdp = null;
  }

  async evalRaw(expression) {
    const r = await this.cdp.send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      const msg = (d.exception && (d.exception.description || d.exception.value)) || d.text;
      return { ok: false, error: String(msg).split('\n')[0] };
    }
    return { ok: true, value: r.result.value };
  }

  async activeScenes() {
    const r = await this.evalRaw(
      'window.game && window.game.scene ? window.game.scene.getScenes(true).map(s => s.sys.settings.key) : null');
    return r.ok ? r.value : null;
  }

  recordError(text) {
    if (!this.errors.includes(text)) this.errors.push(text);
  }

  async start() {
    const { ctx, spec } = this;
    const chrome = this.chrome = await launchChrome(ctx.chromePath);
    const cdp = this.cdp = new Cdp(chrome.wsUrl);
    await cdp.connect();
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    cdp.sessionId = sessionId;
    this.targetId = targetId;

    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      const p = msg.params || {};
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = p.exceptionDetails || {};
        const text = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'unknown exception';
        const loc = d.url ? ` (${d.url.replace(/^https?:\/\/[^/]+/, '')}:${d.lineNumber + 1}:${d.columnNumber + 1})` : '';
        this.recordError(`uncaught: ${String(text).split('\n')[0]}${loc}`);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const text = (p.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ');
        if (p.type === 'error' || p.type === 'assert') this.recordError(`console.error: ${text}`);
        else if (ctx.showConsole) console.log(`      console.${p.type}: ${text}`);
      } else if (msg.method === 'Log.entryAdded') {
        const e = p.entry || {};
        if (e.level === 'error' && !/favicon\.ico/.test(e.url || '') && !/favicon\.ico/.test(e.text || '')) {
          this.recordError(`${e.source || 'log'} error: ${e.text}${e.url ? ` (${e.url.replace(/^https?:\/\/[^/]+/, '')})` : ''}`);
        }
      } else if (msg.method === 'Page.javascriptDialogOpening') {
        this.recordError(`page opened a ${p.type} dialog: ${p.message}`);
        cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
      }
    });

    for (const d of ['Page', 'Runtime', 'Log']) await cdp.send(`${d}.enable`);
    const { vp } = spec;
    await this.setMetrics();
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: GAME_HOOK });
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (vp.mobile) {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await cdp.send('Emulation.setUserAgentOverride', {
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv81',
      });
    }
    // Seed localStorage on the same origin BEFORE the game page loads.
    if (spec.storage && typeof spec.storage === 'object' && Object.keys(spec.storage).length) {
      await this.navigate(`${ctx.base}/__blank`);
      for (const [k, v] of Object.entries(spec.storage)) {
        await this.evalRaw(`localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v))})`);
      }
    }
  }

  async setMetrics() {
    const vp = this.spec.vp;
    await this.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.mobile,
      ...(vp.mobile ? { screenOrientation: vp.width > vp.height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } } : {}),
    });
  }

  /** Canvas rect + game base size, used to map game coords to CSS px. */
  async canvasInfo() {
    const r = await this.evalRaw(`(() => {
      const g = window.game;
      if (!g || !g.canvas || !g.scale) return { err: 'window.game / its canvas is missing (game failed to start?)' };
      const r = g.canvas.getBoundingClientRect(), b = g.scale.baseSize;
      return { left: r.left, top: r.top, w: r.width, h: r.height, bw: b.width, bh: b.height };
    })()`);
    if (!r.ok) throw new StepFail(`could not read the canvas: ${r.error}`);
    if (r.value.err) throw new StepFail(r.value.err);
    return r.value;
  }

  async gameToCss(gx, gy) {
    return gameToCss(await this.canvasInfo(), gx, gy);
  }

  async tapObjectPoint(expr) {
    const r = await this.evalRaw(tapObjectScript(expr));
    if (!r.ok) throw new StepFail(`tapObject: the expression threw: ${r.error}   [${short(expr, 120)}]`);
    if (r.value.err) throw new StepFail(`tapObject ${short(expr, 80)}: ${r.value.err}`);
    const v = r.value;
    const css = gameToCss(v.info, v.gx, v.gy);
    const vp = this.spec.vp;
    if (!(css.x >= 0 && css.y >= 0 && css.x <= vp.width && css.y <= vp.height)) {
      throw new StepFail(`tapObject ${short(expr, 80)}: ${v.what} centre is game (${v.gx.toFixed(1)}, ${v.gy.toFixed(1)}) = CSS (${css.x.toFixed(1)}, ${css.y.toFixed(1)}), outside the ${vp.width}x${vp.height} viewport (page overflows or the canvas is scaled off-screen; layout bug?)`);
    }
    return { ...css, gx: v.gx, gy: v.gy, what: v.what };
  }

  async navigate(url) {
    let fired;
    const loaded = new Promise((res) => { fired = res; });
    this.cdp.on((msg) => { if (msg.sessionId === this.cdp.sessionId && msg.method === 'Page.loadEventFired') fired(); });
    const r = await this.cdp.send('Page.navigate', { url });
    if (r.errorText) throw new ToolError(`navigation to ${url} failed: ${r.errorText}`);
    await Promise.race([loaded, sleep(15000)]);
  }

  gameUrl(query) {
    const q = String(query === undefined ? (this.spec.query || '') : query).replace(/^[?#]+/, '');
    return `${this.ctx.base}/index.html${q ? `?${q}` : ''}`;
  }

  /** Navigate to the game and verify Phaser exists and its loop advances. */
  async loadGame(url) {
    await this.navigate(url);
    let frame0 = null;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const r = await this.evalRaw('window.game && window.game.loop ? window.game.loop.frame : null');
      if (r.ok && typeof r.value === 'number') { frame0 = r.value; break; }
      if (this.errors.length) { await sleep(200); break; } // page already threw: fail fast
      await sleep(100);
    }
    if (frame0 === null) {
      return { ok: false, detail: 'load: window.game never appeared (check the page errors below; is src/main.js loading and does it create Phaser.Game?)' };
    }
    await sleep(500);
    const r = await this.evalRaw('window.game.loop.frame');
    if (!r.ok || !(r.value > frame0)) {
      return { ok: false, detail: `load: game loop is not advancing (frame stayed ${frame0}); Phaser is stuck or the tab is throttled` };
    }
    return { ok: true, detail: `load ${url.replace(/^https?:\/\/[^/]+/, '')}: game running (frame ${frame0} -> ${r.value})` };
  }

  // ---- input ----
  async key(type, k) {
    await this.cdp.send('Input.dispatchKeyEvent', {
      type: type === 'down' ? (k.text ? 'keyDown' : 'rawKeyDown') : 'keyUp',
      key: k.key, code: k.code,
      windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk,
      modifiers: type === 'down' ? (k.mod || 0) : 0,
      ...(type === 'down' && k.text ? { text: k.text, unmodifiedText: k.text } : {}),
    });
  }
  async pressKey(name, ms) {
    const k = lookupKey(name);
    await this.key('down', k);
    await sleep(ms);
    await this.key('up', k);
  }
  async tapAt(x, y, ms) {
    if (!this.spec.vp.mobile) await this.pointer('move', x, y);
    await this.pointer('down', x, y); await sleep(ms); await this.pointer('up', x, y);
  }
  async pointer(kind, x, y) { // kind: down | move | up
    if (this.spec.vp.mobile) {
      await this.cdp.send('Input.dispatchTouchEvent', {
        type: kind === 'down' ? 'touchStart' : kind === 'move' ? 'touchMove' : 'touchEnd',
        touchPoints: kind === 'up' ? [] : [{ x, y, id: 0, radiusX: 1, radiusY: 1, force: 1 }],
      });
    } else {
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: kind === 'down' ? 'mousePressed' : kind === 'move' ? 'mouseMoved' : 'mouseReleased',
        x, y, button: kind === 'move' ? 'none' : 'left', buttons: kind === 'up' ? 0 : 1, clickCount: kind === 'move' ? 0 : 1,
      });
    }
  }

  // ---- steps ----
  async runStep(step) {
    try { return await this.runStepInner(step); }
    catch (e) { if (e instanceof StepFail) return { ok: false, detail: e.message }; throw e; }
  }

  async runStepInner(step) {
    const a = ACTIONS.find((k) => k in step);
    switch (a) {
      case 'wait': { await sleep(Number(step.wait) || 0); return { ok: true, detail: `wait ${step.wait} ms` }; }
      case 'press': case 'hold': {
        const ms = Number(step.ms) || (a === 'hold' ? 300 : 100);
        await this.pressKey(step[a], ms);
        return { ok: true, detail: `${a} ${step[a]} (${ms} ms)` };
      }
      case 'keyDown': await this.key('down', lookupKey(step.keyDown)); return { ok: true, detail: `keyDown ${step.keyDown}` };
      case 'keyUp': await this.key('up', lookupKey(step.keyUp)); return { ok: true, detail: `keyUp ${step.keyUp}` };
      case 'tap': {
        const t = step.tap; const ms = Number(t.ms) || 60;
        let { x, y } = t; let label = `(${x}, ${y})`;
        if (t.gx !== undefined) {
          ({ x, y } = await this.gameToCss(+t.gx, +t.gy));
          label = `game (${t.gx}, ${t.gy}) = CSS (${x.toFixed(1)}, ${y.toFixed(1)})`;
        }
        await this.tapAt(x, y, ms);
        return { ok: true, detail: `tap ${label} via ${this.spec.vp.mobile ? 'touch' : 'mouse'}` };
      }
      case 'tapObject': {
        const ms = Number(step.ms) || 60;
        const o = await this.tapObjectPoint(step.tapObject);
        await this.tapAt(o.x, o.y, ms);
        return { ok: true, detail: `tapObject ${short(step.tapObject, 70)} -> ${o.what} centre game (${o.gx.toFixed(1)}, ${o.gy.toFixed(1)}) = CSS (${o.x.toFixed(1)}, ${o.y.toFixed(1)}) via ${this.spec.vp.mobile ? 'touch' : 'mouse'}` };
      }
      case 'resize': {
        const sz = parseSize(step.resize, 'resize');
        Object.assign(this.spec.vp, { width: sz.width, height: sz.height });
        await this.setMetrics();
        await sleep(300);
        const r = await this.evalRaw('[window.innerWidth, window.innerHeight]');
        return { ok: true, detail: `resize ${short(step.resize)} -> viewport ${sz.width}x${sz.height} (page now reports innerWidth x innerHeight = ${r.ok ? r.value.join(' x ') : '?'})` };
      }
      case 'drag': {
        const d = step.drag; const game = Boolean(point(d.gfrom) && point(d.gto));
        let from = point(game ? d.gfrom : d.from); let to = point(game ? d.gto : d.to);
        const label = game ? `game (${from.x}, ${from.y}) -> (${to.x}, ${to.y})` : null;
        if (game) { from = await this.gameToCss(from.x, from.y); to = await this.gameToCss(to.x, to.y); }
        const ms = Number(d.ms) || 300; const steps = Math.max(3, Math.round(ms / 16));
        await this.pointer('down', from.x, from.y);
        for (let i = 1; i <= steps; i++) {
          await sleep(ms / steps);
          await this.pointer('move', from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps);
        }
        if (Number(d.holdMs) > 0) await sleep(Number(d.holdMs));
        await this.pointer('up', to.x, to.y);
        const css = `CSS (${from.x.toFixed(1)}, ${from.y.toFixed(1)}) -> (${to.x.toFixed(1)}, ${to.y.toFixed(1)})`;
        return { ok: true, detail: `drag ${label ? `${label} = ${css}` : css} over ${ms} ms via ${this.spec.vp.mobile ? 'touch' : 'mouse'}` };
      }
      case 'eval': {
        const r = await this.evalRaw(step.eval);
        if (!r.ok) return { ok: false, detail: `eval threw: ${r.error}   [${short(step.eval, 120)}]` };
        const shown = `eval ${short(step.eval, 90)} => ${short(r.value)}`;
        if (!step.expect) return { ok: true, detail: shown };
        const bad = checkExpect(r.value, step.expect);
        return bad ? { ok: false, detail: `${shown}   expected ${bad}` } : { ok: true, detail: shown };
      }
      case 'waitFor': {
        const timeout = Number(step.timeout) || 3000; const end = Date.now() + timeout;
        let last;
        while (true) {
          last = await this.evalRaw(step.waitFor);
          if (last.ok && last.value) return { ok: true, detail: `waitFor ${short(step.waitFor, 90)} => ${short(last.value)}` };
          if (Date.now() > end) break;
          await sleep(50);
        }
        return { ok: false, detail: `waitFor ${short(step.waitFor, 90)}: still ${last.ok ? short(last.value) : 'throwing ' + last.error} after ${timeout} ms` };
      }
      case 'expectScene': case 'expectNotScene': {
        const want = step[a]; const scenes = await this.activeScenes();
        if (scenes === null) return { ok: false, detail: `${a} ${want}: window.game is missing (game failed to start)` };
        const has = scenes.includes(want);
        const ok = a === 'expectScene' ? has : !has;
        return { ok, detail: ok ? `${a} ${want} (active: [${scenes}])`
          : `${a} ${want}: ${has ? 'it IS active' : 'it is NOT active'}, active scenes are [${scenes}]` };
      }
      case 'waitForScene': case 'waitForNotScene': {
        const want = step[a]; const timeout = Number(step.timeout) || 3000; const end = Date.now() + timeout;
        let scenes;
        while (true) {
          scenes = await this.activeScenes();
          const has = scenes !== null && scenes.includes(want);
          if (scenes !== null && (a === 'waitForScene' ? has : !has)) return { ok: true, detail: `${a} ${want} (active: [${scenes}])` };
          if (Date.now() > end) break;
          await sleep(50);
        }
        return { ok: false, detail: `${a} ${want}: ${a === 'waitForScene' ? 'never became active' : 'is still active'} after ${timeout} ms; active scenes are [${scenes === null ? 'no window.game' : scenes}]` };
      }
      case 'shot': {
        const out = path.resolve(this.ctx.root, step.shot);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const r = await this.cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        const buf = Buffer.from(r.data, 'base64');
        fs.writeFileSync(out, buf);
        return { ok: true, detail: `shot ${out} (${PNG_DIMS(buf)} px, viewport ${this.spec.vp.width}x${this.spec.vp.height} css @${this.spec.vp.dpr}x)` };
      }
      case 'expectStorage': {
        const e = step.expectStorage;
        const r = await this.evalRaw(`localStorage.getItem(${JSON.stringify(e.key)})`);
        if (!r.ok) return { ok: false, detail: `expectStorage ${e.key}: could not read localStorage: ${r.error}` };
        const v = r.value; const shown = `expectStorage ${e.key} = ${short(v)}`;
        if (e.exists !== undefined && (v !== null) !== Boolean(e.exists)) return { ok: false, detail: `${shown}   expected ${e.exists ? 'key to exist' : 'key to be absent'}` };
        if (e.equals !== undefined && v !== (typeof e.equals === 'string' ? e.equals : JSON.stringify(e.equals))) return { ok: false, detail: `${shown}   expected equals ${short(e.equals)}` };
        if (e.contains !== undefined && !(v !== null && v.includes(String(e.contains)))) return { ok: false, detail: `${shown}   expected to contain ${short(e.contains)}` };
        return { ok: true, detail: shown };
      }
      case 'clearStorage': await this.evalRaw('localStorage.clear()'); return { ok: true, detail: 'clearStorage' };
      case 'reload': { const r = await this.loadGame(this.gameUrl()); return { ok: r.ok, detail: `reload: ${r.detail}` }; }
      case 'goto': { const r = await this.loadGame(this.gameUrl(step.goto)); return { ok: r.ok, detail: `goto: ${r.detail}` }; }
      default: return { ok: false, detail: `unknown step ${JSON.stringify(step)}` };
    }
  }

  async run() {
    const { spec } = this;
    const lines = []; // [status, text]
    const t0 = Date.now();
    let failed = false; let toolError = null;
    const emit = (status, text) => console.log(`${status.padEnd(4)} ${text}`);
    console.log(`\n== ${spec.name} (${spec.vp.width}x${spec.vp.height}${spec.vp.mobile ? ' mobile' : ''} @${spec.vp.dpr}x${spec.query ? `, ?${String(spec.query).replace(/^[?#]+/, '')}` : ''})`);
    try {
      await this.start();
      const watchdog = sleep(Number(spec.maxMs) || 120000).then(() => { throw new ToolError(`spec exceeded ${Number(spec.maxMs) || 120000} ms (set "maxMs" to raise)`); });
      const body = (async () => {
        const load = await this.loadGame(this.gameUrl());
        emit(load.ok ? 'PASS' : 'FAIL', load.detail);
        if (!load.ok) { failed = true; return; }
        for (let i = 0; i < spec.steps.length; i++) {
          const res = await this.runStep(spec.steps[i]);
          emit(res.ok ? 'PASS' : 'FAIL', `[${i + 1}] ${res.detail}`);
          if (!res.ok) {
            failed = true;
            if (i + 1 < spec.steps.length) console.log(`     (skipping the remaining ${spec.steps.length - i - 1} steps)`);
            return;
          }
        }
      })();
      await Promise.race([body, watchdog]);
      await sleep(100); // let late errors arrive
    } catch (e) {
      if (e instanceof ToolError) toolError = e.message; else throw e;
    } finally {
      await stopChrome(this.chrome, this.cdp).catch(() => {});
      if (this.cdp) this.cdp.close();
    }
    const errs = this.errors;
    for (const e of errs) console.log(`ERR  page: ${e}`);
    if (toolError) console.log(`TOOL ${toolError}`);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    let code = 0;
    if (toolError) code = 3;
    else if (errs.length && !spec.allowErrors) code = 2;
    else if (failed) code = 1;
    if (failed && errs.length && !spec.allowErrors && !toolError) console.log('     (page errors occurred; fix those first, they probably caused the failure)');
    const verdict = code === 0 ? 'PASS' : 'FAIL';
    console.log(`${verdict} SUMMARY ${spec.name}: ${code === 0 ? 'all steps passed' : toolError ? 'tool problem' : failed ? 'step failed' : 'page errors'}, ${errs.length} page error(s)${spec.allowErrors && errs.length ? ' (allowed)' : ''}, ${secs}s`);
    return code;
  }
}

/** Map game coordinates to CSS px using the canvas rect and Phaser's baseSize. */
function gameToCss(info, gx, gy) {
  return { x: info.left + gx * info.w / info.bw, y: info.top + gy * info.h / info.bh };
}

/** Page-side script: find the object's centre in GAME coordinates (or explain why not). */
function tapObjectScript(expr) {
  return `(() => {
    const obj = (${expr});
    if (obj === undefined || obj === null) return { err: 'the expression returned ' + obj + ' (no such object; is the scene running and the field name right?)' };
    if (typeof obj !== 'object' || !obj.scene || !obj.scene.sys) return { err: 'the expression did not return a Phaser GameObject (got ' + typeof obj + ')' };
    const g = window.game;
    if (!g || !g.canvas) return { err: 'window.game is missing' };
    const scene = obj.scene, key = scene.sys.settings.key;
    const what = (obj.type || 'object') + (typeof obj.text === 'string' ? ' "' + obj.text.slice(0, 24) + '"' : '') + ' in scene ' + key;
    if (!scene.sys.isActive() && !scene.sys.isVisible()) return { err: what + ' is in a scene that is not active/visible' };
    let top = obj;
    for (let o = obj; o; o = o.parentContainer) {
      top = o;
      if (o.visible === false) return { err: what + ' is not visible (' + (o === obj ? 'visible=false' : 'a parent container has visible=false') + ')' };
      if (o.alpha === 0) return { err: what + ' is invisible (' + (o === obj ? 'alpha=0' : 'a parent container has alpha=0') + ')' };
    }
    const cam = scene.cameras && scene.cameras.main;
    if (!cam) return { err: what + ': its scene has no main camera' };
    let wx, wy;
    if (typeof obj.getBounds === 'function') { const b = obj.getBounds(); wx = b.centerX; wy = b.centerY; }
    else { wx = obj.x; wy = obj.y; }
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) return { err: what + ' has no usable position (' + wx + ', ' + wy + ')' };
    // world -> camera screen. getWorldPoint is affine (scroll, zoom, rotation), so probe it
    // and invert; scrollFactor f means the object follows the scroll only by f.
    const sf = typeof top.scrollFactorX === 'number' ? top.scrollFactorX : 1;
    const sfy = typeof top.scrollFactorY === 'number' ? top.scrollFactorY : 1;
    const px = wx + cam.scrollX * (1 - sf), py = wy + cam.scrollY * (1 - sfy);
    const a = cam.getWorldPoint(0, 0), bx = cam.getWorldPoint(1, 0), by = cam.getWorldPoint(0, 1);
    const m11 = bx.x - a.x, m21 = bx.y - a.y, m12 = by.x - a.x, m22 = by.y - a.y;
    const det = m11 * m22 - m12 * m21;
    if (!det) return { err: what + ': camera transform is degenerate' };
    const dx = px - a.x, dy = py - a.y;
    const gx = (m22 * dx - m12 * dy) / det, gy = (-m21 * dx + m11 * dy) / det;
    const gw = g.scale.baseSize.width, gh = g.scale.baseSize.height;
    const where = 'centre at game (' + gx.toFixed(1) + ', ' + gy.toFixed(1) + ')';
    if (gx < cam.x || gy < cam.y || gx > cam.x + cam.width || gy > cam.y + cam.height) return { err: what + ' is off-screen: ' + where + ' is outside its camera' };
    if (gx < 0 || gy < 0 || gx > gw || gy > gh) return { err: what + ' is off-screen: ' + where + ' is outside the ' + gw + 'x' + gh + ' game' };
    const r = g.canvas.getBoundingClientRect();
    return { gx, gy, what, info: { left: r.left, top: r.top, w: r.width, h: r.height, bw: gw, bh: gh } };
  })()`;
}

function checkExpect(v, ex) {
  for (const [op, want] of Object.entries(ex)) {
    switch (op) {
      case 'equals': if (!isDeepStrictEqual(v, want)) return `equals ${short(want)}`; break;
      case 'notEquals': if (isDeepStrictEqual(v, want)) return `notEquals ${short(want)}`; break;
      case 'lt': if (!(typeof v === 'number' && v < want)) return `< ${want}`; break;
      case 'lte': if (!(typeof v === 'number' && v <= want)) return `<= ${want}`; break;
      case 'gt': if (!(typeof v === 'number' && v > want)) return `> ${want}`; break;
      case 'gte': if (!(typeof v === 'number' && v >= want)) return `>= ${want}`; break;
      case 'truthy': if (Boolean(v) !== Boolean(want)) return want ? 'a truthy value' : 'a falsy value'; break;
      case 'contains':
        if (!((typeof v === 'string' || Array.isArray(v)) && v.includes(want))) return `to contain ${short(want)}`;
        break;
      default: return `known expectation (got "${op}"; use equals, notEquals, lt, lte, gt, gte, truthy, contains)`;
    }
  }
  return null;
}

// ------------------------------------------------------------------- main ---
function usageText() {
  const src = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
  const end = src.findIndex((l, i) => i > 0 && !l.startsWith('//'));
  return src.slice(1, end).map((l) => l.replace(/^\/\/ ?/, '')).join('\n');
}

async function main() {
  const argv = process.argv.slice(2);
  const files = []; let rootArg = null; let chromeArg = null; let showConsole = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { console.log(usageText()); return 0; }
    else if (a === '--console') showConsole = true;
    else if (a === '--root') rootArg = argv[++i];
    else if (a === '--chrome') chromeArg = argv[++i];
    else if (a.startsWith('--')) { console.error(`unknown option ${a} (see --help)`); return 3; }
    else files.push(a);
  }
  if (!files.length) { console.error('usage: node scripts/play.mjs [options] <spec.json> [more.json ...]   (see --help)'); return 3; }

  let root = rootArg ? path.resolve(rootArg) : null;
  if (!root) {
    root = [HERE, path.dirname(HERE), process.cwd()].find((d) => fs.existsSync(path.join(d, 'index.html')));
  }
  if (!root || !fs.existsSync(path.join(root, 'index.html'))) {
    console.error(`no index.html found (looked in ${HERE}, its parent, and ${process.cwd()}); pass --root <dir>`);
    return 3;
  }
  let specs;
  try { specs = loadSpecs(files); }
  catch (e) { if (e instanceof SpecError) { console.error(`SPEC ERROR ${e.message}`); return 3; } throw e; }

  const chromePath = chromeArg || process.env.CHROME_PATH || DEFAULT_CHROME;
  let srv;
  try { srv = await startServer(root); } catch (e) { console.error(`TOOL ${e.message}`); return 3; }
  const ctx = { root, chromePath, showConsole, base: `http://127.0.0.1:${srv.port}` };
  console.log(`play.mjs: serving ${root} at ${ctx.base}`);

  const codes = [];
  for (const spec of specs) {
    let code;
    try { code = await new Runner(ctx, spec).run(); }
    catch (e) { console.log(`TOOL ${e && e.message || e}`); code = 3; }
    codes.push(code);
  }
  srv.closeSync();
  const passed = codes.filter((c) => c === 0).length;
  const worst = codes.includes(3) ? 3 : codes.includes(2) ? 2 : codes.includes(1) ? 1 : 0;
  console.log(`\nTOTAL ${specs.length} spec(s): ${passed} passed, ${specs.length - passed} failed -> exit ${worst}`);
  return worst;
}

main().then((code) => { cleanupSync(); process.exit(code); },
  (e) => { console.error(`play.mjs: tool crashed: ${e && e.stack || e}`); cleanupSync(); process.exit(3); });
