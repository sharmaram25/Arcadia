import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, clamp, roundRect, text, vignetteSoft } from '../core/draw';

// Lane-crossing: five road lanes, five river lanes with logs and diving turtle
// groups, five home bays (with the odd bonus fly), a per-life timer, furthest-
// row scoring and level speed-ups. Hops are tweened; you ride what you land on.

const CS = 40, COLS = 13, TOP = 40;
const ROW_HOME = 0, ROW_START = 12;
const LIFE_TIME = 30;
const BAYS = [52, 156, 260, 364, 468];

type Kind = 'log' | 'turtle' | 'car' | 'truck' | 'dozer' | 'racer';
interface Lane { row: number; kind: Kind; speed: number; len: number; gap: number; col: string; dive?: boolean }
interface Obj { x: number; w: number; phase: number }

const LANES: Lane[] = [
  { row: 1, kind: 'log', speed: 55, len: 3, gap: 2.4, col: '#a0663a' },
  { row: 2, kind: 'turtle', speed: -70, len: 2, gap: 2, col: '#ff6a5a', dive: true },
  { row: 3, kind: 'log', speed: 110, len: 5, gap: 3.2, col: '#8a5632' },
  { row: 4, kind: 'log', speed: 75, len: 2, gap: 2.2, col: '#b5743f' },
  { row: 5, kind: 'turtle', speed: -55, len: 3, gap: 2.2, col: '#ff6a5a', dive: true },
  { row: 7, kind: 'truck', speed: -60, len: 2, gap: 3.5, col: '#ffd23f' },
  { row: 8, kind: 'racer', speed: 150, len: 1, gap: 5, col: '#ff4fa3' },
  { row: 9, kind: 'car', speed: -80, len: 1, gap: 2.6, col: '#5ef2ff' },
  { row: 10, kind: 'dozer', speed: 45, len: 1, gap: 3, col: '#ff8a3d' },
  { row: 11, kind: 'car', speed: -95, len: 1, gap: 3.2, col: '#a78bfa' },
];

const river: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const fx = new Particles(400, 300);
  const rings = new Rings();
  const pops = new Popups();
  let level = 1, lives = 3, nextLife = 10000, levelsCleared = 0;
  let objs: Obj[][] = [];
  const bays = [false, false, false, false, false];
  let fly: { bay: number; t: number } | null = null, flyT = 6;
  const p = { x: 6 * CS + CS / 2, row: ROW_START, fromX: 0, fromRow: 0, hopT: 0, face: 0, best: ROW_START };
  let timer = LIFE_TIME, state: 'play' | 'dead' | 'bay' | 'clear' | 'over' = 'play', stateT = 0, deathKind = '', t = 0;

  const speedK = () => 1 + (level - 1) * 0.16;
  const rowY = (r: number) => TOP + r * CS;

  const build = () => {
    objs = LANES.map(L => {
      const arr: Obj[] = [];
      const span = w + 200;
      const unit = (L.len + L.gap) * CS;
      const n = Math.ceil(span / unit) + 1;
      const off = api.rnd() * unit;
      for (let i = 0; i < n; i++) arr.push({ x: -100 + i * unit + off, w: L.len * CS - 6, phase: api.rnd() * 10 });
      return arr;
    });
  };
  build();

  const resetPlayer = () => {
    Object.assign(p, { x: 6 * CS + CS / 2, row: ROW_START, hopT: 0, face: 0, best: ROW_START });
    timer = Math.max(18, LIFE_TIME - (level - 1) * 2);
    state = 'play';
  };

  const laneAt = (row: number) => LANES.findIndex(L => L.row === row);
  const submerged = (o: Obj, L: Lane) => {
    if (!L.dive) return false;
    const c = (t * 0.5 + o.phase) % 6; // 0..6s cycle: dive for 1.2s
    return c > 4.3 && c < 5.5;
  };
  const diveWarn = (o: Obj, L: Lane) => { if (!L.dive) return 0; const c = (t * 0.5 + o.phase) % 6; return c > 3.6 && c < 4.3 ? 1 : c >= 4.3 && c < 5.5 ? 2 : 0; };

  const die = (kind: string) => {
    state = 'dead'; stateT = 0; deathKind = kind; lives--;
    const y = rowY(p.row) + CS / 2;
    if (kind === 'splash') { fx.puff(p.x, y, 14, '#7fd8ff', 90, 0.8, 8); rings.add(p.x, y, '#7fd8ff', 40, 0.6, 3); sfx.whoosh(); sfx.lose(); }
    else { fx.burst(p.x, y, 30, C.green, 220, 0.8, 3); sfx.hit(); sfx.lose(); api.shake(10); api.hitstop(0.08); }
  };

  const hop = (dc: number, dr: number) => {
    if (p.hopT > 0) return;
    const nr = clamp(p.row + dr, ROW_HOME, ROW_START);
    const nx = clamp(p.x + dc * CS, CS / 2, w - CS / 2);
    if (nr === p.row && nx === p.x) return;
    p.fromX = p.x; p.fromRow = p.row; p.x = nx; p.row = nr; p.hopT = 0.11;
    p.face = dr < 0 ? 0 : dr > 0 ? 2 : dc < 0 ? 3 : 1;
    sfx.jump();
    if (nr < p.best) { p.best = nr; api.addScore(10); }
  };

  const landHome = () => {
    const i = BAYS.findIndex(bx => Math.abs(bx - p.x) < 22);
    if (i < 0 || bays[i]) { die('wall'); return; }
    bays[i] = true;
    const tb = Math.floor(timer) * 10;
    let pts = 50 + tb;
    if (fly && fly.bay === i) { pts += 200; pops.add(BAYS[i], rowY(0) + 10, '+200 FLY', C.yellow, 11); fly = null; }
    api.addScore(pts);
    pops.add(BAYS[i], rowY(0) + 30, `+${pts}`, C.green, 13);
    rings.add(BAYS[i], rowY(0) + CS / 2, C.green, 50, 0.5, 3);
    sfx.coin();
    if (bays.every(Boolean)) {
      state = 'clear'; stateT = 0; levelsCleared++;
      api.addScore(1000 * level); sfx.levelUp(); api.flash('#4dff8a', 0.25);
    } else { state = 'bay'; stateT = 0; }
  };

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      // world always moves
      const k = speedK();
      LANES.forEach((L, li) => {
        const span = objs[li].length * (L.len + L.gap) * CS;
        for (const o of objs[li]) {
          o.x += L.speed * k * dt;
          if (L.speed > 0 && o.x > w + 100) o.x -= span;
          if (L.speed < 0 && o.x + o.w < -100) o.x += span;
        }
      });
      flyT -= dt;
      if (!fly && flyT <= 0) { const free = bays.map((b, i) => (b ? -1 : i)).filter(i => i >= 0); if (free.length) fly = { bay: api.pick(free), t: 5 }; flyT = 8 + api.rnd() * 6; }
      if (fly && (fly.t -= dt) <= 0) fly = null;

      if (state === 'over') { stateT += dt; if (stateT > 1.2) api.gameOver({ message: `Level ${level}`, stats: { levels: levelsCleared } }); return; }
      if (state === 'dead') { stateT += dt; if (stateT > 1.3) { if (lives <= 0) { state = 'over'; stateT = 0; } else resetPlayer(); } return; }
      if (state === 'bay') { stateT += dt; if (stateT > 0.6) resetPlayer(); return; }
      if (state === 'clear') { stateT += dt; if (stateT > 2) { level++; bays.fill(false); build(); resetPlayer(); } return; }

      if (input.pressed('up')) hop(0, -1);
      else if (input.pressed('down')) hop(0, 1);
      else if (input.pressed('left')) hop(-1, 0);
      else if (input.pressed('right')) hop(1, 0);
      else if (input.pointer.pressed) { // tap relative to the hopper
        const dx = input.pointer.x - p.x, dy = input.pointer.y - (rowY(p.row) + CS / 2);
        if (Math.abs(dx) > Math.abs(dy)) hop(Math.sign(dx), 0); else hop(0, Math.sign(dy));
      }

      timer -= dt;
      if (timer <= 0) { die('time'); return; }
      if (p.hopT > 0) { p.hopT -= dt; if (p.hopT <= 0 && p.row === ROW_HOME) landHome(); return; }

      // ride / collide
      const li = laneAt(p.row);
      if (li >= 0) {
        const L = LANES[li];
        const water = L.row <= 5;
        let on: Obj | null = null;
        for (const o of objs[li]) {
          const inside = p.x > o.x + 4 && p.x < o.x + o.w - 4;
          const hitbox = p.x + 12 > o.x + 4 && p.x - 12 < o.x + o.w - 4;
          if (water ? inside : hitbox) { on = o; break; }
        }
        if (water) {
          if (!on || submerged(on, L)) { die('splash'); return; }
          p.x += L.speed * k * dt;
          if (p.x < 8 || p.x > w - 8) { die('splash'); return; }
        } else if (on) { die('squash'); return; }
      }

      if (api.score >= nextLife) { lives++; nextLife += 10000; sfx.power(); pops.add(p.x, rowY(p.row), '1UP', C.green, 12); }
      api.intensity(0.4 + (1 - p.row / ROW_START) * 0.35 + (timer < 8 ? 0.25 : 0));
    },

    render(g) {
      g.fillStyle = '#05060c'; g.fillRect(0, 0, w, h);
      // river
      g.fillStyle = '#0a1f44'; g.fillRect(0, rowY(1), w, CS * 5);
      g.strokeStyle = 'rgba(127,216,255,0.12)'; g.lineWidth = 2; g.beginPath();
      for (let r = 1; r <= 5; r++) for (let x = -40; x < w + 40; x += 34) {
        const xx = x + ((t * 20 * (r % 2 ? 1 : -1)) % 34), yy = rowY(r) + 14 + (x % 3) * 6;
        g.moveTo(xx, yy); g.lineTo(xx + 12, yy);
      }
      g.stroke();
      // home bank with bays
      g.fillStyle = '#0f3a24'; g.fillRect(0, rowY(0), w, CS);
      for (let i = 0; i < 5; i++) {
        g.fillStyle = '#0a1f44'; g.fillRect(BAYS[i] - 24, rowY(0) + 6, 48, CS - 6);
        if (bays[i]) { drawHopper(g, BAYS[i], rowY(0) + CS / 2 + 2, 0, 0.9); }
        if (fly && fly.bay === i) { g.fillStyle = C.yellow; g.beginPath(); g.arc(BAYS[i], rowY(0) + CS / 2 + 3, 4, 0, 6.283); g.fill(); g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(BAYS[i] - 7 + Math.sin(t * 40) * 2, rowY(0) + CS / 2 - 2, 5, 2); g.fillRect(BAYS[i] + 2 - Math.sin(t * 40) * 2, rowY(0) + CS / 2 - 2, 5, 2); }
      }
      // median + start
      const verge = (r: number) => { g.fillStyle = '#1a1033'; g.fillRect(0, rowY(r), w, CS); g.fillStyle = 'rgba(167,139,250,0.25)'; for (let x = 0; x < w; x += 20) g.fillRect(x + 4, rowY(r) + 4, 8, 2); };
      verge(6); verge(ROW_START);
      // road
      g.fillStyle = '#0c0c14'; g.fillRect(0, rowY(7), w, CS * 5);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      for (let r = 8; r <= 11; r++) for (let x = 0; x < w; x += 40) g.fillRect(x + 8, rowY(r) - 1, 20, 2);

      // lane objects
      LANES.forEach((L, li) => {
        for (const o of objs[li]) {
          const y = rowY(L.row);
          if (L.kind === 'log') {
            g.fillStyle = L.col; roundRect(g, o.x, y + 6, o.w, CS - 12, 10); g.fill();
            g.fillStyle = 'rgba(0,0,0,0.25)'; for (let x = o.x + 18; x < o.x + o.w - 10; x += 26) g.fillRect(x, y + 10, 2, CS - 20);
            g.fillStyle = 'rgba(255,220,180,0.25)'; g.fillRect(o.x + 8, y + 8, o.w - 16, 3);
          } else if (L.kind === 'turtle') {
            const warn = diveWarn(o, L);
            const n = Math.round((o.w + 6) / CS);
            for (let i = 0; i < n; i++) {
              const cx = o.x + i * CS + CS / 2 - 3, cy = y + CS / 2;
              if (warn === 2) { g.strokeStyle = 'rgba(255,106,90,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 10, 0, 6.283); g.stroke(); continue; }
              g.globalAlpha = warn === 1 && Math.floor(t * 10) % 2 ? 0.4 : 1;
              g.fillStyle = L.col; g.beginPath(); g.arc(cx, cy, 14, 0, 6.283); g.fill();
              g.fillStyle = '#b8382c'; g.beginPath(); g.arc(cx, cy, 8, 0, 6.283); g.fill();
              g.fillStyle = L.col; g.fillRect(cx + (L.speed < 0 ? -20 : 14), cy - 3, 6, 6);
              g.globalAlpha = 1;
            }
          } else {
            const y0 = y + 7, hh = CS - 14;
            g.fillStyle = L.col; roundRect(g, o.x, y0, o.w, hh, 5); g.fill();
            g.fillStyle = 'rgba(0,0,0,0.35)';
            if (L.kind === 'truck') g.fillRect(o.x + (L.speed < 0 ? 22 : o.w - 26), y0 + 3, 4, hh - 6);
            else g.fillRect(o.x + o.w * 0.3, y0 + 4, o.w * 0.4, hh - 8);
            const front = L.speed > 0 ? o.x + o.w - 3 : o.x;
            g.fillStyle = '#fffbe0'; g.fillRect(front, y0 + 3, 3, 4); g.fillRect(front, y0 + hh - 7, 3, 4);
            g.fillStyle = 'rgba(255,251,224,0.12)'; g.beginPath(); const dirx = L.speed > 0 ? 1 : -1; g.moveTo(front, y0 + 2); g.lineTo(front + dirx * 40, y0 - 6); g.lineTo(front + dirx * 40, y0 + hh + 6); g.lineTo(front, y0 + hh - 2); g.fill();
            if (L.kind === 'racer') { g.fillStyle = 'rgba(255,79,163,0.3)'; g.fillRect(o.x - dirx * 18, y0 + 6, 18, hh - 12); }
          }
        }
      });

      // hopper
      if (state === 'play' || state === 'bay' || (state === 'dead' && Math.floor(stateT * 10) % 2 === 0 && deathKind !== 'splash')) {
        let x = p.x, y = rowY(p.row) + CS / 2, s = 1;
        if (p.hopT > 0) { const k = 1 - p.hopT / 0.11; x = p.fromX + (p.x - p.fromX) * k; y = rowY(p.fromRow) + CS / 2 + (p.row - p.fromRow) * CS * k; s = 1 + Math.sin(k * Math.PI) * 0.25; }
        if (state === 'dead' && deathKind === 'squash') s = 0.8;
        drawHopper(g, x, y, p.face, s);
      }
      fx.render(g); rings.render(g); pops.render(g);

      // HUD
      text(g, `LEVEL ${level}`, 12, 14, { size: 9, color: C.dim });
      for (let i = 0; i < lives; i++) drawHopper(g, w - 20 - i * 22, 19, 0, 0.5);
      const tf = Math.max(0, timer / LIFE_TIME);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(12, h - 22, w - 24, 8);
      g.fillStyle = tf < 0.25 ? (Math.floor(t * 6) % 2 ? C.red : C.orange) : C.green; g.fillRect(12, h - 22, (w - 24) * tf, 8);
      text(g, 'TIME', 12, h - 36, { size: 7, color: C.dim });
      if (state === 'clear') text(g, 'ALL HOME!', w / 2, rowY(6) + 12, { size: 14, align: 'center', color: C.green, shadow: true });
      if (state === 'over') text(g, 'GAME OVER', w / 2, rowY(6) + 12, { size: 14, align: 'center', color: C.red, shadow: true });
      vignetteSoft(g, w, h, 0.35);
    },
  };
};

/** Our hero: a little hopping bot. face: 0 up, 1 right, 2 down, 3 left. */
function drawHopper(g: CanvasRenderingContext2D, x: number, y: number, face: number, s: number) {
  g.save(); g.translate(x, y); g.rotate(face * Math.PI / 2); g.scale(s, s);
  g.fillStyle = '#2bd66a';
  g.fillRect(-13, -2, 6, 12); g.fillRect(7, -2, 6, 12);      // legs
  g.fillRect(-15, 8, 9, 4); g.fillRect(6, 8, 9, 4);           // feet
  roundRect(g, -10, -11, 20, 20, 7); g.fill();
  g.fillStyle = '#9dffbf'; g.fillRect(-6, -7, 12, 3);
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(-5, -11, 4, 0, 6.283); g.arc(5, -11, 4, 0, 6.283); g.fill();
  g.fillStyle = '#0a1f10'; g.fillRect(-6, -13, 2.5, 3); g.fillRect(4, -13, 2.5, 3);
  g.restore();
}

export default river;
