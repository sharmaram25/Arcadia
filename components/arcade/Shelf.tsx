'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { GameMeta } from '@/arcade/catalog';
import GameCard from './GameCard';

interface Props { title: string; sub?: string; games: GameMeta[]; more?: string }

/** Horizontal, snap-scrolling row of cards with arrow paging. */
export default function Shelf({ title, sub, games, more }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const el = ref.current; if (!el) return;
    setEdge({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    measure();
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [measure, games.length]);

  const page = (dir: number) => {
    const el = ref.current; if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  if (!games.length) return null;
  return (
    <section className="shelf">
      <div className="shelf-h">
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        <div className="shelf-nav">
          {more && <Link href={more} className="link-more">See all <ChevronRight size={15} /></Link>}
          <button className="ibtn" onClick={() => page(-1)} disabled={edge.start} aria-label={`Scroll ${title} left`}><ChevronLeft size={18} /></button>
          <button className="ibtn" onClick={() => page(1)} disabled={edge.end} aria-label={`Scroll ${title} right`}><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className={`shelf-track${edge.end ? ' at-end' : ''}`} ref={ref} onScroll={measure}>
        {games.map(g => <GameCard key={g.id} g={g} size="sm" />)}
      </div>
    </section>
  );
}
