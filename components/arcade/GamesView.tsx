'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { LayoutGrid, List, Search, ArrowUpDown, Shuffle, Ghost, Play } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { GAMES, GAME_BY_ID, TAG_LABEL, type GameMeta, type Tag } from '@/arcade/catalog';
import { medalFor, useArcadeStore } from '@/arcade/store';
import GameCard from './GameCard';
import Poster from './Poster';
import { Medals, fmt } from './bits';

type Filter = 'all' | 'quick' | 'favs' | 'recent' | 'new' | 'unplayed' | Tag;
type Sort = 'featured' | 'az' | 'played' | 'quick' | 'best';

const TAGS: Tag[] = ['classic', 'action', 'puzzle', 'brain', 'one-button', 'mouse', 'versus', 'typing', 'cards', 'chill'];
const FILTERS: Filter[] = ['all', 'quick', 'favs', 'recent', 'new', 'unplayed', ...TAGS];
const SORTS: Sort[] = ['featured', 'az', 'played', 'quick', 'best'];
const VIEW_KEY = 'arcadia.view';

// Filter and sort live in the URL, so Back from a cabinet returns to the same
// shelf and "See all" links can point at one. View is a device preference.
const subs = new Set<() => void>();
const subscribe = (cb: () => void) => {
  subs.add(cb);
  window.addEventListener('popstate', cb);
  return () => { subs.delete(cb); window.removeEventListener('popstate', cb); };
};
function setParam(k: 'f' | 's', v: string, fallback: string) {
  const u = new URL(location.href);
  if (v === fallback) u.searchParams.delete(k); else u.searchParams.set(k, v);
  window.history.replaceState(window.history.state, '', u);
  subs.forEach(f => f());
}
let viewNow: 'grid' | 'list' | null = null;
function readView() {
  if (!viewNow) { try { viewNow = localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { viewNow = 'grid'; } }
  return viewNow;
}
const oneOf = <T extends string>(v: string | null, all: T[], fallback: T) => all.find(x => x === v) ?? fallback;

export default function GamesView() {
  const store = useArcadeStore();
  const router = useRouter();
  const params = new URLSearchParams(useSyncExternalStore(subscribe, () => location.search, () => ''));
  const filter = oneOf(params.get('f'), FILTERS, 'all'), sort = oneOf(params.get('s'), SORTS, 'featured');
  const setFilter = (f: Filter) => setParam('f', f, 'all'), setSort = (s: Sort) => setParam('s', s, 'featured');
  const [q, setQ] = useState('');
  const view = useSyncExternalStore(subscribe, readView, () => 'grid');

  const changeView = (v: 'grid' | 'list') => { viewNow = v; try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked: lasts until reload */ } subs.forEach(f => f()); };

  const match = (g: GameMeta, f: Filter) => {
    if (f === 'all') return true;
    if (f === 'quick') return g.mins <= 2;
    if (f === 'favs') return store.favs.includes(g.id);
    if (f === 'recent') return store.recent.includes(g.id);
    if (f === 'new') return !!g.isNew;
    if (f === 'unplayed') return !store.plays[g.id];
    return g.tags.includes(f);
  };
  const count = (f: Filter) => GAMES.filter(g => match(g, f)).length;

  const list = useMemo(() => {
    let l: GameMeta[] = filter === 'recent' ? store.recent.map(id => GAME_BY_ID[id]).filter(Boolean) : GAMES.filter(g => match(g, filter));
    const s = q.trim().toLowerCase();
    if (s) l = l.filter(g => (g.title + ' ' + g.tagline + ' ' + g.tags.map(t => TAG_LABEL[t]).join(' ')).toLowerCase().includes(s));
    if (sort === 'az') l = [...l].sort((a, b) => a.title.localeCompare(b.title));
    if (sort === 'played') l = [...l].sort((a, b) => (store.plays[b.id] ?? 0) - (store.plays[a.id] ?? 0));
    if (sort === 'quick') l = [...l].sort((a, b) => a.mins - b.mins);
    if (sort === 'best') l = [...l].sort((a, b) => medalFor(store.best[b.id] ?? 0, b.medals) - medalFor(store.best[a.id] ?? 0, a.medals));
    return l;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, sort, q, store.favs, store.recent, store.plays, store.best]);

  const primary: Filter[] = ['all', 'new', 'quick', 'unplayed', ...(store.favs.length ? ['favs' as const] : []), ...(store.recent.length ? ['recent' as const] : [])];
  const label = (f: Filter) => ({ all: 'All', quick: 'Coffee break', new: 'Rebuilt', favs: 'Favourites', recent: 'Recent', unplayed: 'Not tried yet' } as Record<string, string>)[f] ?? TAG_LABEL[f as Tag];
  const random = () => { const pool = list.length ? list : GAMES; router.push(`/play/${pool[Math.floor(Math.random() * pool.length)].id}`); };

  return (
    <div className="page" style={{ ['--c' as string]: '#22d3ee' }}>
      <header className="page-head">
        <div>
          <span className="eyebrow">The library</span>
          <h1>Every cabinet <span>· {GAMES.length}</span></h1>
          <p>Vector shooters, maze chases, falling blocks, paddle duels, word games and a few office classics. Every one starts instantly — and plays with keyboard, mouse or controller.</p>
        </div>
        <button className="btn ghost" onClick={random}><Shuffle size={16} />Surprise me</button>
      </header>

      <div className="toolbar" role="search" aria-label="Filter games">
        <div className="tool-row">
          <label className="field grow">
            <Search size={16} />
            <span className="sr">Filter games</span>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Filter by name, genre…" />
          </label>
          <label className="field" style={{ position: 'relative' }}>
            <ArrowUpDown size={15} />
            <span className="sr">Sort</span>
            <select value={sort} onChange={e => setSort(e.target.value as Sort)}>
              <option value="featured">Featured</option>
              <option value="az">A–Z</option>
              <option value="played">Most played</option>
              <option value="best">Best medals</option>
              <option value="quick">Quickest first</option>
            </select>
          </label>
          <div className="seg" role="group" aria-label="View">
            <button aria-pressed={view === 'grid'} onClick={() => changeView('grid')} aria-label="Grid view"><LayoutGrid size={15} /></button>
            <button aria-pressed={view === 'list'} onClick={() => changeView('list')} aria-label="List view"><List size={15} /></button>
          </div>
        </div>
        <div className="chips">
          {primary.map(f => (
            <button key={f} className="pill" aria-pressed={filter === f} onClick={() => setFilter(f)}>{label(f)}<b>{count(f)}</b></button>
          ))}
          <span className="div" />
          {TAGS.map(f => (
            <button key={f} className="pill" aria-pressed={filter === f} onClick={() => setFilter(f)}>{label(f)}<b>{count(f)}</b></button>
          ))}
        </div>
      </div>

      <p className="sr" role="status">{list.length} {list.length === 1 ? 'cabinet' : 'cabinets'}</p>
      {list.length === 0 ? (
        <div className="empty-state"><Ghost size={36} /><b>{q.trim() ? `No cabinet matches “${q.trim()}”.` : 'Nothing here yet.'}</b><span>{filter === 'favs' ? 'Star any game to pin it here.' : filter === 'unplayed' && !q.trim() ? 'You have tried every cabinet in the arcade.' : 'Try fewer letters or another filter.'}</span><button className="btn sm" onClick={() => { setQ(''); setFilter('all'); }}>Show all {GAMES.length} games</button></div>
      ) : view === 'grid' ? (
        <div className="poster-grid">{list.map(g => <GameCard key={g.id} g={g} />)}</div>
      ) : (
        <div className="list-view">
          {list.map(g => {
            const best = store.best[g.id] ?? 0;
            return (
              <Link key={g.id} href={`/play/${g.id}`} className="lrow" style={{ ['--c' as string]: g.color }}>
                <Poster id={g.id} title={g.title} />
                <div className="lrow-t"><b>{g.title}</b><p>{g.tagline}</p></div>
                <div className="lrow-m">
                  {best > 0 && <span className="gcard-best"><span className="tnum">{fmt(best)}</span><Medals n={medalFor(best, g.medals)} /></span>}
                </div>
                <div className="lrow-m">
                  {g.tags.slice(0, 2).map(t => <span key={t} className="chip">{TAG_LABEL[t]}</span>)}
                  <span className="chip c"><Play size={11} fill="currentColor" />{g.mins} min</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
