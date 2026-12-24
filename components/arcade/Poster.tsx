'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { FontSource, PosterReply, PosterRequest } from '@/arcade/posters/worker';

// Posters are painted procedurally once per session into compressed WebP images
// (about 100 KB each) and shown as <img>. A worker does the painting, so it never
// competes with scrolling or a running game. Browsers without OffscreenCanvas
// paint on the page instead, one at a time in idle slots.

const SCALE = 1.2;
const urls = new Map<string, string>();
const asked = new Set<string>();
const subs = new Set<() => void>();
const subscribe = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };

const pixelFont = () => getComputedStyle(document.documentElement).getPropertyValue('--font-pixel').trim();

/** The @font-face rules behind the pixel font: a worker has to load its own copy. */
function fontSources(css: string): FontSource[] {
  const plain = (s: string) => s.replace(/["']/g, '').trim();
  const wanted = css.split(',').map(plain);
  const out: FontSource[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRule[];
    try { rules = Array.from(sheet.cssRules); } catch { continue; } // another origin's sheet
    for (const r of rules) {
      if (!(r instanceof CSSFontFaceRule)) continue;
      const family = plain(r.style.getPropertyValue('font-family'));
      if (!wanted.includes(family)) continue;
      const base = sheet.href ?? location.href;
      const src = r.style.getPropertyValue('src').replace(/url\(["']?([^"')]+)["']?\)/g, (_, u: string) => `url("${new URL(u, base).href}")`);
      out.push({ family, src, unicodeRange: r.style.getPropertyValue('unicode-range') || 'U+0-10FFFF' });
    }
  }
  return out;
}

// ── In a worker ──
type Settle = { ok: (blob: Blob) => void; fail: (e: Error) => void };
const waiting = new Map<string, Settle>();
let worker: Worker | null | undefined; // undefined: not tried yet, null: not available

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  try {
    const w = new Worker(new URL('../../arcade/posters/worker.ts', import.meta.url));
    w.onmessage = ({ data }: MessageEvent<PosterReply>) => {
      const s = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.blob) s?.ok(data.blob); else s?.fail(new Error(data.error));
    };
    w.onerror = () => { // never started, or died: whatever it owed us is painted on the page
      worker = null;
      waiting.forEach(s => s.fail(new Error('poster worker failed')));
      waiting.clear();
    };
    const css = pixelFont();
    w.postMessage({ type: 'font', css, faces: fontSources(css) } satisfies PosterRequest);
    worker = w;
  } catch { /* fall back to the page */ }
  return worker;
}

function paintInWorker(w: Worker, id: string): Promise<string> {
  return new Promise<Blob>((ok, fail) => {
    waiting.set(id, { ok, fail });
    w.postMessage({ type: 'paint', id, scale: SCALE } satisfies PosterRequest);
  }).then(blob => URL.createObjectURL(blob));
}

// ── On the page ──
let queue: Promise<unknown> = Promise.resolve();
let fonts: Promise<unknown> | null = null;

const idle = () => new Promise<void>(r => {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (ric) ric(() => r(), { timeout: 120 }); else setTimeout(r, 16);
});

function paintOnPage(id: string): Promise<string> {
  const job = queue.then(async () => {
    fonts ??= Promise.race([document.fonts.load(`20px ${pixelFont()}`), new Promise(r => setTimeout(r, 1500))]);
    await fonts;
    await idle();
    const { paintPoster, PW, PH } = await import('@/arcade/posters/posters');
    const c = document.createElement('canvas');
    c.width = PW * SCALE; c.height = PH * SCALE;
    const g = c.getContext('2d')!;
    g.scale(SCALE, SCALE);
    paintPoster(id, g);
    const url = c.toDataURL('image/webp', 0.86);
    return url.startsWith('data:image/webp') ? url : c.toDataURL('image/jpeg', 0.86);
  });
  // one failed poster must never poison the queue for the rest
  queue = job.catch(() => undefined);
  return job;
}

/** Paint a poster unless it is painted or on its way. */
function render(id: string) {
  if (asked.has(id)) return;
  asked.add(id);
  const w = getWorker();
  (w ? paintInWorker(w, id).catch(() => paintOnPage(id)) : paintOnPage(id))
    .then(url => { urls.set(id, url); subs.forEach(cb => cb()); })
    .catch((e: unknown) => { console.error('[poster]', id, e); });
}

const usePainted = (id: string) => useSyncExternalStore(subscribe, () => urls.get(id) ?? null, () => null);

/** Poster URL for backgrounds (null until painted). */
export function usePosterUrl(id: string) {
  useEffect(() => { render(id); }, [id]);
  return usePainted(id);
}

/** Warm the poster cache ahead of time (e.g. the next spotlight slide). */
export function preloadPoster(id: string) { render(id); }

interface Props { id: string; title: string; className?: string; eager?: boolean }

export default function Poster({ id, title, className = '', eager }: Props) {
  const src = usePainted(id);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (eager || urls.has(id) || !el) { render(id); return; }
    const io = new IntersectionObserver((es) => {
      if (es.some(e => e.isIntersecting)) { io.disconnect(); render(id); }
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [id, eager]);

  return (
    <div ref={ref} className={`poster ${src ? 'ready' : ''} ${className}`}>
      {src ? <img src={src} alt={`${title} poster`} draggable={false} decoding="async" /> : <span className="poster-ph" aria-hidden="true" />}
    </div>
  );
}
