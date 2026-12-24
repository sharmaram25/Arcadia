'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Flame, Shuffle, Volume2, Trophy, LayoutGrid, Briefcase, Home, Star } from 'lucide-react';
import { GAMES, TAG_LABEL, type GameMeta } from '@/arcade/catalog';
import { isMuted, setMuted } from '@/arcade/core/audio';
import { medalFor, useArcadeStore } from '@/arcade/store';
import { Kc, Medals, PixelIcon, fmt } from './bits';

type Item =
  | { kind: 'game'; g: GameMeta; score: number }
  | { kind: 'cmd'; id: string; label: string; hint: string; icon: React.ReactNode; run: () => void; score: number };

/** Subsequence fuzzy match with bonuses for word starts and contiguity. */
function fuzzy(q: string, s: string): number {
  if (!q) return 1;
  s = s.toLowerCase();
  let si = 0, score = 0, run = 0;
  for (const ch of q) {
    const i = s.indexOf(ch, si);
    if (i < 0) return 0;
    run = i === si ? run + 1 : 1;
    score += 1 + run * 2 + (i === 0 || s[i - 1] === ' ' ? 6 : 0);
    si = i + 1;
  }
  return score / (s.length * 0.05 + 1);
}

export default function CommandPalette({ onClose, onBoss }: { onClose: () => void; onBoss: () => void }) {
  const router = useRouter();
  const store = useArcadeStore();
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const before = document.activeElement;
    inputRef.current?.focus();
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true }); };
  }, []);

  const go = (href: string) => { onClose(); router.push(href); };

  const items = useMemo<Item[]>(() => {
    const s = q.trim().toLowerCase();
    const cmds: Item[] = [
      { kind: 'cmd', id: 'daily', label: 'Play today’s daily challenge', hint: 'Same seed for everyone', icon: <Flame size={18} />, run: () => go('/play/daily'), score: 0 },
      { kind: 'cmd', id: 'random', label: 'Random cabinet', hint: 'Surprise me', icon: <Shuffle size={18} />, run: () => go(`/play/${GAMES[Math.floor(Math.random() * GAMES.length)].id}`), score: 0 },
      { kind: 'cmd', id: 'home', label: 'Go home', hint: 'Spotlight & shelves', icon: <Home size={18} />, run: () => go('/'), score: 0 },
      { kind: 'cmd', id: 'lib', label: 'Open the library', hint: `All ${GAMES.length} games`, icon: <LayoutGrid size={18} />, run: () => go('/games'), score: 0 },
      { kind: 'cmd', id: 'prof', label: 'Profile & achievements', hint: 'Level, medals, records', icon: <Trophy size={18} />, run: () => go('/hall-of-fame'), score: 0 },
      { kind: 'cmd', id: 'sound', label: isMuted() ? 'Turn sound on' : 'Turn sound off', hint: 'M', icon: <Volume2 size={18} />, run: () => { setMuted(!isMuted()); onClose(); }, score: 0 },
      { kind: 'cmd', id: 'boss', label: 'Boss key', hint: 'Hide everything behind a spreadsheet', icon: <Briefcase size={18} />, run: () => { onClose(); onBoss(); }, score: 0 },
    ];
    if (!s) {
      const recent = store.recent.map(id => GAMES.find(g => g.id === id)).filter(Boolean) as GameMeta[];
      const base = recent.length ? recent.slice(0, 5) : GAMES.slice(0, 5);
      return [...base.map(g => ({ kind: 'game' as const, g, score: 1 })), ...cmds.slice(0, 5)];
    }
    const games = GAMES.map(g => ({ kind: 'game' as const, g, score: Math.max(fuzzy(s, g.title) * 2, `${g.tagline} ${g.how} ${g.tags.map(t => TAG_LABEL[t]).join(' ')}`.toLowerCase().includes(s) ? 2 : 0) }))
      .filter(x => x.score > 0);
    const cm = cmds.map(c => (c.kind === 'cmd' ? { ...c, score: fuzzy(s, c.label) } : c)).filter(c => c.score > 0);
    return [...games, ...cm].sort((a, b) => b.score - a.score).slice(0, 9);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, store.recent]);

  useEffect(() => { setHi(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector('.hi')?.scrollIntoView({ block: 'nearest' }); }, [hi]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    if (it.kind === 'game') go(`/play/${it.g.id}`); else it.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(items[hi]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'Tab') e.preventDefault(); // modal: the list is driven from the input
  };

  const firstCmd = items.findIndex(i => i.kind === 'cmd');

  return (
    <div className="scrim" onMouseDown={onClose} role="presentation">
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search" onMouseDown={e => e.stopPropagation()} onKeyDown={onKey}>
        <div className="pal-in">
          <Search size={20} />
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} placeholder="Search games, genres or commands" aria-label="Search" role="combobox" aria-expanded aria-controls="pal-list" aria-activedescendant={items[hi] ? `pal-${hi}` : undefined} />
          <Kc>Esc</Kc>
        </div>
        {items.length === 0 ? <div className="pal-empty">No matches for “{q}”.</div> : (
          <ul className="pal-list" id="pal-list" role="listbox" ref={listRef}>
            {items.map((it, i) => (
              <li key={it.kind === 'game' ? it.g.id : it.id} role="presentation">
                {i === 0 && it.kind === 'game' && <div className="pal-g">{q ? 'GAMES' : store.recent.length ? 'RECENT' : 'GAMES'}</div>}
                {i === firstCmd && <div className="pal-g">COMMANDS</div>}
                <button id={`pal-${i}`} role="option" tabIndex={-1} aria-selected={i === hi} className={`pal-item${i === hi ? ' hi' : ''}`} onMouseMove={() => setHi(i)} onClick={() => run(it)}>
                  {it.kind === 'game' ? (
                    <>
                      <span className="pal-ico" style={{ boxShadow: `inset 0 0 0 1px ${it.g.color}44` }}><PixelIcon rows={it.g.icon} color={it.g.color} /></span>
                      <span className="pal-t"><b>{it.g.title}{store.favs.includes(it.g.id) && <Star size={12} fill="#ffcf4a" color="#ffcf4a" style={{ marginLeft: 6, verticalAlign: -1 }} />}</b><small>{it.g.tagline} · {TAG_LABEL[it.g.tags[0]]} · ~{it.g.mins} min</small></span>
                      {(store.best[it.g.id] ?? 0) > 0 && <span className="gcard-best"><span className="tnum">{fmt(store.best[it.g.id])}</span><Medals n={medalFor(store.best[it.g.id], it.g.medals)} /></span>}
                    </>
                  ) : (
                    <>
                      <span className="pal-ico">{it.icon}</span>
                      <span className="pal-t"><b>{it.label}</b><small>{it.hint}</small></span>
                    </>
                  )}
                  {i === hi && <Kc>Enter</Kc>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="pal-foot"><span><Kc>↑</Kc><Kc>↓</Kc> navigate</span><span><Kc>Enter</Kc> open</span><span><Kc>Ctrl</Kc><Kc>K</Kc> toggle</span></div>
      </div>
    </div>
  );
}
