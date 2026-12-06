'use client';

import { useRef } from 'react';
import Link from 'next/link';
import { Clock, Play, Star } from 'lucide-react';
import { TAG_LABEL, type GameMeta } from '@/arcade/catalog';
import { medalFor, toggleFav, useArcadeStore } from '@/arcade/store';
import Poster from './Poster';
import { Medals, fmt } from './bits';

export default function GameCard({ g, size = 'md' }: { g: GameMeta; size?: 'md' | 'sm' }) {
  const store = useArcadeStore();
  const ref = useRef<HTMLElement>(null);
  const best = store.best[g.id] ?? 0;
  const fav = store.favs.includes(g.id);

  // Pointer-driven 3D tilt + glare. Written straight to CSS variables (no React
  // re-render per mousemove) and skipped entirely for touch / reduced motion.
  const onMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const el = ref.current; if (!el) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.classList.add('tilting');
    el.style.setProperty('--ry', `${(x - 0.5) * 14}deg`);
    el.style.setProperty('--rx', `${(0.5 - y) * 12}deg`);
    el.style.setProperty('--gx', `${x * 100}%`);
    el.style.setProperty('--gy', `${y * 100}%`);
  };
  const onLeave = () => {
    const el = ref.current; if (!el) return;
    el.classList.remove('tilting');
    el.style.setProperty('--ry', '0deg'); el.style.setProperty('--rx', '0deg');
  };

  return (
    <article ref={ref} className={`gcard ${size}`} style={{ ['--c' as string]: g.color }}>
      <Link href={`/play/${g.id}`} className="gcard-art" aria-label={`Play ${g.title}`} onPointerMove={onMove} onPointerLeave={onLeave}>
        <Poster id={g.id} title={g.title} />
        <span className="gcard-badges">{g.isNew && <span className="chip new">NEW</span>}</span>
        <span className="gcard-over" aria-hidden="true">
          <span className="play"><Play size={13} fill="currentColor" />Play</span>
          <span className="mins"><Clock size={12} />{g.mins} min</span>
        </span>
      </Link>
      <div className="gcard-b">
        <div className="gcard-t">
          <Link href={`/play/${g.id}`}>{g.title}</Link>
          <button className="fav" aria-pressed={fav} aria-label={fav ? `Unfavourite ${g.title}` : `Favourite ${g.title}`} onClick={() => toggleFav(g.id)}>
            <Star size={15} fill={fav ? 'currentColor' : 'none'} strokeWidth={1.8} />
          </button>
        </div>
        {size === 'md' && <p className="gcard-s">{g.tagline}</p>}
        <div className="gcard-m">
          <span>{TAG_LABEL[g.tags[0]]}</span>
          <span className="gcard-best">
            {best > 0 && <span className="tnum">{fmt(best)}</span>}
            <Medals n={medalFor(best, g.medals)} />
          </span>
        </div>
      </div>
    </article>
  );
}
