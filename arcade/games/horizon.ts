import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, clamp, roundRect, text, vignetteSoft } from '../core/draw';

// Side-scrolling shmup: parallax alien horizon, five enemy archetypes, a
// 4-tier weapon, bombs that cancel bullets, a chain multiplier for quick kills
// and a multi-phase gate guardian every fifth wave.

type EKind = 'dart' | 'diver' | 'orb' | 'spinner' | 'boss';
interface Enemy { k: EKind; x: number; y: number; vx: number; vy: number; hp: number; max: number; t: number; y0: number; phase: number; fire: number; hit: number }
interface Pick { x: number; y: number; k: 'P' | 'B' | 'S'; t: number }

const EB_MAX = 600;
const HP: Record<EKind, number> = { dart: 1, diver: 3, orb: 10, spinner: 7, boss: 260 };
const PTS: Record<EKind, number> = { dart: 100, diver: 150, orb: 400, spinner: 350, boss: 5000 };
const COL: Record<EKind, string> = { dart: '#ff4fa3', diver: '#ffd23f', orb: '#a78bfa', spinner: '#ff8a3d', boss: '#ff4757' };

const horizon: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const fx = new Particles(900, 0);
  const rings = new Rings();
  const pops = new Popups();
  // enemy bullets in typed arrays
  const bx = new Float32Array(EB_MAX), by = new Float32Array(EB_MAX), bvx = new Float32Array(EB_MAX), bvy = new Float32Array(EB_MAX), bc = new Uint8Array(EB_MAX);
  let nb = 0;
  const shoot = (x: number, y: number, a: number, sp: number, c = 0) => { if (nb >= EB_MAX) return; bx[nb] = x; by[nb] = y; bvx[nb] = Math.cos(a) * sp; bvy[nb] = Math.sin(a) * sp; bc[nb] = c; nb++; };
  const clearBullets = () => { for (let i = 0; i < nb; i++) { fx.one(bx[i], by[i], 0, 0, C.yellow, 0.35, 3, 'dot'); api.addScore(5); } nb = 0; };

  const pl = { x: 120, y: h / 2, inv: 2, alive: true, respawn: 0, cool: 0, weapon: 1, bombs: 3, shield: false, bank: 0 };
  let shots: { x: number; y: number; vx: number; vy: number }[] = [];
  let enemies: Enemy[] = [];
  let picks: Pick[] = [];
  let spawnQ: { t: number; e: Enemy }[] = [];
  let wave = 0, waveT = 0, lives = 3, chain = 0, chainT = 0, bombFlash = 0, t = 0, scroll = 0;
  let state: 'play' | 'dead' | 'over' = 'play', stateT = 0, bannerT = 0, banner = '';
  const stars = [0, 1, 2].map(l => Array.from({ length: 50 }, () => [api.rnd() * w, api.rnd() * h * 0.75, l]));

  const mk = (k: EKind, x: number, y: number, extra: Partial<Enemy> = {}): Enemy => {
    const hpScale = 1 + Math.floor(wave / 4) * 0.35;
    const hp = Math.ceil(HP[k] * (k === 'boss' ? 1 + (wave / 5 - 1) * 0.5 : hpScale));
    return { k, x, y, vx: 0, vy: 0, hp, max: hp, t: 0, y0: y, phase: api.rnd() * 6, fire: 1 + api.rnd() * 1.5, hit: 0, ...extra };
  };

  const nextWave = () => {
    wave++;
    waveT = 0;
    if (wave % 5 === 0) {
      spawnQ.push({ t: 1.5, e: mk('boss', w + 140, h / 2, { vx: -60 }) });
      banner = 'WARNING · GATE GUARDIAN'; bannerT = 2.5; sfx.lose();
      return;
    }
    banner = `WAVE ${wave}`; bannerT = 1.4;
    const groups = 2 + Math.min(wave, 6);
    let at = 0.8;
    for (let gi = 0; gi < groups; gi++) {
      const r = api.rnd();
      if (r < 0.4) { const y = 60 + api.rnd() * (h - 160); for (let i = 0; i < 5; i++) spawnQ.push({ t: at + i * 0.18, e: mk('dart', w + 30, y, { vx: -(220 + wave * 10) }) }); at += 1.6; }
      else if (r < 0.65) { for (let i = 0; i < 3; i++) spawnQ.push({ t: at + i * 0.5, e: mk('diver', w + 30, 60 + api.rnd() * (h - 140), { vx: -260 }) }); at += 1.8; }
      else if (r < 0.82) { spawnQ.push({ t: at, e: mk('orb', w + 40, 80 + api.rnd() * (h - 180), { vx: -50 }) }); at += 1.4; }
      else { spawnQ.push({ t: at, e: mk('spinner', w + 40, 80 + api.rnd() * (h - 180), { vx: -90 }) }); at += 1.6; }
    }
  };
  nextWave();

  const kill = (e: Enemy) => {
    e.hp = 0;
    chain = chainT > 0 ? chain + 1 : 1; chainT = 1.3;
    const mult = Math.min(chain, 8);
    const pts = PTS[e.k] * (e.k === 'boss' ? Math.ceil(wave / 5) : 1) * mult;
    api.addScore(pts);
    if (mult > 1 || e.k !== 'dart') pops.add(e.x, e.y - 18, mult > 1 ? `${pts} x${mult}` : pts, mult > 2 ? C.yellow : C.white, e.k === 'boss' ? 18 : 11);
    const big = e.k === 'boss' ? 4 : e.k === 'orb' || e.k === 'spinner' ? 2 : 1;
    fx.burst(e.x, e.y, 14 * big, COL[e.k], 180 + big * 60, 0.6 + big * 0.15, 3);
    fx.sparks(e.x, e.y, 8 * big, '#ffffff', 300, 0.35);
    if (big > 1) { rings.add(e.x, e.y, COL[e.k], 40 * big, 0.4, 3 + big); fx.puff(e.x, e.y, 6 * big, COL[e.k], 60, 0.8, 10); }
    if (e.k === 'boss') { sfx.bigBoom(); api.slowmo(0.25, 1.1); api.flash('#ffffff', 0.6); api.shake(22); clearBullets(); for (let i = 0; i < 3; i++) picks.push({ x: e.x + (i - 1) * 30, y: e.y + (i - 1) * 30, k: (['P', 'B', 'S'] as const)[i], t: 0 }); }
    else { sfx.boom(); api.shake(big * 3); if (big > 1) api.hitstop(0.04); }
    const dropP = e.k === 'orb' ? 0.7 : e.k === 'spinner' ? 0.4 : e.k === 'diver' ? 0.08 : 0.03;
    if (e.k !== 'boss' && api.rnd() < dropP) picks.push({ x: e.x, y: e.y, k: api.rnd() < 0.65 ? 'P' : api.rnd() < 0.5 ? 'B' : 'S', t: 0 });
  };

  const hitPlayer = () => {
    if (pl.inv > 0 || !pl.alive) return;
    if (pl.shield) { pl.shield = false; pl.inv = 1.2; sfx.hit(); rings.add(pl.x, pl.y, C.cyan, 60, 0.4, 4); api.flash('#5ef2ff', 0.2); clearBullets(); return; }
    pl.alive = false; pl.respawn = 1.8; lives--; chain = 0;
    pl.weapon = Math.max(1, pl.weapon - 1);
    sfx.bigBoom(); api.shake(16); api.flash('#ff4757', 0.4); api.hitstop(0.12);
    fx.burst(pl.x, pl.y, 60, C.cyan, 260, 1.2, 3); rings.add(pl.x, pl.y, C.cyan, 90, 0.5, 4);
    nb = 0;
    if (lives <= 0) { state = 'over'; stateT = 0; }
  };

  const fire = () => {
    const x = pl.x + 20, y = pl.y;
    const sp = 900;
    const add = (a: number, dy = 0) => shots.push({ x, y: y + dy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp });
    if (pl.weapon === 1) add(0);
    else if (pl.weapon === 2) { add(0, -5); add(0, 5); }
    else if (pl.weapon === 3) { add(0); add(-0.12); add(0.12); }
    else { add(0, -5); add(0, 5); add(-0.16); add(0.16); add(-0.32); add(0.32); }
    sfx.laser();
  };

  const bomb = () => {
    if (pl.bombs <= 0 || !pl.alive) return;
    pl.bombs--; bombFlash = 0.6;
    clearBullets();
    for (const e of enemies) { e.hp -= e.k === 'boss' ? 30 : 12; e.hit = 0.2; if (e.hp <= 0) kill(e); }
    rings.add(pl.x, pl.y, '#ffffff', 900, 0.8, 10);
    api.flash('#ffffff', 0.7); api.shake(14); sfx.bigBoom();
  };

  return {
    update(dt) {
      t += dt; scroll += dt * 120;
      fx.update(dt); rings.update(dt); pops.update(dt);
      bannerT = Math.max(0, bannerT - dt); bombFlash = Math.max(0, bombFlash - dt);
      chainT -= dt; if (chainT <= 0) chain = 0;
      if (state === 'over') { stateT += dt; if (stateT > 1.6) api.gameOver({ message: `Wave ${wave}`, stats: { wave } }); }

      // player
      if (pl.alive) {
        pl.inv = Math.max(0, pl.inv - dt);
        const ax = input.axisX(), ay = input.axisY();
        if (input.pointer.down) { pl.x += clamp((input.pointer.x - 40 - pl.x) * 8, -340, 340) * dt; pl.y += clamp((input.pointer.y - pl.y) * 8, -340, 340) * dt; }
        pl.x = clamp(pl.x + ax * 320 * dt, 20, w * 0.7);
        pl.y = clamp(pl.y + ay * 320 * dt, 20, h - 30);
        pl.bank += ((ay || 0) - pl.bank) * Math.min(1, dt * 10);
        pl.cool -= dt;
        if ((input.down('a') || input.pointer.down) && pl.cool <= 0 && state === 'play') { fire(); pl.cool = 0.11; }
        if (input.pressed('b')) bomb();
        if (Math.random() < 0.8) fx.one(pl.x - 18, pl.y + (Math.random() - 0.5) * 4, -200 - Math.random() * 100, 0, Math.random() < 0.5 ? C.cyan : '#ffffff', 0.18, 2, 'spark');
      } else if (state !== 'over') {
        pl.respawn -= dt;
        if (pl.respawn <= 0) { pl.alive = true; pl.inv = 2.5; pl.x = 120; pl.y = h / 2; pl.bombs = Math.max(pl.bombs, 2); }
      }

      // shots
      for (const s of shots) { s.x += s.vx * dt; s.y += s.vy * dt; }
      shots = shots.filter(s => s.x < w + 20 && s.y > -20 && s.y < h + 20);

      // spawning
      waveT += dt;
      for (const q of spawnQ) q.t -= dt;
      while (spawnQ.length && spawnQ[0].t <= 0) enemies.push(spawnQ.shift()!.e);
      spawnQ.sort((a, b) => a.t - b.t);

      // enemies
      for (const e of enemies) {
        e.t += dt; e.hit = Math.max(0, e.hit - dt); e.fire -= dt;
        const aim = Math.atan2(pl.y - e.y, pl.x - e.x);
        switch (e.k) {
          case 'dart': e.x += e.vx * dt; e.y = e.y0 + Math.sin(e.t * 4 + e.phase) * 40; if (e.fire <= 0 && wave > 2 && e.x < w - 50) { shoot(e.x, e.y, aim, 200 + wave * 6, 0); e.fire = 3 + api.rnd() * 3; } break;
          case 'diver':
            if (e.t < 0.9) e.x += e.vx * dt * (1 - e.t / 0.9);
            else if (e.t < 1.3) { if (e.vy === 0) { e.vx = Math.cos(aim) * 380; e.vy = Math.sin(aim) * 380 || 1; } }
            else { e.x += e.vx * dt; e.y += e.vy * dt; }
            break;
          case 'orb':
            if (e.t > 14) e.x -= 200 * dt; else e.x = Math.max(w - 170, e.x + e.vx * dt);
            e.y = e.y0 + Math.sin(e.t * 1.2) * 70;
            if (e.fire <= 0) { for (let k = -2; k <= 2; k++) shoot(e.x - 20, e.y, aim + k * 0.16, 200 + wave * 6, 1); e.fire = Math.max(1.2, 2.4 - wave * 0.08); sfx.shoot(); }
            break;
          case 'spinner':
            e.x += e.vx * dt; e.y = e.y0 + Math.sin(e.t * 2) * 50;
            if (e.fire <= 0) { const n = 8 + Math.min(wave, 8); for (let k = 0; k < n; k++) shoot(e.x, e.y, e.t * 2 + k * (Math.PI * 2 / n), 150 + wave * 4, 2); e.fire = 1.6; }
            break;
          case 'boss': {
            if (e.x > w - 150) e.x += e.vx * dt; else e.x = w - 150 + Math.sin(e.t * 0.6) * 20;
            e.y = h / 2 + Math.sin(e.t * 0.8) * (h / 2 - 90);
            const phase = e.hp > e.max * 0.6 ? 0 : e.hp > e.max * 0.25 ? 1 : 2;
            if (e.fire <= 0) {
              if (phase === 0) { for (let k = -3; k <= 3; k++) shoot(e.x - 50, e.y, Math.PI + k * 0.14, 230, 3); e.fire = 1.1; }
              else if (phase === 1) { for (let k = 0; k < 18; k++) shoot(e.x - 30, e.y, e.t * 1.7 + k * Math.PI / 9, 180, 1); e.fire = 0.9; }
              else { shoot(e.x - 50, e.y - 30, aim, 340, 0); shoot(e.x - 50, e.y + 30, aim, 340, 0); for (let k = 0; k < 3; k++) shoot(e.x - 30, e.y, Math.PI + Math.sin(e.t * 3) * 0.8 + k * 0.1, 260, 3); e.fire = 0.22; }
              sfx.shoot();
            }
            break;
          }
        }
        // shots vs enemy
        const r = e.k === 'boss' ? 60 : e.k === 'orb' ? 22 : e.k === 'spinner' ? 20 : 14;
        for (const s of shots) {
          if (s.x < -50) continue;
          if (Math.abs(s.x - e.x) < r && Math.abs(s.y - e.y) < r * (e.k === 'boss' ? 1.3 : 1)) {
            fx.sparks(s.x - 4, s.y, 2, COL[e.k], 160, 0.2, Math.PI, 1.6);
            s.x = -99; e.hp--; e.hit = 0.06; api.addScore(e.k === 'boss' ? 10 : 2);
            if (e.hp <= 0) { kill(e); break; }
          }
        }
        if (e.hp > 0 && pl.alive && Math.abs(e.x - pl.x) < r && Math.abs(e.y - pl.y) < r * 0.9) { hitPlayer(); if (e.k !== 'boss') { e.hp = 0; kill(e); } }
      }
      enemies = enemies.filter(e => e.hp > 0 && e.x > -80 && e.y > -80 && e.y < h + 80);

      // enemy bullets
      for (let i = 0; i < nb; i++) {
        bx[i] += bvx[i] * dt; by[i] += bvy[i] * dt;
        if (bx[i] < -10 || bx[i] > w + 10 || by[i] < -10 || by[i] > h + 10) { const j = --nb; bx[i] = bx[j]; by[i] = by[j]; bvx[i] = bvx[j]; bvy[i] = bvy[j]; bc[i] = bc[j]; i--; continue; }
        if (pl.alive && pl.inv <= 0 && Math.abs(bx[i] - pl.x) < 6 && Math.abs(by[i] - pl.y) < 5) hitPlayer();
      }

      // pickups
      for (const p of picks) {
        p.t += dt; p.x -= 60 * dt; p.y += Math.sin(p.t * 3) * 30 * dt;
        if (pl.alive && Math.abs(p.x - pl.x) < 22 && Math.abs(p.y - pl.y) < 22) {
          p.t = 99;
          if (p.k === 'P') { if (pl.weapon < 4) pl.weapon++; else api.addScore(1000); banner = pl.weapon >= 4 ? 'MAX POWER' : `POWER ${pl.weapon}`; }
          else if (p.k === 'B') { pl.bombs = Math.min(pl.bombs + 1, 6); banner = 'BOMB +1'; }
          else { pl.shield = true; banner = 'SHIELD'; }
          bannerT = 1; sfx.power(); rings.add(pl.x, pl.y, C.green, 50, 0.3, 3);
        }
      }
      picks = picks.filter(p => p.t < 20 && p.x > -20);

      if (state === 'play' && !spawnQ.length && !enemies.length) nextWave();
      const boss = enemies.some(e => e.k === 'boss');
      api.intensity(boss ? 1 : Math.min(1, 0.45 + enemies.length * 0.04 + nb * 0.002));
    },

    render(g) {
      // sky
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#05021a'); grd.addColorStop(0.6, '#1a0638'); grd.addColorStop(1, '#3a0a44');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      for (const layer of stars) for (const [sx, sy, l] of layer) {
        const x = ((sx - scroll * (0.1 + l * 0.25)) % w + w) % w;
        g.fillStyle = `rgba(255,255,255,${0.25 + l * 0.25})`; g.fillRect(x, sy, 1 + l * 0.5, 1 + l * 0.5);
      }
      // planet
      g.fillStyle = '#ff4fa3'; g.globalAlpha = 0.18; g.beginPath(); g.arc(w * 0.72, h * 0.3, 70, 0, 6.283); g.fill();
      g.globalAlpha = 0.3; g.fillRect(w * 0.72 - 110, h * 0.3 - 2, 220, 3); g.globalAlpha = 1;
      // mountains (two parallax layers)
      const ridge = (k: number, base: number, amp: number, col: string) => {
        g.fillStyle = col; g.beginPath(); g.moveTo(0, h);
        for (let x = 0; x <= w; x += 16) { const u = x + scroll * k; g.lineTo(x, base - Math.abs(Math.sin(u * 0.008)) * amp - Math.sin(u * 0.021) * amp * 0.3); }
        g.lineTo(w, h); g.fill();
      };
      ridge(0.3, h - 70, 60, '#1c0630'); ridge(0.6, h - 40, 40, '#120420');
      // neon ground grid
      g.strokeStyle = 'rgba(94,242,255,0.22)'; g.lineWidth = 1; g.beginPath();
      for (let i = 0; i < 6; i++) { const y = h - 30 + i * i * 1.2; g.moveTo(0, y); g.lineTo(w, y); }
      for (let x = -(scroll % 40); x < w; x += 40) { g.moveTo(x, h - 30); g.lineTo(x - 30, h); }
      g.stroke();

      // pickups
      for (const p of picks) {
        const col = p.k === 'P' ? C.green : p.k === 'B' ? C.orange : C.cyan;
        g.fillStyle = col; roundRect(g, p.x - 11, p.y - 11, 22, 22, 6); g.fill();
        text(g, p.k, p.x, p.y + 1, { size: 10, align: 'center', baseline: 'middle', color: '#08080c' });
      }

      // enemies
      for (const e of enemies) {
        const col = e.hit > 0 ? '#ffffff' : COL[e.k];
        g.fillStyle = col;
        g.save(); g.translate(e.x, e.y);
        if (e.k === 'dart') { g.beginPath(); g.moveTo(-14, 0); g.lineTo(10, -9); g.lineTo(4, 0); g.lineTo(10, 9); g.closePath(); g.fill(); }
        else if (e.k === 'diver') { g.rotate(Math.atan2(e.vy, e.vx) + Math.PI); g.beginPath(); g.moveTo(-16, 0); g.lineTo(8, -11); g.lineTo(14, 0); g.lineTo(8, 11); g.closePath(); g.fill(); g.fillStyle = '#fff'; g.fillRect(-4, -2, 5, 4); }
        else if (e.k === 'orb') { g.beginPath(); g.arc(0, 0, 20, 0, 6.283); g.fill(); g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(0, 0, 12, 0, 6.283); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(-4, 0, 5, 0, 6.283); g.fill(); }
        else if (e.k === 'spinner') { g.rotate(e.t * 4); for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.fillRect(4, -4, 16, 8); } g.beginPath(); g.arc(0, 0, 8, 0, 6.283); g.fill(); }
        else {
          g.fillStyle = e.hit > 0 ? '#fff' : '#3a1030'; roundRect(g, -70, -70, 130, 140, 18); g.fill();
          g.fillStyle = col; roundRect(g, -80, -24, 40, 48, 10); g.fill();
          g.fillRect(-60, -80, 100, 14); g.fillRect(-60, 66, 100, 14);
          g.fillStyle = '#ffd0d6'; g.beginPath(); g.arc(-60, 0, 10 + Math.sin(t * 8) * 2, 0, 6.283); g.fill();
        }
        g.restore();
        if (e.k === 'boss') {
          g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(w / 2 - 150, 12, 300, 6);
          g.fillStyle = C.red; g.fillRect(w / 2 - 150, 12, 300 * (e.hp / e.max), 6);
          text(g, 'GATE GUARDIAN', w / 2, 22, { size: 7, align: 'center', color: C.red });
        }
      }

      // player shots
      g.fillStyle = '#d7fbff';
      for (const s of shots) g.fillRect(s.x - 8, s.y - 1.5, 14, 3);

      // player
      if (pl.alive && (pl.inv <= 0 || Math.floor(pl.inv * 14) % 2)) {
        g.save(); g.translate(pl.x, pl.y); g.scale(1, 1 - Math.abs(pl.bank) * 0.25);
        g.fillStyle = C.cyan;
        g.beginPath(); g.moveTo(22, 0); g.lineTo(-14, -12); g.lineTo(-8, 0); g.lineTo(-14, 12); g.closePath(); g.fill();
        g.fillStyle = '#ffffff'; g.fillRect(2, -3, 8, 6);
        g.restore();
        if (pl.shield) { g.strokeStyle = `rgba(94,242,255,${0.5 + 0.3 * Math.sin(t * 10)})`; g.lineWidth = 2; g.beginPath(); g.arc(pl.x, pl.y, 26, 0, 6.283); g.stroke(); }
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(pl.x, pl.y, 2.5, 0, 6.283); g.fill(); // hitbox dot
      }

      // enemy bullets: halo + core
      const BC = [C.pink, C.purple, C.orange, C.red];
      for (let i = 0; i < nb; i++) { g.fillStyle = BC[bc[i]]; g.globalAlpha = 0.3; g.beginPath(); g.arc(bx[i], by[i], 7, 0, 6.283); g.fill(); }
      g.globalAlpha = 1;
      for (let i = 0; i < nb; i++) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(bx[i], by[i], 3, 0, 6.283); g.fill(); }

      fx.render(g); rings.render(g); pops.render(g);
      if (bombFlash > 0) { g.fillStyle = `rgba(255,255,255,${bombFlash * 0.3})`; g.fillRect(0, 0, w, h); }

      // HUD
      text(g, `WAVE ${wave}`, 12, 10, { size: 8, color: C.dim });
      for (let i = 0; i < lives; i++) { g.fillStyle = C.cyan; g.beginPath(); g.moveTo(14 + i * 22 + 12, h - 16); g.lineTo(14 + i * 22, h - 22); g.lineTo(14 + i * 22, h - 10); g.fill(); }
      for (let i = 0; i < pl.bombs; i++) { g.fillStyle = C.orange; g.beginPath(); g.arc(w - 16 - i * 16, h - 16, 5, 0, 6.283); g.fill(); }
      text(g, `PWR ${'▮'.repeat(pl.weapon)}`, 90, h - 22, { size: 7, color: C.green, font: 'mono' });
      if (chain > 1) text(g, `CHAIN x${Math.min(chain, 8)}`, w - 12, 10, { size: 9, color: C.yellow, align: 'right' });
      if (bannerT > 0) text(g, banner, w / 2, h / 2 - 50, { size: banner.startsWith('WARNING') ? 14 : 16, align: 'center', color: banner.startsWith('WARNING') ? C.red : C.white, alpha: Math.min(1, bannerT * 2), shadow: true });
      if (state === 'over') text(g, 'GAME OVER', w / 2, h / 2, { size: 18, align: 'center', color: C.red, shadow: true });
      vignetteSoft(g, w, h, 0.45);
    },
  };
};

export default horizon;
