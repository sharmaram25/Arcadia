// Logic tests for the parts that are easy to get subtly wrong and hard to see:
// saves, the daily calendar, suggestions, and the runner's lifecycle.
// Compiles arcade/ to CommonJS (like the soak test) and runs on node:test.
//
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const A = path.join(__dirname, 'build', 'arcade');
const KEY = 'arcadia.v3';

// ── A browser, more or less ──
const listeners = {};
const disk = { map: new Map(), broken: false };
const guard = () => { if (disk.broken) throw new Error('SecurityError'); };
let pads = [];
let frames = [];
const noop = () => {};
global.window = global;
global.addEventListener = (t, f) => (listeners[t] ??= new Set()).add(f);
global.removeEventListener = (t, f) => listeners[t]?.delete(f);
const emit = (t, e) => [...(listeners[t] ?? [])].forEach(f => f({ preventDefault: noop, ...e }));
Object.defineProperty(global, 'localStorage', { configurable: true, value: {
  getItem: k => { guard(); return disk.map.get(k) ?? null; },
  setItem: (k, v) => { guard(); disk.map.set(k, String(v)); },
} });
Object.defineProperty(global, 'navigator', { configurable: true, value: { getGamepads: () => pads } });
global.requestAnimationFrame = f => { frames.push(f); return frames.length; };
global.cancelAnimationFrame = () => { frames = []; };
global.devicePixelRatio = 1;
const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => { t[k] = v; return true; } });
const canvas = () => ({ width: 0, height: 0, getContext: () => ctx, addEventListener: noop, removeEventListener: noop });
global.document = { createElement: canvas };

/** Fresh copies of the modules over the given disk contents, as a new tab would see them. */
function openTab(raw) {
  if (raw !== undefined) disk.map = new Map(raw === null ? [] : [[KEY, typeof raw === 'string' ? raw : JSON.stringify(raw)]]);
  for (const k of Object.keys(require.cache)) if (k.startsWith(A)) delete require.cache[k];
  return Object.fromEntries(['store', 'daily', 'progress', 'catalog', 'achievements', 'controls'].map(m => [m, require(path.join(A, m + '.js'))]));
}
const saved = () => JSON.parse(disk.map.get(KEY));

/** Runs `fn` with the clock at a local time in a given timezone. */
function at(tz, local, fn) {
  const RealDate = Date, oldTz = process.env.TZ;
  process.env.TZ = tz;
  const now = new RealDate(local).getTime();
  global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
  try { return fn(); } finally { global.Date = RealDate; if (oldTz === undefined) delete process.env.TZ; else process.env.TZ = oldTz; }
}

// ── Saves ──
test('damaged saves load, keeping every field that is still good', () => {
  for (const bad of ['', '{', 'null', '[]', '42', '"x"']) assert.deepEqual(openTab(bad).store.getData().best, {}, bad);
  const { store } = openTab({
    best: { snake: 120, fuse: '9000', glide: null, dash: -4 }, plays: null, seconds: 'x',
    tables: { snake: [{ n: 'ram!', s: 50, d: 1 }, null, { n: 'ZZZ', s: 90 }, { n: 'BAD', s: 'NaN' }], fuse: 'no' },
    favs: ['snake', 'snake', 7], recent: {}, initials: 12, daily: { streak: '3', last: 'yesterday', scores: { '2026-01-02': 5, junk: 9 } },
    settings: { crt: 'yes', shake: false }, ach: [], meta: null, future: { keep: 1 },
  });
  const d = store.getData();
  assert.deepEqual(d.best, { snake: 120 });
  assert.deepEqual(d.plays, {});
  assert.deepEqual(d.tables, { snake: [{ n: 'ZZZ', s: 90, d: 0 }, { n: 'RAM', s: 50, d: 1 }] });
  assert.deepEqual(d.favs, ['snake']);
  assert.deepEqual(d.recent, []);
  assert.equal(d.initials, '');
  assert.deepEqual(d.daily, { streak: 0, last: '', scores: { '2026-01-02': 5 } });
  assert.deepEqual(d.settings, { crt: true, glow: true, shake: false });
  assert.deepEqual(d.future, { keep: 1 });
  store.recordRun('snake', 200, 10, null); // and it is usable afterwards
  assert.equal(saved().best.snake, 200);
});

test('saves from before settings existed keep their CRT choice', () => {
  assert.equal(openTab({ crt: false }).store.getData().settings.crt, false);
});

test('two tabs never overwrite each other, even with no storage event', () => {
  const a = openTab(null).store; a.recordRun('snake', 100, 5, null);
  const b = openTab().store; b.getData();
  a.recordRun('fuse', 2000, 5, null);
  b.recordRun('glide', 9, 5, null);
  assert.deepEqual(saved().best, { snake: 100, fuse: 2000, glide: 9 });
});

test('clearing site data in another tab empties this one', () => {
  const { store } = openTab({ best: { snake: 5 } });
  assert.equal(store.getData().best.snake, 5);
  disk.map.clear();
  emit('storage', { key: null });
  assert.deepEqual(store.getData().best, {});
});

test('blocked storage: progress lives in memory and the app knows it is not saved', () => {
  const { store } = openTab(null);
  disk.broken = true;
  try {
    store.recordRun('snake', 100, 5, null);
    store.recordRun('snake', 50, 5, null);
    assert.equal(store.getData().best.snake, 100);
    assert.equal(store.getData().plays.snake, 2);
    assert.equal(store.isSaving(), false);
  } finally { disk.broken = false; }
  store.recordRun('snake', 60, 5, null);
  assert.equal(store.isSaving(), true);
});

// ── The daily ──
test('the challenge number counts calendar days, in every timezone, across clock changes', () => {
  const { daily } = openTab(null);
  // Published numbering must not move: #1 is 1 January 2026.
  assert.equal(daily.dailyOn('2026-01-01').no, 1);
  assert.equal(daily.dailyOn('2026-12-25').no, 359);
  for (const tz of ['America/New_York', 'Europe/London', 'Asia/Kolkata', 'Australia/Sydney', 'Pacific/Kiritimati']) {
    for (const time of ['00:00:01', '12:00:00', '23:59:59']) {
      at(tz, `2026-07-10T${time}`, () => {
        const t = daily.today();
        assert.equal(t.key, '2026-07-10', tz);
        assert.equal(t.no, 191, `${tz} ${time}`); // was 190 all summer in New York and London
      });
    }
  }
});

test('a streak survives the 25-hour day', () => {
  const { daily, store } = openTab({ daily: { streak: 4, last: '2026-10-31', scores: { '2026-10-31': 1 } } });
  // 1 Nov 2026, 23:30 in New York: 24 hours earlier is still 1 November
  at('America/New_York', '2026-11-01T23:30:00', () => assert.equal(daily.streakOf(store.getData()), 4));
  at('America/New_York', '2026-11-02T00:30:00', () => assert.equal(daily.streakOf(store.getData()), 0));
});

test('daily runs are credited to the day they were started', () => {
  const { store } = openTab({ daily: { streak: 2, last: '2026-12-23', scores: {} } });
  const D = () => store.getData().daily;
  store.recordRun('snake', 100, 60, '2026-12-24');   // finished at 00:03 on the 25th
  assert.deepEqual(D(), { streak: 3, last: '2026-12-24', scores: { '2026-12-24': 100 } });
  store.recordRun('snake', 80, 60, '2026-12-24');    // same day again: best kept, streak unchanged
  assert.deepEqual(D(), { streak: 3, last: '2026-12-24', scores: { '2026-12-24': 100 } });
  store.recordRun('fuse', 0, 60, '2026-12-25');
  assert.equal(D().streak, 4);
  store.recordRun('snake', 300, 60, '2026-12-24');   // a late finish must not break the newer day
  assert.equal(D().streak, 4);
  assert.equal(D().last, '2026-12-25');
  assert.equal(D().scores['2026-12-24'], 300);
  store.recordRun('fuse', 5, 60, '2026-12-28');      // a gap starts over
  assert.equal(D().streak, 1);
});

test('a day saved by a clock set years ahead does not freeze the streak', () => {
  const { store } = openTab({ daily: { streak: 9, last: '2031-01-01', scores: {} } });
  store.recordRun('snake', 1, 1, '2026-12-25');
  assert.equal(store.getData().daily.last, '2026-12-25');
  assert.equal(store.getData().daily.streak, 1);
});

test('a scoreless daily still counts as played', () => {
  const { store, daily } = openTab(null);
  store.recordRun('snake', 0, 5, '2026-12-25');
  assert.equal(daily.playedOn(store.getData(), '2026-12-25'), true);
  assert.equal(daily.dailyLog(store.getData(), '2026-12-25', 14).at(-1).score, 0);
  assert.equal(daily.dailyLog(store.getData(), '2026-12-25', 14)[0].key, '2026-12-12');
});

// ── Goals ──
test('the chase walks medals and your best in order', () => {
  const { progress: { nextTarget } } = openTab(null);
  const m = [100, 300, 600];
  const see = (score, best) => { const t = nextTarget(score, m, best); return t && [t.label, t.shown, +t.pct.toFixed(2)]; };
  assert.deepEqual(see(0, 0), ['Bronze', 100, 0]);
  assert.deepEqual(see(50, 0), ['Bronze', 100, 0.5]);
  assert.deepEqual(see(100, 0), ['Silver', 300, 0]);
  assert.deepEqual(see(100, 200), ['Best', 200, 0]);
  assert.deepEqual(see(200, 200).slice(0, 2), ['Best', 200]);  // matching is not beating
  assert.deepEqual(see(201, 200).slice(0, 2), ['Silver', 300]);
  assert.deepEqual(see(600, 900).slice(0, 2), ['Best', 900]);
  assert.equal(see(901, 900), null);
  for (const best of [99, 100, 299, 600]) for (let s = 0; s < 700; s++) { const t = nextTarget(s, m, best); if (t) assert.ok(t.at > s && t.pct >= 0 && t.pct < 1, `${s}/${best}`); }
});

test('suggestions: starters for a new player, nearest medals plus something new after that', () => {
  const { progress, store } = openTab(null);
  assert.deepEqual(progress.nextGoals(store.getData(), 3).map(g => g.game.id), ['snake', 'prismbreak', 'fuse']);
  const d = openTab({ best: { snake: 290, fuse: 2100, glide: 24, asteroids: 99999 }, plays: { snake: 3, fuse: 1, glide: 2, asteroids: 5 } });
  const goals = d.progress.nextGoals(d.store.getData(), 3);
  assert.deepEqual(goals.map(g => g.kind), ['medal', 'medal', 'try']);
  assert.deepEqual(goals.slice(0, 2).map(g => g.title), ['Silver in Neon Snake', 'Silver in Neon Glide']);
  assert.equal(goals[0].detail, '10 more than your best');
  assert.ok(!d.store.getData().plays[goals[2].game.id]);
});

test('up next always has an answer and never the game just played', () => {
  const { progress, catalog, store } = openTab(null);
  const day = '2026-12-25', played = { daily: { streak: 1, last: day, scores: { [day]: 1 } } };
  assert.equal(progress.nextUp(store.getData(), 'fuse', day, 'snake').href, '/play/daily');
  const all = v => Object.fromEntries(catalog.GAMES.map(g => [g.id, v]));
  for (const save of [played, { ...played, best: all(1e9), plays: all(3) }, { ...played, plays: all(3) }]) {
    const d = store.normalize(save);
    for (const g of catalog.GAMES) { const n = progress.nextUp(d, 'fuse', day, g.id); assert.notEqual(n.game.id, g.id); assert.ok(n.href.startsWith('/play/')); }
  }
});

test('every cabinet lists its controls, and pad prompts never mention a keyboard', () => {
  const { catalog, controls } = openTab(null);
  for (const g of catalog.GAMES) {
    assert.ok(controls.controlsFor(g, 'keys').length, g.id);
    for (const [k] of controls.controlsFor(g, 'pad')) assert.match(k, /^[AB▲▼◀▶ /+]+$|D-pad/, g.id);
  }
  assert.deepEqual(controls.controlsFor(catalog.GAME_BY_ID.stackpanic, 'pad'), [['◀ ▶', 'Move'], ['▲', 'Rotate'], ['▼', 'Soft drop'], ['A', 'Hard drop'], ['B', 'Hold']]);
  assert.deepEqual(controls.controlsFor(catalog.GAME_BY_ID.reflex, 'pad'), []);
});

// ── Runner lifecycle ──
function boot(factory, opts = {}) {
  frames = []; pads = [];
  const { Runner } = require(path.join(A, 'core', 'runner.js'));
  const log = [];
  const r = new Runner(canvas(), factory, {
    w: 100, h: 100, seed: 7, best: 0, daily: false, glow: 0, onScore: noop,
    onEnd: s => log.push('end ' + s), onPadLost: () => { log.push('padlost'); r.pause(); }, onCrash: () => log.push('crash'), ...opts,
  });
  let t = performance.now();
  const run = (n = 1) => { for (let i = 0; i < n; i++) { const f = frames; frames = []; t += 17; f.forEach(x => x(t)); } };
  return { r, log, run };
}
const pad = pressed => ({ connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })) });
const idle = { update: noop, render: noop };

test('a new seed deals a new game; the same seed deals the same one', () => {
  const deals = [];
  const { r } = boot((api) => { deals.push([api.rnd(), api.rnd()].join()); return idle; });
  r.restart(); r.restart({ seed: 8 }); r.restart({ seed: 7 });
  assert.equal(deals[1], deals[0]);
  assert.notEqual(deals[2], deals[0]);
  assert.equal(deals[3], deals[0]);
  r.destroy();
});

test('unplugging a controller releases what it was holding and says so once', () => {
  let input;
  const { r, log, run } = boot((api) => { input = api.input; return idle; });
  r.start(); pads = [pad([15])]; run(2);
  assert.equal(input.down('right'), true);
  pads = []; run(3);
  assert.equal(input.down('right'), false);
  assert.deepEqual(log, ['padlost']);
  assert.equal(frames.length, 0, 'loop stops when the handler pauses');
  r.destroy();
});

test('the A press that resumes is not also a move in the game', () => {
  let presses = 0;
  const { r, run } = boot(api => ({ update: () => { if (api.input.pressed('a')) presses++; }, render: noop }));
  r.start(); run(2); r.pause();
  pads = [pad([0])]; r.resume(); run(5);
  assert.equal(presses, 0);
  pads = [pad([])]; run(2); pads = [pad([0])]; run(2);
  assert.equal(presses, 1);
  r.destroy();
});

test('a held Enter from the start card is ignored; a fresh one works; nothing lands after game over', () => {
  let presses = 0, end;
  const { r, run } = boot((api) => { end = api.gameOver; return { update: () => { if (api.input.pressed('a')) presses++; }, render: noop }; });
  r.start();
  const key = (type, repeat) => emit(type, { code: 'Enter', key: 'Enter', repeat, target: null });
  key('keydown', true); run(2); assert.equal(presses, 0);
  key('keyup'); key('keydown', false); run(2); assert.equal(presses, 1);
  key('keyup'); end(); key('keydown', false); run(2); assert.equal(presses, 1);
  r.destroy();
});

test('a crash stops the loop and reports; restart recovers', () => {
  const err = console.error; console.error = noop;
  try {
    let boom = true;
    const { r, log, run } = boot(() => ({ update: () => { if (boom) throw new Error('boom'); }, render: noop }));
    r.start(); run(3);
    assert.deepEqual(log, ['crash']);
    r.resume(); assert.equal(frames.length, 0);
    boom = false; r.restart(); run(3);
    assert.equal(frames.length, 1);
    r.destroy();
  } finally { console.error = err; }
});

test('restart and resume after teardown do nothing', () => {
  let made = 0;
  const { r } = boot(() => { made++; return idle; });
  r.destroy(); r.restart(); r.resume();
  assert.equal(made, 1);
  assert.equal(frames.length, 0);
});

test('hammering restart never doubles the loop', () => {
  const { r, run } = boot(() => idle);
  r.start(); for (let i = 0; i < 20; i++) { r.restart(); r.pause(); r.resume(); }
  run(2);
  assert.equal(frames.length, 1);
  r.destroy();
});
