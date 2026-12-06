'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Play, Star, Flame, Clock, Trophy, Briefcase, VolumeX, Pause, Coffee, ChevronRight, Gamepad2 } from 'lucide-react';
import { GAMES, GAME_BY_ID, TAG_LABEL } from '@/arcade/catalog';
import { levelOf, medalFor, toggleFav, useArcadeStore, xpOf } from '@/arcade/store';
import { ACHIEVEMENTS } from '@/arcade/achievements';
import { streakOf, today } from '@/arcade/daily';
import Poster, { preloadPoster, usePosterUrl } from './Poster';
import Shelf from './Shelf';
import { Bar, Kc, PixelIcon, fmt } from './bits';

const FEATURED = ['stackpanic', 'voidchomp', 'fuse', 'prismbreak', 'asteroids', 'typestorm'];
const SLIDE = 7000;

const OFFICE = [
  { k: '`', t: 'Boss key', d: 'One keystroke swaps the arcade for a very boring spreadsheet. Even the tab title and icon change.', icon: Briefcase },
  { k: 'M', t: 'Silent by default', d: 'No sound until you ask for it. Nobody at the next desk will ever know.', icon: VolumeX },
  { k: 'P', t: 'Pauses itself', d: 'Switch tabs or take a call: the game freezes and uses zero CPU.', icon: Pause },
  { k: '2m', t: 'Coffee-break sized', d: 'Most runs last a couple of minutes. Perfect between meetings.', icon: Coffee },
];

function useCountdown() {
  const [left, setLeft] = useState('');
  useEffect(() => {
    const tick = () => {
      const now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
      const s = Math.max(0, Math.floor((mid.getTime() - now.getTime()) / 1000));
      setLeft(`${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return left;
}

function Spotlight() {
  const store = useArcadeStore();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const g = GAME_BY_ID[FEATURED[i]];
  const bg = usePosterUrl(g.id);

  useEffect(() => { preloadPoster(FEATURED[(i + 1) % FEATURED.length]); }, [i]);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => setI(v => (v + 1) % FEATURED.length), SLIDE);
    return () => clearTimeout(t);
  }, [i, paused]);

  const best = store.best[g.id] ?? 0;
  const fav = store.favs.includes(g.id);
  const words = g.title.split(' ');

  return (
    <section
      className={`spot${paused ? ' paused' : ''}`} style={{ ['--c' as string]: g.color }}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      aria-roledescription="carousel" aria-label="Featured cabinets"
    >
      <div className="spot-bg" style={bg ? { backgroundImage: `url(${bg})` } : undefined} />
      <div className="spot-copy" key={g.id}>
        <span className="eyebrow">{g.isNew ? 'Rebuilt for v4' : 'Featured cabinet'} · {TAG_LABEL[g.tags[0]]}</span>
        <h1>{words.slice(0, -1).join(' ')} <em>{words[words.length - 1]}</em></h1>
        <p>{g.tagline} {g.how}</p>
        <div className="spot-meta">
          <span className="chip"><Clock size={12} />~{g.mins} min runs</span>
          {g.tags.slice(1, 3).map(t => <span key={t} className="chip">{TAG_LABEL[t]}</span>)}
          {best > 0 && <span className="chip gold"><Trophy size={12} />Best {fmt(best)}</span>}
        </div>
        <div className="spot-cta">
          <Link href={`/play/${g.id}`} className="btn accent lg"><Play size={17} fill="currentColor" />Play now</Link>
          <button className="btn ghost lg" aria-pressed={fav} onClick={() => toggleFav(g.id)}>
            <Star size={17} fill={fav ? '#ffcf4a' : 'none'} color={fav ? '#ffcf4a' : 'currentColor'} />{fav ? 'Favourited' : 'Favourite'}
          </button>
        </div>
      </div>
      <Link href={`/play/${g.id}`} className="spot-art" key={`art-${g.id}`} aria-label={`Play ${g.title}`} tabIndex={-1}>
        <Poster id={g.id} title={g.title} eager />
      </Link>
      <div className="spot-dots" role="tablist">
        {FEATURED.map((id, k) => (
          <button key={id} role="tab" aria-selected={k === i} aria-label={GAME_BY_ID[id].title} className={`spot-dot${k === i ? ' on' : k < i ? ' done' : ''}`} style={{ ['--dur' as string]: `${SLIDE}ms` }} onClick={() => setI(k)}>
            <i key={k === i ? `${i}-${paused}` : undefined} />
          </button>
        ))}
      </div>
      <div className="spot-thumbs">
        {FEATURED.map((id, k) => {
          const m = GAME_BY_ID[id];
          return <button key={id} className={`spot-thumb${k === i ? ' on' : ''}`} style={{ ['--tc' as string]: m.color }} onClick={() => setI(k)} aria-label={m.title}><PixelIcon rows={m.icon} color={m.color} /></button>;
        })}
      </div>
    </section>
  );
}

export default function HomeView() {
  const store = useArcadeStore();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const d = today();
  const dmeta = GAME_BY_ID[d.id];
  const streak = streakOf(store);
  const playedToday = store.daily.last === d.key;
  const left = useCountdown();
  const lv = levelOf(mounted ? xpOf(store) : 0);
  const runs = Object.values(store.plays).reduce((a, b) => a + b, 0);
  const golds = GAMES.filter(g => medalFor(store.best[g.id] ?? 0, g.medals) === 3).length;
  const achGot = ACHIEVEMENTS.filter(a => store.ach[a.id]).length;

  const shelves = useMemo(() => ({
    recent: store.recent.map(id => GAME_BY_ID[id]).filter(Boolean),
    rebuilt: GAMES.filter(g => g.isNew),
    quick: GAMES.filter(g => g.mins <= 2),
    brain: GAMES.filter(g => g.tags.includes('puzzle') || g.tags.includes('brain')),
    action: GAMES.filter(g => g.tags.includes('action') && !g.isNew),
    versus: GAMES.filter(g => g.tags.includes('versus') || g.tags.includes('cards') || g.tags.includes('typing')),
  }), [store.recent]);

  return (
    <div className="page" style={{ ['--c' as string]: '#8b5cf6' }}>
      <Spotlight />

      <div className="dash">
        <div className="card daily-card" style={{ ['--c' as string]: dmeta.color }}>
          <Link href="/play/daily" aria-label={`Play daily challenge: ${dmeta.title}`}><Poster id={dmeta.id} title={dmeta.title} eager /></Link>
          <div>
            <span className="eyebrow" style={{ color: 'var(--gold)' }}>Daily challenge #{d.no}</span>
            <h3>{dmeta.title}</h3>
            <p>Same cabinet, same seed, for everyone today. {mounted && playedToday ? `Your best today: ${fmt(store.daily.scores[d.key] ?? 0)}.` : 'Play once to keep your streak alive.'}</p>
            <div className="daily-row">
              <div className="cd"><small>Resets in</small><b className="tnum">{left || '--:--:--'}</b></div>
              <div className="cd">
                <small>Streak</small>
                <div className="streak" aria-label={`${streak} day streak`}>
                  {Array.from({ length: 7 }, (_, k) => <i key={k} className={mounted && k < Math.min(streak, 7) ? 'on' : ''} />)}
                  <em>{mounted ? streak : 0} days</em>
                </div>
              </div>
            </div>
            <Link href="/play/daily" className="btn accent"><Flame size={16} />{mounted && playedToday ? 'Beat your score' : 'Play the daily'}</Link>
          </div>
        </div>

        <Link href="/hall-of-fame" className="card me-card">
          <div className="me-top">
            <span className="avatar">{(mounted && store.initials) || 'P1'}<span className="lvl">{lv.level}</span></span>
            <div>
              <h3>{mounted && runs > 0 ? `Level ${lv.level} · ${lv.rank}` : 'Welcome to the arcade'}</h3>
              <p>{mounted && runs > 0 ? `${fmt(runs)} runs played · keep climbing` : 'Earn XP from runs, medals and achievements.'}</p>
            </div>
          </div>
          <div className="xp-line">
            <div><span>XP</span><span><b className="tnum">{fmt(lv.into)}</b> / {fmt(lv.need)}</span></div>
            <Bar pct={lv.pct} tone="brand" />
          </div>
          <div className="me-stats">
            <div><small>Gold medals</small><b><i className="medal on m3" />{mounted ? golds : 0}</b></div>
            <div><small>Achievements</small><b className="tnum">{mounted ? achGot : 0}<span style={{ color: 'var(--text-3)', fontSize: 9 }}>/{ACHIEVEMENTS.length}</span></b></div>
            <div><small>Tried</small><b className="tnum">{mounted ? GAMES.filter(g => store.plays[g.id]).length : 0}<span style={{ color: 'var(--text-3)', fontSize: 9 }}>/{GAMES.length}</span></b></div>
          </div>
        </Link>
      </div>

      {mounted && <Shelf title="Jump back in" sub="Pick up where you left off" games={shelves.recent} />}
      <Shelf title="Rebuilt classics" sub="Ten golden-age genres, rebuilt from scratch with modern rules" games={shelves.rebuilt} more="/games" />
      <Shelf title="Coffee break" sub="Runs under two minutes" games={shelves.quick} />
      <Shelf title="Brains & puzzles" sub="Think fast, or think slow" games={shelves.brain} />
      <Shelf title="Pure action" sub="Reflexes required" games={shelves.action} />
      <Shelf title="Versus, cards & keys" sub="Duel the machine, deal a hand, out-type the storm" games={shelves.versus} />

      <section className="office">
        <div className="office-copy">
          <span className="eyebrow">Office mode</span>
          <h2>Built for the desk you&apos;re sitting at.</h2>
          <p>Arcadia runs in any browser tab, starts in a second, and knows how to keep a low profile. Plug in a controller and it just works.</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
            <Link href="/games" className="btn primary">Browse the library <ChevronRight size={16} /></Link>
            <span className="chip"><Gamepad2 size={13} />Gamepad ready</span>
          </div>
        </div>
        <div className="office-grid">
          {OFFICE.map(({ k, t, d: desc, icon: I }) => (
            <div key={t} className="ocard">
              <div className="ocard-top"><span className="ocard-ico"><I size={18} /></span><Kc>{k}</Kc></div>
              <h3>{t}</h3>
              <p>{desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
