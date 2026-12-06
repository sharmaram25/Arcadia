import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, text } from '../core/draw';

// Stealth labyrinth. A seeded recursive-backtracker maze with extra loops,
// true fog of war with explored-cell memory, a flickering lantern, flares that
// sentinels refuse to cross, and sentinels that hunt by line of sight + BFS.

const N_ = 1, E_ = 2, S_ = 4, W_ = 8;
const DIRS = [[0, -1, N_, S_], [1, 0, E_, W_], [0, 1, S_, N_], [-1, 0, W_, E_]] as const;

interface Mover { cx: number; cy: number; fx: number; fy: number; t: number; dir: number }
interface Sentinel extends Mover { home: [number, number]; alert: number; speed: number; seen: boolean }

const maze: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const fx = new Particles(400);
  const rings = new Rings();
  const pops = new Popups();
  let size = 11, CSZ = w / size;
  let walls = new Uint8Array(size * size);
  let seen = new Uint8Array(size * size);
  let orbs = new Set<number>();
  let flares: { cx: number; cy: number; t: number }[] = [];
  let level = 1, lives = 3, flaresLeft = 3, orbTotal = 0, levelsCleared = 0, levelT = 0;
  let exitOpen = false;
  const pl: Mover = { cx: 0, cy: 0, fx: 0, fy: 0, t: 1, dir: 1 };
  let sents: Sentinel[] = [];
  let state: 'play' | 'caught' | 'clear' | 'over' = 'play', stateT = 0, t = 0;
  let fog: HTMLCanvasElement | null = null;
  let want = -1;

  const idx = (x: number, y: number) => y * size + x;
  const open = (x: number, y: number, d: number) => (walls[idx(x, y)] & DIRS[d][2]) === 0;

  const generate = () => {
    size = Math.min(19, 9 + level * 2);
    CSZ = w / size;
    walls = new Uint8Array(size * size).fill(15);
    seen = new Uint8Array(size * size);
    const vis = new Uint8Array(size * size);
    const stack: [number, number][] = [[0, size - 1]];
    vis[idx(0, size - 1)] = 1;
    while (stack.length) {
      const [x, y] = stack[stack.length - 1];
      const opts = DIRS.map((d, i) => i).filter(i => { const nx = x + DIRS[i][0], ny = y + DIRS[i][1]; return nx >= 0 && ny >= 0 && nx < size && ny < size && !vis[idx(nx, ny)]; });
      if (!opts.length) { stack.pop(); continue; }
      const d = opts[Math.floor(api.rnd() * opts.length)];
      const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
      walls[idx(x, y)] &= ~DIRS[d][2]; walls[idx(nx, ny)] &= ~DIRS[d][3];
      vis[idx(nx, ny)] = 1; stack.push([nx, ny]);
    }
    // braid: knock out extra walls so there are escape loops
    const extra = Math.floor(size * size * 0.09);
    for (let k = 0; k < extra; k++) {
      const x = api.rndInt(1, size - 2), y = api.rndInt(1, size - 2), d = api.rndInt(0, 3);
      const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
      walls[idx(x, y)] &= ~DIRS[d][2]; walls[idx(nx, ny)] &= ~DIRS[d][3];
    }
    // orbs: prefer dead ends, never on start/exit
    orbs = new Set();
    const dead: number[] = [], any: number[] = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if ((x === 0 && y === size - 1) || (x === size - 1 && y === 0)) continue;
      const v = walls[idx(x, y)], openCount = 4 - ((v & 1) + ((v >> 1) & 1) + ((v >> 2) & 1) + ((v >> 3) & 1));
      (openCount === 1 ? dead : any).push(idx(x, y));
    }
    api.shuffle(dead); api.shuffle(any);
    orbTotal = Math.min(6 + level * 2, 18);
    for (const i of [...dead, ...any]) { if (orbs.size >= orbTotal) break; orbs.add(i); }
    exitOpen = false;
    flaresLeft = 3; flares = [];
    levelT = 0;
  };

  const placeActors = () => {
    Object.assign(pl, { cx: 0, cy: size - 1, fx: 0, fy: size - 1, t: 1, dir: 1 });
    const n = Math.min(1 + level, 6);
    sents = [];
    const far: [number, number][] = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (x + (size - 1 - y) > size * 0.8) far.push([x, y]);
    api.shuffle(far);
    for (let i = 0; i < n; i++) {
      const [x, y] = far[i % far.length];
      sents.push({ cx: x, cy: y, fx: x, fy: y, t: 1, dir: 0, home: [x, y], alert: 0, speed: Math.min(4.6, 3.1 + level * 0.25), seen: false });
    }
  };
  generate(); placeActors();

  const pos = (m: Mover) => { const k = Math.min(1, m.t); return [(m.fx + (m.cx - m.fx) * k + 0.5) * CSZ, (m.fy + (m.cy - m.fy) * k + 0.5) * CSZ] as const; };
  const startMove = (m: Mover, d: number) => { m.fx = m.cx; m.fy = m.cy; m.cx += DIRS[d][0]; m.cy += DIRS[d][1]; m.t = 0; m.dir = d; };
  const flareAt = (x: number, y: number) => flares.some(f => Math.abs(f.cx - x) + Math.abs(f.cy - y) <= 2);

  const bfs = (sx: number, sy: number, tx: number, ty: number) => {
    const prev = new Int16Array(size * size).fill(-1);
    const q = [idx(sx, sy)]; prev[q[0]] = q[0];
    while (q.length) {
      const c = q.shift()!;
      const x = c % size, y = (c / size) | 0;
      if (x === tx && y === ty) break;
      for (let d = 0; d < 4; d++) {
        if (!open(x, y, d)) continue;
        const nx = x + DIRS[d][0], ny = y + DIRS[d][1], ni = idx(nx, ny);
        if (prev[ni] !== -1 || flareAt(nx, ny)) continue;
        prev[ni] = c; q.push(ni);
      }
    }
    let c = idx(tx, ty);
    if (prev[c] === -1) return -1;
    while (prev[c] !== idx(sx, sy) && prev[c] !== c) c = prev[c];
    const x = c % size, y = (c / size) | 0;
    return DIRS.findIndex(d => sx + d[0] === x && sy + d[1] === y);
  };

  const lineOfSight = (s: Sentinel) => {
    if (s.cx !== pl.cx && s.cy !== pl.cy) return false;
    const d = s.cx === pl.cx ? (pl.cy < s.cy ? 0 : 2) : (pl.cx > s.cx ? 1 : 3);
    let x = s.cx, y = s.cy;
    for (let k = 0; k < 8; k++) {
      if (x === pl.cx && y === pl.cy) return true;
      if (!open(x, y, d)) return false;
      x += DIRS[d][0]; y += DIRS[d][1];
    }
    return false;
  };

  const caught = () => {
    state = 'caught'; stateT = 0; lives--;
    sfx.bigBoom(); api.shake(14); api.flash('#ff4757', 0.4); api.hitstop(0.1);
    const [x, y] = pos(pl);
    fx.burst(x, y, 40, C.yellow, 220, 1, 3); rings.add(x, y, C.red, 80, 0.5, 4);
  };

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      if (state === 'over') { stateT += dt; if (stateT > 1.2) api.gameOver({ message: `Level ${level} · ${orbTotal - orbs.size} orbs`, stats: { levels: levelsCleared } }); return; }
      if (state === 'caught') { stateT += dt; if (stateT > 1.4) { if (lives <= 0) { state = 'over'; stateT = 0; } else { placeActors(); state = 'play'; } } return; }
      if (state === 'clear') { stateT += dt; if (stateT > 2) { level++; generate(); placeActors(); state = 'play'; } return; }
      levelT += dt;

      // buffered intent
      if (input.pressed('up')) want = 0; else if (input.pressed('right')) want = 1; else if (input.pressed('down')) want = 2; else if (input.pressed('left')) want = 3;
      const held = input.down('up') ? 0 : input.down('right') ? 1 : input.down('down') ? 2 : input.down('left') ? 3 : -1;
      if (input.pointer.pressed) {
        const [x, y] = pos(pl); const dx = input.pointer.x - x, dy = input.pointer.y - y;
        want = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
      }
      if (input.pressed('a') && flaresLeft > 0) {
        flaresLeft--; flares.push({ cx: pl.cx, cy: pl.cy, t: 7 }); sfx.power();
        const [x, y] = pos(pl); rings.add(x, y, C.orange, CSZ * 2.5, 0.5, 3); fx.sparks(x, y, 20, C.orange, 200, 0.6);
      }

      // player movement
      const spd = 5.2;
      pl.t += dt * spd;
      if (pl.t >= 1) {
        pl.t = 1;
        const d = want >= 0 && open(pl.cx, pl.cy, want) ? want : held >= 0 && open(pl.cx, pl.cy, held) ? held : -1;
        if (d >= 0) { startMove(pl, d); if (d === want && held !== want) want = -1; }
      }
      // reveal around the lantern
      const R = 2;
      for (let y = Math.max(0, pl.cy - R); y <= Math.min(size - 1, pl.cy + R); y++) for (let x = Math.max(0, pl.cx - R); x <= Math.min(size - 1, pl.cx + R); x++) seen[idx(x, y)] = 1;
      for (const f of flares) for (let y = Math.max(0, f.cy - 2); y <= Math.min(size - 1, f.cy + 2); y++) for (let x = Math.max(0, f.cx - 2); x <= Math.min(size - 1, f.cx + 2); x++) seen[idx(x, y)] = 1;

      // pickups
      const pi = idx(pl.cx, pl.cy);
      if (pl.t > 0.5 && orbs.delete(pi)) {
        api.addScore(50 + level * 10); sfx.chain(orbTotal - orbs.size);
        const [x, y] = pos(pl); fx.burst(x, y, 14, C.yellow, 160, 0.5, 3); rings.add(x, y, C.yellow, 40, 0.3, 2);
        if (!orbs.size) { exitOpen = true; sfx.levelUp(); pops.add(w / 2, h / 2, 'EXIT OPEN', C.green, 16, 1.4); api.flash('#4dff8a', 0.15); }
      }
      if (exitOpen && pl.cx === size - 1 && pl.cy === 0 && pl.t > 0.6) {
        state = 'clear'; stateT = 0; levelsCleared++;
        const bonus = 500 * level + Math.max(0, Math.round(120 - levelT)) * 10 + flaresLeft * 100;
        api.addScore(bonus); pops.add(w / 2, h / 2 + 30, `+${bonus}`, C.yellow, 16, 1.6); sfx.win();
        return;
      }

      // flares burn down
      for (const f of flares) {
        f.t -= dt;
        if (Math.random() < 0.6) fx.one((f.cx + 0.5) * CSZ, (f.cy + 0.5) * CSZ, (Math.random() - 0.5) * 30, -40 - Math.random() * 30, Math.random() < 0.5 ? C.orange : C.yellow, 0.5, 2);
      }
      flares = flares.filter(f => f.t > 0);

      // sentinels
      let nearest = 99;
      for (const s of sents) {
        const see = lineOfSight(s) && !flareAt(pl.cx, pl.cy);
        if (see) { if (!s.seen) { sfx.hit(); const [x, y] = pos(s); pops.add(x, y - 20, '!', C.red, 16, 0.6); } s.alert = 4; }
        s.seen = see;
        s.alert = Math.max(0, s.alert - dt);
        s.t += dt * (s.alert > 0 ? s.speed * 1.15 : s.speed * 0.75);
        if (s.t >= 1) {
          s.t = 1;
          let d = -1;
          if (s.alert > 0) d = bfs(s.cx, s.cy, pl.cx, pl.cy);
          if (d < 0) { // wander: avoid reversing unless dead end, avoid flares
            const opts = [0, 1, 2, 3].filter(k => open(s.cx, s.cy, k) && !flareAt(s.cx + DIRS[k][0], s.cy + DIRS[k][1]));
            const fwd = opts.filter(k => k !== (s.dir + 2) % 4);
            const pool = fwd.length ? fwd : opts;
            if (pool.length) d = pool[Math.floor(api.rnd() * pool.length)];
          }
          if (d >= 0) startMove(s, d);
        }
        const [sx, sy] = pos(s), [px, py] = pos(pl);
        const dist = Math.hypot(sx - px, sy - py);
        nearest = Math.min(nearest, dist / CSZ);
        if (dist < CSZ * 0.55) { caught(); return; }
      }
      api.intensity(sents.some(s => s.alert > 0) ? 0.95 : 0.35 + Math.max(0, (5 - nearest) / 5) * 0.35);
    },

    render(g) {
      g.fillStyle = '#05050a'; g.fillRect(0, 0, w, h);
      // floor tiles
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        g.fillStyle = (x + y) % 2 ? '#0d0c16' : '#100f1b';
        g.fillRect(x * CSZ, y * CSZ, CSZ, CSZ);
      }
      // exit
      const ex = (size - 0.5) * CSZ, ey = 0.5 * CSZ;
      g.strokeStyle = exitOpen ? C.green : '#3a3a50'; g.lineWidth = 3;
      g.strokeRect(ex - CSZ * 0.32, ey - CSZ * 0.32, CSZ * 0.64, CSZ * 0.64);
      if (exitOpen) { g.fillStyle = `rgba(77,255,138,${0.3 + 0.2 * Math.sin(t * 6)})`; g.fillRect(ex - CSZ * 0.32, ey - CSZ * 0.32, CSZ * 0.64, CSZ * 0.64); }
      // walls
      g.strokeStyle = '#7a5cff'; g.lineWidth = Math.max(2, CSZ * 0.09); g.lineCap = 'round';
      g.beginPath();
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const v = walls[idx(x, y)], x0 = x * CSZ, y0 = y * CSZ;
        if (v & N_) { g.moveTo(x0, y0); g.lineTo(x0 + CSZ, y0); }
        if (v & W_) { g.moveTo(x0, y0); g.lineTo(x0, y0 + CSZ); }
        if (y === size - 1 && v & S_) { g.moveTo(x0, y0 + CSZ); g.lineTo(x0 + CSZ, y0 + CSZ); }
        if (x === size - 1 && v & E_) { g.moveTo(x0 + CSZ, y0); g.lineTo(x0 + CSZ, y0 + CSZ); }
      }
      g.stroke();
      // orbs
      for (const i of orbs) {
        const x = (i % size + 0.5) * CSZ, y = (((i / size) | 0) + 0.5) * CSZ, r = CSZ * 0.14 * (1 + Math.sin(t * 5 + i) * 0.15);
        g.fillStyle = C.yellow; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
      }
      // flares
      for (const f of flares) {
        const x = (f.cx + 0.5) * CSZ, y = (f.cy + 0.5) * CSZ;
        g.fillStyle = C.orange; g.fillRect(x - 3, y - 3, 6, 6);
      }
      // sentinels
      for (const s of sents) {
        const [x, y] = pos(s), r = CSZ * 0.32;
        g.fillStyle = s.alert > 0 ? '#ff2a4a' : '#5a2a6a';
        g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fill();
      }
      // player
      if (state !== 'caught' || Math.floor(stateT * 10) % 2 === 0) {
        const [x, y] = pos(pl);
        g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(x, y, CSZ * 0.26, 0, 6.283); g.fill();
        g.fillStyle = C.orange; g.beginPath(); g.arc(x + DIRS[pl.dir][0] * CSZ * 0.12, y + DIRS[pl.dir][1] * CSZ * 0.12, CSZ * 0.09, 0, 6.283); g.fill();
      }
      fx.render(g); rings.render(g);

      // ── fog of war: darkness per cell, then cut light pools ──
      if (!fog) { fog = document.createElement('canvas'); fog.width = w; fog.height = h; }
      const f = fog.getContext('2d');
      if (f) {
        f.globalCompositeOperation = 'source-over';
        f.clearRect(0, 0, w, h);
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
          f.fillStyle = seen[idx(x, y)] ? 'rgba(3,3,8,0.78)' : 'rgba(3,3,8,0.985)';
          f.fillRect(x * CSZ - 0.5, y * CSZ - 0.5, CSZ + 1, CSZ + 1);
        }
        f.globalCompositeOperation = 'destination-out';
        const light = (x: number, y: number, r: number) => {
          const gr = f.createRadialGradient(x, y, r * 0.15, x, y, r);
          gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.65, 'rgba(0,0,0,0.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
          f.fillStyle = gr; f.beginPath(); f.arc(x, y, r, 0, 6.283); f.fill();
        };
        const [px, py] = pos(pl);
        light(px, py, CSZ * (2.4 + Math.sin(t * 9) * 0.06 + Math.sin(t * 23) * 0.04));
        for (const fl of flares) light((fl.cx + 0.5) * CSZ, (fl.cy + 0.5) * CSZ, CSZ * 2.8 * Math.min(1, fl.t / 1.5));
        if (exitOpen) light(ex, ey, CSZ * 1.4);
        g.drawImage(fog, 0, 0, w, h);
      }
      // sentinel eyes glow through the dark
      for (const s of sents) {
        const [x, y] = pos(s);
        const a = s.alert > 0 ? 1 : 0.55 + 0.25 * Math.sin(t * 3 + s.home[0]);
        g.fillStyle = s.alert > 0 ? '#ff4060' : '#c070ff'; g.globalAlpha = a;
        g.fillRect(x - CSZ * 0.12, y - 2, CSZ * 0.08, 3); g.fillRect(x + CSZ * 0.04, y - 2, CSZ * 0.08, 3);
        g.globalAlpha = 1;
      }
      pops.render(g);

      // HUD
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, w, 22);
      text(g, `LEVEL ${level}`, 8, 6, { size: 8, color: C.dim });
      text(g, `ORBS ${orbTotal - orbs.size}/${orbTotal}`, w / 2, 6, { size: 8, color: exitOpen ? C.green : C.yellow, align: 'center' });
      text(g, `FLARES ${flaresLeft}`, w - 90, 6, { size: 8, color: C.orange, align: 'right' });
      for (let i = 0; i < lives; i++) { g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(w - 50 + i * 14, 11, 4, 0, 6.283); g.fill(); }
      if (levelT < 3 && state === 'play') text(g, level === 1 ? 'FIND THE ORBS · SPACE DROPS A FLARE' : `LEVEL ${level}`, w / 2, h - 28, { size: 9, align: 'center', color: C.white, alpha: Math.min(1, 3 - levelT), shadow: true });
      if (state === 'clear') text(g, 'ESCAPED', w / 2, h / 2 - 30, { size: 18, align: 'center', color: C.green, shadow: true });
      if (state === 'over') text(g, 'LOST IN THE DARK', w / 2, h / 2 - 30, { size: 14, align: 'center', color: C.red, shadow: true });
    },
  };
};

export default maze;
