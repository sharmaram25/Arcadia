import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, clamp, text, vignetteSoft } from '../core/draw';

// Girder climber. Rolling cores choose ladders (more eagerly when you're below
// them), drop off girder ends and burn in the furnace. Jump them for points,
// grab a pulse to smash them, reach the beacon before the bonus runs out.

interface Girder { x0: number; y0: number; x1: number; y1: number }
interface Ladder { x: number; g: number; broken: boolean } // connects girder g → g+1
interface Core { x: number; y: number; g: number; vx: number; vy: number; st: 'roll' | 'ladder' | 'fall'; lx: number; spin: number; blue: boolean; jumped: boolean; skip: number }

const G: Girder[] = [
  { x0: 0, y0: 664, x1: 560, y1: 650 },
  { x0: 0, y0: 556, x1: 506, y1: 580 },
  { x0: 54, y0: 470, x1: 560, y1: 446 },
  { x0: 0, y0: 340, x1: 506, y1: 364 },
  { x0: 54, y0: 258, x1: 560, y1: 234 },
  { x0: 0, y0: 150, x1: 400, y1: 150 },
];
const L: Ladder[] = [
  { x: 440, g: 0, broken: false }, { x: 170, g: 0, broken: true },
  { x: 92, g: 1, broken: false }, { x: 270, g: 1, broken: true },
  { x: 450, g: 2, broken: false }, { x: 300, g: 2, broken: true },
  { x: 110, g: 3, broken: false }, { x: 240, g: 3, broken: false },
  { x: 340, g: 4, broken: false }, { x: 190, g: 4, broken: true },
];
const BEACON_X = 360;
const gy = (g: number, x: number) => { const r = G[g]; return r.y0 + (r.y1 - r.y0) * ((x - r.x0) / (r.x1 - r.x0)); };
const dirOf = (g: number) => (g === 5 ? 1 : G[g].y1 > G[g].y0 ? 1 : -1);

const RUN = [
  ['..##....', '..##....', '.####...', '#.##.#..', '..##....', '.#..#...', '#....#..', '........'],
  ['..##....', '..##....', '.####...', '.###....', '..##....', '..##....', '.#.#....', '........'],
];
const CLIMB = ['..##....', '#.##.#..', '.####...', '..##....', '..##....', '.#..#...', '.#..#...', '........'];

const tower: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const fx = new Particles(500, 600);
  const rings = new Rings();
  const pops = new Popups();
  const pl = { x: 60, y: 0, g: 0, vy: 0, air: false, climb: null as Ladder | null, face: 1, walk: 0, jumpVx: 0 };
  let cores: Core[] = [];
  let pulses: { x: number; g: number; taken: boolean }[] = [];
  let level = 1, lives = 3, bonus = 5000, bonusT = 0, throwT = 1.5, throwAnim = 0, pulseT = 0;
  let state: 'play' | 'dead' | 'win' | 'over' = 'play', stateT = 0, t = 0;

  const reset = () => {
    Object.assign(pl, { x: 60, g: 0, vy: 0, air: false, climb: null, face: 1 });
    pl.y = gy(0, pl.x);
    cores = []; throwT = 1.2; pulseT = 0;
    bonus = 5000 + (level - 1) * 1000; bonusT = 0;
    pulses = [{ x: 160 + api.rnd() * 200, g: 1, taken: false }, { x: 120 + api.rnd() * 260, g: 3, taken: false }];
    state = 'play';
  };
  reset();

  const rollSpeed = () => 118 + level * 14;

  const die = () => {
    state = 'dead'; stateT = 0; lives--;
    sfx.bigBoom(); api.shake(14); api.hitstop(0.1); api.flash('#ff8a3d', 0.3);
    fx.burst(pl.x, pl.y - 12, 40, C.orange, 240, 1, 3);
    rings.add(pl.x, pl.y - 12, C.orange, 70, 0.5, 4);
  };

  const ladderAt = (g: number, x: number, up: boolean) => L.find(l => (up ? l.g === g : l.g + 1 === g) && Math.abs(l.x - x) < 12 && !l.broken);

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      if (state === 'over') { stateT += dt; if (stateT > 1.2) api.gameOver({ message: `Level ${level}`, stats: { level } }); return; }
      if (state === 'dead') { stateT += dt; if (stateT > 1.5) { if (lives <= 0) { state = 'over'; stateT = 0; } else reset(); } return; }
      if (state === 'win') {
        stateT += dt;
        if (stateT < 1.6 && bonus > 0) { const d = Math.min(bonus, Math.ceil(dt * 4000 / 100) * 100); bonus -= d; api.addScore(d); if (Math.floor(stateT * 20) % 2) sfx.tick(); }
        if (stateT > 2.2) { level++; reset(); }
        return;
      }

      bonusT += dt;
      if (bonusT >= 2) { bonusT = 0; bonus = Math.max(0, bonus - 100); if (bonus === 0) { die(); return; } }
      pulseT = Math.max(0, pulseT - dt);

      // ── player ──
      const ax = input.axisX(), ay = input.axisY();
      if (pl.climb) {
        const lad = pl.climb;
        const top = gy(lad.g + 1, lad.x), bot = gy(lad.g, lad.x);
        pl.y = clamp(pl.y + ay * 96 * dt, top, bot);
        if (ay) pl.walk += dt * 8;
        if (pl.y <= top + 0.01 && ay < 0) { pl.climb = null; pl.g = lad.g + 1; pl.y = top; sfx.blip(); }
        else if (pl.y >= bot - 0.01 && ay > 0) { pl.climb = null; pl.g = lad.g; pl.y = bot; }
      } else if (pl.air) {
        pl.vy += 1150 * dt;
        pl.x = clamp(pl.x + pl.jumpVx * dt, G[pl.g].x0 + 8, G[pl.g].x1 - 8);
        pl.y += pl.vy * dt;
        const floor = gy(pl.g, pl.x);
        if (pl.y >= floor) { pl.y = floor; pl.air = false; fx.puff(pl.x, floor, 4, '#ffd8b0', 40, 0.3, 4); }
      } else {
        if (ax) { pl.x = clamp(pl.x + ax * 150 * dt, G[pl.g].x0 + 8, G[pl.g].x1 - 8); pl.face = ax; pl.walk += dt * 10; }
        pl.y = gy(pl.g, pl.x);
        if (ay < 0) { const l = ladderAt(pl.g, pl.x, true); if (l) { pl.climb = l; pl.x = l.x; } }
        else if (ay > 0) { const l = ladderAt(pl.g, pl.x, false); if (l) { pl.climb = l; pl.x = l.x; pl.y += 2; } }
        if ((input.pressed('a') || input.pointer.pressed) && !pl.climb) { pl.air = true; pl.vy = -360; pl.jumpVx = ax * 150; sfx.jump(); }
      }

      // pulse pickups
      for (const p of pulses) if (!p.taken && p.g === pl.g && !pl.climb && Math.abs(p.x - pl.x) < 14) {
        p.taken = true; pulseT = 7; sfx.power(); rings.add(p.x, gy(p.g, p.x) - 12, C.cyan, 60, 0.4, 3); pops.add(p.x, gy(p.g, p.x) - 30, 'PULSE', C.cyan, 11);
      }

      // goal
      if (pl.g === 5 && Math.abs(pl.x - BEACON_X) < 18 && !pl.air) {
        state = 'win'; stateT = 0; sfx.levelUp(); api.flash('#4dff8a', 0.3); rings.add(BEACON_X, gy(5, BEACON_X) - 20, C.green, 160, 0.7, 5);
        api.addScore(1000);
        return;
      }

      // ── overseer throws cores ──
      throwT -= dt;
      if (throwT <= 0.4 && throwAnim === 0) throwAnim = 0.4;
      if (throwAnim > 0) { throwAnim -= dt; if (throwAnim <= 0) throwAnim = 0; }
      if (throwT <= 0) {
        const blue = level >= 2 && api.rnd() < 0.15 + level * 0.03;
        cores.push({ x: 48, y: gy(5, 48), g: 5, vx: rollSpeed() * (blue ? 1.35 : 1), vy: 0, st: 'roll', lx: 0, spin: 0, blue, jumped: false, skip: 0 });
        throwT = Math.max(1.1, 3.1 - level * 0.28) * (0.7 + api.rnd() * 0.6);
        sfx.whoosh();
      }

      // ── cores ──
      for (const c of cores) {
        c.spin += (c.vx || 60) * dt / 10;
        if (c.st === 'roll') {
          const dir = dirOf(c.g);
          c.vx = Math.abs(c.vx) * dir;
          const nx = c.x + c.vx * dt;
          c.skip = Math.max(0, c.skip - dt);
          // ladder decision when crossing a ladder top
          if (c.g > 0 && !c.skip) for (const l of L) {
            if (l.g + 1 !== c.g) continue;
            if ((c.x - l.x) * (nx - l.x) <= 0) {
              const playerBelow = pl.g < c.g && Math.abs(pl.x - l.x) < 140;
              const chance = Math.min(0.75, 0.22 + level * 0.05 + (playerBelow ? 0.3 : 0));
              if (api.rnd() < chance) { c.st = 'ladder'; c.lx = l.x; c.x = l.x; }
              c.skip = 0.3;
              break;
            }
          }
          if (c.st === 'roll') {
            c.x = nx;
            const r = G[c.g];
            if (c.x < r.x0 - 4 || c.x > r.x1 + 4) {
              if (c.g === 0) { c.y = 9999; continue; }
              c.st = 'fall'; c.vy = 40;
            } else c.y = gy(c.g, c.x);
          }
        } else if (c.st === 'ladder') {
          c.y += 120 * dt;
          const bot = gy(c.g - 1, c.lx);
          if (c.y >= bot) { c.g--; c.y = bot; c.st = 'roll'; c.skip = 0.4; sfx.thud(); }
        } else {
          c.vy += 1200 * dt; c.y += c.vy * dt; c.x += c.vx * 0.4 * dt;
          const ng = c.g - 1;
          if (ng >= 0 && c.x >= G[ng].x0 && c.x <= G[ng].x1 && c.y >= gy(ng, c.x)) { c.g = ng; c.y = gy(ng, c.x); c.st = 'roll'; sfx.thud(); fx.puff(c.x, c.y, 4, '#ffb070', 50, 0.4, 5); }
          if (c.y > h + 40) c.y = 9999;
        }
        // furnace at bottom-left
        if (c.g === 0 && c.x < 20 && c.st === 'roll') { c.y = 9999; fx.burst(14, 640, 10, C.orange, 120, 0.5, 3); }
        if (c.y > 9000) continue;
        // vs player
        const py = pl.y - 13;
        const dx = c.x - pl.x, dy = (c.y - 11) - py;
        if (Math.abs(dx) < 15 && Math.abs(dy) < 20) {
          if (pulseT > 0) {
            api.addScore(300); pops.add(c.x, c.y - 30, 300, C.cyan, 12); c.y = 9999;
            fx.burst(c.x, py, 24, c.blue ? C.blue : C.orange, 220, 0.6, 3); rings.add(c.x, py, C.cyan, 50, 0.3, 3); sfx.hit(); api.hitstop(0.05);
            continue;
          }
          die(); return;
        }
        if (pl.air && !c.jumped && Math.abs(dx) < 16 && c.y > pl.y && c.y - pl.y < 70 && c.g === pl.g) {
          c.jumped = true; api.addScore(100); pops.add(pl.x, pl.y - 34, 100, C.yellow, 11); sfx.coin();
        }
      }
      cores = cores.filter(c => c.y < 9000);
      const danger = cores.filter(c => Math.abs(c.y - pl.y) < 120).length;
      api.intensity(Math.min(1, 0.4 + danger * 0.12 + (bonus < 1500 ? 0.2 : 0)));
    },

    render(g) {
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#090414'); grd.addColorStop(1, '#170612');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      // city silhouette
      g.fillStyle = '#12081e';
      for (let i = 0; i < 16; i++) { const bx = i * 38, bh = 60 + ((i * 53) % 140); g.fillRect(bx, h - bh - 40, 30, bh); }

      // furnace
      g.fillStyle = '#2a0a06'; g.fillRect(0, 620, 30, 50);
      for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? C.orange : C.yellow; const fh = 10 + Math.sin(t * 14 + i) * 6; g.fillRect(4 + i * 6, 640 - fh, 5, fh); }

      // ladders
      for (const l of L) {
        const top = gy(l.g + 1, l.x), bot = gy(l.g, l.x);
        g.strokeStyle = l.broken ? 'rgba(94,242,255,0.35)' : C.cyan; g.lineWidth = 2;
        g.beginPath();
        if (l.broken) { const mid = (top + bot) / 2; g.moveTo(l.x - 8, top); g.lineTo(l.x - 8, mid - 14); g.moveTo(l.x + 8, top); g.lineTo(l.x + 8, mid - 14); g.moveTo(l.x - 8, mid + 14); g.lineTo(l.x - 8, bot); g.moveTo(l.x + 8, mid + 14); g.lineTo(l.x + 8, bot); }
        else { g.moveTo(l.x - 8, top); g.lineTo(l.x - 8, bot); g.moveTo(l.x + 8, top); g.lineTo(l.x + 8, bot); }
        for (let y = top + 8; y < bot - 2; y += 10) if (!l.broken || Math.abs(y - (top + bot) / 2) > 14) { g.moveTo(l.x - 8, y); g.lineTo(l.x + 8, y); }
        g.stroke();
      }
      // girders
      for (const r of G) {
        const ang = Math.atan2(r.y1 - r.y0, r.x1 - r.x0), len = Math.hypot(r.x1 - r.x0, r.y1 - r.y0);
        g.save(); g.translate(r.x0, r.y0); g.rotate(ang);
        g.fillStyle = '#ff3d6e'; g.fillRect(0, 0, len, 3); g.fillRect(0, 9, len, 3);
        g.strokeStyle = '#ff3d6e'; g.lineWidth = 1.5; g.beginPath();
        for (let x = 0; x < len; x += 12) { g.moveTo(x, 3); g.lineTo(x + 6, 9); g.lineTo(x + 12, 3); }
        g.stroke();
        g.restore();
      }
      // beacon
      const by = gy(5, BEACON_X);
      g.fillStyle = C.green; g.fillRect(BEACON_X - 3, by - 34, 6, 34);
      g.globalAlpha = 0.5 + 0.5 * Math.sin(t * 5); g.beginPath(); g.arc(BEACON_X, by - 38, 7, 0, 6.283); g.fill(); g.globalAlpha = 1;
      g.fillStyle = 'rgba(77,255,138,0.08)'; g.beginPath(); g.moveTo(BEACON_X, by - 38); g.lineTo(BEACON_X - 60, 0); g.lineTo(BEACON_X + 60, 0); g.fill();

      // overseer
      const ox = 28, oy = gy(5, 28);
      g.fillStyle = '#a78bfa'; g.fillRect(ox - 18, oy - 42, 36, 36);
      g.fillStyle = '#ffffff'; g.fillRect(ox - 10, oy - 34, 8, 8); g.fillRect(ox + 2, oy - 34, 8, 8);
      g.fillStyle = C.red; g.fillRect(ox - 8 + Math.sin(t * 3) * 2, oy - 32, 4, 4); g.fillRect(ox + 4 + Math.sin(t * 3) * 2, oy - 32, 4, 4);
      g.fillStyle = '#a78bfa'; const arm = throwAnim > 0 ? -18 : 0; g.fillRect(ox + 18, oy - 30 + arm, 10, 6);

      // pulses
      for (const p of pulses) if (!p.taken) {
        const y = gy(p.g, p.x) - 16 + Math.sin(t * 4) * 3;
        g.strokeStyle = C.cyan; g.lineWidth = 2; g.beginPath(); g.arc(p.x, y, 8, 0, 6.283); g.stroke();
        g.fillStyle = C.cyan; g.fillRect(p.x - 2, y - 5, 4, 10); g.fillRect(p.x - 5, y - 2, 10, 4);
      }

      // cores
      for (const c of cores) {
        const y = c.y - 11;
        g.fillStyle = c.blue ? C.blue : C.orange; g.beginPath(); g.arc(c.x, y, 11, 0, 6.283); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2; g.beginPath();
        g.moveTo(c.x + Math.cos(c.spin) * 9, y + Math.sin(c.spin) * 9); g.lineTo(c.x - Math.cos(c.spin) * 9, y - Math.sin(c.spin) * 9); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(c.x - 5, y - 7, 3, 3);
      }

      // player
      if (state !== 'dead' || Math.floor(stateT * 10) % 2 === 0) {
        const rows = pl.climb ? CLIMB : RUN[Math.floor(pl.walk) % 2];
        const s = 3, x0 = pl.x - 12, y0 = pl.y - 24;
        g.save();
        if (!pl.climb && pl.face < 0) { g.translate(pl.x * 2, 0); g.scale(-1, 1); }
        g.fillStyle = pulseT > 0 ? (Math.floor(t * 12) % 2 ? C.cyan : '#ffffff') : C.yellow;
        rows.forEach((r, j) => { for (let i = 0; i < 8; i++) if (r[i] === '#') g.fillRect(x0 + i * s + 3, y0 + j * s, s, s); });
        g.restore();
        if (pulseT > 0) { g.strokeStyle = `rgba(94,242,255,${0.4 + 0.3 * Math.sin(t * 20)})`; g.lineWidth = 2; g.beginPath(); g.arc(pl.x, pl.y - 12, 20, 0, 6.283); g.stroke(); }
      }
      fx.render(g); rings.render(g); pops.render(g);

      // HUD
      text(g, `LEVEL ${level}`, 14, 14, { size: 9, color: C.dim });
      text(g, 'BONUS', w - 14, 12, { size: 7, color: C.dim, align: 'right' });
      text(g, bonus, w - 14, 24, { size: 12, color: bonus < 1500 ? C.red : C.yellow, align: 'right' });
      for (let i = 0; i < lives; i++) { g.fillStyle = C.yellow; g.fillRect(14 + i * 16, 30, 10, 10); }
      if (pulseT > 0) { g.fillStyle = 'rgba(94,242,255,0.2)'; g.fillRect(w / 2 - 50, 14, 100, 5); g.fillStyle = C.cyan; g.fillRect(w / 2 - 50, 14, 100 * pulseT / 7, 5); }
      if (state === 'win') text(g, 'BEACON REACHED', w / 2, h / 2 - 40, { size: 16, align: 'center', color: C.green, shadow: true });
      if (state === 'over') text(g, 'GAME OVER', w / 2, h / 2 - 40, { size: 16, align: 'center', color: C.red, shadow: true });
      vignetteSoft(g, w, h, 0.4);
    },
  };
};

export default tower;
