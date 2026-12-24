'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pause, RotateCcw, Maximize, Play, SkipForward, Share2, LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { GameMeta } from '@/arcade/catalog';
import { controlsFor } from '@/arcade/controls';
import { Runner } from '@/arcade/core/runner';
import type { EndInfo, GameFactory } from '@/arcade/core/types';
import { sfx } from '@/arcade/core/audio';
import { music } from '@/arcade/core/music';
import { pollPad } from '@/arcade/core/gamepad';
import { streakOf, today, type Daily } from '@/arcade/daily';
import { MEDAL_NAME, nextTarget, nextUp, type Goal } from '@/arcade/progress';
import { addToTable, dayKey, getData, levelOf, medalFor, recordRun, touchRecent, useArcadeStore, type RunResult } from '@/arcade/store';
import { evaluate, type Achievement } from '@/arcade/achievements';
import { useDevice, useReducedMotion } from './hooks';
import { AchIcon, Bar, Kc, Medals, PixelIcon, fmt, fmtDur } from './bits';

type Phase = 'loading' | 'ready' | 'playing' | 'paused' | 'resuming' | 'over' | 'error';
/** Why play stopped, so the pause card can say so. */
type PauseWhy = 'you' | 'away' | 'pad';

interface Result { score: number; info: EndInfo; seconds: number; run: RunResult; unlocked: Achievement[]; next: Goal; streak: number; plays: number }

interface Props {
  meta: GameMeta;
  /** The challenge being played, or null for free play. */
  daily: Daily | null;
  /** The daily on screen belongs to a day that has ended. */
  onDayOver: () => void;
  onToast: (msg: string) => void;
}

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);
/** Ignore input this long after a run ends: the player is still mashing the last button. */
const END_LOCK = 700;
/** A beat to find the keys again before a real-time game moves. */
const COUNT_MS = 480;
const PAUSE_KICKER: Record<PauseWhy, string> = { you: 'GAME PAUSED', away: 'PAUSED WHILE YOU WERE AWAY', pad: 'CONTROLLER DISCONNECTED' };

export default function Stage({ meta, daily, onDayOver, onToast }: Props) {
  const router = useRouter();
  const store = useArcadeStore();
  const reduced = useReducedMotion();
  const [device, setDevice] = useDevice();
  const { crt, glow } = store.settings;
  const shake = store.settings.shake && !reduced;
  const cabRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mainBtn = useRef<HTMLButtonElement>(null);
  const runnerRef = useRef<Runner | null>(null);
  const scoreRef = useRef<HTMLElement>(null);
  const chaseRef = useRef<HTMLElement>(null);
  const bulbsRef = useRef<HTMLElement>(null);
  const countRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<Phase>('loading');
  const fxRef = useRef({ glow: 1, shake: 1 });
  const settleT = useRef(0);
  const lockT = useRef(0);
  const bestRef = useRef(0);
  const [phase, _setPhase] = useState<Phase>('loading');
  const [why, setWhy] = useState<PauseWhy>('you');
  const [count, setCount] = useState(3);
  const [locked, setLocked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [crashed, setCrashed] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [initials, setInitials] = useState('');
  const [entering, setEntering] = useState(false);
  const [size, setSize] = useState({ w: meta.w, h: meta.h, boxH: meta.h });
  // Only ever mounted in the browser, one instance per cabinet (see PlayView).
  const [best, setBest] = useState(() => getData().best[meta.id] ?? 0);
  const [say, setSay] = useState('');

  const controls = controlsFor(meta, device);
  const pad = device === 'pad';
  const dayNow = daily?.key ?? null;
  /** Thinking games wait for you anyway; anything that moves gets a countdown. */
  const realtime = !meta.tags.some(t => t === 'chill' || t === 'brain' || t === 'cards');

  const setPhase = useCallback((p: Phase) => { phaseRef.current = p; _setPhase(p); }, []);

  /** Keyboard focus goes to the screen while playing, so Space can't re-press the button that started it. */
  const focusScreen = () => canvasRef.current?.focus({ preventScroll: true });

  // ── The chase: the marquee bulbs light up towards the next medal (or your best) ──
  // Written straight to the DOM: it changes with every point scored.
  const chase = useRef<{ label: string; at: number } | null>(null);
  /** Returns what was just reached, if anything, so the caller can announce it. */
  const showChase = useCallback((score: number, prevBest: number, fresh = false): string | null => {
    const el = chaseRef.current, bulbs = bulbsRef.current;
    if (!el || !bulbs) return null;
    const t = nextTarget(score, meta.medals, prevBest);
    const was = chase.current;
    let hit: string | null = null;
    if (!fresh && was && score >= was.at && (t?.at ?? Infinity) > was.at) {
      hit = was.label === 'Best' ? 'New best' : `${was.label} medal`;
      el.dataset.hit = hit.toUpperCase();
      bulbs.classList.remove('hit'); void bulbs.offsetWidth; bulbs.classList.add('hit');
    }
    if (fresh) { delete el.dataset.hit; bulbs.classList.remove('hit'); }
    chase.current = t;
    el.textContent = t ? `${t.label} at ${fmt(t.shown)}` : 'Uncharted territory';
    bulbs.style.setProperty('--p', `${t ? t.pct * 100 : 100}%`);
    return hit;
  }, [meta.medals]);

  // Tell app-level shortcuts to back off while a typing game owns the keyboard,
  // or while initials are being entered.
  useEffect(() => {
    const busy = ((phase === 'playing' || phase === 'resuming') && !!meta.textInput) || (phase === 'over' && entering);
    document.body.dataset.kbd = busy ? 'game' : '';
    return () => { document.body.dataset.kbd = ''; };
  }, [phase, meta.textInput, entering]);

  // Live FX settings.
  useEffect(() => {
    fxRef.current = { glow: glow ? meta.glow ?? 1 : 0, shake: shake ? 1 : 0 };
    runnerRef.current?.setFx(fxRef.current);
  }, [glow, shake, meta.glow]);

  // ── Fit the screen to the available space (width of column, height of viewport) ──
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const fit = () => {
      const full = document.fullscreenElement === cabRef.current;
      const maxH = full
        ? window.innerHeight - 150
        : Math.max(260, Math.min(window.innerHeight - 292, 900));
      const aw = box.clientWidth;
      const s = Math.min(aw / meta.w, maxH / meta.h);
      const w = Math.floor(meta.w * s), h = Math.floor(meta.h * s);
      setSize({ w, h, boxH: h });
      runnerRef.current?.resize(s);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    window.addEventListener('resize', fit);
    document.addEventListener('fullscreenchange', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); document.removeEventListener('fullscreenchange', fit); };
  }, [meta]);

  const handleEnd = useCallback((score: number, info: EndInfo, seconds: number) => {
    const run = recordRun(meta.id, score, Math.round(seconds), dayNow, meta.medals);
    const unlocked = evaluate({ id: meta.id, score, info, seconds, prevBest: run.prevBest, rank: run.rank, daily: !!dayNow });
    const d = getData(), t = today();
    const medal = medalFor(score, meta.medals);
    setResult({ score, info, seconds, run, unlocked, next: nextUp(d, t.id, t.key, meta.id), streak: streakOf(d), plays: d.plays[meta.id] ?? 1 });
    setBest(Math.max(run.prevBest, score));
    setEntering(run.rank >= 0);
    setInitials(d.initials || '');
    setPhase('over');
    setSay(`${info.win ? 'Stage clear' : 'Game over'}. ${fmt(score)} points.${run.isBest ? ' New best.' : ''}${medal ? ` ${MEDAL_NAME[medal]} medal.` : ''}${run.rank >= 0 ? ' You made the top five: type your initials, then press Enter.' : ''}`);
    music.stop();
    if (info.win || run.isBest) sfx.win();
    setLocked(true);
    clearTimeout(lockT.current);
    lockT.current = window.setTimeout(() => setLocked(false), END_LOCK);
    // Let the death animation play out, then stop the loop entirely (zero idle CPU).
    clearTimeout(settleT.current);
    settleT.current = window.setTimeout(() => { if (phaseRef.current === 'over') runnerRef.current?.pause(); }, 1400);
  }, [meta.id, meta.medals, dayNow, setPhase]);

  const pause = useCallback((reason: PauseWhy = 'you') => {
    if (phaseRef.current !== 'playing' && phaseRef.current !== 'resuming') return;
    runnerRef.current?.pause();
    music.pause();
    setWhy(reason);
    setSay(reason === 'pad' ? 'Controller disconnected. Game paused.' : 'Game paused.');
    setPhase('paused');
  }, [setPhase]);

  // ── Load the cabinet's code on demand and boot a runner ──
  useEffect(() => {
    let alive = true;
    const prevBest = getData().best[meta.id] ?? 0;
    bestRef.current = prevBest;
    if (scoreRef.current) scoreRef.current.textContent = '0';
    showChase(0, prevBest, true);

    meta.load().then((mod) => {
      if (!alive || !canvasRef.current) return;
      const factory: GameFactory = mod.default;
      let last = 0;
      const r = new Runner(canvasRef.current, factory, {
        w: meta.w, h: meta.h, seed: daily ? daily.seed : randomSeed(), best: prevBest, daily: !!daily, textInput: meta.textInput,
        ...fxRef.current,
        onScore: (s) => {
          const el = scoreRef.current;
          if (!el) return;
          el.textContent = fmt(s);
          if (s > last) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
          last = s;
          const hit = showChase(s, bestRef.current, s === 0);
          if (hit) setSay(hit);
        },
        onEnd: handleEnd,
        onPadStart: () => pause(),
        onPadLost: () => pause('pad'),
        onCrash: () => { music.stop(); setCrashed(true); setSay('This cabinet crashed.'); setPhase('error'); },
        onIntensity: (v) => music.setIntensity(v),
      });
      runnerRef.current = r;
      const box = boxRef.current;
      if (box) r.resize(Math.min(box.clientWidth / meta.w, 10));
      r.pause(); // draw the attract frame behind the start card
      setPhase('ready');
    }).catch((e) => { console.error(e); if (alive) { setCrashed(false); setPhase('error'); } });

    return () => {
      alive = false;
      clearTimeout(settleT.current);
      clearTimeout(lockT.current);
      music.stop();
      runnerRef.current?.destroy();
      runnerRef.current = null;
    };
  }, [meta, daily, attempt, handleEnd, pause, showChase, setPhase]);

  // keep the runner's backing store in sync with the fitted size
  useEffect(() => { runnerRef.current?.resize(size.w / meta.w); }, [size.w, meta.w]);

  /** A daily left open past midnight belongs to yesterday: a new run must use today's cabinet. */
  const dayIsOver = useCallback(() => {
    if (!daily || daily.key === dayKey()) return false;
    onDayOver();
    return true;
  }, [daily, onDayOver]);

  const start = useCallback(() => {
    const r = runnerRef.current;
    if (!r || phaseRef.current !== 'ready' || dayIsOver()) return;
    sfx.select();
    touchRecent(meta.id);
    music.play(meta.mood, meta.id);
    setSay('Go');
    setPhase('playing');
    focusScreen();
    // Defer one task so the key that started the game isn't also its first input.
    window.setTimeout(() => { if (phaseRef.current === 'playing') r.resume(); }, 0);
  }, [meta.id, meta.mood, dayIsOver, setPhase]);

  /** Files the pending top-five entry under whatever initials we have. */
  const commitInitials = useCallback(() => {
    if (!result || !entering) return;
    addToTable(meta.id, (initials || 'AAA').padEnd(3, 'A').slice(0, 3), result.score);
    setEntering(false);
  }, [initials, entering, meta.id, result]);

  const restart = useCallback(() => {
    const r = runnerRef.current;
    if (!r || phaseRef.current === 'loading' || phaseRef.current === 'ready') return;
    commitInitials(); // restarting from the toolbar must not throw the entry away
    if (dayIsOver()) return;
    sfx.select();
    setResult(null);
    setLocked(false);
    clearTimeout(settleT.current);
    music.stop();
    music.play(meta.mood, meta.id);
    setSay('New run');
    setPhase('playing');
    focusScreen();
    window.setTimeout(() => {
      if (phaseRef.current !== 'playing') return;
      bestRef.current = getData().best[meta.id] ?? 0;
      // Free play deals a fresh game every time; the daily is the same for everyone, every time.
      r.restart({ best: bestRef.current, seed: daily ? daily.seed : randomSeed() });
    }, 0);
  }, [meta.id, meta.mood, daily, dayIsOver, commitInitials, setPhase]);

  const resume = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    focusScreen();
    if (realtime) { setCount(3); setSay('Resuming'); setPhase('resuming'); return; }
    setPhase('playing');
    music.resume();
    window.setTimeout(() => { if (phaseRef.current === 'playing') runnerRef.current?.resume(); }, 0);
  }, [realtime, setPhase]);

  // 3 · 2 · 1 before a real-time game picks up again. Pausing cancels it.
  useEffect(() => {
    if (phase !== 'resuming') return;
    const t = window.setTimeout(() => {
      if (count > 1) { setCount(count - 1); sfx.tick(); return; }
      setPhase('playing');
      music.resume();
      runnerRef.current?.resume();
    }, COUNT_MS);
    return () => clearTimeout(t);
  }, [phase, count, setPhase]);

  const fullscreen = useCallback(() => {
    const el = cabRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => onToast('Fullscreen not available here'));
    focusScreen();
  }, [onToast]);

  const share = useCallback(async () => {
    if (!result) return;
    const url = `${location.origin}/play/${daily ? 'daily' : meta.id}`;
    const m = medalFor(result.score, meta.medals);
    const lines = [
      daily ? `Arcadia Daily #${daily.no} · ${meta.title}` : `Arcadia · ${meta.title}`,
      `${fmt(result.score)} pts${m ? ` · ${MEDAL_NAME[m].toLowerCase()}` : ''}${result.info.message ? ` · ${result.info.message}` : ''}`,
      ...(result.info.share ? ['', result.info.share] : []),
      '', url,
    ];
    const text = lines.join('\n');
    try { await navigator.clipboard.writeText(text); onToast('Result copied. Paste it anywhere.'); }
    catch { onToast('This browser blocked the clipboard'); }
  }, [result, daily, meta, onToast]);

  const saveInitials = useCallback(() => { commitInitials(); sfx.coin(); setSay('Saved'); }, [commitInitials]);

  const next = result?.next;
  const onNext = useCallback(() => {
    if (!next) return;
    commitInitials();
    // Already on /play/daily (yesterday's): the route won't change, so swap the challenge in place.
    if (daily && next.kind === 'daily') onDayOver(); else router.push(next.href);
  }, [next, daily, onDayOver, commitInitials, router]);

  // ── Score count-up on the game-over card ──
  useEffect(() => {
    if (!result || !countRef.current) return;
    const el = countRef.current, target = result.score;
    if (reduced) { el.textContent = fmt(target); return; }
    const t0 = performance.now(), dur = Math.min(1200, 400 + Math.log10(target + 1) * 220);
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3;
      el.textContent = fmt(Math.round(target * e));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [result, reduced]);

  // ── Auto-pause: tab hidden, window blurred, boss key, overlays, leaving fullscreen ──
  useEffect(() => {
    const onVis = () => { if (document.hidden) pause('away'); };
    const onBlur = () => pause('away');
    const onExternal = () => pause();
    // Esc leaves fullscreen without a keydown, and the whole cabinet jumps size.
    const onFull = () => { if (!document.fullscreenElement) pause(); };
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('fullscreenchange', onFull);
    window.addEventListener('blur', onBlur);
    window.addEventListener('arcadia:pause', onExternal);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('fullscreenchange', onFull);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('arcadia:pause', onExternal);
    };
  }, [pause]);

  // ── Focus: each card hands the keyboard its main button; a mouse click elsewhere hands it back to the game ──
  useEffect(() => {
    if (phase === 'paused' || phase === 'error' || (phase === 'over' && !locked)) {
      const a = document.activeElement;
      if (!a || a === document.body || cabRef.current?.contains(a)) mainBtn.current?.focus({ preventScroll: true });
    }
    if (phase !== 'playing' && phase !== 'resuming') return;
    const onClick = (e: MouseEvent) => { if (e.detail > 0 && phaseRef.current === phase) focusScreen(); };
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, [phase, locked, entering]);

  // ── Gamepad for menus (only while the game loop is stopped) ──
  useEffect(() => {
    if (phase === 'playing' || phase === 'loading') return;
    let raf = 0;
    const loop = () => {
      const r = runnerRef.current;
      if (!r || r.isPaused || phase === 'error') {
        const s = pollPad();
        const p = phaseRef.current;
        if (s.hit.size) setDevice('pad');
        const go = s.hit.has('a') || s.hit.has('start'), alt = s.hit.has('b');
        // Overlays (palette, settings, boss screen) own the pad while they are up.
        if (s.connected && !locked && !document.querySelector('.scrim, .popover, .boss-on')) {
          if (p === 'ready' && go) start();
          else if (p === 'paused' && go) resume();
          else if (p === 'paused' && alt) restart();
          else if (p === 'resuming' && s.hit.has('start')) pause();
          else if (p === 'over' && entering && go) saveInitials();
          else if (p === 'over' && !entering && go) restart();
          else if (p === 'over' && !entering && alt) onNext();
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase, locked, entering, start, resume, restart, pause, onNext, saveInitials, setDevice]);

  // ── Cabinet shortcuts ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // defaultPrevented: an overlay above us already used this key (e.g. Esc closed the palette)
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('input, textarea, select')) return;
      if (document.querySelector('.scrim, .popover, .boss-on')) return;
      const p = phaseRef.current;
      const k = e.key;
      const text = !!meta.textInput;
      const go = k === 'Enter' || k === ' ';

      if (p === 'over' && locked) { if (go || k.startsWith('Arrow')) e.preventDefault(); return; }
      // Whatever button or link has focus keeps Enter and Space.
      if (go && t?.closest('button, a')) return;
      if (go && e.repeat && p !== 'playing') { e.preventDefault(); return; }

      if (p === 'over' && entering) {
        if (/^[a-zA-Z0-9]$/.test(k)) { setInitials(s => (s.length >= 3 ? s : s + k.toUpperCase())); sfx.key(); e.preventDefault(); }
        else if (k === 'Backspace') { setInitials(s => s.slice(0, -1)); e.preventDefault(); }
        else if (k === 'Enter') { saveInitials(); e.preventDefault(); }
        return;
      }
      if (p === 'ready' && go) { e.preventDefault(); start(); return; }
      if (p === 'over') {
        if (go || k === 'r' || k === 'R') { e.preventDefault(); restart(); }
        else if (k === 'n' || k === 'N') { e.preventDefault(); onNext(); }
        else if (k === 's' || k === 'S') { e.preventDefault(); void share(); }
        return;
      }
      if (p === 'playing' || p === 'resuming') {
        if (k === 'Escape' || (!text && (k === 'p' || k === 'P'))) { e.preventDefault(); pause(); return; }
        if (!text && (k === 'f' || k === 'F')) fullscreen();
        return;
      }
      if (p === 'paused') {
        if (k === 'Escape' || k === 'p' || k === 'P' || go) { e.preventDefault(); resume(); }
        else if (k === 'r' || k === 'R') { e.preventDefault(); restart(); }
        return;
      }
      if (k === 'f' || k === 'F') fullscreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [meta.textInput, locked, entering, start, restart, pause, resume, fullscreen, onNext, share, saveInitials]);

  /** After a crash the code is loaded, so restart in place; after a failed download, fetch again. */
  const retry = () => { if (crashed) restart(); else { setPhase('loading'); setAttempt(a => a + 1); } };

  const shownScore = result ? result.score : best;
  const medal = medalFor(shownScore, meta.medals);
  const nextIdx = Math.min(medal, 2) as 0 | 1 | 2;
  const nextAt = meta.medals[nextIdx];
  const prevAt = medal === 0 ? 0 : meta.medals[medal - 1];
  const table = store.tables[meta.id] ?? [];
  const achXp = result ? result.unlocked.reduce((t, a) => t + a.pts * 10, 0) : 0;
  const xpGain = result ? result.run.xpAfter - result.run.xpBefore + achXp : 0;
  const lvBefore = result ? levelOf(result.run.xpBefore).level : 0;
  const lvAfter = result ? levelOf(result.run.xpAfter + achXp).level : 0;
  const delta = result ? result.score - result.run.prevBest : 0;

  return (
    <div ref={cabRef} className={`cab${crt ? ' crt' : ''}`} style={{ ['--c' as string]: meta.color }}>
      <div className="sr" role="status">{say}</div>
      <div className="marquee">
        <div className="mq-side l">1UP<b ref={scoreRef} className="tnum">0</b></div>
        <div className="mq-title">
          {meta.title.toUpperCase()}
          <small>{daily && <>DAILY #{daily.no} · </>}<span ref={chaseRef} className="chase" /></small>
        </div>
        <div className="mq-side r">HI-SCORE<b className="tnum">{fmt(best)}</b></div>
        <i ref={bulbsRef} className="bulbs" aria-hidden="true" />
      </div>

      <div ref={boxRef} className={`screen-box${phase === 'over' ? ' over' : ''}`} style={{ height: size.boxH }}>
        <div className="screen" style={{ width: size.w, height: size.h }}>
          <canvas ref={canvasRef} tabIndex={-1} role="application" aria-label={`${meta.title} game screen`} />
        </div>

        {phase === 'loading' && <div className="ov"><span className="loader">LOADING<i /></span></div>}
        {phase === 'error' && (
          <div className="ov">
            <div className="ov-card">
              <div className="ov-title">TILT</div>
              <p className="ov-how">{crashed ? 'This cabinet hit a bug and stopped. Your saved scores are safe.' : 'This cabinet could not be downloaded. Check your connection, then try again.'}</p>
              <div className="go-actions">
                <button ref={mainBtn} className="btn accent" onClick={retry}><RotateCcw size={15} />{crashed ? 'Restart cabinet' : 'Try again'}</button>
                <button className="btn ghost" onClick={() => router.push('/games')}>Back to the library</button>
              </div>
            </div>
          </div>
        )}

        {phase === 'ready' && (
          // The whole screen is a mouse target; keyboards and screen readers get the button.
          <div className="ov attract" onClick={start}>
            <div className="ov-card">
              <div className="ov-kicker">{daily ? `DAILY #${daily.no} · SAME SEED FOR ALL` : '1 PLAYER · FREE PLAY'}</div>
              <div className="ov-title">{meta.title.toUpperCase()}</div>
              <p className="ov-how">{meta.how}</p>
              <Controls rows={controls} pad={pad} />
              {best > 0
                ? <span className="ov-best">Best <b className="tnum">{fmt(best)}</b><Medals n={medalFor(best, meta.medals)} /></span>
                : <span className="ov-best">Medals at <b>{fmt(meta.medals[0])}</b> · <b>{fmt(meta.medals[1])}</b> · <b>{fmt(meta.medals[2])}</b></span>}
              <button className="press" onClick={(e) => { e.stopPropagation(); start(); }}>{pad ? 'PRESS A' : 'PRESS ENTER'}</button>
            </div>
            <div className="attract-foot"><span>CREDIT 00</span><span>FREE PLAY</span></div>
          </div>
        )}

        {phase === 'resuming' && <div className="ov counting" aria-hidden="true"><b key={count}>{count}</b></div>}

        {phase === 'paused' && (
          <div className="ov">
            <div className="ov-card">
              <div className="ov-kicker">{PAUSE_KICKER[why]}</div>
              <div className="ov-title">PAUSED</div>
              <div className="go-actions">
                <button ref={mainBtn} className="btn accent" onClick={resume}><Play size={15} fill="currentColor" />Resume <Kc>{pad ? 'A' : 'Esc'}</Kc></button>
                <button className="btn" onClick={restart}><RotateCcw size={15} />Restart <Kc>{pad ? 'B' : 'R'}</Kc></button>
                <button className="btn ghost" onClick={() => router.push('/games')}><LogOut size={15} />Quit</button>
              </div>
              <Controls rows={controls} pad={pad} />
            </div>
          </div>
        )}

        {phase === 'over' && result && (
          <div className={`ov${locked ? ' locked' : ''}`}>
            <div className="ov-card">
              <div className="ov-kicker">{result.info.win ? 'STAGE CLEAR' : 'GAME OVER'}{result.info.message ? ` · ${result.info.message.toUpperCase()}` : ''}</div>
              <div className="go-score tnum" ref={countRef}>0</div>
              <div className="go-best">
                {result.run.isBest
                  ? <><span className="newbest">NEW BEST</span>{result.run.prevBest > 0 && <span className="tnum">+{fmt(delta)}</span>}</>
                  : <span className="tnum">{delta === 0 ? 'Matched your best' : `${fmt(-delta)} short of your best`}</span>}
                <Medals n={medal} lg />
              </div>
              {medal < 3 ? (
                <div className="go-ladder">
                  <div className="go-ladder-t"><span>Next: <b>{MEDAL_NAME[nextIdx + 1]}</b></span><span className="tnum">{fmt(Math.max(0, nextAt - result.score))} to go</span></div>
                  <Bar pct={(result.score - prevAt) / Math.max(1, nextAt - prevAt)} tone={nextIdx === 2 ? 'gold' : undefined} />
                </div>
              ) : <div className="go-ladder-t" style={{ color: 'var(--gold)' }}>Gold medal. Cabinet mastered.</div>}
              <dl className="recap">
                <div><dt>Time</dt><dd className="tnum">{fmtDur(result.seconds)}</dd></div>
                <div><dt>Run</dt><dd className="tnum">#{fmt(result.plays)}</dd></div>
                {daily
                  ? <><div><dt>Best today</dt><dd className="tnum">{fmt(Math.max(result.score, result.run.dailyPrev ?? 0))}</dd></div><div><dt>Streak</dt><dd className="tnum">{result.streak} {result.streak === 1 ? 'day' : 'days'}</dd></div></>
                  : null}
                {xpGain > 0 && <div><dt>{lvAfter > lvBefore ? `Level up: ${lvAfter}` : 'Earned'}</dt><dd className="tnum xp">+{fmt(xpGain)} XP</dd></div>}
              </dl>
              {result.unlocked.length > 0 && (
                <div className="go-unlocks">
                  {result.unlocked.slice(0, 3).map((a, i) => (
                    <div key={a.id} className="go-unlock" style={{ animationDelay: `${400 + i * 150}ms` }}>
                      <AchIcon icon={a.icon} />
                      <div><b>{a.title}</b><small>{a.desc}</small></div>
                    </div>
                  ))}
                </div>
              )}
              {entering ? (
                <>
                  <div className="ov-kicker" style={{ color: 'var(--gold)' }}>TOP 5 · TYPE YOUR INITIALS</div>
                  <div className="initials" role="img" aria-label={`Initials: ${initials || 'blank'}`}>
                    {[0, 1, 2].map(i => <span key={i} className={i === initials.length ? 'cur' : ''}>{initials[i] ?? ''}</span>)}
                  </div>
                  <div className="go-actions">
                    <button ref={mainBtn} className="btn accent" onClick={saveInitials}>Save <Kc>{pad ? 'A' : 'Enter'}</Kc></button>
                  </div>
                </>
              ) : (
                <>
                  {table.length > 0 && (
                    <table className="hof" style={{ maxWidth: 280 }}>
                      <tbody>
                        {table.slice(0, 5).map((e, i) => (
                          <tr key={i} className={e.s === result.score && e.n === (store.initials || '') ? 'me' : ''}><td className="rk">{['1ST', '2ND', '3RD', '4TH', '5TH'][i]}</td><td className="n">{e.n}</td><td className="s tnum">{fmt(e.s)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <div className="go-actions">
                    <button ref={mainBtn} className="btn accent" onClick={restart}><RotateCcw size={15} />Play again <Kc>{pad ? 'A' : 'Enter'}</Kc></button>
                    <button className="btn" onClick={share}><Share2 size={15} />Copy result <Kc>S</Kc></button>
                  </div>
                  <button className="upnext" style={{ ['--c' as string]: result.next.game.color }} onClick={onNext}>
                    <span className="mini"><PixelIcon rows={result.next.game.icon} color={result.next.game.color} /></span>
                    <span className="upnext-t"><small>Up next</small><b>{result.next.title}</b><span>{result.next.detail}</span></span>
                    <SkipForward size={15} /><Kc>{pad ? 'B' : 'N'}</Kc>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="deck">
        <div className="deck-keys">
          {controls.map(([k, a]) => <span key={k}><Kc>{k}</Kc>{a}</span>)}
          <span><Kc>{pad ? 'Start' : meta.textInput ? 'Esc' : 'P'}</Kc>Pause</span>
        </div>
        <div className="deck-actions">
          {phase === 'playing' && (
            <button className="ibtn" onClick={() => pause()} title="Pause" aria-label="Pause"><Pause size={17} /></button>
          )}
          {(phase === 'playing' || phase === 'paused' || phase === 'over') && (
            <button className="ibtn" onClick={restart} title="Restart (R)" aria-label="Restart"><RotateCcw size={17} /></button>
          )}
          <button className="ibtn" onClick={fullscreen} title="Fullscreen (F)" aria-label="Fullscreen"><Maximize size={17} /></button>
        </div>
      </div>
    </div>
  );
}

function Controls({ rows, pad }: { rows: [string, string][]; pad: boolean }) {
  if (!rows.length) return <div className="ov-keys">{pad ? 'This one needs a mouse or keyboard.' : null}</div>;
  return <div className="ov-keys">{rows.map(([k, a]) => <span key={k}><Kc>{k}</Kc>{a}</span>)}</div>;
}
