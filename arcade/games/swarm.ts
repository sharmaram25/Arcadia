import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, clamp, text, vignetteSoft } from '../core/draw';

// Segmented-swarm shooter. Every segment you hit becomes a crystal and splits
// the swarm (the follower becomes a new head). A spider zig-zags through your
// zone, fleas seed crystals when your zone is too clear.

const CS = 20;

interface Seg { cx: number; cy: number; px: number; py: number; dir: number; vdir: number; head: boolean; alive: boolean }

const swarm: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const COLS = Math.floor(w / CS), ROWS = Math.floor((h - 30) / CS);
  const ZONE = ROWS - 6;
  const OY = 24;
  const crystals = new Uint8Array(COLS * ROWS); // hp 0..4
  const fx = new Particles(600, 200);
  const rings = new Rings();
  const pops = new Popups();
  let segs: Seg[] = [];
  let acc = 0, wave = 0, lives = 3, nextLife = 12000;
  const pl = { x: w / 2, y: OY + (ROWS - 2) * CS, alive: true, respawn: 0 };
  let shot: { x: number; y: number } | null = null;
  let spider: { x: number; y: number; vx: number; vy: number; t: number } | null = null, spiderT = 6;
  let flea: { x: number; y: number } | null = null;
  let state: 'play' | 'dead' | 'over' = 'play', stateT = 0, t = 0, waveT = 0;

  for (let i = 0; i < 38; i++) { const x = api.rndInt(0, COLS - 1), y = api.rndInt(2, ZONE - 1); crystals[y * COLS + x] = 4; }

  const startWave = () => {
    wave++;
    segs = [];
    const len = Math.min(10 + wave, 16);
    for (let i = 0; i < len; i++) segs.push({ cx: COLS - 1 + i, cy: 0, px: COLS - 1 + i, py: 0, dir: -1, vdir: 1, head: i === 0, alive: true });
    // extra lone heads on later waves
    for (let k = 0; k < Math.min(wave - 1, 4); k++) { const x = api.rndInt(2, COLS - 3); segs.push({ cx: x, cy: 0, px: x, py: 0, dir: api.rnd() < 0.5 ? 1 : -1, vdir: 1, head: true, alive: true }); }
    acc = 0; waveT = 1.4;
  };
  startWave();

  const rate = () => Math.min(22, 11 + wave * 1.4);
  const crys = (x: number, y: number) => (x >= 0 && x < COLS && y >= 0 && y < ROWS ? crystals[y * COLS + x] : 0);

  const tick = () => {
    for (const s of segs) {
      if (!s.alive) continue;
      s.px = s.cx; s.py = s.cy;
      // segments queued off-screen to the right enter one by one
      if (s.cx >= COLS) { s.cx--; continue; }
      const nx = s.cx + s.dir;
      if (nx < 0 || nx >= COLS || crys(nx, s.cy)) {
        s.dir = -s.dir;
        let ny = s.cy + s.vdir;
        if (ny >= ROWS) { s.vdir = -1; ny = ROWS - 2; }
        if (ny < ZONE && s.vdir < 0) { s.vdir = 1; ny = s.cy + 1; }
        s.cy = ny;
      } else s.cx = nx;
    }
  };

  const killPlayer = () => {
    pl.alive = false; pl.respawn = 1.6; lives--;
    sfx.bigBoom(); api.shake(14); api.flash('#ff4757', 0.35); api.hitstop(0.1);
    fx.burst(pl.x, pl.y, 50, C.green, 240, 1.1, 3); rings.add(pl.x, pl.y, C.red, 90, 0.5, 4);
    shot = null; spider = null; flea = null;
    if (lives <= 0) { state = 'over'; stateT = 0; return; }
    // heal damaged crystals (bonus) and send the swarm back to the top
    let healed = 0;
    for (let i = 0; i < crystals.length; i++) if (crystals[i] && crystals[i] < 4) { crystals[i] = 4; healed++; }
    api.addScore(healed * 5);
    const alive = segs.filter(s => s.alive);
    alive.forEach((s, i) => { s.cx = s.px = COLS + i; s.cy = s.py = 0; s.dir = -1; s.vdir = 1; s.head = i === 0; });
    state = 'dead'; stateT = 0;
  };

  const segPos = (s: Seg) => { const k = Math.min(1, acc); return [((s.px + (s.cx - s.px) * k) + 0.5) * CS, OY + ((s.py + (s.cy - s.py) * k) + 0.5) * CS] as const; };

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      waveT = Math.max(0, waveT - dt);
      if (state === 'over') { stateT += dt; if (stateT > 1.4) api.gameOver({ message: `Wave ${wave}`, stats: { wave } }); return; }
      if (state === 'dead') { stateT += dt; if (stateT > 1.6) { state = 'play'; pl.alive = true; pl.x = w / 2; pl.y = OY + (ROWS - 2) * CS; } return; }

      // player (free movement inside the zone; crystals block)
      const ax = input.axisX(), ay = input.axisY();
      const tryMove = (nx: number, ny: number) => {
        const cx = Math.floor(nx / CS), cy = Math.floor((ny - OY) / CS);
        if (crys(cx, cy)) return false;
        pl.x = nx; pl.y = ny; return true;
      };
      const minY = OY + ZONE * CS + 8, maxY = OY + ROWS * CS - 8;
      if (input.pointer.down) { const dx = input.pointer.x - pl.x, dy = input.pointer.y - pl.y; tryMove(clamp(pl.x + clamp(dx * 10, -300, 300) * dt, 8, w - 8), clamp(pl.y + clamp(dy * 10, -300, 300) * dt, minY, maxY)); }
      tryMove(clamp(pl.x + ax * 290 * dt, 8, w - 8), pl.y);
      tryMove(pl.x, clamp(pl.y + ay * 290 * dt, minY, maxY));

      // auto-repeat single shot
      if (!shot && (input.down('a') || input.pointer.down)) { shot = { x: pl.x, y: pl.y - 12 }; sfx.laser(); }
      if (shot) {
        shot.y -= 980 * dt;
        const cx = Math.floor(shot.x / CS), cy = Math.floor((shot.y - OY) / CS);
        if (shot.y < OY) shot = null;
        else if (crys(cx, cy)) {
          const i = cy * COLS + cx;
          crystals[i]--;
          fx.sparks(shot.x, shot.y, 4, C.purple, 140, 0.25);
          if (!crystals[i]) { api.addScore(1); fx.burst((cx + 0.5) * CS, OY + (cy + 0.5) * CS, 8, C.purple, 120, 0.4, 2); sfx.tick(); } else sfx.tick();
          shot = null;
        }
      }

      // swarm stepping
      acc += dt * rate();
      while (acc >= 1) { acc -= 1; tick(); }
      // shot vs segments
      if (shot) for (let i = 0; i < segs.length; i++) {
        const s = segs[i]; if (!s.alive || s.cx >= COLS) continue;
        const [x, y] = segPos(s);
        if (Math.abs(x - shot.x) < 11 && Math.abs(y - shot.y) < 12) {
          s.alive = false;
          api.addScore(s.head ? 100 : 10);
          const ccx = clamp(s.cx, 0, COLS - 1), ccy = clamp(s.cy, 0, ROWS - 1);
          crystals[ccy * COLS + ccx] = 4;
          const nxt = segs[i + 1];
          if (nxt && nxt.alive && !nxt.head) nxt.head = true;
          fx.burst(x, y, s.head ? 22 : 12, s.head ? C.yellow : C.green, 200, 0.5, 3);
          if (s.head) { api.hitstop(0.04); rings.add(x, y, C.yellow, 40, 0.3, 3); pops.add(x, y - 12, 100, C.yellow, 11); }
          sfx.hit();
          shot = null; break;
        }
      }

      // spider
      spiderT -= dt;
      if (!spider && spiderT <= 0) {
        const left = api.rnd() < 0.5;
        spider = { x: left ? -20 : w + 20, y: OY + (ZONE + 2) * CS, vx: (left ? 1 : -1) * (110 + wave * 8), vy: 160, t: 0 };
        spiderT = 7 + api.rnd() * 5;
      }
      if (spider) {
        spider.t += dt;
        spider.x += spider.vx * dt; spider.y += spider.vy * dt;
        if (spider.y < OY + (ZONE - 1) * CS || spider.y > OY + ROWS * CS - 12) { spider.vy = -spider.vy; spider.y = clamp(spider.y, OY + (ZONE - 1) * CS, OY + ROWS * CS - 12); }
        if (api.rnd() < dt * 1.2) spider.vy = (api.rnd() < 0.5 ? -1 : 1) * (120 + api.rnd() * 120);
        const cx = Math.floor(spider.x / CS), cy = Math.floor((spider.y - OY) / CS);
        if (crys(cx, cy) && api.rnd() < dt * 4) crystals[cy * COLS + cx] = 0; // it eats crystals
        if (spider.x < -40 || spider.x > w + 40) spider = null;
        else if (shot && Math.abs(shot.x - spider.x) < 16 && Math.abs(shot.y - spider.y) < 12) {
          const d = Math.abs(spider.y - pl.y), pts = d < 50 ? 900 : d < 100 ? 600 : 300;
          api.addScore(pts); pops.add(spider.x, spider.y - 16, pts, C.pink, 13);
          fx.burst(spider.x, spider.y, 30, C.pink, 220, 0.6, 3); rings.add(spider.x, spider.y, C.pink, 60, 0.35, 3);
          sfx.boom(); api.hitstop(0.05); spider = null; shot = null;
        } else if (pl.alive && Math.abs(spider.x - pl.x) < 18 && Math.abs(spider.y - pl.y) < 14) { killPlayer(); return; }
      }

      // flea: drops when the zone is too clear
      if (!flea && wave >= 2) {
        let inZone = 0; for (let y = ZONE; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (crystals[y * COLS + x]) inZone++;
        if (inZone < 5 && api.rnd() < dt * 0.6) flea = { x: (api.rndInt(0, COLS - 1) + 0.5) * CS, y: OY };
      }
      if (flea) {
        const pcy = Math.floor((flea.y - OY) / CS);
        flea.y += (260 + wave * 10) * dt;
        const ncy = Math.floor((flea.y - OY) / CS);
        if (ncy !== pcy && ncy < ROWS - 1 && api.rnd() < 0.3) crystals[ncy * COLS + Math.floor(flea.x / CS)] = 4;
        if (shot && Math.abs(shot.x - flea.x) < 12 && Math.abs(shot.y - flea.y) < 14) { api.addScore(200); fx.burst(flea.x, flea.y, 16, C.orange, 180, 0.5, 3); sfx.hit(); flea = null; shot = null; }
        else if (flea.y > h) flea = null;
        else if (pl.alive && Math.abs(flea.x - pl.x) < 14 && Math.abs(flea.y - pl.y) < 14) { killPlayer(); return; }
      }

      // segments vs player
      for (const s of segs) {
        if (!s.alive || s.cx >= COLS) continue;
        const [x, y] = segPos(s);
        if (pl.alive && Math.abs(x - pl.x) < 15 && Math.abs(y - pl.y) < 15) { killPlayer(); return; }
      }

      if (api.score >= nextLife) { lives++; nextLife += 12000; sfx.power(); pops.add(pl.x, pl.y - 20, '1UP', C.green, 12); }
      if (segs.every(s => !s.alive)) { api.addScore(500 * wave); sfx.levelUp(); api.flash('#4dff8a', 0.2); startWave(); }
      const lowest = Math.max(0, ...segs.filter(s => s.alive).map(s => s.cy));
      api.intensity(0.45 + Math.min(0.5, lowest / ROWS * 0.6 + (spider ? 0.15 : 0)));
    },

    render(g) {
      g.fillStyle = '#030807'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(77,255,138,0.035)'; g.fillRect(0, OY + ZONE * CS, w, (ROWS - ZONE) * CS);
      g.fillStyle = 'rgba(77,255,138,0.25)'; for (let x = 0; x < w; x += 12) g.fillRect(x, OY + ZONE * CS, 6, 1);

      // crystals
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
        const hp = crystals[y * COLS + x]; if (!hp) continue;
        const cx = (x + 0.5) * CS, cy = OY + (y + 0.5) * CS, s = 3 + hp * 1.6;
        g.fillStyle = y >= ZONE ? '#ff6ad5' : '#a78bfa';
        g.beginPath(); g.moveTo(cx, cy - s); g.lineTo(cx + s * 0.75, cy); g.lineTo(cx, cy + s); g.lineTo(cx - s * 0.75, cy); g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(cx - 1.5, cy - s * 0.6, 2, s * 0.5);
      }

      // swarm
      for (const s of segs) {
        if (!s.alive || s.cx >= COLS) continue;
        const [x, y] = segPos(s);
        const wob = Math.sin(t * 14 + s.cx) * 1.5;
        g.fillStyle = s.head ? C.yellow : C.green;
        g.beginPath(); g.arc(x, y + wob, 8.5, 0, 6.283); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.arc(x, y + wob + 2, 5, 0, 6.283); g.fill();
        if (s.head) { g.fillStyle = '#1a1a00'; const ex = s.dir * 3; g.fillRect(x + ex - 3, y + wob - 3, 2, 3); g.fillRect(x + ex + 1, y + wob - 3, 2, 3); }
        else { g.strokeStyle = 'rgba(77,255,138,0.6)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 4, y + wob + 8); g.lineTo(x - 7, y + wob + 12); g.moveTo(x + 4, y + wob + 8); g.lineTo(x + 7, y + wob + 12); g.stroke(); }
      }

      // spider + flea
      if (spider) {
        g.fillStyle = C.pink; g.beginPath(); g.ellipse(spider.x, spider.y, 13, 9, 0, 0, 6.283); g.fill();
        g.strokeStyle = C.pink; g.lineWidth = 2; g.beginPath();
        for (let k = -1; k <= 1; k += 2) for (let j = 0; j < 3; j++) { const a = Math.sin(t * 20 + j) * 3; g.moveTo(spider.x + k * 8, spider.y - 2 + j * 3); g.lineTo(spider.x + k * 18, spider.y - 8 + j * 6 + a); }
        g.stroke();
        g.fillStyle = '#fff'; g.fillRect(spider.x - 5, spider.y - 3, 3, 3); g.fillRect(spider.x + 2, spider.y - 3, 3, 3);
      }
      if (flea) { g.fillStyle = C.orange; g.fillRect(flea.x - 5, flea.y - 8, 10, 14); g.fillStyle = '#fff'; g.fillRect(flea.x - 3, flea.y + 2, 2, 2); g.fillRect(flea.x + 1, flea.y + 2, 2, 2); }

      // player + shot
      if (shot) { g.fillStyle = C.cyan; g.fillRect(shot.x - 1.5, shot.y - 10, 3, 12); }
      if (pl.alive) {
        g.fillStyle = C.cyan;
        g.beginPath(); g.moveTo(pl.x, pl.y - 11); g.lineTo(pl.x + 9, pl.y + 8); g.lineTo(pl.x - 9, pl.y + 8); g.closePath(); g.fill();
        g.fillStyle = '#d7fbff'; g.fillRect(pl.x - 2, pl.y - 4, 4, 6);
      }
      fx.render(g); rings.render(g); pops.render(g);

      text(g, `WAVE ${wave}`, 10, 6, { size: 8, color: C.dim });
      for (let i = 0; i < lives; i++) { g.fillStyle = C.cyan; g.beginPath(); g.moveTo(w - 14 - i * 18, 4); g.lineTo(w - 8 - i * 18, 16); g.lineTo(w - 20 - i * 18, 16); g.fill(); }
      if (waveT > 0) text(g, `WAVE ${wave}`, w / 2, h / 2 - 40, { size: 20, align: 'center', color: C.green, alpha: Math.min(1, waveT), shadow: true });
      if (state === 'over') text(g, 'OVERRUN', w / 2, h / 2 - 20, { size: 18, align: 'center', color: C.red, shadow: true });
      vignetteSoft(g, w, h, 0.4);
    },
  };
};

export default swarm;
