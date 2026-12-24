'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Gamepad2, Clock, Flame, Medal, Trophy, Check } from 'lucide-react';
import { GAMES, GAME_BY_ID } from '@/arcade/catalog';
import { getData, levelOf, medalFor, resetAll, setInitials, useArcadeStore, useSaving, xpOf } from '@/arcade/store';
import { ACHIEVEMENTS, ACH_TOTAL_PTS } from '@/arcade/achievements';
import { dailyLog, streakOf } from '@/arcade/daily';
import { useMounted, useToday } from './hooks';
import { AchIcon, Bar, Medals, PixelIcon, fmt, fmtDur } from './bits';
import { toast } from './Shell';

const MEDAL_NAME = ['Bronze', 'Silver', 'Gold'];

export default function HallView() {
  const store = useArcadeStore();
  const mounted = useMounted();
  const saving = useSaving();
  const today = useToday();
  /** What is being typed; null means "show what's saved". */
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? store.initials;
  const [achFilter, setAchFilter] = useState<'all' | 'got' | 'locked'>('all');

  const runs = Object.values(store.plays).reduce((a, b) => a + b, 0);
  const secs = Object.values(store.seconds).reduce((a, b) => a + b, 0);
  const medals = [0, 0, 0];
  GAMES.forEach(g => { const m = medalFor(store.best[g.id] ?? 0, g.medals); for (let i = 0; i < m; i++) medals[i]++; });
  const played = GAMES.filter(g => (store.plays[g.id] ?? 0) > 0).length;
  const rows = [...GAMES].sort((a, b) => (store.plays[b.id] ?? 0) - (store.plays[a.id] ?? 0) || a.title.localeCompare(b.title));
  const lv = levelOf(mounted ? xpOf(store) : 0);
  const got = ACHIEVEMENTS.filter(a => store.ach[a.id]);
  const gotPts = got.reduce((s, a) => s + a.pts, 0);
  const achList = ACHIEVEMENTS
    .filter(a => achFilter === 'all' || (achFilter === 'got' ? store.ach[a.id] : !store.ach[a.id]))
    .sort((a, b) => (store.ach[b.id] ? 1 : 0) - (store.ach[a.id] ? 1 : 0));

  const saveName = () => {
    const n = name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
    setDraft(null);
    if (n === getData().initials) return;
    setInitials(n);
    toast(n ? `Initials set to ${n}` : 'Initials cleared');
  };

  return (
    <div className="page" style={{ ['--c' as string]: '#ffcf4a' }}>
      <section className="hero-prof">
        <span className="avatar lg">{(mounted && store.initials) || 'P1'}<span className="lvl">{lv.level}</span></span>
        <div>
          <span className="eyebrow">Player profile · {lv.rank}</span>
          <h1>{mounted && store.initials ? <>Welcome back, <span className="px gold" style={{ fontSize: '0.7em' }}>{store.initials}</span></> : 'Your hall of fame'}</h1>
          <p>Every score, medal, streak and achievement lives right here, on this device. No account needed.</p>
          <div className="xp-line">
            <div><span>Level {lv.level} → {lv.level + 1}</span><span><b className="tnum">{fmt(lv.into)}</b> / {fmt(lv.need)} XP</span></div>
            <Bar pct={lv.pct} tone="brand" />
          </div>
        </div>
        <div className="initials-edit">
          <label htmlFor="ini">Your initials</label>
          <input id="ini" value={name} maxLength={3} placeholder="AAA" onChange={e => setDraft(e.target.value.toUpperCase())} onBlur={saveName} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        </div>
      </section>

      {!saving && <p className="notice" role="alert"><b>Progress is not being saved.</b> This browser is blocking site storage, so everything here disappears when the tab closes. Allow storage for this site, or leave private browsing, to keep it.</p>}

      <section className="tiles">
        <div className="tile"><small><Gamepad2 size={13} />Runs</small><b className="tnum">{mounted ? fmt(runs) : 0}</b></div>
        <div className="tile"><small><Clock size={13} />Time played</small><b>{mounted ? fmtDur(secs) : '0s'}</b></div>
        <div className="tile"><small><Trophy size={13} />Cabinets tried</small><b>{mounted ? played : 0}<span>/{GAMES.length}</span></b></div>
        <div className="tile"><small><Flame size={13} />Daily streak</small><b>{mounted ? streakOf(store) : 0}<span>days</span></b></div>
        <div className="tile">
          <small><Medal size={13} />Medals</small>
          <div className="medals">
            <span><i className="medal on m3" />{medals[2]}</span><span><i className="medal on m2" />{medals[1]}</span><span><i className="medal on m1" />{medals[0]}</span>
          </div>
        </div>
      </section>

      {today && (
        <section className="sec">
          <div className="sec-title"><h2>Daily log</h2><p>Last 14 days · resets at your local midnight</p></div>
          <ol className="dlog">
            {dailyLog(store, today.key, 14).map((d) => {
              const g = GAME_BY_ID[d.id], isToday = d.key === today.key, played = d.score !== null;
              const body = (
                <>
                  <span className="dlog-d">{isToday ? 'Today' : new Date(`${d.key}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
                  <PixelIcon rows={g.icon} color={played || isToday ? g.color : '#4a4a5e'} />
                  <b>{g.title}</b>
                  {d.score !== null ? <span className="dlog-s"><span className="tnum">{fmt(d.score)}</span><Medals n={medalFor(d.score, g.medals)} /></span> : <span className="dlog-s">{isToday ? 'Play now' : 'Not played'}</span>}
                </>
              );
              return <li key={d.key} className={`${played ? 'got' : ''}${isToday ? ' now' : ''}`} style={{ ['--c' as string]: g.color }}>{isToday ? <Link href="/play/daily">{body}</Link> : <div>{body}</div>}</li>;
            })}
          </ol>
        </section>
      )}

      <section className="sec">
        <div className="sec-title">
          <h2>Achievements</h2>
          <div className="seg" role="group" aria-label="Filter achievements" style={{ marginLeft: 12 }}>
            {(['all', 'got', 'locked'] as const).map(f => <button key={f} aria-pressed={achFilter === f} onClick={() => setAchFilter(f)}>{f === 'all' ? 'All' : f === 'got' ? 'Unlocked' : 'Locked'}</button>)}
          </div>
          <p className="tnum">{mounted ? got.length : 0}/{ACHIEVEMENTS.length} · {mounted ? gotPts : 0}/{ACH_TOTAL_PTS} pts</p>
        </div>
        <div className="ach-grid">
          {achList.map(a => {
            const on = mounted && !!store.ach[a.id];
            const prog = !on && a.progress && mounted ? Math.min(1, a.progress(store)) : 0;
            return (
              <div key={a.id} className={`ach${on ? ' got' : ''}`}>
                <AchIcon icon={a.icon} locked={!on} />
                <div className="ach-t">
                  <b>{a.title}{on && <Check size={14} color="var(--ok)" />}<em>{a.pts} PTS</em></b>
                  <p>{a.desc}</p>
                  {prog > 0 && <Bar pct={prog} tone="gold" />}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="sec">
        <div className="sec-title"><h2>Records</h2><p>Sorted by most played</p></div>
        <div className="card table-wrap">
          <table className="rtable">
            <thead>
              <tr><th>Cabinet</th><th>Best</th><th>Champion</th><th>Medals</th><th>Next medal</th><th>Plays</th><th>Time</th></tr>
            </thead>
            <tbody>
              {rows.map(g => {
                const best = mounted ? store.best[g.id] ?? 0 : 0;
                const m = medalFor(best, g.medals);
                const champ = store.tables[g.id]?.[0];
                const prev = m === 0 ? 0 : g.medals[m - 1];
                return (
                  <tr key={g.id} style={{ ['--c' as string]: g.color }}>
                    <td><Link href={`/play/${g.id}`} className="rgame"><span className="mini"><PixelIcon rows={g.icon} color={g.color} /></span>{g.title}</Link></td>
                    <td className="px tnum">{best ? fmt(best) : '—'}</td>
                    <td className="px">{mounted && champ ? champ.n : '---'}</td>
                    <td><Medals n={m} /></td>
                    <td>
                      {m < 3 ? (
                        <div className="next-m">
                          <small>{MEDAL_NAME[m]} at {fmt(g.medals[m as 0 | 1 | 2])}</small>
                          <Bar pct={(best - prev) / (g.medals[m as 0 | 1 | 2] - prev)} tone={m === 2 ? 'gold' : undefined} />
                        </div>
                      ) : <span className="gold" style={{ fontSize: 12 }}>Mastered</span>}
                    </td>
                    <td className="dim tnum">{mounted ? store.plays[g.id] ?? 0 : 0}</td>
                    <td className="dim tnum">{mounted ? fmtDur(store.seconds[g.id] ?? 0) : '0s'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sec">
        <div className="danger-zone">
          <div><b>Reset progress</b><p>Clears scores, medals, streaks and achievements on this device. Settings are kept.</p></div>
          <button className="btn danger sm" onClick={() => { if (confirm('Erase all Arcadia progress on this device? This cannot be undone.')) { resetAll(); setDraft(null); toast('Progress reset'); } }}>Reset everything</button>
        </div>
      </section>
    </div>
  );
}
