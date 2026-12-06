// Drawing toolkit shared by all games. Avoids shadowBlur in hot paths (it is
// the single most expensive canvas op): glow comes from the runner's bloom pass
// plus additive particles, so games just draw bright colours on dark grounds.

let pixelFamily = '';
function pixel() {
  if (!pixelFamily && typeof document !== 'undefined') {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--font-pixel').trim();
    pixelFamily = v || 'monospace';
  }
  return pixelFamily || 'monospace';
}
let uiFamily = '';
function ui() {
  if (!uiFamily && typeof document !== 'undefined') {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim();
    uiFamily = v ? `${v}, system-ui, sans-serif` : 'system-ui, sans-serif';
  }
  return uiFamily || 'system-ui, sans-serif';
}

export const C = {
  bg: '#07080f',
  cyan: '#5ef2ff',
  pink: '#ff4fa3',
  yellow: '#ffd23f',
  green: '#4dff8a',
  purple: '#a78bfa',
  orange: '#ff8a3d',
  red: '#ff4757',
  blue: '#4d8dff',
  white: '#f2f4ff',
  dim: '#5a6080',
};

interface TextOpts {
  size?: number;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  font?: 'pixel' | 'mono' | 'sans';
  alpha?: number;
  weight?: string;
  /** Dark drop-shadow offset for legibility over busy scenes. */
  shadow?: boolean;
}

export function text(g: CanvasRenderingContext2D, s: string | number, x: number, y: number, o: TextOpts = {}) {
  const size = o.size ?? 12;
  const fam = o.font === 'mono' ? 'ui-monospace, Menlo, Consolas, monospace'
    : o.font === 'sans' ? ui() : pixel();
  g.font = `${o.weight ?? ''} ${size}px ${fam}`;
  g.textAlign = o.align ?? 'left';
  g.textBaseline = o.baseline ?? 'top';
  if (o.alpha !== undefined) g.globalAlpha = o.alpha;
  if (o.shadow) { g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(String(s), x + Math.max(1, size / 10), y + Math.max(1, size / 10)); }
  g.fillStyle = o.color ?? C.white;
  g.fillText(String(s), x, y);
  if (o.alpha !== undefined) g.globalAlpha = 1;
}

export function clear(g: CanvasRenderingContext2D, w: number, h: number, color = C.bg) {
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
}

/** Cheap glow: draws a soft halo by stacking a translucent rect. */
export function glowRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  g.fillStyle = color;
  g.globalAlpha = 0.18;
  g.fillRect(x - 3, y - 3, w + 6, h + 6);
  g.globalAlpha = 1;
  g.fillRect(x, y, w, h);
}

export function glowCircle(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = color;
  g.globalAlpha = 0.2;
  g.beginPath(); g.arc(x, y, r * 1.8, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Bevelled block (falling-block / brick style) with highlight and shade. */
export function bevel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, depth = 3) {
  g.fillStyle = color; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x, y, w, depth); g.fillRect(x, y, depth, h);
  g.fillStyle = 'rgba(0,0,0,0.32)'; g.fillRect(x, y + h - depth, w, depth); g.fillRect(x + w - depth, y, depth, h);
}

/** Static backdrop rendered once to an offscreen canvas. */
export function makeBackdrop(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  draw(g);
  return (target: CanvasRenderingContext2D, x = 0, y = 0) => target.drawImage(c, x, y, w, h);
}

export function stars(g: CanvasRenderingContext2D, w: number, h: number, n: number, rnd = Math.random) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.6})`;
    const s = rnd() < 0.1 ? 2 : 1;
    g.fillRect(rnd() * w, rnd() * h, s, s);
  }
}

/** Soft radial vignette, cached per size. */
const vigCache = new Map<string, CanvasGradient>();
export function vignetteSoft(g: CanvasRenderingContext2D, w: number, h: number, strength = 0.55) {
  const key = `${w}x${h}x${strength}`;
  let grd = vigCache.get(key);
  if (!grd) {
    grd = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, `rgba(0,0,0,${strength})`);
    vigCache.set(key, grd);
  }
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
}

// ── Particles v2: fixed-size typed arrays, zero allocation per frame ──
const K_SQUARE = 0, K_SPARK = 1, K_DOT = 2;

export class Particles {
  private x: Float32Array; private y: Float32Array;
  private vx: Float32Array; private vy: Float32Array;
  private life: Float32Array; private max: Float32Array;
  private size: Float32Array; private drag: Float32Array;
  private kind: Uint8Array; private shrink: Uint8Array;
  private col: string[];
  private n = 0;
  /** Additive blending makes overlapping particles bloom; set false on light backgrounds. */
  additive = true;
  constructor(private cap = 400, private gravity = 0) {
    this.x = new Float32Array(cap); this.y = new Float32Array(cap);
    this.vx = new Float32Array(cap); this.vy = new Float32Array(cap);
    this.life = new Float32Array(cap); this.max = new Float32Array(cap);
    this.size = new Float32Array(cap); this.drag = new Float32Array(cap);
    this.kind = new Uint8Array(cap); this.shrink = new Uint8Array(cap);
    this.col = new Array(cap).fill('#fff');
  }
  get count() { return this.n; }
  private slot() { return this.n < this.cap ? this.n++ : Math.floor(Math.random() * this.cap); }
  private emit(x: number, y: number, a: number, s: number, life: number, size: number, color: string, kind: number, drag: number, shrink: boolean) {
    const k = this.slot();
    this.x[k] = x; this.y[k] = y;
    this.vx[k] = Math.cos(a) * s; this.vy[k] = Math.sin(a) * s;
    this.life[k] = this.max[k] = life;
    this.size[k] = size; this.col[k] = color; this.kind[k] = kind; this.drag[k] = drag; this.shrink[k] = shrink ? 1 : 0;
  }
  /** Classic square burst (API-compatible with v1). */
  burst(x: number, y: number, count: number, color: string, speed = 120, life = 0.6, size = 2) {
    for (let i = 0; i < count; i++) {
      this.emit(x, y, Math.random() * Math.PI * 2, speed * (0.3 + Math.random() * 0.7), life * (0.6 + Math.random() * 0.4), size, color, K_SQUARE, 0, false);
    }
  }
  /** Velocity-stretched streaks: reads as hot shrapnel. `dir`/`spread` aim a cone. */
  sparks(x: number, y: number, count: number, color: string, speed = 260, life = 0.45, dir = 0, spread = Math.PI * 2, width = 1.6) {
    for (let i = 0; i < count; i++) {
      const a = dir + (Math.random() - 0.5) * spread;
      this.emit(x, y, a, speed * (0.4 + Math.random() * 0.8), life * (0.5 + Math.random() * 0.5), width, color, K_SPARK, 3.5, false);
    }
  }
  /** Soft round puffs that shrink as they fade (smoke, dust, magic). */
  puff(x: number, y: number, count: number, color: string, speed = 60, life = 0.8, size = 6) {
    for (let i = 0; i < count; i++) {
      this.emit(x + (Math.random() - 0.5) * size, y + (Math.random() - 0.5) * size, Math.random() * Math.PI * 2, speed * Math.random(), life * (0.6 + Math.random() * 0.4), size * (0.6 + Math.random() * 0.6), color, K_DOT, 2.5, true);
    }
  }
  /** Single particle with explicit velocity (trails, exhaust). */
  one(x: number, y: number, vx: number, vy: number, color: string, life = 0.4, size = 2, kind: 'square' | 'spark' | 'dot' = 'square') {
    const k = this.slot();
    this.x[k] = x; this.y[k] = y; this.vx[k] = vx; this.vy[k] = vy;
    this.life[k] = this.max[k] = life; this.size[k] = size; this.col[k] = color;
    this.kind[k] = kind === 'spark' ? K_SPARK : kind === 'dot' ? K_DOT : K_SQUARE;
    this.drag[k] = kind === 'dot' ? 2 : 0; this.shrink[k] = kind === 'dot' ? 1 : 0;
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const j = --this.n; // swap-remove
        this.x[i] = this.x[j]; this.y[i] = this.y[j];
        this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j];
        this.life[i] = this.life[j]; this.max[i] = this.max[j];
        this.size[i] = this.size[j]; this.col[i] = this.col[j];
        this.kind[i] = this.kind[j]; this.drag[i] = this.drag[j]; this.shrink[i] = this.shrink[j];
        i--; continue;
      }
      const d = this.drag[i];
      if (d) { const f = Math.exp(-d * dt); this.vx[i] *= f; this.vy[i] *= f; }
      this.vy[i] += this.gravity * dt;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt;
    }
  }
  render(g: CanvasRenderingContext2D) {
    if (!this.n) return;
    const prevOp = g.globalCompositeOperation;
    if (this.additive) g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (let i = 0; i < this.n; i++) {
      const k = this.life[i] / this.max[i];
      g.globalAlpha = k < 1 ? k : 1;
      const c = this.col[i];
      const kind = this.kind[i];
      if (kind === K_SPARK) {
        g.strokeStyle = c; g.lineWidth = this.size[i];
        const len = 0.035;
        g.beginPath(); g.moveTo(this.x[i], this.y[i]); g.lineTo(this.x[i] - this.vx[i] * len, this.y[i] - this.vy[i] * len); g.stroke();
      } else if (kind === K_DOT) {
        const s = this.shrink[i] ? this.size[i] * (0.3 + 0.7 * k) : this.size[i];
        g.fillStyle = c; g.beginPath(); g.arc(this.x[i], this.y[i], s / 2, 0, 6.2832); g.fill();
      } else {
        const s = this.shrink[i] ? this.size[i] * k : this.size[i];
        g.fillStyle = c; g.fillRect(this.x[i] - s / 2, this.y[i] - s / 2, s, s);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = prevOp;
  }
  clear() { this.n = 0; }
}

/** Expanding shockwave rings. */
export class Rings {
  private list: { x: number; y: number; r0: number; r1: number; t: number; d: number; c: string; w: number }[] = [];
  add(x: number, y: number, color: string, radius = 60, dur = 0.35, width = 3, r0 = 4) {
    if (this.list.length > 40) this.list.shift();
    this.list.push({ x, y, r0, r1: radius, t: 0, d: dur, c: color, w: width });
  }
  update(dt: number) {
    for (const r of this.list) r.t += dt;
    if (this.list.length && this.list[0].t >= this.list[0].d) this.list = this.list.filter(r => r.t < r.d);
  }
  render(g: CanvasRenderingContext2D) {
    if (!this.list.length) return;
    const prev = g.globalCompositeOperation;
    g.globalCompositeOperation = 'lighter';
    for (const r of this.list) {
      const k = r.t / r.d, e = 1 - (1 - k) * (1 - k) * (1 - k);
      g.globalAlpha = 1 - k;
      g.strokeStyle = r.c; g.lineWidth = r.w * (1 - k) + 0.5;
      g.beginPath(); g.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * e, 0, 6.2832); g.stroke();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = prev;
  }
  clear() { this.list = []; }
}

/** Floating score text: pops in with overshoot, drifts up, fades. */
export class Popups {
  private list: { x: number; y: number; s: string; t: number; d: number; c: string; size: number }[] = [];
  add(x: number, y: number, s: string | number, color = C.white, size = 12, dur = 0.8) {
    if (this.list.length > 30) this.list.shift();
    this.list.push({ x, y, s: String(s), t: 0, d: dur, c: color, size });
  }
  update(dt: number) {
    for (const p of this.list) { p.t += dt; p.y -= 34 * dt * (1 - p.t / p.d); }
    if (this.list.length && this.list[0].t >= this.list[0].d) this.list = this.list.filter(p => p.t < p.d);
  }
  render(g: CanvasRenderingContext2D) {
    for (const p of this.list) {
      const k = p.t / p.d;
      const pop = k < 0.15 ? easeOutBack(k / 0.15) : 1;
      text(g, p.s, p.x, p.y, { size: Math.max(1, p.size * pop), align: 'center', baseline: 'middle', color: p.c, alpha: k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1, shadow: true });
    }
  }
  clear() { this.list = []; }
}

/** Value that eases toward a target each frame (smooth HUD counters, camera). */
export class Smooth {
  constructor(public v = 0, private rate = 12) {}
  to(target: number, dt: number) { this.v += (target - this.v) * (1 - Math.exp(-this.rate * dt)); return this.v; }
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const dist2 = (ax: number, ay: number, bx: number, by: number) => (ax - bx) ** 2 + (ay - by) ** 2;
export const rectsOverlap = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number) =>
  ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => t * t * (3 - 2 * t);
export const easeOutBack = (t: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
export const easeOutElastic = (t: number) => t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1;
export const TAU = Math.PI * 2;
export const angleDiff = (a: number, b: number) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

/** hsl → css string helper. */
export const hsl = (h: number, s = 80, l = 60, a = 1) => (a === 1 ? `hsl(${h},${s}%,${l}%)` : `hsla(${h},${s}%,${l}%,${a})`);

/** Standard "dead" fade overlay games can call while the host card animates in. */
export function vignette(g: CanvasRenderingContext2D, w: number, h: number, a = 0.5) {
  g.fillStyle = `rgba(0,0,0,${a})`;
  g.fillRect(0, 0, w, h);
}

/** Circle vs axis-aligned rect overlap; returns penetration normal or null. */
export function circleRect(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number) {
  const nx = clamp(cx, rx, rx + rw), ny = clamp(cy, ry, ry + rh);
  const dx = cx - nx, dy = cy - ny, d2 = dx * dx + dy * dy;
  if (d2 > r * r) return null;
  if (d2 === 0) { // centre inside: push out along the shallowest axis
    const l = cx - rx, rr = rx + rw - cx, t = cy - ry, b = ry + rh - cy;
    const m = Math.min(l, rr, t, b);
    return m === l ? { nx: -1, ny: 0, d: r + l } : m === rr ? { nx: 1, ny: 0, d: r + rr } : m === t ? { nx: 0, ny: -1, d: r + t } : { nx: 0, ny: 1, d: r + b };
  }
  const d = Math.sqrt(d2);
  return { nx: dx / d, ny: dy / d, d: r - d };
}
