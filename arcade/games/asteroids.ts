import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, text, vignetteSoft } from '../core/draw';

interface Rock { x: number; y: number; vx: number; vy: number; r: number; size: 1 | 2 | 3; rot: number; vr: number; shape: number[] }
interface Shot { x: number; y: number; vx: number; vy: number; life: number }

const TAU = Math.PI * 2;

const asteroids: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const ship = { x: w / 2, y: h / 2, vx: 0, vy: 0, a: -Math.PI / 2, inv: 2, alive: true, respawn: 0 };
  let rocks: Rock[] = [], shots: Shot[] = [];
  let lives = 3, wave = 0, cool = 0, nextLife = 10000, over = false, overT = 0, thrustT = 0, waveT = 0;
  const fx = new Particles(700);
  const rings = new Rings();
  const pops = new Popups();
  let ufo: { x: number; y: number; vx: number; vy: number; small: boolean; fire: number; t: number } | null = null, ufoT = 14;
  let ufoShots: Shot[] = [];
  const stars = Array.from({ length: 90 }, () => [api.rnd() * w, api.rnd() * h, api.rnd()]);

  const mkRock = (x: number, y: number, size: 1 | 2 | 3): Rock => {
    const sp = (40 + api.rnd() * 50) * (4 - size) * 0.55 + wave * 4;
    const a = api.rnd() * TAU;
    const shape = Array.from({ length: 11 }, () => 0.72 + api.rnd() * 0.32);
    return { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: size * 15 + 4, size, rot: 0, vr: (api.rnd() - 0.5) * 1.6, shape };
  };
  const startWave = () => {
    wave++;
    const n = Math.min(3 + wave, 11);
    for (let i = 0; i < n; i++) {
      let x, y;
      do { x = api.rnd() * w; y = api.rnd() * h; } while (Math.hypot(x - ship.x, y - ship.y) < 180);
      rocks.push(mkRock(x, y, 3));
    }
    waveT = 2;
  };
  startWave();

  const wrap = (o: { x: number; y: number }, m = 0) => {
    if (o.x < -m) o.x += w + m * 2; else if (o.x > w + m) o.x -= w + m * 2;
    if (o.y < -m) o.y += h + m * 2; else if (o.y > h + m) o.y -= h + m * 2;
  };

  const killShip = () => {
    ship.alive = false; ship.respawn = 2; lives--;
    sfx.bigBoom(); api.shake(16); api.hitstop(0.1); api.flash('#ffffff', 0.3);
    fx.burst(ship.x, ship.y, 50, C.white, 240, 1.2, 2);
    fx.sparks(ship.x, ship.y, 24, C.orange, 320, 0.6);
    rings.add(ship.x, ship.y, C.white, 90, 0.5, 4);
    if (lives <= 0) over = true;
  };

  const vec = (g: CanvasRenderingContext2D, color: string, width: number, path: () => void) => {
    g.strokeStyle = color; g.lineJoin = 'round'; g.lineCap = 'round';
    g.globalAlpha = 0.25; g.lineWidth = width * 3; path(); g.stroke();
    g.globalAlpha = 1; g.lineWidth = width; path(); g.stroke();
  };

  return {
    update(dt) {
      fx.update(dt); rings.update(dt); pops.update(dt);
      waveT = Math.max(0, waveT - dt);
      for (const r of rocks) { r.x += r.vx * dt; r.y += r.vy * dt; r.rot += r.vr * dt; wrap(r, r.r); }
      for (const s of shots) { s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt; wrap(s); }
      shots = shots.filter(s => s.life > 0);

      if (over) { overT += dt; if (overT > 1.5) api.gameOver({ message: `Wave ${wave}`, stats: { wave } }); return; }
      api.intensity(0.4 + Math.min(0.5, rocks.length / 22 + (ufo ? 0.2 : 0)));

      // ── saucers: big ones spray, small ones (wave 4+) aim ──
      ufoT -= dt;
      if (!ufo && ufoT <= 0 && wave >= 1) {
        const small = wave >= 4 && api.rnd() < 0.3 + wave * 0.05;
        const left = api.rnd() < 0.5;
        ufo = { x: left ? -30 : w + 30, y: 60 + api.rnd() * (h - 120), vx: (left ? 1 : -1) * (small ? 150 : 100), vy: 0, small, fire: 1, t: 0 };
        ufoT = Math.max(8, 20 - wave);
      }
      if (ufo) {
        ufo.t += dt; ufo.fire -= dt;
        ufo.x += ufo.vx * dt;
        if (Math.floor(ufo.t * 1.2) % 2 === 0) ufo.vy = Math.sin(ufo.t * 2) * 60;
        ufo.y = Math.max(30, Math.min(h - 30, ufo.y + ufo.vy * dt));
        if (Math.floor(ufo.t * 6) % 2 === 0) sfx.tick();
        if (ufo.fire <= 0 && ship.alive) {
          const a = ufo.small ? Math.atan2(ship.y - ufo.y, ship.x - ufo.x) + (api.rnd() - 0.5) * Math.max(0.1, 0.5 - wave * 0.04) : api.rnd() * TAU;
          ufoShots.push({ x: ufo.x, y: ufo.y, vx: Math.cos(a) * 300, vy: Math.sin(a) * 300, life: 1.6 });
          ufo.fire = ufo.small ? 0.9 : 1.3; sfx.shoot();
        }
        if (ufo.x < -50 || ufo.x > w + 50) ufo = null;
      }
      for (const u of ufoShots) { u.x += u.vx * dt; u.y += u.vy * dt; u.life -= dt; wrap(u); if (ship.alive && ship.inv <= 0 && Math.hypot(u.x - ship.x, u.y - ship.y) < 10) { u.life = 0; killShip(); } }
      ufoShots = ufoShots.filter(u => u.life > 0);

      if (!ship.alive) {
        ship.respawn -= dt;
        // respawn only when the centre is clear
        if (ship.respawn <= 0 && rocks.every(r => Math.hypot(r.x - w / 2, r.y - h / 2) > r.r + 80)) {
          Object.assign(ship, { x: w / 2, y: h / 2, vx: 0, vy: 0, a: -Math.PI / 2, inv: 2.5, alive: true });
        }
      } else {
        ship.inv = Math.max(0, ship.inv - dt);
        ship.a += input.axisX() * 4.6 * dt;
        const thrust = input.down('up');
        if (thrust) {
          ship.vx += Math.cos(ship.a) * 330 * dt; ship.vy += Math.sin(ship.a) * 330 * dt;
          thrustT += dt;
          const ex = ship.x - Math.cos(ship.a) * 12, ey = ship.y - Math.sin(ship.a) * 12, sp = (Math.random() - 0.5) * 0.6;
          fx.one(ex, ey, ship.vx - Math.cos(ship.a + sp) * 220, ship.vy - Math.sin(ship.a + sp) * 220, Math.random() < 0.5 ? C.orange : C.yellow, 0.25, 2, 'spark');
        }
        const drag = Math.pow(0.55, dt);
        ship.vx *= drag; ship.vy *= drag;
        const sp = Math.hypot(ship.vx, ship.vy);
        if (sp > 420) { ship.vx *= 420 / sp; ship.vy *= 420 / sp; }
        ship.x += ship.vx * dt; ship.y += ship.vy * dt; wrap(ship);

        cool -= dt;
        if (input.down('a') && cool <= 0 && shots.length < 6) {
          shots.push({ x: ship.x + Math.cos(ship.a) * 14, y: ship.y + Math.sin(ship.a) * 14, vx: ship.vx + Math.cos(ship.a) * 560, vy: ship.vy + Math.sin(ship.a) * 560, life: 0.9 });
          cool = 0.17; sfx.shoot();
        }
        if (input.pressed('b')) { // hyperspace: risky escape
          fx.burst(ship.x, ship.y, 20, C.cyan, 120, 0.4); rings.add(ship.x, ship.y, C.cyan, 50, 0.3, 3);
          ship.x = api.rnd() * w; ship.y = api.rnd() * h; ship.vx = ship.vy = 0;
          sfx.power();
          if (api.rnd() < 0.12) killShip();
        }
        if (ship.alive && ship.inv <= 0) {
          for (const r of rocks) if (Math.hypot(r.x - ship.x, r.y - ship.y) < r.r + 9) { killShip(); break; }
          if (ufo && ship.alive && Math.hypot(ufo.x - ship.x, ufo.y - ship.y) < (ufo.small ? 14 : 22)) { killShip(); ufo = null; }
        }
      }

      // shots vs rocks
      const born: Rock[] = [];
      for (const s of shots) {
        if (ufo && s.life > 0 && Math.abs(s.x - ufo.x) < (ufo.small ? 12 : 20) && Math.abs(s.y - ufo.y) < (ufo.small ? 8 : 12)) {
          const pts = ufo.small ? 1000 : 200;
          api.addScore(pts); pops.add(ufo.x, ufo.y - 16, pts, C.pink, 13);
          fx.burst(ufo.x, ufo.y, 40, C.pink, 260, 0.9, 3); rings.add(ufo.x, ufo.y, C.pink, 90, 0.5, 4);
          sfx.bigBoom(); api.hitstop(0.06); api.shake(8);
          ufo = null; s.life = 0; continue;
        }
        for (const r of rocks) {
          if (r.size && Math.hypot(r.x - s.x, r.y - s.y) < r.r) {
            s.life = 0;
            api.addScore([0, 100, 50, 20][r.size]);
            fx.burst(r.x, r.y, 10 + r.size * 6, C.purple, 150, 0.7, 2);
            fx.sparks(r.x, r.y, 4 + r.size * 3, '#ffffff', 260, 0.3);
            rings.add(r.x, r.y, '#c4b5fd', r.r * 1.6, 0.35, 2 + r.size);
            sfx.hit(); api.shake(r.size * 2.5);
            if (r.size === 3) api.hitstop(0.03);
            if (r.size > 1) for (let k = 0; k < 2; k++) born.push(mkRock(r.x, r.y, (r.size - 1) as 1 | 2));
            r.size = 0 as 1;
            break;
          }
        }
      }
      rocks = rocks.filter(r => r.size).concat(born);
      if (api.score >= nextLife) { lives++; nextLife += 10000; sfx.power(); }
      if (!rocks.length) startWave();
    },

    render(g) {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      for (const [x, y, b] of stars) { g.fillStyle = `rgba(255,255,255,${0.15 + b * 0.4})`; g.fillRect(x, y, 1, 1); }

      for (const r of rocks) {
        vec(g, '#c4b5fd', 2, () => {
          g.beginPath();
          r.shape.forEach((d, i) => {
            const a = r.rot + (i / r.shape.length) * TAU;
            const x = r.x + Math.cos(a) * r.r * d, y = r.y + Math.sin(a) * r.r * d;
            if (i) g.lineTo(x, y); else g.moveTo(x, y);
          });
          g.closePath();
        });
      }
      g.fillStyle = '#fff';
      for (const s of shots) g.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
      g.fillStyle = C.pink;
      for (const u of ufoShots) g.fillRect(u.x - 2, u.y - 2, 4, 4);
      if (ufo) {
        const k = ufo.small ? 0.6 : 1, x = ufo.x, y = ufo.y;
        vec(g, C.pink, 2, () => {
          g.beginPath();
          g.moveTo(x - 22 * k, y); g.lineTo(x - 10 * k, y - 7 * k); g.lineTo(x + 10 * k, y - 7 * k); g.lineTo(x + 22 * k, y); g.lineTo(x + 10 * k, y + 6 * k); g.lineTo(x - 10 * k, y + 6 * k); g.closePath();
          g.moveTo(x - 22 * k, y); g.lineTo(x + 22 * k, y);
          g.moveTo(x - 7 * k, y - 7 * k); g.lineTo(x - 4 * k, y - 13 * k); g.lineTo(x + 4 * k, y - 13 * k); g.lineTo(x + 7 * k, y - 7 * k);
        });
      }

      if (ship.alive && (ship.inv <= 0 || Math.floor(ship.inv * 10) % 2 === 0)) {
        const { x, y, a } = ship;
        const pt = (ang: number, d: number) => [x + Math.cos(a + ang) * d, y + Math.sin(a + ang) * d] as const;
        vec(g, '#ffffff', 2, () => {
          const [x1, y1] = pt(0, 16), [x2, y2] = pt(2.5, 13), [x3, y3] = pt(Math.PI, 6), [x4, y4] = pt(-2.5, 13);
          g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x3, y3); g.lineTo(x4, y4); g.closePath();
        });
        if (input.down('up') && Math.floor(thrustT * 30) % 2 === 0) {
          vec(g, C.orange, 2, () => { const [a1, b1] = pt(2.8, 9), [a2, b2] = pt(Math.PI, 20), [a3, b3] = pt(-2.8, 9); g.beginPath(); g.moveTo(a1, b1); g.lineTo(a2, b2); g.lineTo(a3, b3); });
        }
      }
      fx.render(g); rings.render(g); pops.render(g);
      vignetteSoft(g, w, h, 0.4);

      for (let i = 0; i < lives; i++) {
        const x = 24 + i * 22, y = 24;
        vec(g, '#ffffff', 1.5, () => { g.beginPath(); g.moveTo(x, y - 9); g.lineTo(x + 7, y + 7); g.lineTo(x, y + 3); g.lineTo(x - 7, y + 7); g.closePath(); });
      }
      text(g, `WAVE ${wave}`, w - 16, 16, { size: 10, color: C.dim, align: 'right' });
      if (waveT > 0) text(g, `WAVE ${wave}`, w / 2, h / 2 - 60, { size: 18, color: C.purple, align: 'center', alpha: Math.min(1, waveT) });
      if (!ship.alive && !over) text(g, 'STAND BY', w / 2, h / 2, { size: 12, color: C.dim, align: 'center' });
    },
  };
};

export default asteroids;
