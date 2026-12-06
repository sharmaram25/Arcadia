import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, roundRect, text, vignetteSoft } from '../core/draw';

// Match-3 with special gems: a run of 4 forges a STRIPED gem (clears its row
// or column when matched); a run of 5 or an L/T shape forges a NOVA (swap it
// with any gem to wipe that colour). Specials chain into each other.

const N = 8, CS = 56, OX = 16, OY = 76, TYPES = 6, TIME = 90;
const COL = ['#ff4fa3', '#5ef2ff', '#4dff8a', '#ffd23f', '#a78bfa', '#ff8a3d'];

type Sp = 0 | 1 | 2 | 3; // none, row-striped, col-striped, nova
interface Gem { t: number; sp: Sp; dy: number; vy: number; dying: number }
type Phase = 'idle' | 'swap' | 'unswap' | 'clear' | 'fall';
type Cell = [number, number];

const gemswap: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const grid: Gem[][] = [];
  let phase: Phase = 'idle', anim = 0, chain = 0, time = TIME, sel: Cell | null = null;
  let swapA: Cell = [0, 0], swapB: Cell = [0, 0];
  let cur: Cell = [3, 3], useCursor = false, idleT = 0, hint: [number, number, number, number] | null = null;
  let over = false, overT = 0, dragFrom: Cell | null = null, specialsMade = 0, novaFired = 0;
  const fx = new Particles(700, 500);
  const rings = new Rings();
  const pops = new Popups();
  const beams: { r: number; c: number; dir: 1 | 2; t: number; col: string }[] = [];

  const rt = () => api.rndInt(0, TYPES - 1);
  for (let r = 0; r < N; r++) {
    grid.push([]);
    for (let c = 0; c < N; c++) {
      let t: number;
      do { t = rt(); } while ((c >= 2 && grid[r][c - 1].t === t && grid[r][c - 2].t === t) || (r >= 2 && grid[r - 1][c].t === t && grid[r - 2][c].t === t));
      grid[r].push({ t, sp: 0, dy: -(N - r) * CS - 200, vy: 0, dying: 0 });
    }
  }
  phase = 'fall';

  const cx = (c: number) => OX + c * CS + CS / 2, cy = (r: number) => OY + r * CS + CS / 2;

  /** Runs of ≥3 equal gems (novas never count as a colour for runs). */
  const findRuns = () => {
    const runs: { cells: Cell[]; horiz: boolean }[] = [];
    for (let r = 0; r < N; r++) {
      let c = 0;
      while (c < N) {
        const t = grid[r][c].t; let e = c + 1;
        if (t >= 0 && grid[r][c].sp !== 3) while (e < N && grid[r][e].t === t && grid[r][e].sp !== 3) e++;
        if (e - c >= 3 && t >= 0) runs.push({ cells: Array.from({ length: e - c }, (_, k) => [r, c + k] as Cell), horiz: true });
        c = e;
      }
    }
    for (let c = 0; c < N; c++) {
      let r = 0;
      while (r < N) {
        const t = grid[r][c].t; let e = r + 1;
        if (t >= 0 && grid[r][c].sp !== 3) while (e < N && grid[e][c].t === t && grid[e][c].sp !== 3) e++;
        if (e - r >= 3 && t >= 0) runs.push({ cells: Array.from({ length: e - r }, (_, k) => [r + k, c] as Cell), horiz: false });
        r = e;
      }
    }
    return runs;
  };
  const swap = (a: Cell, b: Cell) => { const t = grid[a[0]][a[1]]; grid[a[0]][a[1]] = grid[b[0]][b[1]]; grid[b[0]][b[1]] = t; };
  const findMove = (): [number, number, number, number] | null => {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const r2 = r + dr, c2 = c + dc;
      if (r2 >= N || c2 >= N) continue;
      if (grid[r][c].sp === 3 || grid[r2][c2].sp === 3) return [r, c, r2, c2];
      swap([r, c], [r2, c2]);
      const ok = findRuns().length > 0;
      swap([r, c], [r2, c2]);
      if (ok) return [r, c, r2, c2];
    }
    return null;
  };

  const trySwap = (a: Cell, b: Cell) => {
    if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1) return false;
    swapA = a; swapB = b; swap(a, b); phase = 'swap'; anim = 0; chain = 0; sel = null; idleT = 0; hint = null;
    sfx.blip();
    return true;
  };

  /** Clear a set of cells, expanding through any specials caught in it. */
  const clearCells = (seed: Set<number>, forge: { at: Cell; sp: Sp; t: number }[]) => {
    chain++;
    const set = new Set(seed);
    const queue = [...set];
    const forgeKeys = new Set(forge.map(f => f.at[0] * N + f.at[1]));
    while (queue.length) {
      const i = queue.pop()!;
      const r = Math.floor(i / N), c = i % N, g = grid[r][c];
      if (forgeKeys.has(i)) continue; // the newly forged gem survives
      if (g.sp === 1 || g.sp === 2) {
        beams.push({ r, c, dir: g.sp as 1 | 2, t: 0.3, col: COL[g.t] });
        sfx.laser(); api.shake(5);
        for (let k = 0; k < N; k++) { const j = g.sp === 1 ? r * N + k : k * N + c; if (!set.has(j)) { set.add(j); queue.push(j); } }
      } else if (g.sp === 3) {
        const target = g.t >= 0 ? g.t : rt();
        novaBlast(r, c, target, set, queue);
      }
    }
    forgeKeys.forEach(k => set.delete(k));
    const n = set.size;
    const pts = n * 10 * chain + (n >= 6 ? 60 : 0) + (n >= 12 ? 200 : 0);
    api.addScore(pts);
    let sx = 0, sy = 0;
    set.forEach(i => {
      const r = Math.floor(i / N), c = i % N;
      grid[r][c].dying = 0.001;
      sx += c; sy += r;
      fx.burst(cx(c), cy(r), 6, COL[grid[r][c].t] ?? '#fff', 180, 0.6, 3);
    });
    for (const f of forge) {
      const g = grid[f.at[0]][f.at[1]];
      g.sp = f.sp; g.t = f.t; g.dying = 0;
      specialsMade++;
      rings.add(cx(f.at[1]), cy(f.at[0]), f.sp === 3 ? '#ffffff' : COL[f.t], 50, 0.4, 3);
      sfx.power();
    }
    pops.add(OX + (sx / Math.max(1, n)) * CS + CS / 2, OY + (sy / Math.max(1, n)) * CS + CS / 2, chain > 1 ? `+${pts} x${chain}` : `+${pts}`, chain > 1 ? C.yellow : C.white, chain > 2 ? 15 : 12);
    sfx.chain(chain + 2);
    if (chain >= 3) { api.shake(chain * 2); if (chain === 3) api.flash('#ffffff', 0.12); }
    if (n >= 5) time = Math.min(TIME, time + Math.min(4, Math.floor(n / 5)));
    phase = 'clear'; anim = 0;
  };

  function novaBlast(r: number, c: number, target: number, set: Set<number>, queue: number[]) {
    novaFired++;
    rings.add(cx(c), cy(r), '#ffffff', 240, 0.6, 6);
    api.flash(COL[target], 0.25); api.hitstop(0.06); sfx.bigBoom();
    for (let rr = 0; rr < N; rr++) for (let cc = 0; cc < N; cc++) if (grid[rr][cc].t === target || (rr === r && cc === c)) {
      const j = rr * N + cc;
      if (!set.has(j)) { set.add(j); queue.push(j); }
      fx.sparks(cx(c), cy(r), 1, COL[target], 400, 0.4, Math.atan2(cy(rr) - cy(r), cx(cc) - cx(c)), 0.1);
    }
  }

  /** Resolve the board's runs into a clear set plus forged specials. */
  const resolve = (preferAt: Cell[] = []) => {
    const runs = findRuns();
    if (!runs.length) return false;
    const set = new Set<number>();
    const forge: { at: Cell; sp: Sp; t: number }[] = [];
    const used = new Set<number>();
    const countIn = new Map<number, number>();
    runs.forEach(rn => rn.cells.forEach(([r, c]) => { const k = r * N + c; set.add(k); countIn.set(k, (countIn.get(k) ?? 0) + 1); }));
    const pick = (cells: Cell[]) => cells.find(([r, c]) => preferAt.some(p => p[0] === r && p[1] === c)) ?? cells[Math.floor(cells.length / 2)];
    // L/T intersections → nova
    countIn.forEach((v, k) => { if (v >= 2 && !used.has(k)) { const at: Cell = [Math.floor(k / N), k % N]; forge.push({ at, sp: 3, t: grid[at[0]][at[1]].t }); used.add(k); } });
    for (const rn of runs) {
      if (rn.cells.some(([r, c]) => used.has(r * N + c))) continue;
      if (rn.cells.length >= 5) { const at = pick(rn.cells); forge.push({ at, sp: 3, t: grid[at[0]][at[1]].t }); used.add(at[0] * N + at[1]); }
      else if (rn.cells.length === 4) { const at = pick(rn.cells); forge.push({ at, sp: rn.horiz ? 2 : 1, t: grid[at[0]][at[1]].t }); used.add(at[0] * N + at[1]); }
    }
    clearCells(set, forge);
    return true;
  };

  const gravity = () => {
    for (let c = 0; c < N; c++) {
      let write = N - 1;
      for (let r = N - 1; r >= 0; r--) {
        if (grid[r][c].dying) continue;
        if (write !== r) { grid[write][c] = grid[r][c]; grid[write][c].dy -= (write - r) * CS; }
        write--;
      }
      for (let r = write, k = 1; r >= 0; r--, k++) grid[r][c] = { t: rt(), sp: 0, dy: -(write + 1) * CS - k * 6, vy: 0, dying: 0 };
    }
    phase = 'fall';
  };

  const cellAt = (x: number, y: number): Cell | null => {
    const c = Math.floor((x - OX) / CS), r = Math.floor((y - OY) / CS);
    return r >= 0 && c >= 0 && r < N && c < N ? [r, c] : null;
  };

  const drawGem = (g: CanvasRenderingContext2D, gem: Gem, x: number, y: number, s: number) => {
    const r = CS * 0.36 * s;
    if (gem.sp === 3) { // nova: rainbow core with orbiting ring
      for (let k = 0; k < 6; k++) { g.fillStyle = COL[k]; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, api.time * 3 + k * Math.PI / 3, api.time * 3 + (k + 1) * Math.PI / 3); g.fill(); }
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y, r * 0.42, 0, 6.283); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2; g.beginPath(); g.ellipse(x, y, r * 1.15, r * 0.4, api.time * 2, 0, 6.283); g.stroke();
      return;
    }
    const t = gem.t;
    g.fillStyle = COL[t];
    g.beginPath();
    switch (t) {
      case 0: g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); break;
      case 1: g.arc(x, y, r * 0.92, 0, Math.PI * 2); break;
      case 2: for (let k = 0; k < 6; k++) g.lineTo(x + Math.cos(k * Math.PI / 3) * r, y + Math.sin(k * Math.PI / 3) * r); break;
      case 3: g.moveTo(x, y - r); g.lineTo(x + r, y + r * 0.8); g.lineTo(x - r, y + r * 0.8); break;
      case 4: roundRect(g, x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6, 5); break;
      default: for (let k = 0; k < 10; k++) { const rr = k % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(k * Math.PI / 5 - Math.PI / 2) * rr, y + Math.sin(k * Math.PI / 5 - Math.PI / 2) * rr); }
    }
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x - r * 0.35, y - r * 0.5, r * 0.25, r * 0.25);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(x + r * 0.2, y + r * 0.25, r * 0.4, 0, Math.PI * 2); g.fill();
    if (gem.sp === 1 || gem.sp === 2) {
      g.save(); g.beginPath(); g.arc(x, y, r * 0.95, 0, 6.283); g.clip();
      g.fillStyle = 'rgba(255,255,255,0.85)';
      const shift = (api.time * 30) % 10;
      for (let k = -3; k <= 3; k++) {
        if (gem.sp === 1) g.fillRect(x - r, y + k * 10 - 2 + shift - 5, r * 2, 3);
        else g.fillRect(x + k * 10 - 2 + shift - 5, y - r, 3, r * 2);
      }
      g.restore();
    }
  };

  return {
    update(dt) {
      fx.update(dt); rings.update(dt); pops.update(dt);
      for (const b of beams) b.t -= dt;
      while (beams.length && beams[0].t <= 0) beams.shift();
      if (over) { overT += dt; if (overT > 1.4) api.gameOver({ message: 'Time up', stats: { specials: specialsMade, novas: novaFired } }); return; }
      if (phase !== 'fall' || api.time > 0.5) time -= dt;
      if (time <= 0 && phase === 'idle') { time = 0; over = true; sfx.lose(); return; }
      api.intensity(time < 15 ? 0.95 : 0.45 + Math.min(0.4, chain * 0.1));

      anim += dt;
      if (phase === 'swap' && anim >= 0.14) {
        const a = grid[swapA[0]][swapA[1]], b = grid[swapB[0]][swapB[1]];
        if (a.sp === 3 || b.sp === 3) { // nova swap: wipe the other gem's colour
          const nova = a.sp === 3 ? swapA : swapB, other = a.sp === 3 ? b : a;
          const set = new Set<number>([nova[0] * N + nova[1]]);
          const q: number[] = [];
          if (other.sp === 3) { for (let k = 0; k < N * N; k++) set.add(k); rings.add(w / 2, OY + N * CS / 2, '#fff', 400, 0.8, 8); api.flash('#ffffff', 0.5); sfx.bigBoom(); novaFired++; }
          else novaBlast(nova[0], nova[1], other.t, set, q);
          grid[nova[0]][nova[1]].sp = 0;
          clearCells(set, []);
        } else if (!resolve([swapA, swapB])) { swap(swapA, swapB); phase = 'unswap'; anim = 0; sfx.bounce(); }
      } else if (phase === 'unswap' && anim >= 0.14) phase = 'idle';
      else if (phase === 'clear') {
        for (const row of grid) for (const g of row) if (g.dying) g.dying += dt;
        if (anim >= 0.22) gravity();
      } else if (phase === 'fall') {
        let moving = false;
        for (const row of grid) for (const g of row) {
          if (g.dy < 0) { g.vy += 2600 * dt; g.dy = Math.min(0, g.dy + g.vy * dt); moving = true; } else g.vy = 0;
        }
        if (!moving && !resolve()) {
          phase = 'idle';
          if (!findMove()) { // reshuffle when stuck
            for (const row of grid) for (const g of row) { g.t = rt(); g.sp = 0; g.dy = -40; }
            phase = 'fall'; pops.add(w / 2, OY + N * CS / 2, 'SHUFFLE', C.white, 16, 1);
          }
        }
      }

      if (phase !== 'idle') return;
      idleT += dt;
      if (idleT > 6 && !hint) hint = findMove();

      const mv = (dr: number, dc: number) => {
        useCursor = true;
        if (sel) { const b: Cell = [sel[0] + dr, sel[1] + dc]; if (b[0] >= 0 && b[0] < N && b[1] >= 0 && b[1] < N) trySwap(sel, b); return; }
        cur = [Math.max(0, Math.min(N - 1, cur[0] + dr)), Math.max(0, Math.min(N - 1, cur[1] + dc))];
      };
      if (input.pressed('left')) mv(0, -1);
      if (input.pressed('right')) mv(0, 1);
      if (input.pressed('up')) mv(-1, 0);
      if (input.pressed('down')) mv(1, 0);
      if (input.pressed('a')) { useCursor = true; sel = sel ? null : [cur[0], cur[1]]; sfx.tick(); }

      const p = input.pointer;
      if (p.pressed) {
        const c = cellAt(p.x, p.y);
        useCursor = false;
        if (c) {
          if (sel && trySwap(sel, c)) return;
          sel = c; dragFrom = c; sfx.tick();
        }
      }
      if (p.down && dragFrom) { // swipe-to-swap
        const c = cellAt(p.x, p.y);
        if (c && (c[0] !== dragFrom[0] || c[1] !== dragFrom[1])) {
          const d = dragFrom; dragFrom = null;
          const dr = c[0] - d[0], dc = c[1] - d[1];
          trySwap(d, Math.abs(dr) >= Math.abs(dc) ? [d[0] + Math.sign(dr), d[1]] : [d[0], d[1] + Math.sign(dc)]);
        }
      }
      if (p.released) dragFrom = null;
    },

    render(g) {
      g.fillStyle = '#12051a'; g.fillRect(0, 0, w, h);
      text(g, 'GEM SWAP', OX, 18, { size: 14, color: C.pink });
      const tf = Math.max(0, time / TIME);
      g.fillStyle = '#2a1033'; roundRect(g, OX, 46, N * CS, 10, 5); g.fill();
      g.fillStyle = tf < 0.2 ? (Math.floor(time * 4) % 2 ? C.red : C.orange) : C.pink;
      roundRect(g, OX, 46, N * CS * tf, 10, 5); g.fill();
      text(g, Math.ceil(time), w - OX, 18, { size: 14, align: 'right', color: tf < 0.2 ? C.red : C.white });

      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        g.fillStyle = (r + c) % 2 ? '#1c0a26' : '#220d2e';
        g.fillRect(OX + c * CS, OY + r * CS, CS, CS);
      }
      const k = Math.min(1, anim / 0.14);
      const e = k * k * (3 - 2 * k);
      g.save(); g.beginPath(); g.rect(OX, OY, N * CS, N * CS); g.clip();
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const gm = grid[r][c];
        let x = cx(c), y = cy(r) + gm.dy;
        if (phase === 'swap' || phase === 'unswap') {
          const isA = r === swapA[0] && c === swapA[1], isB = r === swapB[0] && c === swapB[1];
          if (isA || isB) { const o = isA ? swapB : swapA; x += (o[1] - c) * CS * (1 - e); y += (o[0] - r) * CS * (1 - e); }
        }
        const s = gm.dying ? Math.max(0, 1 - gm.dying / 0.22) : 1;
        const isSel = sel && sel[0] === r && sel[1] === c;
        drawGem(g, gm, x, y, s * (isSel ? 1.1 + Math.sin(api.time * 10) * 0.05 : 1));
      }
      // striped-gem beams
      for (const b of beams) {
        const a = b.t / 0.3;
        g.fillStyle = b.col; g.globalAlpha = a * 0.8;
        if (b.dir === 1) g.fillRect(OX, cy(b.r) - CS * 0.3 * a, N * CS, CS * 0.6 * a);
        else g.fillRect(cx(b.c) - CS * 0.3 * a, OY, CS * 0.6 * a, N * CS);
        g.globalAlpha = 1;
      }
      g.restore();
      if (hint && Math.floor(api.time * 2) % 2) {
        g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 2;
        g.strokeRect(OX + hint[1] * CS + 3, OY + hint[0] * CS + 3, CS - 6, CS - 6);
        g.strokeRect(OX + hint[3] * CS + 3, OY + hint[2] * CS + 3, CS - 6, CS - 6);
      }
      if (useCursor) { g.strokeStyle = sel ? C.yellow : '#fff'; g.lineWidth = 3; g.strokeRect(OX + cur[1] * CS + 2, OY + cur[0] * CS + 2, CS - 4, CS - 4); }
      else if (sel) { g.strokeStyle = C.yellow; g.lineWidth = 3; g.strokeRect(OX + sel[1] * CS + 2, OY + sel[0] * CS + 2, CS - 4, CS - 4); }
      fx.render(g); rings.render(g); pops.render(g);
      vignetteSoft(g, w, h, 0.35);
    },
  };
};

export default gemswap;
