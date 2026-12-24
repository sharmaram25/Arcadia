'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Play, Star, Flame, Clock, Trophy, Briefcase, VolumeX, Pause, Coffee, ChevronRight, Gamepad2 } from 'lucide-react';
import { GAMES, GAME_BY_ID, TAG_LABEL } from '@/arcade/catalog';
import { levelOf, medalFor, toggleFav, useArcadeStore, xpOf } from '@/arcade/store';
import { ACHIEVEMENTS } from '@/arcade/achievements';
import { playedOn, streakOf } from '@/arcade/daily';
import { nextGoals } from '@/arcade/progress';
import { useMounted, useReducedMotion, useToday } from './hooks';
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

/** Its own component so the tick re-renders eight characters, not sixty game cards. */
function Countdown() {
  const [left, setLeft] = useState('');
  useEffect(() => {
    const tick = () => {
      const now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
      const s = Math.max(0, Math.floor((mid.getTime() - now.getTime()) / 1000));
      setLeft([s / 3600, (s % 3600) / 60, s % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':'));
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return <b className="tnum">{left || '--:--:--'}</b>;
}

function Spotlight() {
  const store = useArcadeStore();
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);      // hover or focus: wait while they read
  const [stopped, setStopped] = useState(false); // the pause button: stay put
  const reduced = useReducedMotion();
  const paused = held || stopped || reduced;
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
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
      aria-roledescription="carousel" aria-label="Featured cabinets"
    >
      <div className="spot-bg" style={bg ? { backgroundImage: `url(${bg})` } : undefined} />
      <div className="spot-copy" key={g.id}>
        <span className="eyebrow">{g.isNew ? 'Rebuilt classic' : `Featured · ${TAG_LABEL[g.tags[0]]}`}</span>
        <h2>{words.slice(0, -1).join(' ')} <em>{words[words.length - 1]}</em></h2>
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
      <div className="spot-nav" role="group" aria-label="Choose a featured cabinet">
        {!reduced && (
          <button className="spot-hold" aria-pressed={stopped} aria-label="Pause rotation" title={stopped ? 'Resume rotation' : 'Pause rotation'} onClick={() => setStopped(s => !s)}>
            {stopped ? <Play size={13} fill="currentColor" /> : <Pause size={13} fill="currentColor" />}
          </button>
        )}
        {FEATURED.map((id, k) => {
          const m = GAME_BY_ID[id];
          return (
            <button key={id} className={`spot-thumb${k === i ? ' on' : ''}`} style={{ ['--tc' as string]: m.color, ['--dur' as string]: `${SLIDE}ms` }} onClick={() => setI(k)} aria-label={m.title} aria-current={k === i || undefined}>
              <PixelIcon rows={m.icon} color={m.color} />
              {k === i && !reduced && <i key={`${i}-${paused}`} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export default function HomeView() {
  const store = useArcadeStore();
  const mounted = useMounted();
  const d = useToday();
  const dmeta = d && GAME_BY_ID[d.id];
  const streak = streakOf(store);
  const playedToday = !!d && playedOn(store, d.key);
  const lv = levelOf(mounted ? xpOf(store) : 0);
  const runs = Object.values(store.plays).reduce((a, b) => a + b, 0);
  const fresh = Object.keys(store.plays).length === 0;
  const goals = useMemo(() => nextGoals(store, 3), [store]);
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
      <header className="hello">
        <h1>{!fresh ? `Welcome back${store.initials ? `, ${store.initials}` : ''}.` : 'The arcade in a browser tab.'}</h1>
        <p>{!fresh
          ? `${GAMES.filter(g => store.plays[g.id]).length} of ${GAMES.length} cabinets tried. Your scores are saved on this device.`
          : `${GAMES.length} original games. Pick one, press Enter, play. No sign-up, and your scores stay on this device.`}</p>
      </header>

      <Spotlight />

      <div className="dash">
        {d && dmeta ? (
          <div className="card daily-card" style={{ ['--c' as string]: dmeta.color }}>
            <Link href="/play/daily" aria-label={`Play daily challenge: ${dmeta.title}`} tabIndex={-1}><Poster id={dmeta.id} title={dmeta.title} eager /></Link>
            <div>
              <span className="eyebrow" style={{ color: 'var(--gold)' }}>Daily challenge #{d.no}</span>
              <h3>{dmeta.title}</h3>
              <p>Same cabinet, same seed, for everyone today. {playedToday ? `Your best today: ${fmt(store.daily.scores[d.key])}.` : streak > 0 ? `Play once to make it ${streak + 1} days in a row.` : 'Play once to start a streak.'}</p>
              <div className="daily-row">
                <div className="cd"><small>Resets at your midnight</small><Countdown /></div>
                <div className="cd">
                  <small>Streak</small>
                  <div className="streak">
                    {Array.from({ length: 7 }, (_, k) => <i key={k} className={k < Math.min(streak, 7) ? 'on' : ''} />)}
                    <em>{streak} {streak === 1 ? 'day' : 'days'}</em>
                  </div>
                </div>
              </div>
              <Link href="/play/daily" className="btn accent"><Flame size={16} />{playedToday ? 'Beat your score' : 'Play the daily'}</Link>
            </div>
          </div>
        ) : (
          <div className="card daily-card" aria-hidden="true">
            <div className="poster"><span className="poster-ph" /></div>
            <div><span className="eyebrow" style={{ color: 'var(--gold)' }}>Daily challenge</span><h3>Dealing today&apos;s cabinet…</h3></div>
          </div>
        )}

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

      <section className="goals" aria-labelledby="goals-h">
        <div className="shelf-h"><div><h2 id="goals-h">{!fresh ? 'Within reach' : 'Start here'}</h2><p>{!fresh ? 'Your closest medals, and something you haven’t tried' : 'One or two keys, a couple of minutes each'}</p></div></div>
        <ul>
          {goals.map(g => (
            <li key={g.href}>
              <Link href={g.href} className="goal" style={{ ['--c' as string]: g.game.color }}>
                <span className="mini"><PixelIcon rows={g.game.icon} color={g.game.color} /></span>
                <span className="goal-t"><b>{g.title}</b><span>{g.detail}</span>
                  {g.pct !== undefined ? <Bar pct={g.pct} /> : <span className="goal-k">{g.game.keys.slice(0, 2).map(([k, a]) => <span key={k}><Kc>{k}</Kc>{a}</span>)}</span>}
                </span>
                <ChevronRight size={16} />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {mounted && <Shelf title="Jump back in" sub="Pick up where you left off" games={shelves.recent} />}
      <Shelf title="Rebuilt classics" sub="Ten golden-age genres, rebuilt from scratch with modern rules" games={shelves.rebuilt} more="/games?f=new" />
      <Shelf title="Coffee break" sub="Two minutes a run, or less" games={shelves.quick} more="/games?f=quick" />
      <Shelf title="Brains & puzzles" sub="Think fast, or think slow" games={shelves.brain} more="/games?f=brain" />
      <Shelf title="Pure action" sub="Reflexes required" games={shelves.action} more="/games?f=action" />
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
