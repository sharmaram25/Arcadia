import { Input, type Btn } from './input';
import { sfx } from './audio';
import { pollPad } from './gamepad';
import type { EndInfo, Game, GameAPI, GameFactory } from './types';

const STEP = 1 / 60;
const MAX_STEPS = 5; // avoid spiral-of-death after long frames
const BTNS: Btn[] = ['left', 'right', 'up', 'down', 'a', 'b'];

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RunnerOpts {
  w: number;
  h: number;
  seed: number;
  best: number;
  daily: boolean;
  textInput?: boolean;
  /** Bloom strength 0..1 (0 disables). Games on light backgrounds lower it. */
  glow?: number;
  /** 0 disables screen shake (reduce-motion), 1 is default. */
  shake?: number;
  onScore: (score: number) => void;
  onEnd: (score: number, info: EndInfo, seconds: number) => void;
  onPadStart?: () => void;
  /** The controller vanished mid-run (flat battery, unplugged). */
  onPadLost?: () => void;
  /** The game threw. The loop has stopped; restart() is safe to call. */
  onCrash?: (e: unknown) => void;
  onIntensity?: (v: number) => void;
}

/** Detect ctx.filter support once (Safari < 18 silently ignores it). */
let filterOk: boolean | null = null;
function canFilter() {
  if (filterOk === null) {
    try {
      const t = document.createElement('canvas').getContext('2d')!;
      t.filter = 'blur(2px)';
      filterOk = t.filter === 'blur(2px)';
    } catch { filterOk = false; }
  }
  return filterOk;
}

/**
 * Drives a single game: fixed-timestep simulation, DPR-aware canvas, input
 * routing (keyboard, pointer, gamepad), pause semantics and the shared
 * "feel" layer — trauma shake, hit-stop, slow-mo, flash and a bloom pass.
 * When paused the rAF loop is fully stopped, so an idle tab costs zero CPU.
 */
export class Runner {
  readonly input = new Input();
  private game: Game | null = null;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private time = 0;
  private score = 0;
  private ended = false;
  private paused = false;
  private k = 1; // backing pixels per game unit
  private displayScale = 1;
  private rnd: () => number;
  private disposed = false;
  private crashed = false;
  private padSeen = false;
  /** Pad buttons still down from the menu that (re)started play; ignored until released. */
  private padStale = new Set<Btn>();

  // feel
  private trauma = 0;
  private phase = [0, 0, 0];
  private freeze = 0;
  private slowScale = 1;
  private slowT = 0;
  private flashC = '#fff';
  private flashA = 0;
  private lowFx = false;
  private workEma = 4;
  private slowFrames = 0;

  // bloom buffers
  private bc: HTMLCanvasElement | null = null;
  private bg: CanvasRenderingContext2D | null = null;
  private bc2: HTMLCanvasElement | null = null;
  private bg2: CanvasRenderingContext2D | null = null;

  constructor(private canvas: HTMLCanvasElement, private factory: GameFactory, private opts: RunnerOpts) {
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) throw new Error('Canvas 2D unavailable');
    this.ctx = ctx;
    this.rnd = mulberry32(opts.seed);
    this.input.textMode = !!opts.textInput;
    this.resize();
    this.bind();
    this.boot();
  }

  private boot() {
    this.score = 0; this.time = 0; this.ended = false; this.acc = 0;
    this.trauma = 0; this.freeze = 0; this.slowT = 0; this.slowScale = 1; this.flashA = 0;
    this.rnd = mulberry32(this.opts.seed);
    this.input.reset();
    const self = this;
    const api: GameAPI = {
      w: this.opts.w, h: this.opts.h, ctx: this.ctx, input: this.input, sfx,
      rnd: () => self.rnd(),
      rndInt: (a, b) => a + Math.floor(self.rnd() * (b - a + 1)),
      pick: arr => arr[Math.floor(self.rnd() * arr.length)],
      shuffle: arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(self.rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; },
      get score() { return self.score; },
      setScore(n) { n = Math.max(0, Math.floor(n)); if (n !== self.score) { self.score = n; self.opts.onScore(n); } },
      addScore(n) { api.setScore(self.score + n); },
      best: this.opts.best,
      daily: this.opts.daily,
      get time() { return self.time; },
      gameOver(info = {}) {
        if (self.ended) return;
        self.ended = true;
        self.opts.onEnd(self.score, info, self.time);
      },
      shake(i) {
        const s = self.opts.shake ?? 1;
        if (!s) return;
        if (self.trauma < 0.5) self.phase = [Math.random() * 99, Math.random() * 99, Math.random() * 99];
        self.trauma = Math.min(28, Math.max(self.trauma, i * s) + i * s * 0.25);
      },
      hitstop(s) { if ((self.opts.shake ?? 1) > 0) self.freeze = Math.min(0.14, Math.max(self.freeze, s)); },
      slowmo(scale, s) { self.slowScale = Math.max(0.05, Math.min(1, scale)); self.slowT = s; },
      flash(color = '#ffffff', strength = 0.5) { self.flashC = color; self.flashA = Math.max(self.flashA, Math.min(1, strength) * ((self.opts.shake ?? 1) > 0 ? 1 : 0.4)); },
      intensity(v) { self.opts.onIntensity?.(v); },
      get lowFx() { return self.lowFx; },
    };
    this.game?.destroy?.();
    this.game = this.factory(api);
    this.opts.onScore(0);
  }

  /** Fresh run. Daily runs pass the same seed again; free play passes a new one. */
  restart(o: { best?: number; seed?: number } = {}) {
    if (this.disposed) return;
    if (o.best !== undefined) this.opts.best = o.best;
    if (o.seed !== undefined) this.opts.seed = o.seed;
    this.crashed = false;
    try { this.boot(); } catch (e) { this.crash(e); return; }
    this.resume();
  }

  /** A throw inside rAF would otherwise just freeze the picture with the UI still saying "playing". */
  private crash(e: unknown) {
    this.crashed = true;
    this.paused = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    console.error(e);
    this.opts.onCrash?.(e);
  }

  setFx(o: { glow?: number; shake?: number }) {
    if (o.glow !== undefined) this.opts.glow = o.glow;
    if (o.shake !== undefined) this.opts.shake = o.shake;
    if (this.paused && this.game) this.draw(0);
  }

  /**
   * Render at the true on-screen resolution (not a blurry upscale), capped so a
   * 4K fullscreen canvas never exceeds ~4.5M pixels of fill per frame.
   */
  resize(displayScale = this.displayScale) {
    this.displayScale = displayScale;
    const dpr = window.devicePixelRatio || 1;
    const maxK = Math.sqrt(4_500_000 / (this.opts.w * this.opts.h));
    const k = Math.max(0.5, Math.min(displayScale * dpr, maxK));
    const cw = Math.round(this.opts.w * k), ch = Math.round(this.opts.h * k);
    if (cw === this.canvas.width && ch === this.canvas.height) return;
    this.k = k;
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.bc = null; // bloom buffers re-created at the new size
    if (this.game) this.draw(0);
  }

  start() { this.paused = false; this.kick(); }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.input.reset();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.draw(0); // keep last frame visible
  }

  resume() {
    if (this.disposed || this.crashed) return;
    if (this.paused) {
      const s = pollPad();
      this.padSeen = s.connected;
      this.padStale = new Set(BTNS.filter(b => s.btn[b]));
    }
    this.paused = false;
    this.kick();
  }

  get isPaused() { return this.paused; }
  get isEnded() { return this.ended; }
  get isLowFx() { return this.lowFx; }

  private kick() {
    if (this.raf || this.disposed) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private pollPad() {
    const s = pollPad();
    if (!s.connected) {
      if (!this.padSeen) return;
      // Whatever it was holding would otherwise stay held forever.
      this.padSeen = false;
      for (const b of BTNS) this.input.padSet(b, false);
      if (!this.ended) this.opts.onPadLost?.();
      return;
    }
    this.padSeen = true;
    for (const b of BTNS) {
      if (this.padStale.has(b)) { if (!s.btn[b]) this.padStale.delete(b); continue; }
      this.input.padSet(b, s.btn[b]);
    }
    if (s.hit.has('start')) this.opts.onPadStart?.();
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (this.paused || this.disposed) return;
    try { this.tick(now); } catch (e) { this.crash(e); return; }
    // tick() may have paused or torn us down (controller lost, game over → navigation)
    if (!this.paused && !this.disposed) this.kickNext();
  };

  private kickNext() { if (!this.raf) this.raf = requestAnimationFrame(this.frame); }

  private tick(now: number) {
    const t0 = performance.now();
    const real = Math.min((now - this.last) / 1000, 0.25);
    this.last = now;
    this.pollPad();
    if (this.paused) return;

    if (this.freeze > 0) { this.freeze -= real; }
    else {
      let scale = 1;
      if (this.slowT > 0) { this.slowT -= real; scale = this.slowScale; }
      this.acc += real * scale;
    }
    let steps = 0;
    // After game over we keep simulating briefly so explosions finish, but
    // the game is told nothing new; games should ignore input once ended.
    while (this.acc >= STEP && steps < MAX_STEPS && this.freeze <= 0) {
      this.game!.update(STEP);
      this.input.endStep(STEP);
      if (!this.ended) this.time += STEP;
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.draw(real);

    // Adaptive quality: if simulation+render work stays heavy, drop bloom.
    const work = performance.now() - t0;
    this.workEma += (work - this.workEma) * 0.05;
    if (!this.lowFx) {
      if (this.workEma > 10 || real > 0.04) this.slowFrames++; else this.slowFrames = Math.max(0, this.slowFrames - 2);
      if (this.slowFrames > 120) this.lowFx = true;
    }
  }

  private draw(real: number) {
    if (this.crashed || !this.game) return;
    const g = this.ctx;
    const { w, h } = this.opts;
    const k = this.k;
    if (this.trauma > 0.15) {
      const t = performance.now() / 1000;
      const [p0, p1, p2] = this.phase;
      const a = this.trauma;
      const ox = a * (Math.sin(t * 53.1 + p0) * 0.62 + Math.sin(t * 91.7 + p1) * 0.38) * 0.5;
      const oy = a * (Math.sin(t * 47.3 + p1) * 0.62 + Math.sin(t * 83.9 + p2) * 0.38) * 0.5;
      const rot = a * 0.0011 * Math.sin(t * 37.7 + p2);
      if (!this.paused) this.trauma *= Math.exp(-real * 7.5);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#000'; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
      g.setTransform(k, 0, 0, k, 0, 0);
      g.translate(w / 2 + ox, h / 2 + oy); g.rotate(rot); g.translate(-w / 2, -h / 2);
    } else {
      this.trauma = 0;
      g.setTransform(k, 0, 0, k, 0, 0);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.shadowBlur = 0;
    g.save();
    this.game!.render(g);
    g.restore();

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const glow = this.lowFx ? 0 : this.opts.glow ?? 1;
    if (glow > 0.01) this.bloom(glow);
    if (this.flashA > 0.01) {
      g.globalAlpha = this.flashA; g.fillStyle = this.flashC;
      g.fillRect(0, 0, this.canvas.width, this.canvas.height);
      g.globalAlpha = 1;
      if (!this.paused) this.flashA *= Math.exp(-real * 11);
    } else this.flashA = 0;
  }

  /**
   * Cheap bloom: downsample the frame 4×, push darks to black with a contrast
   * filter (a soft threshold), blur, and add it back with 'lighter'. Works on
   * any canvas; browsers without ctx.filter get a double-downsample blur.
   */
  private bloom(strength: number) {
    const W = this.canvas.width, H = this.canvas.height;
    const bw = Math.max(32, Math.ceil(W / 4)), bh = Math.max(32, Math.ceil(H / 4));
    if (!this.bc || this.bc.width !== bw || this.bc.height !== bh) {
      this.bc = document.createElement('canvas'); this.bc.width = bw; this.bc.height = bh;
      this.bg = this.bc.getContext('2d');
      this.bc2 = document.createElement('canvas'); this.bc2.width = Math.ceil(bw / 4); this.bc2.height = Math.ceil(bh / 4);
      this.bg2 = this.bc2.getContext('2d');
    }
    const b = this.bg!, g = this.ctx;
    b.globalCompositeOperation = 'copy';
    b.imageSmoothingEnabled = true;
    if (canFilter()) {
      b.filter = `contrast(2.1) brightness(0.85) saturate(1.3) blur(${Math.max(2, bw / 110).toFixed(1)}px)`;
      b.drawImage(this.canvas, 0, 0, bw, bh);
      b.filter = 'none';
    } else {
      b.drawImage(this.canvas, 0, 0, bw, bh);
      const b2 = this.bg2!, c2 = this.bc2!;
      b2.globalCompositeOperation = 'copy'; b2.imageSmoothingEnabled = true;
      b2.drawImage(this.bc!, 0, 0, c2.width, c2.height);
      b.drawImage(c2, 0, 0, bw, bh);
      strength *= 0.55;
    }
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.55 * strength;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.bc!, 0, 0, W, H);
    g.restore();
  }

  // ── DOM wiring ────────────────────────────────────────────────
  private onKeyDown = (e: KeyboardEvent) => {
    if (this.paused || this.ended || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.code === 'Enter' || e.code === 'Space') {
      // A control the player tabbed to keeps its own activation keys.
      if (t?.closest?.('button, a')) return;
      // Still held from "press Enter to start": not a jump, a shot or a hard drop.
      if (e.repeat && !this.input.isHeld(e.code)) { e.preventDefault(); return; }
    }
    if (this.input.keyDown(e.code, e.key)) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent) => this.input.keyUp(e.code);
  private toGame(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * this.opts.w, ((e.clientY - r.top) / r.height) * this.opts.h] as const;
  }
  private onPDown = (e: PointerEvent) => {
    if (this.paused) return;
    const [x, y] = this.toGame(e);
    this.input.pointerDown(x, y, e.button === 2, e.pointerType === 'touch');
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    e.preventDefault();
  };
  private onPMove = (e: PointerEvent) => { const [x, y] = this.toGame(e); this.input.pointerMove(x, y); };
  private onPUp = () => this.input.pointerUp();
  private onCtx = (e: Event) => e.preventDefault();
  private onBlur = () => this.input.reset();

  private bind() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('pointerdown', this.onPDown);
    this.canvas.addEventListener('pointermove', this.onPMove);
    this.canvas.addEventListener('pointerup', this.onPUp);
    this.canvas.addEventListener('pointercancel', this.onPUp);
    this.canvas.addEventListener('contextmenu', this.onCtx);
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('pointerdown', this.onPDown);
    this.canvas.removeEventListener('pointermove', this.onPMove);
    this.canvas.removeEventListener('pointerup', this.onPUp);
    this.canvas.removeEventListener('pointercancel', this.onPUp);
    this.canvas.removeEventListener('contextmenu', this.onCtx);
    this.game?.destroy?.();
    this.game = null;
  }
}
