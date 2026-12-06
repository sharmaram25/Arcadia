import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, circleRect, clamp, roundRect, text, vignetteSoft } from '../core/draw';

// Brick-breaker: designed + procedural walls, multi-HP / metal / explosive
// bricks, seven power-ups, sub-stepped collision (no tunnelling at any speed),
// paddle-angle control and a combo multiplier that rewards long volleys.

const COLS = 12, BW = 42, BH = 18, GAP = 2, TOP = 92;
const PAD_Y_OFF = 46, BALL_R = 6.5;
const ROW_COL = ['#ff4fa3', '#ff8a3d', '#ffd23f', '#4dff8a', '#5ef2ff', '#4d8dff', '#a78bfa', '#ff4fa3', '#ff8a3d', '#ffd23f'];

const LEVELS: string[][] = [
  ['............', '111111111111', '111111111111', '222222222222', '111111111111', '111111111111'],
  ['.....11.....', '....1221....', '...123321...', '..12333321..', '...123321...', '....1221....', '.....11.....'],
  ['M2222222222M', 'M1111111111M', 'M1XX1111XX1M', 'M1111111111M', 'MMMM....MMMM', '............', '111111111111'],
  ['X1X1X1X1X1X1', '222222222222', '1X1X1X1X1X1X', '333333333333', '............', 'MM..MMMM..MM'],
  ['...1....1...', '....1..1....', '...222222...', '..33X33X33..', '.1111111111.', '.1.111111.1.', '.1.1....1.1.', '....22.22...'],
  ['.11......11.', '1221....1221', '12321..12321', '.1232112321.', '..12333321..', '...123321...', '....1XX1....', '.....11.....'],
];

type PowerKind = 'W' | 'M' | 'L' | 'S' | 'C' | '+' | 'B';
const POWER: Record<PowerKind, { col: string; name: string }> = {
  W: { col: '#5ef2ff', name: 'WIDE' }, M: { col: '#ff4fa3', name: 'MULTI' }, L: { col: '#ff4757', name: 'LASER' },
  S: { col: '#4dff8a', name: 'SLOW' }, C: { col: '#ffd23f', name: 'CATCH' }, '+': { col: '#f2f4ff', name: '1UP' }, B: { col: '#a78bfa', name: 'BARRIER' },
};

interface Brick { x: number; y: number; hp: number; max: number; kind: 'n' | 'm' | 'x'; col: string; alive: boolean; hit: number }
interface Ball { x: number; y: number; vx: number; vy: number; stuck: boolean; off: number; trail: number[] }
interface Cap { x: number; y: number; k: PowerKind; spin: number }
interface Shot { x: number; y: number }

const prismbreak: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const OX = (w - (COLS * (BW + GAP) - GAP)) / 2;
  const padY = h - PAD_Y_OFF;
  const fx = new Particles(700, 380);
  const rings = new Rings();
  const pops = new Popups();
  let bricks: Brick[] = [];
  let balls: Ball[] = [];
  let caps: Cap[] = [];
  let shots: Shot[] = [];
  const pad = { x: w / 2, w: 92, tw: 92, vx: 0, squash: 0 };
  let level = 0, lives = 3, combo = 0, speed = 340, levelsCleared = 0;
  let wideT = 0, laserT = 0, catchT = 0, slowT = 0, barrier = 0, laserCd = 0;
  let state: 'play' | 'clear' | 'dead' = 'play', stateT = 0, t = 0, lastPx = -1, banner = '', bannerT = 0;

  const build = () => {
    bricks = [];
    let map: string[];
    if (level < LEVELS.length) map = LEVELS[level];
    else { // procedural, mirrored for symmetry
      map = [];
      const rows = Math.min(10, 6 + Math.floor(level / 3));
      for (let r = 0; r < rows; r++) {
        let half = '';
        for (let c = 0; c < COLS / 2; c++) {
          const v = api.rnd();
          half += v < 0.12 ? '.' : v < 0.17 + level * 0.005 ? 'M' : v < 0.24 ? 'X' : String(1 + Math.min(2, Math.floor(api.rnd() * (1 + level / 4))));
        }
        map.push(half + [...half].reverse().join(''));
      }
    }
    map.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch === '.') return;
      const kind = ch === 'M' ? 'm' : ch === 'X' ? 'x' : 'n';
      const hp = kind === 'n' ? +ch : kind === 'x' ? 1 : 99;
      bricks.push({ x: OX + c * (BW + GAP), y: TOP + r * (BH + GAP), hp, max: hp, kind, col: kind === 'm' ? '#8a90a8' : kind === 'x' ? '#ff5a2a' : ROW_COL[r % ROW_COL.length], alive: true, hit: 0 });
    }));
    speed = 340 + Math.min(level * 18, 140);
    caps = []; shots = [];
  };

  const newBall = () => { balls = [{ x: pad.x, y: padY - BALL_R - 6, vx: 0, vy: 0, stuck: true, off: (api.rnd() - 0.5) * 30, trail: [] }]; };
  build(); newBall();

  const launch = (b: Ball) => {
    if (!b.stuck) return;
    b.stuck = false;
    const a = -Math.PI / 2 + clamp(b.off / (pad.w / 2), -1, 1) * 0.9;
    b.vx = Math.cos(a) * speed; b.vy = Math.sin(a) * speed;
    sfx.bounce();
  };

  const curSpeed = () => speed * (slowT > 0 ? 0.7 : 1);

  const breakBrick = (br: Brick, byExplosion = false) => {
    if (!br.alive || br.kind === 'm') return;
    br.hp--;
    br.hit = 0.12;
    const cx = br.x + BW / 2, cy = br.y + BH / 2;
    if (br.hp > 0) { sfx.bounce(); fx.sparks(cx, cy, 5, '#ffffff', 160, 0.25); api.addScore(10); return; }
    br.alive = false;
    combo++;
    const mult = Math.min(1 + Math.floor(combo / 4), 8);
    const pts = (br.max * 40 + 10) * mult;
    api.addScore(pts);
    if (combo >= 4 && combo % 4 === 0) pops.add(cx, cy - 8, `x${mult}`, C.yellow, 13);
    fx.burst(cx, cy, 12, br.col, 200, 0.6, 3);
    fx.sparks(cx, cy, 6, '#ffffff', 260, 0.3);
    sfx.chain(Math.min(combo, 14));
    speed = Math.min(speed + 2.5, 660);
    if (br.max >= 2) api.hitstop(0.03);
    if (br.kind === 'x') {
      rings.add(cx, cy, '#ff8a3d', 70, 0.35, 4);
      api.shake(6); sfx.boom();
      fx.puff(cx, cy, 10, '#ff8a3d', 80, 0.7, 10);
      // queue neighbours (deferred to avoid deep recursion chains in one frame)
      setTimeoutSim(() => bricks.forEach(o => { if (o.alive && Math.abs(o.x - br.x) <= BW + GAP + 1 && Math.abs(o.y - br.y) <= BH + GAP + 1) { if (o.kind === 'm') { o.alive = false; fx.burst(o.x + BW / 2, o.y + BH / 2, 8, '#8a90a8', 160, 0.5, 3); } else breakBrick(o, true); } }));
    }
    if (!byExplosion && api.rnd() < 0.13) {
      const ks: PowerKind[] = ['W', 'M', 'L', 'S', 'C', 'B', 'W', 'M', 'L', '+'];
      caps.push({ x: cx, y: cy, k: api.pick(ks), spin: 0 });
    }
  };

  // tiny deterministic deferral queue (explosion chains ripple outward frame by frame)
  const deferred: { t: number; fn: () => void }[] = [];
  function setTimeoutSim(fn: () => void) { deferred.push({ t: 0.06, fn }); }

  const applyPower = (k: PowerKind) => {
    banner = POWER[k].name; bannerT = 1.1;
    sfx.power();
    rings.add(pad.x, padY, POWER[k].col, 90, 0.4, 3);
    switch (k) {
      case 'W': wideT = 14; break;
      case 'L': laserT = 10; break;
      case 'S': slowT = 10; break;
      case 'C': catchT = 12; break;
      case 'B': barrier = 1; break;
      case '+': lives = Math.min(lives + 1, 6); break;
      case 'M': {
        const add: Ball[] = [];
        for (const b of balls.slice(0, 4)) {
          if (b.stuck) launch(b);
          const sp = Math.hypot(b.vx, b.vy) || curSpeed();
          const a = Math.atan2(b.vy, b.vx);
          for (const da of [-0.45, 0.45]) add.push({ x: b.x, y: b.y, vx: Math.cos(a + da) * sp, vy: Math.sin(a + da) * sp, stuck: false, off: 0, trail: [] });
        }
        balls.push(...add);
        break;
      }
    }
  };

  const loseLife = () => {
    lives--; combo = 0;
    sfx.hit(); api.shake(12); api.flash('#ff4757', 0.3);
    wideT = laserT = catchT = slowT = 0;
    if (lives <= 0) { state = 'dead'; stateT = 0; sfx.lose(); return; }
    newBall();
  };

  const stepBall = (b: Ball, dt: number) => {
    if (b.stuck) { b.x = pad.x + b.off; b.y = padY - BALL_R - 6; return true; }
    // keep speed constant at the target
    const sp = Math.hypot(b.vx, b.vy), target = curSpeed();
    if (sp > 0) { const k = target / sp; b.vx *= k; b.vy *= k; }
    // never allow near-horizontal travel (boring infinite volleys)
    if (Math.abs(b.vy) < target * 0.22) { b.vy = Math.sign(b.vy || -1) * target * 0.22; const s2 = Math.hypot(b.vx, b.vy); b.vx *= target / s2; b.vy *= target / s2; }
    const dist = target * dt;
    const n = Math.max(1, Math.ceil(dist / 4));
    for (let i = 0; i < n; i++) {
      b.x += (b.vx * dt) / n; b.y += (b.vy * dt) / n;
      if (b.x < BALL_R) { b.x = BALL_R; b.vx = Math.abs(b.vx); sfx.tick(); }
      if (b.x > w - BALL_R) { b.x = w - BALL_R; b.vx = -Math.abs(b.vx); sfx.tick(); }
      if (b.y < BALL_R + 40) { b.y = BALL_R + 40; b.vy = Math.abs(b.vy); sfx.tick(); }
      // paddle
      if (b.vy > 0) {
        const hit = circleRect(b.x, b.y, BALL_R, pad.x - pad.w / 2, padY, pad.w, 12);
        if (hit && b.y < padY + 6) {
          const off = clamp((b.x - pad.x) / (pad.w / 2), -1, 1);
          const a = -Math.PI / 2 + off * 1.05 + clamp(pad.vx / 2400, -0.25, 0.25);
          b.vx = Math.cos(a) * target; b.vy = Math.sin(a) * target;
          b.y = padY - BALL_R - 0.5;
          pad.squash = 1; combo = 0;
          sfx.bounce();
          fx.sparks(b.x, padY, 5, C.cyan, 180, 0.25, -Math.PI / 2, 1.6);
          if (catchT > 0) { b.stuck = true; b.off = b.x - pad.x; b.vx = b.vy = 0; return true; }
        }
      }
      // bricks: only test the few cells around the ball
      let hitB: Brick | null = null, nx = 0, ny = 0, best = 0;
      for (const br of bricks) {
        if (!br.alive || br.x > b.x + BALL_R + 2 || br.x + BW < b.x - BALL_R - 2 || br.y > b.y + BALL_R + 2 || br.y + BH < b.y - BALL_R - 2) continue;
        const c = circleRect(b.x, b.y, BALL_R, br.x, br.y, BW, BH);
        if (c && c.d > best) { best = c.d; hitB = br; nx = c.nx; ny = c.ny; }
      }
      if (hitB) {
        b.x += nx * best; b.y += ny * best;
        if (Math.abs(nx) > Math.abs(ny)) b.vx = Math.sign(nx) * Math.abs(b.vx); else b.vy = Math.sign(ny) * Math.abs(b.vy);
        if (hitB.kind === 'm') { sfx.tick(); hitB.hit = 0.1; fx.sparks(b.x, b.y, 3, '#c8ccdc', 140, 0.2); }
        else breakBrick(hitB);
      }
      if (b.y > h + 20) {
        if (barrier > 0) { barrier = 0; b.y = h - 20; b.vy = -Math.abs(b.vy); rings.add(b.x, h - 12, C.purple, 80, 0.3, 3); sfx.bounce(); }
        else return false;
      }
    }
    b.trail.unshift(b.x, b.y); if (b.trail.length > 16) b.trail.length = 16;
    return true;
  };

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      bannerT = Math.max(0, bannerT - dt);
      for (let i = deferred.length - 1; i >= 0; i--) { deferred[i].t -= dt; if (deferred[i].t <= 0) { const d = deferred.splice(i, 1)[0]; d.fn(); } }
      for (const br of bricks) br.hit = Math.max(0, br.hit - dt);

      if (state === 'dead') { stateT += dt; if (stateT > 1.4) api.gameOver({ message: `Wall ${level + 1}`, stats: { levels: levelsCleared } }); return; }
      if (state === 'clear') {
        stateT += dt;
        for (const b of balls) { b.trail.length = 0; }
        if (stateT > 1.8) { level++; build(); newBall(); state = 'play'; }
        return;
      }

      // timers
      wideT = Math.max(0, wideT - dt); laserT = Math.max(0, laserT - dt); catchT = Math.max(0, catchT - dt); slowT = Math.max(0, slowT - dt);
      pad.tw = wideT > 0 ? 150 : 92;
      pad.w += (pad.tw - pad.w) * Math.min(1, dt * 10);
      pad.squash = Math.max(0, pad.squash - dt * 5);

      // paddle: keyboard with acceleration, or follow pointer
      const prevX = pad.x;
      const ax = input.axisX();
      const p = input.pointer;
      if (p.active && (p.x !== lastPx || p.down)) { pad.x += (p.x - pad.x) * Math.min(1, dt * 22); lastPx = p.x; }
      if (ax) { pad.vx = clamp(pad.vx + ax * 5200 * dt, -720, 720); pad.x += pad.vx * dt; }
      else if (!p.active) pad.vx *= Math.exp(-dt * 18);
      pad.x = clamp(pad.x, pad.w / 2 + 2, w - pad.w / 2 - 2);
      pad.vx = ax ? pad.vx : (pad.x - prevX) / dt;

      if (input.pressed('a') || input.pointer.pressed || input.pressed('up')) {
        let launched = false;
        for (const b of balls) if (b.stuck) { launch(b); launched = true; }
        if (!launched && laserT > 0 && laserCd <= 0) { shots.push({ x: pad.x - pad.w / 2 + 8, y: padY }, { x: pad.x + pad.w / 2 - 8, y: padY }); laserCd = 0.22; sfx.laser(); }
      }
      laserCd -= dt;
      if (laserT > 0 && input.down('a') && laserCd <= 0 && balls.every(b => !b.stuck)) { shots.push({ x: pad.x - pad.w / 2 + 8, y: padY }, { x: pad.x + pad.w / 2 - 8, y: padY }); laserCd = 0.28; sfx.laser(); }

      // lasers
      for (const s of shots) {
        s.y -= 820 * dt;
        for (const br of bricks) if (br.alive && s.x > br.x && s.x < br.x + BW && s.y > br.y && s.y < br.y + BH) { s.y = -99; if (br.kind === 'm') { br.hit = 0.1; sfx.tick(); } else breakBrick(br); break; }
      }
      shots = shots.filter(s => s.y > 30);

      // balls
      balls = balls.filter(b => stepBall(b, dt));
      if (!balls.length) { loseLife(); if (state !== 'play') return; }

      // capsules
      for (const c of caps) {
        c.y += 150 * dt; c.spin += dt * 6;
        if (c.y > padY - 6 && c.y < padY + 14 && Math.abs(c.x - pad.x) < pad.w / 2 + 14) { c.y = h + 99; applyPower(c.k); api.addScore(100); }
      }
      caps = caps.filter(c => c.y < h + 20);

      api.intensity(0.45 + Math.min(0.5, (speed - 340) / 500 + (balls.length > 1 ? 0.15 : 0)));

      if (bricks.every(b => !b.alive || b.kind === 'm')) {
        state = 'clear'; stateT = 0; levelsCleared++;
        const bonus = 1000 * (level + 1) + lives * 250;
        api.addScore(bonus);
        pops.add(w / 2, h / 2 + 30, `+${bonus}`, C.yellow, 18, 1.6);
        sfx.levelUp(); api.flash('#ffffff', 0.35); rings.add(w / 2, h / 2, C.pink, 400, 0.8, 6);
        caps = []; shots = [];
      }
    },

    render(g) {
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#0c0418'); grd.addColorStop(1, '#05030a');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      // perspective grid floor
      g.strokeStyle = 'rgba(255,79,163,0.09)'; g.lineWidth = 1; g.beginPath();
      for (let i = 0; i < 14; i++) { const y = h - 140 + Math.pow(i / 14, 2) * 140 + ((t * 30) % 10) * (i / 14); g.moveTo(0, y); g.lineTo(w, y); }
      for (let i = -8; i <= 8; i++) { g.moveTo(w / 2 + i * 30, h - 140); g.lineTo(w / 2 + i * 120, h); }
      g.stroke();
      // frame
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, 38, w, 2);

      for (const br of bricks) {
        if (!br.alive) continue;
        const k = br.hit > 0 ? 1 : 0;
        if (br.kind === 'm') {
          g.fillStyle = k ? '#ffffff' : '#5e6378'; g.fillRect(br.x, br.y, BW, BH);
          g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(br.x, br.y, BW, 3);
          g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(br.x, br.y + BH - 3, BW, 3);
          g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(br.x + 6, br.y + 6, 3, 3); g.fillRect(br.x + BW - 9, br.y + 6, 3, 3);
          continue;
        }
        g.fillStyle = k ? '#ffffff' : br.col;
        g.globalAlpha = br.kind === 'n' ? 0.55 + 0.45 * (br.hp / br.max) : 1;
        roundRect(g, br.x, br.y, BW, BH, 3); g.fill();
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(br.x + 2, br.y + 2, BW - 4, 3);
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(br.x + 2, br.y + BH - 4, BW - 4, 2);
        if (br.max > 1 && br.hp < br.max) { // cracks
          g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 1.2; g.beginPath();
          g.moveTo(br.x + 10, br.y + 2); g.lineTo(br.x + 16, br.y + 9); g.lineTo(br.x + 12, br.y + BH - 2);
          if (br.hp < br.max - 1) { g.moveTo(br.x + 30, br.y + 2); g.lineTo(br.x + 26, br.y + 10); g.lineTo(br.x + 33, br.y + BH - 2); }
          g.stroke();
        }
        if (br.kind === 'x') { g.fillStyle = '#ffe2c0'; g.beginPath(); g.arc(br.x + BW / 2, br.y + BH / 2, 3 + Math.sin(t * 8) * 1, 0, 6.283); g.fill(); }
      }

      // capsules
      for (const c of caps) {
        const s = Math.abs(Math.cos(c.spin));
        g.fillStyle = POWER[c.k].col;
        roundRect(g, c.x - 16, c.y - 7, 32, 14, 7); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(c.x - 16, c.y + 1, 32, 6 * s);
        text(g, c.k, c.x, c.y + 1, { size: 8, align: 'center', baseline: 'middle', color: '#0a0a0f' });
      }
      // lasers
      g.fillStyle = C.red;
      for (const s of shots) g.fillRect(s.x - 1.5, s.y - 10, 3, 12);

      // barrier
      if (barrier > 0) { g.fillStyle = `rgba(167,139,250,${0.5 + Math.sin(t * 6) * 0.2})`; g.fillRect(0, h - 14, w, 3); }

      // paddle
      const sq = pad.squash;
      const pw = pad.w * (1 + sq * 0.08), ph = 12 * (1 - sq * 0.25);
      const px = pad.x - pw / 2, py = padY + (12 - ph);
      g.fillStyle = laserT > 0 ? C.red : C.cyan;
      roundRect(g, px, py, pw, ph, 6); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.6)'; roundRect(g, px + 6, py + 2, pw - 12, 3, 2); g.fill();
      if (catchT > 0) { g.fillStyle = C.yellow; g.fillRect(px + pw / 2 - 10, py - 2, 20, 2); }
      if (laserT > 0) { g.fillStyle = '#ffd0d4'; g.fillRect(px + 5, py - 5, 6, 6); g.fillRect(px + pw - 11, py - 5, 6, 6); }

      // balls + trails
      for (const b of balls) {
        for (let i = 2; i < b.trail.length; i += 2) {
          g.globalAlpha = (1 - i / b.trail.length) * 0.4;
          g.fillStyle = slowT > 0 ? C.green : C.pink;
          const r = BALL_R * (1 - i / b.trail.length * 0.6);
          g.beginPath(); g.arc(b.trail[i], b.trail[i + 1], r, 0, 6.283); g.fill();
        }
        g.globalAlpha = 1;
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(b.x, b.y, BALL_R, 0, 6.283); g.fill();
        if (b.stuck) {
          const a = -Math.PI / 2 + clamp(b.off / (pad.w / 2), -1, 1) * 0.9;
          g.strokeStyle = 'rgba(255,255,255,0.35)'; g.setLineDash([4, 6]); g.lineWidth = 1.5;
          g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x + Math.cos(a) * 80, b.y + Math.sin(a) * 80); g.stroke(); g.setLineDash([]);
        }
      }

      fx.render(g); rings.render(g); pops.render(g);

      // HUD
      text(g, `WALL ${level + 1}`, 14, 14, { size: 9, color: C.dim });
      for (let i = 0; i < lives; i++) { g.fillStyle = C.cyan; roundRect(g, w - 26 - i * 24, 13, 18, 6, 3); g.fill(); }
      const timers: [number, string][] = [[wideT, 'W'], [laserT, 'L'], [catchT, 'C'], [slowT, 'S']];
      let tx = w / 2 - 60;
      for (const [v, k] of timers) if (v > 0) {
        const pk = k as PowerKind;
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(tx, 16, 26, 4);
        g.fillStyle = POWER[pk].col; g.fillRect(tx, 16, 26 * Math.min(1, v / 12), 4);
        text(g, k, tx + 13, 23, { size: 6, align: 'center', color: POWER[pk].col });
        tx += 32;
      }
      if (combo >= 4) text(g, `COMBO x${Math.min(1 + Math.floor(combo / 4), 8)}`, w / 2, 46, { size: 8, align: 'center', color: C.yellow });
      if (bannerT > 0) text(g, banner, w / 2, h / 2 + 60, { size: 16, align: 'center', color: C.white, alpha: Math.min(1, bannerT * 2), shadow: true });
      if (balls.some(b => b.stuck) && state === 'play') text(g, 'SPACE / CLICK TO LAUNCH', w / 2, padY - 70, { size: 8, align: 'center', color: C.white, alpha: 0.5 + 0.5 * Math.sin(t * 4) });
      if (state === 'clear') text(g, 'WALL CLEARED', w / 2, h / 2, { size: 20, align: 'center', color: C.yellow, shadow: true });
      vignetteSoft(g, w, h, 0.45);
    },
  };
};

export default prismbreak;
