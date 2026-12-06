'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pause, RotateCcw, Maximize, Play, SkipForward, Share2, LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { GameMeta } from '@/arcade/catalog';
import { Runner } from '@/arcade/core/runner';
import type { EndInfo, GameFactory } from '@/arcade/core/types';
import { sfx } from '@/arcade/core/audio';
import { music } from '@/arcade/core/music';
import { pollPad } from '@/arcade/core/gamepad';
import { addToTable, getData, levelOf, medalFor, recordRun, touchRecent, useArcadeStore, type RunResult } from '@/arcade/store';
import { evaluate, type Achievement } from '@/arcade/achievements';
import TouchPad from './TouchPad';
import { AchIcon, Bar, Kc, Medals, fmt } from './bits';

type Phase = 'loading' | 'ready' | 'playing' | 'paused' | 'over' | 'error';

interface Result { score: number; info: EndInfo; seconds: number; run: RunResult; unlocked: Achievement[] }

interface Props {
  meta: GameMeta;
  daily: boolean;
  seed: number;
  dailyNo: number;
  onNext: () => void;
  onToast: (msg: string) => void;
}

const MEDAL_NAME = ['', 'Bronze', 'Silver', 'Gold'];

export default function Stage({ meta, daily, seed, dailyNo, onNext, onToast }: Props) {
  const router = useRouter();
  const store = useArcadeStore();
  const { crt, glow, shake } = store.settings;
  const cabRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runnerRef = useRef<Runner | null>(null);
  const scoreRef = useRef<HTMLElement>(null);
  const countRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<Phase>('loading');
  const [phase, _setPhase] = useState<Phase>('loading');
  const [result, setResult] = useState<Result | null>(null);
  const [initials, setInitials] = useState('');
  const [entering, setEntering] = useState(false);
  const [size, setSize] = useState({ w: meta.w, h: meta.h, boxH: meta.h });
  const [best, setBest] = useState(0);
  const [coarse, setCoarse] = useState(false);

  const setPhase = useCallback((p: Phase) => { phaseRef.current = p; _setPhase(p); }, []);

  useEffect(() => { setCoarse(matchMedia('(pointer: coarse)').matches); }, []);

  // Tell app-level shortcuts to back off while a typing game owns the keyboard,
  // or while initials are being entered.
  useEffect(() => {
    const busy = (phase === 'playing' && !!meta.textInput) || (phase === 'over' && entering);
    document.body.dataset.kbd = busy ? 'game' : '';
    return () => { document.body.dataset.kbd = ''; };
  }, [phase, meta.textInput, entering]);

  // Live FX settings.
  useEffect(() => {
    runnerRef.current?.setFx({ glow: glow ? meta.glow ?? 1 : 0, shake: shake ? 1 : 0 });
  }, [glow, shake, meta.glow]);

  // ── Fit the screen to the available space (width of column, height of viewport) ──
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const fit = () => {
      const full = document.fullscreenElement === cabRef.current;
      const isCoarse = matchMedia('(pointer: coarse)').matches;
      const padReserve = isCoarse && meta.touch !== 'none' ? 200 : 0;
      const maxH = full
        ? window.innerHeight - 150 - padReserve
        : Math.max(260, Math.min(window.innerHeight - 250 - padReserve, 900));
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
    const run = recordRun(meta.id, score, Math.round(seconds), daily, meta.medals);
    const unlocked = evaluate({ id: meta.id, score, info, seconds, prevBest: run.prevBest, rank: run.rank, daily });
    setResult({ score, info, seconds, run, unlocked });
    setBest(Math.max(run.prevBest, score));
    setEntering(run.rank >= 0);
    setInitials(getData().initials || '');
    setPhase('over');
    music.stop();
    if (info.win || run.isBest) sfx.win();
    // Let the death animation play out, then stop the loop entirely (zero idle CPU).
    window.setTimeout(() => { if (phaseRef.current === 'over') runnerRef.current?.pause(); }, 1400);
  }, [meta.id, meta.medals, daily, setPhase]);

  const pause = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    runnerRef.current?.pause();
    music.pause();
    setPhase('paused');
  }, [setPhase]);
  const pauseRef = useRef(pause);
  pauseRef.current = pause;

  // ── Load the cabinet's code on demand and boot a runner ──
  useEffect(() => {
    let alive = true;
    setPhase('loading');
    setResult(null);
    const prevBest = getData().best[meta.id] ?? 0;
    setBest(prevBest);
    if (scoreRef.current) scoreRef.current.textContent = '0';
    const st = getData().settings;

    meta.load().then((mod) => {
      if (!alive || !canvasRef.current) return;
      const factory: GameFactory = mod.default;
      let last = 0;
      const r = new Runner(canvasRef.current, factory, {
        w: meta.w, h: meta.h, seed, best: prevBest, daily, textInput: meta.textInput,
        glow: st.glow ? meta.glow ?? 1 : 0, shake: st.shake ? 1 : 0,
        onScore: (s) => {
          const el = scoreRef.current;
          if (!el) return;
          el.textContent = fmt(s);
          if (s > last) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
          last = s;
        },
        onEnd: handleEnd,
        onPadStart: () => pauseRef.current(),
        onIntensity: (v) => music.setIntensity(v),
      });
      runnerRef.current = r;
      const box = boxRef.current;
      if (box) r.resize(Math.min(box.clientWidth / meta.w, 10));
      r.pause(); // draw the attract frame behind the start card
      setPhase('ready');
    }).catch((e) => { console.error(e); if (alive) setPhase('error'); });

    return () => {
      alive = false;
      music.stop();
      runnerRef.current?.destroy();
      runnerRef.current = null;
    };
  }, [meta, seed, daily, handleEnd, setPhase]);

  // keep the runner's backing store in sync with the fitted size
  useEffect(() => { runnerRef.current?.resize(size.w / meta.w); }, [size.w, meta.w]);

  const start = useCallback(() => {
    const r = runnerRef.current;
    if (!r || phaseRef.current !== 'ready') return;
    sfx.select();
    touchRecent(meta.id);
    music.play(meta.mood, meta.id);
    // Defer one task so the key that started the game isn't also its first input.
    window.setTimeout(() => r.resume(), 0);
    setPhase('playing');
    canvasRef.current?.focus({ preventScroll: true });
  }, [meta.id, meta.mood, setPhase]);

  const restart = useCallback(() => {
    const r = runnerRef.current;
    if (!r) return;
    sfx.select();
    setResult(null);
    setEntering(false);
    music.stop();
    music.play(meta.mood, meta.id);
    window.setTimeout(() => r.restart(getData().best[meta.id] ?? 0), 0);
    setPhase('playing');
  }, [meta.id, meta.mood, setPhase]);

  const resume = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    window.setTimeout(() => runnerRef.current?.resume(), 0);
    music.resume();
    setPhase('playing');
  }, [setPhase]);

  const fullscreen = useCallback(() => {
    const el = cabRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => onToast('Fullscreen not available here'));
  }, [onToast]);

  const share = useCallback(async () => {
    if (!result) return;
    const url = `${location.origin}/play/${daily ? 'daily' : meta.id}`;
    const m = medalFor(result.score, meta.medals);
    const lines = [
      daily ? `Arcadia Daily #${dailyNo} · ${meta.title}` : `Arcadia · ${meta.title}`,
      `${fmt(result.score)} pts${m ? ` · ${MEDAL_NAME[m].toLowerCase()}` : ''}${result.info.message ? ` · ${result.info.message}` : ''}`,
      ...(result.info.share ? ['', result.info.share] : []),
      '', url,
    ];
    const text = lines.join('\n');
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); onToast('Result copied — paste it anywhere'); }
    } catch { /* user cancelled */ }
  }, [result, daily, dailyNo, meta, onToast]);

  const commitInitials = useCallback(() => {
    if (!result) return;
    const n = (initials || 'AAA').padEnd(3, 'A').slice(0, 3);
    addToTable(meta.id, n, result.score);
    setEntering(false);
    sfx.coin();
  }, [initials, meta.id, result]);

  // ── Score count-up on the game-over card ──
  useEffect(() => {
    if (!result || !countRef.current) return;
    const el = countRef.current, target = result.score, t0 = performance.now(), dur = Math.min(1200, 400 + Math.log10(target + 1) * 220);
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3;
      el.textContent = fmt(Math.round(target * e));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [result]);

  // ── Auto-pause: tab hidden, window blurred, boss key, overlays ──
  useEffect(() => {
    const onVis = () => { if (document.hidden) pause(); };
    const onBlur = () => pause();
    const onExternal = () => pause();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    window.addEventListener('arcadia:pause', onExternal);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('arcadia:pause', onExternal);
    };
  }, [pause]);

  // ── Gamepad for menus (only while the game loop is stopped) ──
  useEffect(() => {
    if (phase === 'playing' || phase === 'loading' || phase === 'error') return;
    let raf = 0;
    const loop = () => {
      const r = runnerRef.current;
      if (!r || r.isPaused) {
        const s = pollPad();
        if (s.connected) {
          const p = phaseRef.current;
          const go = s.hit.has('a') || s.hit.has('start');
          if (p === 'ready' && go) start();
          else if (p === 'paused' && go) resume();
          else if (p === 'paused' && s.hit.has('b')) restart();
          else if (p === 'over' && !entering && go) restart();
          else if (p === 'over' && !entering && s.hit.has('b')) onNext();
          else if (p === 'over' && entering && go) commitInitials();
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase, entering, start, resume, restart, onNext, commitInitials]);

  // ── Cabinet shortcuts ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (document.querySelector('.scrim')) return; // command palette open
      const p = phaseRef.current;
      const k = e.key;
      const text = !!meta.textInput;

      if (p === 'over' && entering) {
        if (/^[a-zA-Z0-9]$/.test(k)) { setInitials(s => (s.length >= 3 ? s : s + k.toUpperCase())); sfx.key(); e.preventDefault(); }
        else if (k === 'Backspace') { setInitials(s => s.slice(0, -1)); e.preventDefault(); }
        else if (k === 'Enter') { commitInitials(); e.preventDefault(); }
        return;
      }
      if (p === 'ready' && (k === 'Enter' || k === ' ')) {
        // only steal Space/Enter if focus isn't on another control
        if (t && t !== document.body && (t.tagName === 'BUTTON' || t.tagName === 'A') && !cabRef.current?.contains(t)) return;
        e.preventDefault(); start(); return;
      }
      if (p === 'over') {
        if (k === 'Enter' || k === ' ' || k === 'r' || k === 'R') { e.preventDefault(); restart(); }
        else if (k === 'n' || k === 'N') { e.preventDefault(); onNext(); }
        else if (k === 's' || k === 'S') { e.preventDefault(); void share(); }
        return;
      }
      if (p === 'playing') {
        if (k === 'Escape' || (!text && (k === 'p' || k === 'P'))) { e.preventDefault(); pause(); return; }
        if (!text && (k === 'f' || k === 'F')) { fullscreen(); return; }
        return;
      }
      if (p === 'paused') {
        if (k === 'Escape' || k === 'p' || k === 'P' || k === 'Enter' || k === ' ') { e.preventDefault(); resume(); }
        else if (k === 'r' || k === 'R') { e.preventDefault(); restart(); }
        return;
      }
      if (k === 'f' || k === 'F') fullscreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [meta.textInput, entering, start, restart, pause, resume, fullscreen, onNext, share, commitInitials]);

  const shownScore = result ? result.score : best;
  const medal = medalFor(shownScore, meta.medals);
  const nextIdx = Math.min(medal, 2) as 0 | 1 | 2;
  const nextAt = meta.medals[nextIdx];
  const prevAt = medal === 0 ? 0 : meta.medals[medal - 1];
  const table = store.tables[meta.id] ?? [];
  const lvBefore = result ? levelOf(result.run.xpBefore) : null;
  const lvAfter = result ? levelOf(result.run.xpAfter) : null;
  const xpGain = result ? result.run.xpAfter - result.run.xpBefore + result.unlocked.reduce((s, a) => s + a.pts * 10, 0) : 0;

  return (
    <div ref={cabRef} className={`cab${crt ? ' crt' : ''}`} style={{ ['--c' as string]: meta.color }}>
      <div className="marquee">
        <div className="mq-side l">1UP<b ref={scoreRef} className="tnum">0</b></div>
        <div className="mq-title">
          {daily && <small>DAILY #{dailyNo}</small>}
          {meta.title.toUpperCase()}
        </div>
        <div className="mq-side r">HI-SCORE<b className="tnum">{fmt(best)}</b></div>
      </div>

      <div ref={boxRef} className="screen-box" style={{ height: size.boxH }}>
        <div className="screen" style={{ width: size.w, height: size.h }}>
          <canvas ref={canvasRef} tabIndex={-1} aria-label={`${meta.title} game screen`} />

          {phase === 'loading' && <div className="ov"><span className="loader">LOADING<i /></span></div>}
          {phase === 'error' && (
            <div className="ov"><div className="ov-card"><div className="ov-title">TILT</div><p className="ov-how">This cabinet failed to load. Check your connection and try again.</p><button className="btn" onClick={() => location.reload()}>Reload</button></div></div>
          )}

          {phase === 'ready' && (
            <div className="ov attract" onClick={start} role="button" aria-label={`Start ${meta.title}`}>
              <div className="ov-card">
                <div className="ov-kicker">{daily ? `DAILY #${dailyNo} · SAME SEED FOR ALL` : '1 PLAYER · FREE PLAY'}</div>
                <div className="ov-title">{meta.title.toUpperCase()}</div>
                <p className="ov-how">{meta.how}</p>
                {!coarse && <div className="ov-keys">{meta.keys.map(([k, a]) => <span key={k}><Kc>{k}</Kc>{a}</span>)}</div>}
                {best > 0
                  ? <span className="ov-best">Best <b className="tnum">{fmt(best)}</b><Medals n={medalFor(best, meta.medals)} /></span>
                  : <span className="ov-best">Medals at <b>{fmt(meta.medals[0])}</b> · <b>{fmt(meta.medals[1])}</b> · <b>{fmt(meta.medals[2])}</b></span>}
                <div className="press">{coarse ? 'TAP TO START' : 'PRESS ENTER'}</div>
              </div>
              <div className="attract-foot"><span>CREDIT 00</span><span>FREE PLAY</span></div>
            </div>
          )}

          {phase === 'paused' && (
            <div className="ov">
              <div className="ov-card">
                <div className="ov-kicker">GAME PAUSED</div>
                <div className="ov-title">PAUSED</div>
                <div className="go-actions">
                  <button className="btn accent" onClick={resume}><Play size={15} fill="currentColor" />Resume <Kc>Esc</Kc></button>
                  <button className="btn" onClick={restart}><RotateCcw size={15} />Restart <Kc>R</Kc></button>
                  <button className="btn ghost" onClick={() => router.push('/games')}><LogOut size={15} />Quit</button>
                </div>
                <div className="ov-keys">{meta.keys.map(([k, a]) => <span key={k}><Kc>{k}</Kc>{a}</span>)}</div>
                <div className="ov-keys" style={{ color: 'var(--text-4)' }}>Pauses itself whenever you switch tabs.</div>
              </div>
            </div>
          )}

          {phase === 'over' && result && (
            <div className="ov">
              <div className="ov-card">
                <div className="ov-kicker">{result.info.win ? 'STAGE CLEAR' : 'GAME OVER'}{result.info.message ? ` · ${result.info.message.toUpperCase()}` : ''}</div>
                <div className="go-score tnum" ref={countRef}>0</div>
                <div className="go-best">
                  {result.run.isBest ? <span className="newbest">NEW BEST</span> : <span>Best {fmt(Math.max(result.run.prevBest, result.score))}</span>}
                  <Medals n={medal} lg />
                </div>
                {medal < 3 ? (
                  <div className="go-ladder">
                    <div className="go-ladder-t"><span>Next: <b>{MEDAL_NAME[nextIdx + 1]}</b></span><span className="tnum">{fmt(Math.max(0, nextAt - result.score))} to go</span></div>
                    <Bar pct={(result.score - prevAt) / Math.max(1, nextAt - prevAt)} tone={nextIdx === 2 ? 'gold' : undefined} />
                  </div>
                ) : <div className="go-ladder-t" style={{ color: 'var(--gold)' }}>Gold medal — cabinet mastered</div>}
                {xpGain > 0 && <span className="go-xp">+{fmt(xpGain)} XP{lvAfter && lvBefore && lvAfter.level > lvBefore.level ? ` · LEVEL UP → ${lvAfter.level}` : ''}</span>}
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
                    <div className="ov-kicker" style={{ color: 'var(--gold)' }}>TOP 5 — ENTER YOUR INITIALS</div>
                    <div className="initials" aria-live="polite">
                      {[0, 1, 2].map(i => <span key={i} className={i === initials.length ? 'cur' : ''}>{initials[i] ?? ''}</span>)}
                    </div>
                    <div className="go-actions">
                      <button className="btn accent" onClick={commitInitials}>Save <Kc>Enter</Kc></button>
                    </div>
                    {coarse && <InitialsKeyboard onKey={(c) => setInitials(s => (c === '<' ? s.slice(0, -1) : s.length >= 3 ? s : s + c))} />}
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
                      <button className="btn accent" onClick={restart}><RotateCcw size={15} />Play again <Kc>Enter</Kc></button>
                      <button className="btn" onClick={onNext}><SkipForward size={15} />Next <Kc>N</Kc></button>
                      <button className="btn" onClick={share}><Share2 size={15} />Share <Kc>S</Kc></button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="deck">
        <div className="deck-keys">
          {meta.keys.map(([k, a]) => <span key={k}><Kc>{k}</Kc>{a}</span>)}
          <span><Kc>{meta.textInput ? 'Esc' : 'P'}</Kc>Pause</span>
        </div>
        <div className="deck-actions">
          {phase === 'playing' && (
            <button className="ibtn" onClick={pause} title="Pause" aria-label="Pause"><Pause size={17} /></button>
          )}
          {(phase === 'playing' || phase === 'paused' || phase === 'over') && (
            <button className="ibtn" onClick={restart} title="Restart (R)" aria-label="Restart"><RotateCcw size={17} /></button>
          )}
          <button className="ibtn" onClick={fullscreen} title="Fullscreen (F)" aria-label="Fullscreen"><Maximize size={17} /></button>
        </div>
      </div>

      {runnerRef.current && phase !== 'loading' && (
        <TouchPad layout={meta.touch} input={runnerRef.current.input} onStart={phase === 'ready' ? start : undefined} onPause={pause} />
      )}
    </div>
  );
}

/** On-screen A–Z for initials on touch devices. */
function InitialsKeyboard({ onKey }: { onKey: (c: string) => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, justifyContent: 'center', maxWidth: 320 }}>
      {'ABCDEFGHIJKLMNOPQRSTUVWXYZ<'.split('').map(c => (
        <button key={c} className="kc lg" onClick={() => onKey(c)}>{c === '<' ? '⌫' : c}</button>
      ))}
    </div>
  );
}
