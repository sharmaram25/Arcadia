import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, bevel, roundRect, text, vignetteSoft } from '../core/draw';

// Modern-rules falling blocks: 7-bag randomiser, SRS rotation with wall kicks,
// hold, 5-piece preview, lock delay with move-reset, DAS/ARR, T-spin
// detection, back-to-back, combos and perfect clears.

const COLS = 10, ROWS = 22, HIDDEN = 2, CS = 26;
const BX = 110, BY = 46;
type Kind = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';
const KINDS: Kind[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
const SHAPE: Record<Kind, string[]> = {
  I: ['....', '####', '....', '....'],
  O: ['##', '##'],
  T: ['.#.', '###', '...'],
  S: ['.##', '##.', '...'],
  Z: ['##.', '.##', '...'],
  J: ['#..', '###', '...'],
  L: ['..#', '###', '...'],
};
const COLOR: Record<Kind, string> = { I: '#4ff0ff', O: '#ffd23f', T: '#b06bff', S: '#4dff8a', Z: '#ff4d6a', J: '#4d7dff', L: '#ff9a3d' };
const KIND_ID: Record<Kind, number> = { I: 1, O: 2, T: 3, S: 4, Z: 5, J: 6, L: 7 };
const ID_COLOR = ['', ...KINDS.map(k => COLOR[k])];

// SRS kick tables (x right, y UP in the spec — we negate y for screen space).
const K_JLSTZ: Record<string, [number, number][]> = {
  '01': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]], '10': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '12': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]], '21': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '23': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]], '32': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '30': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]], '03': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
};
const K_I: Record<string, [number, number][]> = {
  '01': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]], '10': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  '12': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]], '21': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '23': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]], '32': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  '30': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]], '03': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
};

/** Pre-computed rotation states: list of [x,y] cells inside the bounding box. */
const STATES: Record<Kind, [number, number][][]> = {} as Record<Kind, [number, number][][]>;
for (const k of KINDS) {
  let m = SHAPE[k].map(r => [...r].map(c => c === '#'));
  const states: [number, number][][] = [];
  for (let r = 0; r < 4; r++) {
    const cells: [number, number][] = [];
    m.forEach((row, y) => row.forEach((on, x) => { if (on) cells.push([x, y]); }));
    states.push(cells);
    const n = m.length;
    m = m.map((_, y) => m.map((__, x) => m[n - 1 - x][y])); // rotate CW
  }
  STATES[k] = states;
}

const gravityFor = (lvl: number) => Math.pow(0.8 - (lvl - 1) * 0.007, lvl - 1); // seconds per row
const LOCK = 0.5, MAX_RESETS = 15;

interface Piece { k: Kind; x: number; y: number; r: number }

const stackpanic: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const board = new Uint8Array(COLS * ROWS);
  const fx = new Particles(600, 500);
  const rings = new Rings();
  const pops = new Popups();
  let bag: Kind[] = [];
  const queue: Kind[] = [];
  let cur: Piece = { k: 'T', x: 3, y: 0, r: 0 };
  let hold: Kind | null = null, holdUsed = false;
  let fall = 0, lockT = 0, resets = 0, lowest = 0;
  let level = 1, lines = 0, combo = -1, b2b = false, quads = 0, tspins = 0;
  let lastRot = false, lastKick = 0;
  let clearing: number[] = [], clearT = 0;
  let dead = false, deadT = 0, t = 0, landFlash = 0, shakeX = 0;
  let banner = '', bannerT = 0;

  const refill = () => { const b = [...KINDS]; api.shuffle(b); bag.push(...b); };
  const nextKind = (): Kind => { while (queue.length < 6) { if (!bag.length) refill(); queue.push(bag.shift()!); } return queue.shift()!; };

  const cells = (p: Piece) => STATES[p.k][p.r].map(([cx, cy]) => [p.x + cx, p.y + cy] as const);
  const fits = (p: Piece) => cells(p).every(([x, y]) => x >= 0 && x < COLS && y < ROWS && (y < 0 || !board[y * COLS + x]));
  const occ = (x: number, y: number) => x < 0 || x >= COLS || y >= ROWS || (y >= 0 && board[y * COLS + x] > 0);

  const spawn = (k: Kind) => {
    cur = { k, x: k === 'O' ? 4 : 3, y: 0, r: 0 };
    fall = 0; lockT = 0; resets = 0; lowest = 0; lastRot = false;
    if (!fits(cur)) { gameOver(); return; }
    // appear in view immediately (guideline: drop one row on spawn if possible)
    const d = { ...cur, y: cur.y + 1 };
    if (fits(d)) cur = d;
  };

  const gameOver = () => {
    dead = true; sfx.bigBoom(); api.shake(18); api.flash('#ff4d6a', 0.35);
    for (let i = 0; i < board.length; i++) if (board[i] && Math.random() < 0.5) {
      const x = BX + (i % COLS) * CS + CS / 2, y = BY + (Math.floor(i / COLS) - HIDDEN) * CS + CS / 2;
      fx.burst(x, y, 2, ID_COLOR[board[i]], 220, 1.1, 4);
    }
  };

  const ghostY = () => { const g = { ...cur }; while (fits({ ...g, y: g.y + 1 })) g.y++; return g.y; };

  const touchReset = () => {
    if (!fits({ ...cur, y: cur.y + 1 }) && resets < MAX_RESETS) { lockT = 0; resets++; }
  };

  const move = (dx: number) => {
    const n = { ...cur, x: cur.x + dx };
    if (fits(n)) { cur = n; lastRot = false; touchReset(); sfx.tick(); return true; }
    shakeX = dx * 2;
    return false;
  };

  const rotate = (dir: 1 | -1) => {
    if (cur.k === 'O') return;
    const to = (cur.r + dir + 4) % 4;
    const table = cur.k === 'I' ? K_I : K_JLSTZ;
    const kicks = table[`${cur.r}${to}`];
    for (let i = 0; i < kicks.length; i++) {
      const [kx, ky] = kicks[i];
      const n = { ...cur, r: to, x: cur.x + kx, y: cur.y - ky };
      if (fits(n)) { cur = n; lastRot = true; lastKick = i; touchReset(); sfx.blip(); return; }
    }
  };

  /** 3-corner T-spin rule. Returns 0 none, 1 mini, 2 full. */
  const tspinKind = () => {
    if (cur.k !== 'T' || !lastRot) return 0;
    const cx = cur.x + 1, cy = cur.y + 1;
    const corners = [occ(cx - 1, cy - 1), occ(cx + 1, cy - 1), occ(cx + 1, cy + 1), occ(cx - 1, cy + 1)]; // TL TR BR BL
    if (corners.filter(Boolean).length < 3) return 0;
    const front = [[0, 1], [1, 2], [2, 3], [3, 0]][cur.r];
    return (corners[front[0]] && corners[front[1]]) || lastKick === 4 ? 2 : 1;
  };

  const lock = () => {
    const ts = tspinKind();
    let above = true;
    for (const [x, y] of cells(cur)) { if (y >= 0) board[y * COLS + x] = KIND_ID[cur.k]; if (y >= HIDDEN) above = false; }
    if (above) { gameOver(); return; } // lock out
    landFlash = 0.12;
    sfx.thud();
    // find full rows
    const full: number[] = [];
    for (let y = 0; y < ROWS; y++) { let f = true; for (let x = 0; x < COLS; x++) if (!board[y * COLS + x]) { f = false; break; } if (f) full.push(y); }
    const n = full.length;
    let pts = 0, label = '';
    const difficult = n === 4 || (ts > 0 && n > 0);
    if (ts === 2) { pts = [400, 800, 1200, 1600][n]; label = ['T-SPIN', 'T-SPIN SINGLE', 'T-SPIN DOUBLE', 'T-SPIN TRIPLE'][n]; tspins++; }
    else if (ts === 1) { pts = [100, 200, 400][Math.min(n, 2)]; label = n ? 'MINI T-SPIN' : ''; }
    else pts = [0, 100, 300, 500, 800][n];
    if (n === 4) { label = 'QUAD'; quads++; }
    if (n > 0) {
      if (difficult && b2b) { pts = Math.floor(pts * 1.5); label = `B2B ${label}`; }
      b2b = difficult ? true : n > 0 ? false : b2b;
      combo++;
      if (combo > 0) pts += 50 * combo;
    } else combo = -1;
    pts *= level;
    if (pts) api.addScore(pts);

    if (n > 0) {
      clearing = full; clearT = 0.28;
      const midY = BY + (full.reduce((a, b) => a + b, 0) / n - HIDDEN) * CS + CS / 2;
      for (const y of full) for (let x = 0; x < COLS; x++) {
        const px = BX + x * CS + CS / 2, py = BY + (y - HIDDEN) * CS + CS / 2;
        fx.sparks(px, py, 2, ID_COLOR[board[y * COLS + x]], 300, 0.5);
      }
      pops.add(BX + COLS * CS / 2, midY, `+${pts}`, n === 4 || ts ? C.yellow : C.white, n === 4 ? 18 : 13, 1);
      if (combo > 0) sfx.chain(combo + 2); else sfx.coin();
      if (n === 4 || ts === 2) {
        api.hitstop(0.08); api.shake(10); api.flash(n === 4 ? '#4ff0ff' : '#b06bff', 0.25);
        rings.add(BX + COLS * CS / 2, midY, n === 4 ? C.cyan : C.purple, 220, 0.5, 5);
        sfx.power();
      } else api.shake(3 + n);
    } else if (ts) sfx.power();
    if (label) { banner = label + (combo > 0 && n ? `  ·  COMBO ${combo}` : ''); bannerT = 1.4; }
    else if (combo > 1 && n) { banner = `COMBO ${combo}`; bannerT = 1; }
    holdUsed = false;
    if (!clearing.length) spawn(nextKind());
  };

  const finishClear = () => {
    const keep: number[] = [];
    for (let y = 0; y < ROWS; y++) if (!clearing.includes(y)) keep.push(y);
    const copy = board.slice();
    board.fill(0);
    let wy = ROWS - 1;
    for (let i = keep.length - 1; i >= 0; i--, wy--) for (let x = 0; x < COLS; x++) board[wy * COLS + x] = copy[keep[i] * COLS + x];
    const n = clearing.length;
    lines += n;
    clearing = [];
    if (board.every(v => !v)) { api.addScore(3000 * level); banner = 'PERFECT CLEAR'; bannerT = 1.8; api.flash('#ffffff', 0.4); sfx.win(); rings.add(BX + COLS * CS / 2, BY + 10 * CS, C.white, 300, 0.7, 6); }
    const nl = Math.floor(lines / 10) + 1;
    if (nl > level) {
      level = nl; sfx.levelUp();
      pops.add(BX + COLS * CS / 2, BY + 4 * CS, `LEVEL ${level}`, C.cyan, 20, 1.4);
      rings.add(BX + COLS * CS / 2, BY + 10 * CS, C.cyan, 260, 0.6, 4);
    }
    spawn(nextKind());
  };

  const doHold = () => {
    if (holdUsed) { sfx.blip(); return; }
    const k = cur.k;
    if (hold) spawn(hold); else spawn(nextKind());
    hold = k; holdUsed = true; sfx.whoosh();
  };

  const hardDrop = () => {
    const gy = ghostY(), d = gy - cur.y;
    for (const [x, y] of cells(cur)) for (let k = 0; k < d; k += 2) fx.one(BX + x * CS + CS / 2 + (Math.random() - 0.5) * 8, BY + (y + k - HIDDEN) * CS, 0, -60, COLOR[cur.k], 0.3, 2, 'spark');
    cur.y = gy;
    api.addScore(d * 2);
    if (d > 0) lastRot = false;
    api.shake(Math.min(6, 2 + d * 0.25));
    lock();
  };

  spawn(nextKind());

  const stackHeight = () => { for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (board[y * COLS + x]) return ROWS - y; return 0; };

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      landFlash = Math.max(0, landFlash - dt);
      bannerT = Math.max(0, bannerT - dt);
      shakeX *= Math.exp(-dt * 20);
      if (dead) { deadT += dt; if (deadT > 1.5) api.gameOver({ message: `Level ${level} · ${lines} lines`, stats: { lines, quads, tspins, level } }); return; }
      api.intensity(0.35 + Math.min(0.6, stackHeight() / 20 + level * 0.03));

      if (clearing.length) { clearT -= dt; if (clearT <= 0) finishClear(); return; }

      // input
      const ccw = input.codesPressed.includes('KeyZ') || input.codesPressed.includes('ControlLeft');
      if (input.pressed('b')) { doHold(); if (dead) return; }
      if (input.pressed('up')) rotate(1);
      if (ccw) rotate(-1);
      if (input.repeat('left', 0.15, 0.033)) move(-1);
      if (input.repeat('right', 0.15, 0.033)) move(1);
      const hard = input.codesPressed.includes('Space') || input.codesPressed.includes('Enter') || (input.pressed('a') && !ccw);
      if (hard) { hardDrop(); return; }

      // gravity
      const soft = input.down('down');
      const g = gravityFor(level) / (soft ? 20 : 1);
      fall += dt;
      while (fall >= g) {
        fall -= g;
        const n = { ...cur, y: cur.y + 1 };
        if (fits(n)) {
          cur = n; lastRot = false;
          if (soft) api.addScore(1);
          if (cur.y > lowest) { lowest = cur.y; resets = 0; }
        } else { fall = 0; break; }
      }
      if (!fits({ ...cur, y: cur.y + 1 })) {
        lockT += dt;
        if (lockT >= LOCK) lock();
      } else lockT = 0;
    },

    render(g) {
      // backdrop
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#060818'); grd.addColorStop(1, '#0d0620');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(94,242,255,0.04)';
      for (let y = 0; y < h; y += 24) for (let x = (y / 24) % 2 ? 12 : 0; x < w; x += 24) g.fillRect(x, y, 2, 2);

      const bx = BX + shakeX;
      // well
      g.fillStyle = 'rgba(4,6,16,0.92)'; roundRect(g, bx - 6, BY - 6, COLS * CS + 12, (ROWS - HIDDEN) * CS + 12, 10); g.fill();
      g.strokeStyle = `rgba(94,242,255,${0.25 + landFlash * 3})`; g.lineWidth = 2; roundRect(g, bx - 6, BY - 6, COLS * CS + 12, (ROWS - HIDDEN) * CS + 12, 10); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.035)'; g.lineWidth = 1; g.beginPath();
      for (let x = 1; x < COLS; x++) { g.moveTo(bx + x * CS + 0.5, BY); g.lineTo(bx + x * CS + 0.5, BY + (ROWS - HIDDEN) * CS); }
      for (let y = 1; y < ROWS - HIDDEN; y++) { g.moveTo(bx, BY + y * CS + 0.5); g.lineTo(bx + COLS * CS, BY + y * CS + 0.5); }
      g.stroke();

      // locked blocks
      for (let y = HIDDEN; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
        const v = board[y * COLS + x]; if (!v) continue;
        const px = bx + x * CS, py = BY + (y - HIDDEN) * CS;
        if (clearing.includes(y)) {
          const k = clearT / 0.28;
          g.fillStyle = Math.floor(clearT * 30) % 2 ? '#ffffff' : ID_COLOR[v];
          const s = CS * k;
          g.fillRect(px + (CS - s) / 2, py + (CS - s) / 2, s, s);
        } else bevel(g, px + 1, py + 1, CS - 2, CS - 2, ID_COLOR[v], 3);
      }

      if (!dead && !clearing.length) {
        // ghost
        const gy = ghostY();
        g.strokeStyle = COLOR[cur.k]; g.globalAlpha = 0.45; g.lineWidth = 2;
        for (const [x, y] of STATES[cur.k][cur.r]) {
          const yy = gy + y - HIDDEN; if (yy < 0) continue;
          g.strokeRect(bx + (cur.x + x) * CS + 3, BY + yy * CS + 3, CS - 6, CS - 6);
        }
        g.globalAlpha = 1;
        // active piece (lock-delay pulse)
        const pulse = lockT > 0 ? 0.5 + 0.5 * Math.sin(t * 30) : 1;
        for (const [x, y] of cells(cur)) {
          if (y < HIDDEN) continue;
          bevel(g, bx + x * CS + 1, BY + (y - HIDDEN) * CS + 1, CS - 2, CS - 2, COLOR[cur.k], 3);
          if (lockT > 0) { g.fillStyle = `rgba(255,255,255,${(1 - pulse) * 0.3 * (lockT / LOCK)})`; g.fillRect(bx + x * CS + 1, BY + (y - HIDDEN) * CS + 1, CS - 2, CS - 2); }
        }
      }

      // side panels
      const mini = (k: Kind, x: number, y: number, s: number, dim = false) => {
        const st = STATES[k][0];
        const minX = Math.min(...st.map(c => c[0])), maxX = Math.max(...st.map(c => c[0]));
        const minY = Math.min(...st.map(c => c[1])), maxY = Math.max(...st.map(c => c[1]));
        const ox = x - ((maxX - minX + 1) * s) / 2, oy = y - ((maxY - minY + 1) * s) / 2;
        g.globalAlpha = dim ? 0.35 : 1;
        for (const [cx, cy] of st) bevel(g, ox + (cx - minX) * s, oy + (cy - minY) * s, s - 1, s - 1, COLOR[k], 2);
        g.globalAlpha = 1;
      };
      const panel = (x: number, y: number, pw: number, ph: number, label: string) => {
        g.fillStyle = 'rgba(10,12,28,0.85)'; roundRect(g, x, y, pw, ph, 8); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1; roundRect(g, x + 0.5, y + 0.5, pw - 1, ph - 1, 8); g.stroke();
        text(g, label, x + pw / 2, y + 10, { size: 7, align: 'center', color: C.dim });
      };
      panel(12, BY - 6, 88, 76, 'HOLD');
      if (hold) mini(hold, 56, BY + 40, 15, holdUsed);
      panel(w - 100, BY - 6, 88, 250, 'NEXT');
      queue.slice(0, 5).forEach((k, i) => mini(k, w - 56, BY + 40 + i * 44, i === 0 ? 15 : 12));

      panel(12, BY + 90, 88, 200, 'STATS');
      const stat = (label: string, v: string | number, y: number, col: string = C.white) => {
        text(g, label, 22, y, { size: 7, color: C.dim });
        text(g, v, 22, y + 13, { size: 12, color: col });
      };
      stat('LEVEL', level, BY + 116, C.cyan);
      stat('LINES', lines, BY + 156);
      stat('COMBO', combo > 0 ? combo : '-', BY + 196, combo > 0 ? C.yellow : C.white);
      if (b2b) text(g, 'B2B', 22, BY + 240, { size: 9, color: C.purple });
      // level progress bar
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(22, BY + 262, 68, 4);
      g.fillStyle = C.cyan; g.fillRect(22, BY + 262, 68 * ((lines % 10) / 10), 4);

      fx.render(g); rings.render(g); pops.render(g);

      if (bannerT > 0) {
        const a = Math.min(1, bannerT * 3);
        text(g, banner, BX + COLS * CS / 2, BY + 120, { size: banner.length > 16 ? 10 : 13, align: 'center', color: banner.includes('T-SPIN') ? '#d4a8ff' : banner.includes('PERFECT') ? C.white : C.yellow, alpha: a, shadow: true });
      }
      vignetteSoft(g, w, h, 0.4);
    },
  };
};

export default stackpanic;
