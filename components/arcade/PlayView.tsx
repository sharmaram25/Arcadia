'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Star, PanelRightClose, PanelRightOpen, Shuffle, Flame } from 'lucide-react';
import { GAMES, GAME_BY_ID, TAG_LABEL } from '@/arcade/catalog';
import { medalFor, toggleFav, useArcadeStore } from '@/arcade/store';
import { streakOf, today } from '@/arcade/daily';
import Stage from './Stage';
import Poster from './Poster';
import Shelf from './Shelf';
import { toast } from './Shell';
import { Bar, Kc, Medals, fmt, fmtDur } from './bits';

const MEDAL_NAME = ['Bronze', 'Silver', 'Gold'];
const WIDE_KEY = 'arcadia.theatre';

export function HighScores({ id }: { id: string }) {
  const store = useArcadeStore();
  const meta = GAME_BY_ID[id];
  const table = store.tables[id] ?? [];
  const best = store.best[id] ?? 0;
  return (
    <>
      <table className="hof">
        <tbody>
          {[0, 1, 2, 3, 4].map(i => {
            const e = table[i];
            const rk = ['1ST', '2ND', '3RD', '4TH', '5TH'][i];
            return e
              ? <tr key={i}><td className="rk">{rk}</td><td className="n">{e.n}</td><td className="s tnum">{fmt(e.s)}</td></tr>
              : <tr key={i} className="empty"><td className="rk">{rk}</td><td className="n">---</td><td className="s">000000</td></tr>;
          })}
        </tbody>
      </table>
      <div className="stats3">
        <div><small>Best</small><span className="tnum">{fmt(best)}</span></div>
        <div><small>Plays</small><span className="tnum">{store.plays[id] ?? 0}</span></div>
        <div><small>Played</small><span className="tnum">{fmtDur(store.seconds[id] ?? 0)}</span></div>
      </div>
      <div className="ladder">
        {meta.medals.map((m, i) => {
          const got = best >= m;
          const prev = i === 0 ? 0 : meta.medals[i - 1];
          return (
            <div key={i} className={`ladder-row${got ? ' got' : ''}`}>
              <i className={`medal m${i + 1}${got ? ' on' : ''}`} />
              <div style={{ display: 'grid', gap: 4 }}>
                <span>{MEDAL_NAME[i]}</span>
                {!got && best >= prev && <Bar pct={(best - prev) / (m - prev)} tone={i === 2 ? 'gold' : undefined} />}
              </div>
              <b className="tnum">{fmt(m)}</b>
            </div>
          );
        })}
      </div>
    </>
  );
}

export default function PlayView({ id }: { id: string }) {
  const router = useRouter();
  const store = useArcadeStore();
  const [mounted, setMounted] = useState(false);
  const [seed, setSeed] = useState(1);
  const [tab, setTab] = useState<'scores' | 'how'>('scores');
  const [wide, setWide] = useState(false);
  const d = today();
  const daily = id === 'daily';
  const meta = GAME_BY_ID[daily ? d.id : id] ?? GAMES[0];

  useEffect(() => { setMounted(true); setSeed(Math.floor(Math.random() * 2 ** 31)); }, [id]);
  useEffect(() => { try { setWide(localStorage.getItem(WIDE_KEY) === '1'); } catch { /* ignore */ } }, []);
  const toggleWide = () => { setWide(w => { try { localStorage.setItem(WIDE_KEY, w ? '0' : '1'); } catch { /* ignore */ } return !w; }); };

  const related = useMemo(() => {
    const t = new Set(meta.tags);
    return GAMES.filter(g => g.id !== meta.id)
      .map(g => ({ g, s: g.tags.filter(x => t.has(x)).length + (g.isNew ? 0.1 : 0) }))
      .sort((a, b) => b.s - a.s).slice(0, 10).map(x => x.g);
  }, [meta]);

  const next = () => {
    const i = GAMES.findIndex(g => g.id === meta.id);
    router.push(`/play/${GAMES[(i + 1) % GAMES.length].id}`);
  };

  const streak = streakOf(store);
  const fav = store.favs.includes(meta.id);

  return (
    <div className="page" style={{ ['--c' as string]: meta.color }}>
      <div className="play-top">
        <Link href="/games" className="back"><ChevronLeft size={16} />Library</Link>
        <div className="play-title">
          <h1>{daily ? `Daily #${d.no} · ${meta.title}` : meta.title}</h1>
          {daily && mounted && <span className="chip gold"><Flame size={12} />{streak} day streak</span>}
          {meta.tags.slice(0, 2).map(t => <span key={t} className="chip">{TAG_LABEL[t]}</span>)}
        </div>
        <div className="play-actions">
          <button className="ibtn" aria-pressed={fav} onClick={() => toggleFav(meta.id)} title={fav ? 'Unfavourite' : 'Favourite'} aria-label="Favourite">
            <Star size={18} fill={fav ? '#ffcf4a' : 'none'} color={fav ? '#ffcf4a' : 'currentColor'} />
          </button>
          <button className="ibtn hide-sm" onClick={() => router.push(`/play/${GAMES[Math.floor(Math.random() * GAMES.length)].id}`)} title="Random cabinet" aria-label="Random cabinet"><Shuffle size={18} /></button>
          <button className="ibtn hide-sm" onClick={toggleWide} title={wide ? 'Show side panel' : 'Theatre mode'} aria-label="Toggle theatre mode">
            {wide ? <PanelRightOpen size={18} /> : <PanelRightClose size={18} />}
          </button>
        </div>
      </div>

      <section className={`theatre${wide ? ' wide' : ''}`}>
        <div>
          {mounted && (
            <Stage
              key={`${meta.id}:${daily}:${daily ? d.seed : seed}`}
              meta={meta} daily={daily} seed={daily ? d.seed : seed} dailyNo={d.no}
              onNext={next} onToast={toast}
            />
          )}
        </div>
        <aside className="panel">
          <div className="card">
            <div className="panel-art"><Poster id={meta.id} title={meta.title} eager /></div>
            <div className="card-pad" style={{ paddingTop: 4 }}>
              <h2>{meta.title}</h2>
              <p className="tagline">{meta.tagline}</p>
              <div className="chips-s">
                {meta.tags.map(t => <span key={t} className="chip">{TAG_LABEL[t]}</span>)}
                <span className="chip c">~{meta.mins} min</span>
              </div>
              <div className="tabs" role="tablist">
                <button role="tab" aria-selected={tab === 'scores'} onClick={() => setTab('scores')}>High scores</button>
                <button role="tab" aria-selected={tab === 'how'} onClick={() => setTab('how')}>How to play</button>
              </div>
              {tab === 'scores' ? <HighScores id={meta.id} /> : (
                <>
                  <p style={{ color: 'var(--text-2)', fontSize: 13.5, marginBottom: 14 }}>{meta.how}</p>
                  <div className="keys">
                    {meta.keys.map(([k, a]) => <div key={k}><span>{a}</span><Kc>{k}</Kc></div>)}
                    <div><span>Pause</span><Kc>{meta.textInput ? 'Esc' : 'P'}</Kc></div>
                    <div><span>Fullscreen</span><Kc>F</Kc></div>
                    <div><span>Controller</span><span style={{ color: 'var(--text-3)' }}>D-pad · A · B · Start</span></div>
                  </div>
                </>
              )}
            </div>
          </div>
          {mounted && (store.best[meta.id] ?? 0) === 0 && (
            <div className="card card-pad" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <Medals n={medalFor(0, meta.medals)} />
              <span style={{ color: 'var(--text-3)', fontSize: 13 }}>First run? Bronze at <b style={{ color: 'var(--text)' }}>{fmt(meta.medals[0])}</b>.</span>
            </div>
          )}
        </aside>
      </section>

      <Shelf title={`More like ${meta.title}`} games={related} more="/games" />
    </div>
  );
}
