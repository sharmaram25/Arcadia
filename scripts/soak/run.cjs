// Headless soak test for every cabinet.
//
// Compiles arcade/core + arcade/games to CommonJS (see tsconfig.json), stubs the
// DOM and canvas, then drives each game through thousands of fixed 60 Hz steps
// with randomised keyboard + pointer input, restarting on every game over.
// Fails on any thrown exception, non-finite score or bad music intensity, and
// reports per-step update/render cost.
//
//   npm run soak                 # all games, 4 simulated minutes each
//   npm run soak -- snake,fuse   # a subset
//   npm run soak -- all 36000    # all games, custom step count
const path = require('path');
const noop = () => {};
const grad = { addColorStop: noop };
function mockCtx() {
  const base = {
    canvas: { width: 800, height: 600 }, globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none',
    createLinearGradient: () => grad, createRadialGradient: () => grad, createPattern: () => ({}), createConicGradient: () => grad,
    measureText: (s) => ({ width: String(s).length * 8 }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: noop, drawImage: noop, isPointInPath: () => false,
  };
  return new Proxy(base, { get(t, k) { if (k in t) return t[k]; return noop; }, set(t, k, v) { t[k] = v; return true; } });
}
function mockCanvas() { return { width: 0, height: 0, getContext: () => mockCtx(), style: {} }; }
global.window = global;
global.document = { createElement: () => mockCanvas(), documentElement: {} };
global.getComputedStyle = () => ({ getPropertyValue: () => '' });
global.localStorage = { getItem: () => null, setItem: noop };
Object.defineProperty(global, 'navigator', { value: { vibrate: noop }, configurable: true });
global.devicePixelRatio = 1;

const root = path.join(__dirname, 'build', 'arcade');
const { Input } = require(path.join(root, 'core', 'input.js'));
const { sfx } = require(path.join(root, 'core', 'audio.js'));
const { mulberry32 } = require(path.join(root, 'core', 'runner.js'));

const ids = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',') : require('fs').readdirSync(path.join(root, 'games')).filter(f => f.endsWith('.js')).map(f => f.replace('.js', ''));
const SIZES = { stackpanic: [480, 600], prismbreak: [560, 680], voidchomp: [456, 560], defender: [600, 700], bounceblitz: [600, 640], river: [520, 600], tower: [560, 700], maze: [600, 600], swarm: [600, 660], horizon: [800, 450] };
const STEPS = +(process.argv[3] || 60 * 240);
const BTN_KEYS = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', a: 'Space', b: 'KeyX' };
let failed = 0;

for (const id of ids) {
  const mod = require(path.join(root, 'games', id + '.js'));
  const factory = mod.default;
  const [w, h] = SIZES[id] || [800, 600];
  const ctx = mockCtx();
  let runs = 0, ends = 0, maxScore = 0, steps = 0, err = null, upd = 0, ren = 0, worst = 0;
  const rng = mulberry32(1234 + id.length);
  const textMode = id === 'typestorm' || id === 'lexicon';
  try {
    while (steps < STEPS) {
      runs++;
      const input = new Input(); input.textMode = textMode;
      let score = 0, ended = false, time = 0, endInfo = null;
      const r = mulberry32(runs * 7919);
      const api = {
        w, h, ctx, input, sfx, rnd: r, rndInt: (a, b) => a + Math.floor(r() * (b - a + 1)), pick: (a) => a[Math.floor(r() * a.length)],
        shuffle: (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
        get score() { return score; }, setScore(n) { if (!Number.isFinite(n)) throw new Error('non-finite score ' + n); score = Math.max(0, Math.floor(n)); }, addScore(n) { api.setScore(score + n); },
        best: 0, daily: false, get time() { return time; }, gameOver(i) { if (!ended) { ended = true; endInfo = i || {}; } },
        shake: noop, hitstop: noop, slowmo: noop, flash: noop, intensity: (v) => { if (!Number.isFinite(v)) throw new Error('bad intensity'); }, lowFx: false,
      };
      const game = factory(api);
      let post = 0;
      const held = new Set();
      while (steps < STEPS) {
        // random input: bias toward holding directions and mashing A
        for (const b of Object.keys(BTN_KEYS)) {
          const k = BTN_KEYS[b];
          if (held.has(k)) { if (rng() < 0.08) { input.keyUp(k); held.delete(k); } }
          else if (rng() < (b === 'a' ? 0.06 : 0.03)) { input.keyDown(k, k === 'Space' ? ' ' : 'x'); held.add(k); }
        }
        if (textMode && rng() < 0.3) { const ch = 'abcdefghijklmnopqrstuvwxyz'[Math.floor(rng() * 26)]; input.keyDown('Key' + ch.toUpperCase(), ch); input.keyUp('Key' + ch.toUpperCase()); }
        if (textMode && rng() < 0.02) { input.keyDown('Enter', 'Enter'); input.keyUp('Enter'); }
        if (rng() < 0.05) input.pointerDown(rng() * w, rng() * h, rng() < 0.15);
        else if (rng() < 0.2) input.pointerMove(rng() * w, rng() * h);
        if (rng() < 0.05) input.pointerUp();
        const t0 = performance.now();
        game.update(1 / 60);
        const t1 = performance.now();
        input.endStep(1 / 60);
        if (!ended) time += 1 / 60;
        if (steps % 2 === 0) { game.render(ctx); }
        const t2 = performance.now();
        upd += t1 - t0; ren += t2 - t1; worst = Math.max(worst, t2 - t0);
        steps++;
        if (ended) { if (++post > 90) break; }
      }
      if (ended) ends++;
      maxScore = Math.max(maxScore, score);
      game.destroy && game.destroy();
    }
  } catch (e) { err = e; }
  const line = `${id.padEnd(12)} runs=${String(runs).padStart(3)} ends=${String(ends).padStart(3)} max=${String(maxScore).padStart(7)} upd=${(upd / steps * 1000).toFixed(0).padStart(5)}µs ren=${(ren / steps * 2000).toFixed(0).padStart(5)}µs worst=${worst.toFixed(1)}ms`;
  if (err) { failed++; console.log('FAIL ' + line + '\n  ' + (err.stack || err).split('\n').slice(0, 6).join('\n  ')); }
  else console.log('ok   ' + line);
}
process.exit(failed ? 1 : 0);
