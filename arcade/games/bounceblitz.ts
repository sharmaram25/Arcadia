import type { GameFactory } from '../core/types';
import { C, Particles, Popups, Rings, clamp, roundRect, text, vignetteSoft } from '../core/draw';

// Paddle duel vs a predictive AI. Spin from paddle motion curves the ball;
// fast swings smash. First to 7 (win by 2) takes the match; each match the
// bot reacts faster, aims harder and errs less. Lose a match and it's over.

const PW = 104, PH = 14, BR = 8, TARGET = 7;
const NAMES = ['ROOKIE', 'SPARK', 'VOLT', 'SURGE', 'TEMPEST', 'NOVA', 'ZENITH', 'OMEGA'];

const bounceblitz: GameFactory = (api) => {
  const { input, sfx, w, h } = api;
  const fx = new Particles(400);
  const rings = new Rings();
  const pops = new Popups();
  const you = { x: w / 2, y: h - 46, vx: 0, flash: 0 };
  const bot = { x: w / 2, y: 46, vx: 0, flash: 0, target: w / 2, think: 0, err: 0 };
  const ball = { x: w / 2, y: h / 2, vx: 0, vy: 0, spin: 0, speed: 380, trail: [] as number[] };
  let ps = 0, bs = 0, match = 1, total = 0, rally = 0, bestRally = 0;
  let state: 'serve' | 'play' | 'point' | 'match' | 'over' = 'serve', stateT = 0, serveTo = 1, t = 0, lastPx = -1, banner = '';

  const lvl = () => Math.min(match - 1, 7);
  const botSpeed = () => 380 + lvl() * 70;
  const botReact = () => Math.max(0.04, 0.24 - lvl() * 0.028);
  const botError = () => Math.max(14, 78 - lvl() * 9); // > paddle half-width early on, so rookies whiff

  const serve = () => {
    ball.x = w / 2; ball.y = h / 2; ball.spin = 0; ball.trail.length = 0;
    ball.speed = 380 + lvl() * 12;
    const a = (api.rnd() - 0.5) * 0.7;
    ball.vx = Math.sin(a) * ball.speed; ball.vy = Math.cos(a) * ball.speed * serveTo;
    rally = 0; state = 'play'; sfx.select();
  };

  /** Where will the ball cross y? Simulates wall bounces (ignores spin's small drift). */
  const predict = (ty: number) => {
    let x = ball.x, y = ball.y, vx = ball.vx, vy = ball.vy;
    if ((ty - y) * vy <= 0) return w / 2;
    let guard = 0;
    while (guard++ < 20) {
      const tt = (ty - y) / vy;
      const nx = x + vx * tt;
      if (nx >= BR && nx <= w - BR) return nx;
      const wall = nx < BR ? BR : w - BR;
      const tw = (wall - x) / vx;
      x = wall; y += vy * tw; vx = -vx;
    }
    return x;
  };

  const hitPaddle = (p: typeof you, dirY: number, isYou: boolean) => {
    const off = clamp((ball.x - p.x) / (PW / 2), -1, 1);
    rally++; bestRally = Math.max(bestRally, rally);
    const smash = isYou && Math.abs(p.vx) > 700;
    ball.speed = Math.min(ball.speed * (smash ? 1.14 : 1.04), 980);
    const a = off * 1.0;
    ball.vx = Math.sin(a) * ball.speed; ball.vy = Math.cos(a) * ball.speed * dirY;
    ball.spin = clamp(p.vx * 0.9, -900, 900);
    ball.y = p.y + dirY * (PH / 2 + BR + 0.5);
    p.flash = 1;
    const col = isYou ? C.cyan : C.pink;
    fx.sparks(ball.x, ball.y, smash ? 18 : 8, col, smash ? 380 : 240, 0.35, dirY > 0 ? Math.PI / 2 : -Math.PI / 2, 1.8);
    rings.add(ball.x, ball.y, col, smash ? 80 : 40, 0.3, smash ? 4 : 2);
    if (smash) { sfx.boom(); api.shake(7); api.hitstop(0.05); pops.add(ball.x, ball.y - 24, 'SMASH', C.yellow, 13); }
    else sfx.bounce();
    if (!isYou) { bot.think = botReact(); bot.err = (api.rnd() - 0.5) * 2 * botError(); }
  };

  const point = (youWon: boolean) => {
    if (youWon) { ps++; total++; api.setScore(total); sfx.coin(); api.flash('#5ef2ff', 0.15); }
    else { bs++; sfx.hit(); api.shake(8); api.flash('#ff4fa3', 0.15); }
    fx.burst(ball.x, ball.y, 30, youWon ? C.cyan : C.pink, 260, 0.8, 3);
    serveTo = youWon ? -1 : 1;
    const done = (ps >= TARGET || bs >= TARGET) && Math.abs(ps - bs) >= 2;
    if (done) {
      if (ps > bs) {
        state = 'match'; banner = `MATCH WON · ${NAMES[lvl()]} DEFEATED`;
        api.slowmo(0.35, 0.8); sfx.levelUp(); rings.add(w / 2, h / 2, C.cyan, 300, 0.8, 6);
      } else { state = 'over'; banner = `${NAMES[lvl()]} WINS ${bs}–${ps}`; sfx.lose(); }
    } else { state = 'point'; banner = youWon ? 'POINT' : 'MISSED'; }
    stateT = 0;
  };

  return {
    update(dt) {
      t += dt;
      fx.update(dt); rings.update(dt); pops.update(dt);
      you.flash = Math.max(0, you.flash - dt * 4); bot.flash = Math.max(0, bot.flash - dt * 4);

      // player paddle: keyboard accel or pointer follow
      const prev = you.x;
      const ax = input.axisX();
      const p = input.pointer;
      if (p.active && (p.x !== lastPx || p.down)) { you.x += (p.x - you.x) * Math.min(1, dt * 24); lastPx = p.x; }
      if (ax) you.x += ax * 640 * dt;
      you.x = clamp(you.x, PW / 2, w - PW / 2);
      you.vx = (you.x - prev) / dt;

      // bot: wait out reaction time, then glide to the predicted point (+ aim error)
      bot.think -= dt;
      if (ball.vy < 0 && bot.think <= 0 && state === 'play') bot.target = predict(bot.y + PH / 2 + BR) + bot.err;
      else if (ball.vy > 0) bot.target += (w / 2 - bot.target) * dt * 1.5;
      const bprev = bot.x;
      const d = bot.target - bot.x;
      bot.x += clamp(d * 10, -botSpeed(), botSpeed()) * dt;
      bot.x = clamp(bot.x, PW / 2, w - PW / 2);
      bot.vx = (bot.x - bprev) / dt;

      if (state === 'over') { stateT += dt; if (stateT > 2) api.gameOver({ message: `Match ${match} · best rally ${bestRally}`, stats: { matches: match - 1, rally: bestRally } }); return; }
      if (state === 'match') { stateT += dt; if (stateT > 2.2) { match++; ps = bs = 0; state = 'serve'; stateT = 0; serveTo = 1; } return; }
      if (state === 'point') { stateT += dt; if (stateT > 1) { state = 'serve'; stateT = 0; } return; }
      if (state === 'serve') { stateT += dt; ball.x = w / 2; ball.y = h / 2; if (stateT > 0.9) serve(); return; }

      // ball with spin curve, sub-stepped
      const n = Math.max(1, Math.ceil((ball.speed * dt) / 5));
      for (let i = 0; i < n; i++) {
        const sdt = dt / n;
        ball.vx += ball.spin * sdt * 0.9;
        ball.spin *= Math.exp(-sdt * 1.6);
        // renormalise to the rally speed
        const sp = Math.hypot(ball.vx, ball.vy), k = ball.speed / sp;
        ball.vx *= k; ball.vy *= k;
        if (Math.abs(ball.vy) < ball.speed * 0.35) { ball.vy = Math.sign(ball.vy) * ball.speed * 0.35; ball.vx = Math.sign(ball.vx) * Math.sqrt(ball.speed ** 2 - ball.vy ** 2); }
        ball.x += ball.vx * sdt; ball.y += ball.vy * sdt;
        if (ball.x < BR) { ball.x = BR; ball.vx = Math.abs(ball.vx); ball.spin *= -0.5; sfx.tick(); fx.sparks(ball.x, ball.y, 3, C.white, 120, 0.2, 0, 1.2); }
        if (ball.x > w - BR) { ball.x = w - BR; ball.vx = -Math.abs(ball.vx); ball.spin *= -0.5; sfx.tick(); fx.sparks(ball.x, ball.y, 3, C.white, 120, 0.2, Math.PI, 1.2); }
        if (ball.vy > 0 && ball.y + BR >= you.y - PH / 2 && ball.y < you.y + PH / 2 && Math.abs(ball.x - you.x) < PW / 2 + BR) hitPaddle(you, -1, true);
        if (ball.vy < 0 && ball.y - BR <= bot.y + PH / 2 && ball.y > bot.y - PH / 2 && Math.abs(ball.x - bot.x) < PW / 2 + BR) hitPaddle(bot, 1, false);
        if (ball.y > h + 20) { point(false); return; }
        if (ball.y < -20) { point(true); return; }
      }
      ball.trail.unshift(ball.x, ball.y); if (ball.trail.length > 24) ball.trail.length = 24;
      const matchPoint = (ps >= TARGET - 1 && ps > bs) || (bs >= TARGET - 1 && bs > ps);
      api.intensity(Math.min(1, 0.45 + (ball.speed - 380) / 900 + (matchPoint ? 0.25 : 0)));
    },

    render(g) {
      g.fillStyle = '#07041a'; g.fillRect(0, 0, w, h);
      // court
      g.strokeStyle = 'rgba(167,139,250,0.12)'; g.lineWidth = 2;
      g.strokeRect(10, 10, w - 20, h - 20);
      g.setLineDash([10, 12]); g.beginPath(); g.moveTo(10, h / 2); g.lineTo(w - 10, h / 2); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.arc(w / 2, h / 2, 60, 0, 6.283); g.stroke();
      // giant score digits behind the court
      text(g, bs, w / 2, h / 2 - 90, { size: 72, align: 'center', baseline: 'middle', color: 'rgba(255,79,163,0.12)' });
      text(g, ps, w / 2, h / 2 + 90, { size: 72, align: 'center', baseline: 'middle', color: 'rgba(94,242,255,0.12)' });

      // trail
      for (let i = 2; i < ball.trail.length; i += 2) {
        const k = 1 - i / ball.trail.length;
        g.globalAlpha = k * 0.5; g.fillStyle = ball.vy > 0 ? C.pink : C.cyan;
        g.beginPath(); g.arc(ball.trail[i], ball.trail[i + 1], BR * (0.4 + k * 0.6), 0, 6.283); g.fill();
      }
      g.globalAlpha = 1;
      if (state === 'play' || state === 'serve') {
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(ball.x, ball.y, BR, 0, 6.283); g.fill();
        if (Math.abs(ball.spin) > 120) { // spin indicator
          g.strokeStyle = C.yellow; g.lineWidth = 2; g.beginPath();
          const s = t * Math.sign(ball.spin) * 18; g.arc(ball.x, ball.y, BR + 4, s, s + 1.6); g.stroke();
        }
      }

      const paddle = (pp: { x: number; y: number; flash: number }, col: string) => {
        g.fillStyle = col; roundRect(g, pp.x - PW / 2, pp.y - PH / 2, PW, PH, 7); g.fill();
        g.fillStyle = `rgba(255,255,255,${0.35 + pp.flash * 0.6})`; roundRect(g, pp.x - PW / 2 + 8, pp.y - PH / 2 + 3, PW - 16, 3, 2); g.fill();
      };
      paddle(bot, C.pink); paddle(you, C.cyan);

      fx.render(g); rings.render(g); pops.render(g);

      text(g, `VS ${NAMES[lvl()]}`, 18, 20, { size: 8, color: C.pink });
      text(g, `MATCH ${match}`, w - 18, 20, { size: 8, color: C.dim, align: 'right' });
      text(g, `${ps} – ${bs}`, w - 18, h - 28, { size: 10, color: C.white, align: 'right' });
      if (rally >= 4 && state === 'play') text(g, `RALLY ${rally}`, 18, h - 28, { size: 8, color: C.yellow });
      if (state === 'serve') text(g, ps === 0 && bs === 0 ? `MATCH ${match} · FIRST TO ${TARGET}` : 'READY', w / 2, h / 2 - 20, { size: 10, align: 'center', color: C.white, shadow: true });
      if (state === 'point' || state === 'match' || state === 'over') text(g, banner, w / 2, h / 2 - 20, { size: state === 'point' ? 14 : 11, align: 'center', color: state === 'over' ? C.pink : C.cyan, shadow: true });
      vignetteSoft(g, w, h, 0.4);
    },
  };
};

export default bounceblitz;
