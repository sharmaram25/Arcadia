import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, makeBackdrop, text, vignetteSoft } from '../core/draw';

// Maze chase. Four drones with distinct targeting minds, a scatter/chase
// schedule, house release timers, frightened/eaten states, tunnels and
// buffered cornering. Movement is tile-exact so collisions are fair.

const MAP = [
  '###################',
  '#........#........#',
  '#o##.###.#.###.##o#',
  '#.................#',
  '#.##.#.#####.#.##.#',
  '#....#...#...#....#',
  '####.### # ###.####',
  '   #.#       #.#   ',
  '####.# ##-## #.####',
  'T   .  #   #  .   T',
  '####.# ##### #.####',
  '   #.#       #.#   ',
  '####.# ##### #.####',
  '#........#........#',
  '#.##.###.#.###.##.#',
  '#o.#.....P.....#.o#',
  '##.#.#.#####.#.#.##',
  '#....#...#...#....#',
  '#.######.#.######.#',
  '#.................#',
  '###################',
];
const COLS = 19, ROWS = 21, CS = 24, TOP = 28;
type Dir = 0 | 1 | 2 | 3; // up left down right (tie-break order)
const DV: [number, number][] = [[0, -1], [-1, 0], [0, 1], [1, 0]];
const OPP: Dir[] = [2, 3, 0, 1];
const DOOR = { x: 9, y: 8 }, OUT = { x: 9, y: 7 }, HOME = { x: 9, y: 9 };
const MODES = [7, 20, 7, 20, 5, 20, 5, Infinity]; // scatter, chase, …
const BONUS_PTS = [500, 700, 1000, 2000, 3000, 5000];

interface Drone {
  name: string; col: string; x: number; y: number; dir: Dir;
  state: 'house' | 'leaving' | 'active' | 'eaten' | 'entering';
  fright: boolean; release: number; corner: { x: number; y: number }; bob: number;
}

const voidchomp: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const fx = new Particles(400);
  const rings = new Rings();
  const pops = new Popups();
  const dots = new Uint8Array(COLS * ROWS); // 1 dot, 2 core
  let dotsLeft = 0, dotsEaten = 0;
  const wall = (c: number, r: number) => {
    if (r === 9 && (c < 0 || c >= COLS)) return false;
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return true;
    const ch = MAP[r][c];
    return ch === '#';
  };
  const isDoor = (c: number, r: number) => c === DOOR.x && r === DOOR.y;

  const fillDots = () => {
    dotsLeft = 0; dotsEaten = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const ch = MAP[r][c];
      dots[r * COLS + c] = ch === '.' ? 1 : ch === 'o' ? 2 : 0;
      if (dots[r * COLS + c]) dotsLeft++;
    }
  };

  let level = 1, lives = 3, levelsCleared = 0;
  const pl = { x: 9, y: 15, dir: 1 as Dir, want: 1 as Dir, mouth: 0, moving: false };
  let drones: Drone[] = [];
  let modeIdx = 0, modeT = 0, frightT = 0, eatChain = 0;
  let state: 'ready' | 'play' | 'dying' | 'clear' | 'over' = 'ready', stateT = 0, t = 0;
  let bonus: { t: number; pts: number } | null = null, bonusShown = 0;
  let freezeT = 0;

  const mkDrones = (): Drone[] => [
    { name: 'HUNTER', col: '#ff4757', x: OUT.x, y: OUT.y, dir: 1, state: 'active', fright: false, release: 0, corner: { x: COLS - 2, y: -3 }, bob: 0 },
    { name: 'AMBUSH', col: '#ff6ad5', x: 9, y: 9, dir: 0, state: 'house', fright: false, release: 1, corner: { x: 1, y: -3 }, bob: 0 },
    { name: 'FLANK', col: '#4ff0ff', x: 8, y: 9, dir: 0, state: 'house', fright: false, release: 5, corner: { x: COLS - 1, y: ROWS + 1 }, bob: 1 },
    { name: 'WANDER', col: '#ffa64d', x: 10, y: 9, dir: 0, state: 'house', fright: false, release: 9, corner: { x: 0, y: ROWS + 1 }, bob: 2 },
  ];

  const resetActors = () => {
    Object.assign(pl, { x: 9, y: 15, dir: 1, want: 1, moving: false });
    drones = mkDrones();
    const k = Math.max(0.35, 1 - (level - 1) * 0.15); // release sooner on later levels
    drones.forEach(d => { d.release *= k; });
    frightT = 0; state = 'ready'; stateT = 0;
  };
  fillDots(); resetActors();

  const bg = makeBackdrop(w, h, (g) => {
    g.fillStyle = '#04040c'; g.fillRect(0, 0, w, h);
    // neon wall outlines: draw an edge wherever a wall meets open space
    const line = (col: string, lw: number) => {
      g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath();
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        if (MAP[r][c] !== '#') continue;
        const x = c * CS, y = TOP + r * CS, i = 5;
        const open = (cc: number, rr: number) => rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS && MAP[rr][cc] !== '#';
        if (open(c, r - 1)) { g.moveTo(x + (open(c - 1, r) ? i : 0), y + i); g.lineTo(x + CS - (open(c + 1, r) ? i : 0), y + i); }
        if (open(c, r + 1)) { g.moveTo(x + (open(c - 1, r) ? i : 0), y + CS - i); g.lineTo(x + CS - (open(c + 1, r) ? i : 0), y + CS - i); }
        if (open(c - 1, r)) { g.moveTo(x + i, y + (open(c, r - 1) ? i : 0)); g.lineTo(x + i, y + CS - (open(c, r + 1) ? i : 0)); }
        if (open(c + 1, r)) { g.moveTo(x + CS - i, y + (open(c, r - 1) ? i : 0)); g.lineTo(x + CS - i, y + CS - (open(c, r + 1) ? i : 0)); }
      }
      g.stroke();
    };
    line('rgba(77,125,255,0.25)', 7);
    line('#4d7dff', 2);
    g.fillStyle = '#ff9ad5'; g.fillRect(DOOR.x * CS + 2, TOP + DOOR.y * CS + CS / 2 - 2, CS - 4, 3);
  });

  const px = (x: number) => x * CS + CS / 2, py = (y: number) => TOP + y * CS + CS / 2;

  /** Advance a mover along the grid, deciding at each tile centre. */
  const advance = (m: { x: number; y: number; dir: Dir }, dist: number, choose: () => Dir | null) => {
    let guard = 0;
    while (dist > 1e-6 && guard++ < 10) {
      const at = Math.abs(m.x - Math.round(m.x)) < 1e-4 && Math.abs(m.y - Math.round(m.y)) < 1e-4;
      if (at) {
        m.x = Math.round(m.x); m.y = Math.round(m.y);
        if (m.x < 0) m.x = COLS - 1; else if (m.x > COLS - 1) m.x = 0;
        const nd = choose();
        if (nd === null) return false;
        m.dir = nd;
      }
      const [dx, dy] = DV[m.dir];
      const tx = dx ? (dx > 0 ? Math.floor(m.x + 1e-4) + 1 : Math.ceil(m.x - 1e-4) - 1) : m.x;
      const ty = dy ? (dy > 0 ? Math.floor(m.y + 1e-4) + 1 : Math.ceil(m.y - 1e-4) - 1) : m.y;
      const mv = Math.min(dist, Math.abs(tx - m.x) + Math.abs(ty - m.y));
      m.x += dx * mv; m.y += dy * mv; dist -= mv;
    }
    return true;
  };

  const target = (d: Drone): { x: number; y: number } => {
    if (d.state === 'eaten') return OUT;
    const scatter = modeIdx % 2 === 0;
    if (scatter) return d.corner;
    const [dx, dy] = DV[pl.dir];
    const ptx = Math.round(pl.x), pty = Math.round(pl.y);
    switch (d.name) {
      case 'AMBUSH': return { x: ptx + dx * 4, y: pty + dy * 4 };
      case 'FLANK': { const hn = drones[0]; const ax = ptx + dx * 2, ay = pty + dy * 2; return { x: ax * 2 - Math.round(hn.x), y: ay * 2 - Math.round(hn.y) }; }
      case 'WANDER': return Math.hypot(d.x - pl.x, d.y - pl.y) > 8 ? { x: ptx, y: pty } : d.corner;
      default: return { x: ptx, y: pty };
    }
  };

  const droneChoose = (d: Drone) => (): Dir => {
    const cx = Math.round(d.x), cy = Math.round(d.y);
    const opts: Dir[] = [];
    for (const k of [0, 1, 2, 3] as Dir[]) {
      if (k === OPP[d.dir]) continue;
      const nx = cx + DV[k][0], ny = cy + DV[k][1];
      if (wall(nx, ny) || isDoor(nx, ny)) continue;
      opts.push(k);
    }
    if (!opts.length) return OPP[d.dir];
    if (d.fright && d.state === 'active') return opts[Math.floor(api.rnd() * opts.length)];
    const tg = target(d);
    let best = opts[0], bd = Infinity;
    for (const k of opts) {
      const dd = (cx + DV[k][0] - tg.x) ** 2 + (cy + DV[k][1] - tg.y) ** 2;
      if (dd < bd - 1e-9) { bd = dd; best = k; }
    }
    return best;
  };

  const moveTo = (d: Drone, tx: number, ty: number, dist: number) => {
    const dx = tx - d.x, dy = ty - d.y, l = Math.hypot(dx, dy);
    if (l <= dist) { d.x = tx; d.y = ty; return true; }
    d.x += (dx / l) * dist; d.y += (dy / l) * dist;
    d.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 2 : 0);
    return false;
  };

  const reverseAll = () => drones.forEach(d => { if (d.state === 'active') d.dir = OPP[d.dir]; });

  const eatDot = (c: number, r: number) => {
    const i = r * COLS + c, v = dots[i];
    if (!v) return;
    dots[i] = 0; dotsLeft--; dotsEaten++;
    if (v === 1) { api.addScore(10); if (dotsEaten % 2) sfx.tick(); else sfx.blip(); freezeT = 1 / 60; }
    else {
      api.addScore(50); sfx.power();
      frightT = Math.max(1.5, 7 - (level - 1) * 0.8); eatChain = 0;
      drones.forEach(d => { if (d.state !== 'eaten') d.fright = true; });
      reverseAll();
      rings.add(px(c), py(r), '#4d7dff', 140, 0.5, 4);
      api.flash('#2a3cff', 0.12);
    }
    if ((dotsEaten === 70 || dotsEaten === 170) && !bonus) { bonus = { t: 9.5, pts: BONUS_PTS[Math.min(level - 1, BONUS_PTS.length - 1)] }; bonusShown++; }
    if (dotsLeft === 0) { state = 'clear'; stateT = 0; levelsCleared++; sfx.levelUp(); api.addScore(1000 * level); }
  };

  const die = () => {
    state = 'dying'; stateT = 0; lives--;
    sfx.lose(); api.shake(10);
    fx.burst(px(pl.x), py(pl.y), 40, C.yellow, 200, 1, 3);
    rings.add(px(pl.x), py(pl.y), C.yellow, 60, 0.6, 3);
  };

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      if (state === 'over') { stateT += dt; if (stateT > 1) api.gameOver({ message: `Level ${level}`, stats: { levels: levelsCleared } }); return; }
      if (state === 'ready') { stateT += dt; if (stateT > 1.6) state = 'play'; return; }
      if (state === 'dying') { stateT += dt; if (stateT > 1.6) { if (lives <= 0) { state = 'over'; stateT = 0; } else resetActors(); } return; }
      if (state === 'clear') {
        stateT += dt;
        if (stateT > 2) { level++; fillDots(); resetActors(); modeIdx = 0; modeT = 0; bonus = null; }
        return;
      }

      // input buffering: latest press wins; holds keep steering
      for (const k of [0, 1, 2, 3] as Dir[]) if (input.pressed((['up', 'left', 'down', 'right'] as const)[k])) pl.want = k;
      const ax = input.axisX(), ay = input.axisY();
      if (!input.pressed('up') && !input.pressed('down') && !input.pressed('left') && !input.pressed('right')) {
        if (ax && !ay) pl.want = ax < 0 ? 1 : 3; else if (ay && !ax) pl.want = ay < 0 ? 0 : 2;
      }
      if (freezeT > 0) { freezeT -= dt; }

      // modes
      if (frightT > 0) {
        frightT -= dt;
        if (frightT <= 0) drones.forEach(d => { d.fright = false; });
      } else {
        modeT += dt;
        if (modeT >= MODES[modeIdx]) { modeT = 0; modeIdx = Math.min(modeIdx + 1, MODES.length - 1); reverseAll(); }
      }

      // player
      const pSpeed = Math.min(9, 7.6 + level * 0.2) * (frightT > 0 ? 1.1 : 1);
      if (pl.want === OPP[pl.dir]) pl.dir = pl.want;

      if (freezeT <= 0) {
        pl.moving = advance(pl, pSpeed * dt, () => {
          const c = Math.round(pl.x), r = Math.round(pl.y);
          const open = (d: Dir) => !wall(c + DV[d][0], r + DV[d][1]) && !isDoor(c + DV[d][0], r + DV[d][1]);
          if (open(pl.want)) return pl.want;
          if (open(pl.dir)) return pl.dir;
          return null;
        });
      }
      if (pl.moving) pl.mouth += dt * 16;
      const ncx = Math.round(pl.x), ncy = Math.round(pl.y);
      if (Math.abs(pl.x - ncx) < 0.3 && Math.abs(pl.y - ncy) < 0.3) eatDot(((ncx % COLS) + COLS) % COLS, ncy);


      // bonus prism
      if (bonus) {
        bonus.t -= dt;
        if (Math.hypot(pl.x - 9, pl.y - 11) < 0.6) { api.addScore(bonus.pts); pops.add(px(9), py(11), bonus.pts, C.pink, 12); sfx.coin(); rings.add(px(9), py(11), C.pink, 50, 0.4); bonus = null; }
        else if (bonus.t <= 0) bonus = null;
      }

      // drones
      const base = Math.min(8.6, 7 + level * 0.3);
      for (const d of drones) {
        d.bob += dt;
        if (d.state === 'house') {
          d.y = HOME.y + Math.sin(d.bob * 6) * 0.25;
          d.release -= dt;
          if (d.release <= 0) d.state = 'leaving';
          continue;
        }
        if (d.state === 'leaving') {
          const sp = 4 * dt;
          if (Math.abs(d.x - HOME.x) > 0.01) moveTo(d, HOME.x, HOME.y, sp);
          else if (moveTo(d, OUT.x, OUT.y, sp)) { d.state = 'active'; d.dir = 1; }
          continue;
        }
        if (d.state === 'entering') {
          if (moveTo(d, HOME.x, HOME.y, 8 * dt)) { d.state = 'leaving'; d.fright = false; }
          continue;
        }
        const inTunnel = Math.round(d.y) === 9 && (d.x < 4 || d.x > COLS - 5);
        const sp = d.state === 'eaten' ? 15 : d.fright ? 4.2 : inTunnel ? 4 : base;
        advance(d, sp * dt, droneChoose(d));
        if (d.state === 'eaten' && Math.abs(d.x - OUT.x) < 0.05 && Math.abs(d.y - OUT.y) < 0.05) { d.x = OUT.x; d.y = OUT.y; d.state = 'entering'; }
      }

      // collisions
      for (const d of drones) {
        if (d.state !== 'active') continue;
        const dx = Math.abs(d.x - pl.x), dy = Math.abs(d.y - pl.y);
        if (dx < 0.6 && dy < 0.6) {
          if (d.fright) {
            d.fright = false; d.state = 'eaten';
            const pts = 200 * 2 ** Math.min(eatChain++, 3);
            api.addScore(pts);
            pops.add(px(d.x), py(d.y), pts, '#7fdcff', 13);
            sfx.chain(eatChain * 3); api.hitstop(0.12);
            fx.burst(px(d.x), py(d.y), 20, '#4d7dff', 180, 0.5, 3);
            rings.add(px(d.x), py(d.y), '#7fdcff', 50, 0.35, 3);
          } else { die(); return; }
        }
      }
      const near = Math.min(...drones.filter(d => d.state === 'active' && !d.fright).map(d => Math.hypot(d.x - pl.x, d.y - pl.y)), 99);
      api.intensity(frightT > 0 ? 0.9 : 0.45 + Math.max(0, (6 - near) / 6) * 0.5);
    },

    render(g) {
      const clearFlash = state === 'clear' && Math.floor(stateT * 6) % 2 === 1;
      bg(g);
      if (clearFlash) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, TOP, w, ROWS * CS); }

      // dots
      g.fillStyle = '#ffe2b8';
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const v = dots[r * COLS + c];
        if (v === 1) g.fillRect(px(c) - 2, py(r) - 2, 4, 4);
        else if (v === 2 && Math.floor(t * 4) % 2 === 0) { g.beginPath(); g.arc(px(c), py(r), 6.5, 0, 6.283); g.fill(); }
      }
      if (bonus && (bonus.t > 2 || Math.floor(bonus.t * 6) % 2)) {
        const bx = px(9), by = py(11), s = 8 + Math.sin(t * 6) * 1.5;
        g.fillStyle = C.pink; g.beginPath(); g.moveTo(bx, by - s); g.lineTo(bx + s, by); g.lineTo(bx, by + s); g.lineTo(bx - s, by); g.closePath(); g.fill();
        g.fillStyle = '#fff'; g.fillRect(bx - 2, by - 4, 3, 3);
      }

      // drones
      for (const d of drones) {
        const x = px(d.x), y = py(d.y);
        const fr = d.fright && d.state !== 'eaten' && d.state !== 'entering';
        const blink = fr && frightT < 2 && Math.floor(frightT * 6) % 2 === 0;
        if (d.state !== 'eaten' && d.state !== 'entering') {
          const col = fr ? (blink ? '#ffffff' : '#2a3cff') : d.col;
          g.fillStyle = col;
          g.beginPath();
          for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; g.lineTo(x + Math.cos(a) * 10.5, y + Math.sin(a) * 10.5 - 1); }
          g.closePath(); g.fill();
          // thruster flicker
          g.fillStyle = fr ? '#8fa0ff' : C.white; g.globalAlpha = 0.5 + 0.5 * Math.sin(t * 30 + d.bob);
          g.fillRect(x - 5, y + 8, 3, 3 + Math.sin(t * 40) * 1.5); g.fillRect(x + 2, y + 8, 3, 3 + Math.cos(t * 40) * 1.5);
          g.globalAlpha = 1;
          if (fr) { g.strokeStyle = blink ? '#2a3cff' : '#ffd0e0'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 6, y + 4); for (let k = 0; k < 5; k++) g.lineTo(x - 6 + k * 3, y + 4 + (k % 2 ? -2 : 1)); g.stroke(); }
        }
        // eye looks where it's going
        const [ex, ey] = DV[d.dir];
        if (!fr) {
          g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y - 2, 5, 0, 6.283); g.fill();
          g.fillStyle = '#10102a'; g.beginPath(); g.arc(x + ex * 2.2, y - 2 + ey * 2.2, 2.6, 0, 6.283); g.fill();
        } else { g.fillStyle = '#ffd0e0'; g.fillRect(x - 5, y - 4, 3, 3); g.fillRect(x + 2, y - 4, 3, 3); }
      }

      // player
      if (state !== 'dying' || stateT < 1.2) {
        const x = px(pl.x), y = py(pl.y);
        const open = state === 'dying' ? Math.min(Math.PI, stateT * 3) : (0.08 + Math.abs(Math.sin(pl.mouth)) * 0.42) * Math.PI;
        const ang = [-Math.PI / 2, Math.PI, Math.PI / 2, 0][pl.dir];
        g.fillStyle = C.yellow;
        g.beginPath(); g.moveTo(x, y); g.arc(x, y, 10, ang + open / 2, ang - open / 2 + Math.PI * 2); g.closePath(); g.fill();
      }

      fx.render(g); rings.render(g); pops.render(g);

      // HUD
      text(g, `LEVEL ${level}`, 10, 8, { size: 9, color: C.dim });
      if (frightT > 0) { g.fillStyle = 'rgba(77,125,255,0.25)'; g.fillRect(w / 2 - 60, 10, 120, 5); g.fillStyle = '#4d7dff'; g.fillRect(w / 2 - 60, 10, 120 * (frightT / Math.max(1.5, 7 - (level - 1) * 0.8)), 5); }
      for (let i = 0; i < lives; i++) {
        const x = 18 + i * 22, y = h - 13;
        g.fillStyle = C.yellow; g.beginPath(); g.moveTo(x, y); g.arc(x, y, 7, Math.PI * 1.2, Math.PI * 0.8 + Math.PI * 2); g.closePath(); g.fill();
      }
      text(g, `${dotsLeft} LEFT`, w - 10, h - 18, { size: 8, color: C.dim, align: 'right' });
      if (state === 'ready') text(g, 'READY!', w / 2, py(11) - 6, { size: 12, align: 'center', color: C.yellow, shadow: true });
      if (state === 'over') text(g, 'GAME OVER', w / 2, py(11) - 6, { size: 12, align: 'center', color: C.red, shadow: true });
      if (state === 'clear') text(g, 'MAZE CLEAR', w / 2, py(11) - 6, { size: 12, align: 'center', color: C.cyan, shadow: true });
      vignetteSoft(g, w, h, 0.35);
    },
  };
};

export default voidchomp;
