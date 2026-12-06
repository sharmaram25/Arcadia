import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, text, vignetteSoft } from '../core/draw';

// Fixed shooter: a marching fleet that speeds up as it thins, erodible pixel
// bunkers, mystery mothership, wave progression and extra lives.

const SPR: Record<'a' | 'b' | 'c', [string[], string[]]> = {
  a: [
    ['...##...', '..####..', '.##..##.', '########', '#.####.#', '..#..#..', '.#.##.#.', '#......#'],
    ['...##...', '..####..', '.##..##.', '########', '#.####.#', '.#....#.', '#.#..#.#', '.#....#.'],
  ],
  b: [
    ['#......#', '.#.##.#.', '.######.', '##.##.##', '########', '.##..##.', '#..##..#', '.#....#.'],
    ['..#..#..', '#.####.#', '########', '##.##.##', '.######.', '..#..#..', '.#.##.#.', '#......#'],
  ],
  c: [
    ['..####..', '.######.', '##.##.##', '########', '.##..##.', '#..##..#', '.#....#.', '..#..#..'],
    ['..####..', '.######.', '##.##.##', '########', '..#..#..', '.#.##.#.', '#......#', '.#....#.'],
  ],
};
const TYPE_COL = { a: '#ff4fa3', b: '#5ef2ff', c: '#4dff8a' };
const TYPE_PTS = { a: 30, b: 20, c: 10 };
const ROWS_T: ('a' | 'b' | 'c')[] = ['a', 'b', 'b', 'c', 'c'];
const FC = 11, FR = 5, SX = 44, SY = 38, PX = 4;
const BUNK_W = 22, BUNK_H = 16, BC = 4; // bunker cells

interface Inv { c: number; r: number; t: 'a' | 'b' | 'c'; alive: boolean }
interface Bullet { x: number; y: number; vy: number; kind: number; t: number }
interface Bunker { x: number; y: number; mask: Uint8Array; cv: HTMLCanvasElement | null; dirty: boolean }

const defender: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const groundY = h - 40;
  const playerY = groundY - 26;
  const fx = new Particles(500, 120);
  const rings = new Rings();
  const pops = new Popups();
  const stars = Array.from({ length: 90 }, () => [api.rnd() * w, api.rnd() * h, 0.2 + api.rnd() * 0.8]);

  let inv: Inv[] = [];
  let fxo = 0, fyo = 0, dir = 1, stepT = 0, frame = 0, dropPending = false;
  let shots: Bullet[] = [], bombs: Bullet[] = [];
  let bunkers: Bunker[] = [];
  const pl = { x: w / 2, alive: true, respawn: 0, inv: 1.5, cool: 0 };
  let lives = 3, wave = 0, nextLife = 5000, over = false, overT = 0, waveT = 0, t = 0;
  let ufo: { x: number; dir: number; pts: number } | null = null, ufoT = 18;

  const makeBunkers = () => {
    bunkers = [0, 1, 2, 3].map(i => {
      const mask = new Uint8Array(BUNK_W * BUNK_H);
      for (let y = 0; y < BUNK_H; y++) for (let x = 0; x < BUNK_W; x++) {
        const arch = y > 10 && x > 6 && x < 15;            // the classic underside arch
        const corner = (y < 3 && (x < 3 - y || x > BUNK_W - 4 + y));
        mask[y * BUNK_W + x] = arch || corner ? 0 : 1;
      }
      const bx = (w / 5) * (i + 1) - (BUNK_W * BC) / 2;
      return { x: bx, y: playerY - 70, mask, cv: null, dirty: true };
    });
  };

  const startWave = () => {
    wave++;
    inv = [];
    for (let r = 0; r < FR; r++) for (let c = 0; c < FC; c++) inv.push({ c, r, t: ROWS_T[r], alive: true });
    fxo = (w - FC * SX) / 2 + 6; fyo = 96 + Math.min(wave - 1, 5) * 14; dir = 1; stepT = 0;
    shots = []; bombs = [];
    makeBunkers();
    waveT = 1.6;
  };
  startWave();

  const alive = () => inv.filter(i => i.alive);
  const invX = (i: Inv) => fxo + i.c * SX, invY = (i: Inv) => fyo + i.r * SY;

  const damageBunker = (b: Bunker, x: number, y: number, rad: number) => {
    const cx = (x - b.x) / BC, cy = (y - b.y) / BC;
    let hit = false;
    for (let yy = Math.floor(cy - rad); yy <= Math.ceil(cy + rad); yy++) for (let xx = Math.floor(cx - rad); xx <= Math.ceil(cx + rad); xx++) {
      if (xx < 0 || yy < 0 || xx >= BUNK_W || yy >= BUNK_H) continue;
      const k = yy * BUNK_W + xx;
      if (b.mask[k] && (xx - cx) ** 2 + (yy - cy) ** 2 <= rad * rad * (0.6 + api.rnd() * 0.6)) { b.mask[k] = 0; hit = true; }
    }
    if (hit) b.dirty = true;
  };
  const bunkerAt = (x: number, y: number) => {
    for (const b of bunkers) {
      const cx = Math.floor((x - b.x) / BC), cy = Math.floor((y - b.y) / BC);
      if (cx >= 0 && cy >= 0 && cx < BUNK_W && cy < BUNK_H && b.mask[cy * BUNK_W + cx]) return b;
    }
    return null;
  };

  const killPlayer = () => {
    pl.alive = false; pl.respawn = 1.8; lives--;
    sfx.bigBoom(); api.shake(16); api.flash('#ff4757', 0.35); api.hitstop(0.1);
    fx.burst(pl.x, playerY, 50, C.red, 240, 1.2, 3);
    fx.sparks(pl.x, playerY, 20, C.yellow, 320, 0.6);
    rings.add(pl.x, playerY, C.red, 90, 0.5, 4);
    bombs = [];
    if (lives <= 0) { over = true; overT = 0; }
  };

  const drawSprite = (g: CanvasRenderingContext2D, rows: string[], x: number, y: number, col: string, s = PX) => {
    g.fillStyle = col;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (rows[r][c] === '#') g.fillRect(x + c * s, y + r * s, s, s);
  };

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      waveT = Math.max(0, waveT - dt);
      if (over) { overT += dt; if (overT > 1.6) api.gameOver({ message: `Wave ${wave}`, stats: { wave } }); return; }

      const live = alive();
      // ── player ──
      if (pl.alive) {
        pl.inv = Math.max(0, pl.inv - dt);
        const ax = input.axisX();
        pl.x = Math.max(22, Math.min(w - 22, pl.x + ax * 330 * dt));
        if (input.pointer.down && input.pointer.y > h * 0.5) pl.x += (input.pointer.x - pl.x) * Math.min(1, dt * 10);
        pl.cool -= dt;
        if ((input.down('a') || input.pointer.pressed) && pl.cool <= 0 && shots.length < 2) {
          shots.push({ x: pl.x, y: playerY - 14, vy: -720, kind: 0, t: 0 }); pl.cool = 0.32; sfx.laser();
          fx.one(pl.x, playerY - 16, 0, -100, C.cyan, 0.15, 3, 'dot');
        }
      } else {
        pl.respawn -= dt;
        if (pl.respawn <= 0 && !over) { pl.alive = true; pl.inv = 2; pl.x = w / 2; }
      }

      // ── fleet march: step interval shrinks as the fleet thins ──
      if (waveT <= 0 && live.length) {
        const interval = Math.max(0.035, 0.55 * (live.length / (FC * FR)) - wave * 0.015 + 0.03);
        stepT += dt;
        if (stepT >= interval) {
          stepT = 0; frame ^= 1;
          sfx.note([110, 98, 87, 82][Math.floor(t / interval) % 4], 0.06);
          if (dropPending) { fyo += 16; dir = -dir; dropPending = false; }
          else {
            fxo += dir * 8;
            const minX = Math.min(...live.map(invX)), maxX = Math.max(...live.map(invX)) + 32;
            if ((dir > 0 && maxX > w - 12) || (dir < 0 && minX < 12)) dropPending = true;
          }
          // invaders crush bunkers they overlap; landing ends the game
          for (const i of live) {
            const iy = invY(i) + 32;
            for (const b of bunkers) if (iy > b.y && invY(i) < b.y + BUNK_H * BC) damageBunker(b, invX(i) + 16, invY(i) + 16, 5);
            if (iy >= playerY - 6 && !over) { if (pl.alive) killPlayer(); over = true; overT = 0; }
          }
        }
        // bombs from the lowest invader in a column, aimed bias toward the player
        const maxBombs = Math.min(2 + wave, 7);
        if (bombs.length < maxBombs && api.rnd() < dt * (0.9 + wave * 0.25)) {
          const cols = new Map<number, Inv>();
          for (const i of live) { const cur = cols.get(i.c); if (!cur || i.r > cur.r) cols.set(i.c, i); }
          const arr = [...cols.values()];
          const shooter = api.rnd() < 0.5 ? arr.reduce((a, b) => (Math.abs(invX(a) + 16 - pl.x) < Math.abs(invX(b) + 16 - pl.x) ? a : b)) : api.pick(arr);
          bombs.push({ x: invX(shooter) + 16, y: invY(shooter) + 30, vy: 190 + wave * 14 + api.rnd() * 60, kind: api.rndInt(0, 2), t: 0 });
        }
      }

      // ── mothership ──
      ufoT -= dt;
      if (!ufo && ufoT <= 0 && live.length > 6) { const d = api.rnd() < 0.5 ? 1 : -1; ufo = { x: d > 0 ? -40 : w + 40, dir: d, pts: api.pick([50, 100, 150, 200, 300]) }; ufoT = 16 + api.rnd() * 10; }
      if (ufo) { ufo.x += ufo.dir * 120 * dt; if (Math.floor(t * 8) % 2) sfx.tick(); if (ufo.x < -60 || ufo.x > w + 60) ufo = null; }

      // ── shots ──
      for (const s of shots) {
        s.y += s.vy * dt;
        const b = bunkerAt(s.x, s.y);
        if (b) { fx.sparks(s.x, s.y, 4, C.green, 120, 0.2); damageBunker(b, s.x, s.y, 2.2); s.y = -99; continue; }
        if (ufo && Math.abs(s.x - ufo.x) < 24 && Math.abs(s.y - 58) < 12) {
          api.addScore(ufo.pts); pops.add(ufo.x, 58, ufo.pts, C.red, 14, 1.2);
          fx.burst(ufo.x, 58, 40, C.red, 260, 0.9, 3); rings.add(ufo.x, 58, C.red, 90, 0.5, 4);
          sfx.bigBoom(); api.hitstop(0.08); api.shake(8); ufo = null; s.y = -99; continue;
        }
        for (const i of live) {
          if (!i.alive) continue;
          const x = invX(i), y = invY(i);
          if (s.x > x && s.x < x + 32 && s.y > y && s.y < y + 32) {
            i.alive = false; s.y = -99;
            api.addScore(TYPE_PTS[i.t] * (1 + Math.floor((wave - 1) / 2)));
            fx.burst(x + 16, y + 16, 16, TYPE_COL[i.t], 200, 0.5, 3);
            fx.sparks(x + 16, y + 16, 6, '#ffffff', 260, 0.3);
            sfx.hit(); api.hitstop(0.02);
            break;
          }
        }
        // shot vs bomb: both cancel
        for (const bo of bombs) if (Math.abs(bo.x - s.x) < 6 && Math.abs(bo.y - s.y) < 12) { bo.y = 9999; s.y = -99; fx.sparks(s.x, s.y, 6, C.yellow, 160, 0.25); }
      }
      shots = shots.filter(s => s.y > 30);

      // ── bombs ──
      for (const bo of bombs) {
        bo.y += bo.vy * dt; bo.t += dt;
        const b = bunkerAt(bo.x, bo.y + 6);
        if (b) { damageBunker(b, bo.x, bo.y + 6, 3); bo.y = 9999; continue; }
        if (pl.alive && pl.inv <= 0 && Math.abs(bo.x - pl.x) < 16 && bo.y > playerY - 10 && bo.y < playerY + 12) { bo.y = 9999; killPlayer(); }
        if (bo.y > groundY) { fx.burst(bo.x, groundY, 5, C.yellow, 80, 0.3); bo.y = 9999; }
      }
      bombs = bombs.filter(b => b.y < 9000);

      if (api.score >= nextLife) { lives++; nextLife += 5000; sfx.power(); pops.add(pl.x, playerY - 30, '1UP', C.green, 14); }
      if (!live.length && !over) { api.addScore(500 * wave); sfx.levelUp(); api.flash('#ffffff', 0.25); startWave(); }
      const lowest = live.length ? Math.max(...live.map(invY)) : 0;
      api.intensity(0.4 + Math.min(0.6, (1 - live.length / (FC * FR)) * 0.4 + Math.max(0, (lowest - 200) / 600)));
    },

    render(g) {
      g.fillStyle = '#03030a'; g.fillRect(0, 0, w, h);
      for (const [x, y, b] of stars) { g.fillStyle = `rgba(255,255,255,${b * (0.5 + 0.5 * Math.sin(t * 2 + x))})`; g.fillRect(x, (y + t * 8 * b) % h, 1.5, 1.5); }
      // ground
      g.fillStyle = C.green; g.fillRect(0, groundY, w, 2);
      g.fillStyle = 'rgba(77,255,138,0.06)'; g.fillRect(0, groundY + 2, w, h - groundY);

      // bunkers (re-rendered to an offscreen canvas only when damaged)
      for (const b of bunkers) {
        if (b.dirty || !b.cv) {
          b.cv = b.cv ?? document.createElement('canvas');
          b.cv.width = BUNK_W * BC; b.cv.height = BUNK_H * BC;
          const c = b.cv.getContext('2d');
          if (c) {
            c.clearRect(0, 0, b.cv.width, b.cv.height);
            for (let y = 0; y < BUNK_H; y++) for (let x = 0; x < BUNK_W; x++) if (b.mask[y * BUNK_W + x]) {
              c.fillStyle = y < 2 ? '#a6ffc4' : '#4dff8a'; c.fillRect(x * BC, y * BC, BC, BC);
            }
          }
          b.dirty = false;
        }
        g.drawImage(b.cv, b.x, b.y);
      }

      // fleet
      for (const i of inv) if (i.alive) drawSprite(g, SPR[i.t][frame], invX(i), invY(i), TYPE_COL[i.t]);
      // mothership
      if (ufo) {
        const x = ufo.x, y = 58;
        g.fillStyle = C.red;
        g.beginPath(); g.ellipse(x, y, 24, 8, 0, 0, 6.283); g.fill();
        g.fillStyle = '#ffb3ba'; g.beginPath(); g.ellipse(x, y - 6, 10, 7, 0, Math.PI, 0); g.fill();
        g.fillStyle = '#fff'; for (let k = -2; k <= 2; k++) if ((Math.floor(t * 10) + k) % 2) g.fillRect(x + k * 8 - 1.5, y - 1, 3, 3);
      }

      // bullets
      g.fillStyle = C.cyan;
      for (const s of shots) { g.fillRect(s.x - 1.5, s.y - 10, 3, 12); }
      for (const b of bombs) {
        g.strokeStyle = b.kind === 0 ? C.yellow : b.kind === 1 ? C.pink : C.white; g.lineWidth = 2; g.beginPath();
        if (b.kind === 2) { g.moveTo(b.x, b.y - 8); g.lineTo(b.x, b.y + 6); g.moveTo(b.x - 3, b.y); g.lineTo(b.x + 3, b.y); }
        else for (let k = 0; k <= 4; k++) { const yy = b.y - 8 + k * 3.5, xx = b.x + ((k + Math.floor(b.t * 12)) % 2 ? 3 : -3) * (b.kind === 0 ? 1 : 0.4); if (k) g.lineTo(xx, yy); else g.moveTo(xx, yy); }
        g.stroke();
      }

      // player cannon
      if (pl.alive && (pl.inv <= 0 || Math.floor(pl.inv * 12) % 2)) {
        const x = pl.x, y = playerY;
        g.fillStyle = C.cyan;
        g.fillRect(x - 20, y + 2, 40, 10); g.fillRect(x - 14, y - 4, 28, 6); g.fillRect(x - 3, y - 12, 6, 8);
        g.fillStyle = '#d7fbff'; g.fillRect(x - 14, y - 4, 28, 2);
      }

      fx.render(g); rings.render(g); pops.render(g);

      // HUD
      text(g, `WAVE ${wave}`, 14, 14, { size: 9, color: C.dim });
      for (let i = 0; i < Math.min(lives, 6); i++) { g.fillStyle = C.cyan; g.fillRect(14 + i * 24, h - 22, 16, 6); g.fillRect(20 + i * 24, h - 26, 4, 4); }
      text(g, `NEXT 1UP ${nextLife.toLocaleString('en-US')}`, w - 14, h - 24, { size: 7, color: C.dim, align: 'right' });
      if (waveT > 0) text(g, `WAVE ${wave}`, w / 2, h / 2 - 40, { size: 22, align: 'center', color: C.white, alpha: Math.min(1, waveT), shadow: true });
      if (over) text(g, 'EARTH HAS FALLEN', w / 2, h / 2, { size: 14, align: 'center', color: C.red, shadow: true });
      vignetteSoft(g, w, h, 0.4);
    },
  };
};

export default defender;
