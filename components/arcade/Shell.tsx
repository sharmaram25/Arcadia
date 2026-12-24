'use client';

import './ui.css';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, LayoutGrid, Flame, Trophy, Info, Search, Volume2, VolumeX, Settings2, Gamepad2, Check } from 'lucide-react';
import { GAMES, GAME_BY_ID } from '@/arcade/catalog';
import { isMuted, onMuteChange, setMuted } from '@/arcade/core/audio';
import { onPadChange, pollPad } from '@/arcade/core/gamepad';
import { bumpMeta, levelOf, useArcadeStore, useSaving, xpOf } from '@/arcade/store';
import { playedOn } from '@/arcade/daily';
import { ACH_BY_ID, evaluate } from '@/arcade/achievements';
import { useMounted, useToday } from './hooks';
import BossScreen from './BossScreen';
import CommandPalette from './CommandPalette';
import SettingsPanel from './SettingsPanel';
import { AchIcon, Bar, Kc, Logo, PixelIcon } from './bits';

export function toast(msg: string) {
  window.dispatchEvent(new CustomEvent('arcadia:toast', { detail: msg }));
}

const NAV = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/games', label: 'Library', icon: LayoutGrid },
  { href: '/play/daily', label: 'Daily', icon: Flame },
  { href: '/hall-of-fame', label: 'Profile', icon: Trophy },
  { href: '/about', label: 'About', icon: Info },
];

type Toast = { k: number; kind: 'msg'; text: string } | { k: number; kind: 'ach'; id: string };

export default function Shell({ children }: { children: React.ReactNode }) {
  const store = useArcadeStore();
  const path = usePathname();
  const mounted = useMounted();
  const today = useToday();
  const saving = useSaving();
  const muted = useSyncExternalStore(onMuteChange, isMuted, () => true);
  const [boss, setBoss] = useState(false);
  const [palette, setPalette] = useState(false);
  const [settings, setSettings] = useState(false);
  const pad = useSyncExternalStore(onPadChange, () => pollPad().connected, () => false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const kRef = useRef(0);

  useEffect(() => onPadChange(c => toast(c ? 'Controller connected. Press A to start a cabinet.' : 'Controller disconnected')), []);

  // Retroactively award anything an existing save already earned.
  useEffect(() => { evaluate(); }, []);

  const push = useCallback((t: { kind: 'msg'; text: string } | { kind: 'ach'; id: string }) => {
    const k = ++kRef.current;
    setToasts(l => [...l.slice(-3), { ...t, k }]);
    setTimeout(() => setToasts(l => l.filter(x => x.k !== k)), t.kind === 'ach' ? 4600 : 2600);
  }, []);
  useEffect(() => {
    const onMsg = (e: Event) => push({ kind: 'msg', text: (e as CustomEvent<string>).detail });
    const onAch = (e: Event) => push({ kind: 'ach', id: (e as CustomEvent<string>).detail });
    window.addEventListener('arcadia:toast', onMsg);
    window.addEventListener('arcadia:achievement', onAch);
    return () => { window.removeEventListener('arcadia:toast', onMsg); window.removeEventListener('arcadia:achievement', onAch); };
  }, [push]);

  // Say it once, and only when it is true: a finished run is about to be forgotten.
  useEffect(() => { if (!saving) push({ kind: 'msg', text: 'This browser is blocking storage, so progress will not be saved' }); }, [saving, push]);

  const enterBoss = useCallback(() => {
    // A fullscreen cabinet sits above everything, spreadsheet included.
    if (document.fullscreenElement) void document.exitFullscreen();
    window.dispatchEvent(new Event('arcadia:pause'));
    setPalette(false); setSettings(false);
    setBoss(true);
    bumpMeta('boss');
    evaluate();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (boss) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); setPalette(p => !p); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '`') { e.preventDefault(); enterBoss(); return; }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (document.body.dataset.kbd === 'game') return;
      if (e.key === '/') { e.preventDefault(); setPalette(true); }
      else if (e.key === 'm' || e.key === 'M') setMuted(!isMuted());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [boss, enterBoss]);

  // Pause any running cabinet while an overlay is open.
  useEffect(() => { if (palette || settings) window.dispatchEvent(new Event('arcadia:pause')); }, [palette, settings]);

  const dailyDone = !!today && playedOn(store, today.key);
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  const lv = levelOf(mounted ? xpOf(store) : 0);
  const favs = store.favs.map(id => GAME_BY_ID[id]).filter(Boolean).slice(0, 6);
  const recent = store.recent.map(id => GAME_BY_ID[id]).filter(Boolean).filter(g => !store.favs.includes(g.id)).slice(0, 4);

  return (
    <>
    {boss && <BossScreen onExit={() => setBoss(false)} />}
    {/* Hidden, not unmounted: the paused run has to survive the boss walking past. */}
    <div className={`ar${path.startsWith('/play') ? ' playing' : ''}${boss ? ' boss-on' : ''}`} inert={boss}>
      <a href="#main" className="skip">Skip to content</a>

      {/* ── Sidebar (desktop) ── */}
      <aside className="side" aria-label="Sidebar">
        <Link href="/" className="brand" aria-label="Arcadia home">
          <Logo />
          <span className="brand-word">ARCADIA<small>BROWSER ARCADE</small></span>
        </Link>
        <nav className="nav-g" aria-label="Primary">
          {NAV.map(({ href, label, icon: I }) => (
            <Link key={href} href={href} className={`nav-i${active(href) ? ' on' : ''}`} aria-current={active(href) ? 'page' : undefined}>
              <I size={18} strokeWidth={1.8} />
              {label}
              {href === '/play/daily' && today && (dailyDone ? <Check size={15} className="done" aria-label="played today" /> : <span className="live">NEW</span>)}
              {href === '/games' && <span className="nav-k"><Kc>{GAMES.length}</Kc></span>}
            </Link>
          ))}
        </nav>

        <div className="nav-l">Favourites</div>
        <div className="nav-g">
          {mounted && favs.length > 0 ? favs.map(g => (
            <Link key={g.id} href={`/play/${g.id}`} className="fav-i" style={{ ['--c' as string]: g.color }}>
              <span className="mini"><PixelIcon rows={g.icon} color={g.color} /></span>{g.title}
            </Link>
          )) : <p className="side-empty">Star a cabinet to pin it here.</p>}
        </div>
        {mounted && recent.length > 0 && (
          <>
            <div className="nav-l">Recently played</div>
            <div className="nav-g">
              {recent.map(g => (
                <Link key={g.id} href={`/play/${g.id}`} className="fav-i">
                  <span className="mini"><PixelIcon rows={g.icon} color={g.color} /></span>{g.title}
                </Link>
              ))}
            </div>
          </>
        )}

        <div className="side-foot">
          <Link href="/hall-of-fame" className="pcard" aria-label="Your profile">
            <span className="avatar">{(mounted && store.initials) || 'P1'}<span className="lvl">{lv.level}</span></span>
            <span className="pcard-t">
              <b>{(mounted && store.initials) || 'Player 1'} <span>· {lv.rank}</span></b>
              <Bar pct={lv.pct} tone="brand" />
              <small>{lv.need - lv.into} XP to level {lv.level + 1}</small>
            </span>
          </Link>
        </div>
      </aside>

      <div className="content">
        {/* ── Topbar ── */}
        <header className="topbar">
          <Link href="/" className="top-brand" aria-label="Arcadia home"><Logo /></Link>
          <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Search games and commands">
            <Search size={17} strokeWidth={1.8} />
            <span>Search {GAMES.length} games, jump anywhere…</span>
            <Kc>/</Kc>
          </button>
          <div className="top-tools">
            {pad && <span className="pad-ind" title="Controller connected"><Gamepad2 size={14} />Pad</span>}
            <button className="ibtn" aria-pressed={!muted} onClick={() => setMuted(!muted)} title={muted ? 'Sound off (M)' : 'Sound on (M)'} aria-label="Sound">
              {muted ? <VolumeX size={18} strokeWidth={1.8} /> : <Volume2 size={18} strokeWidth={1.8} />}
            </button>
            <div className="pop-wrap">
              <button className={`ibtn${settings ? ' on' : ''}`} aria-expanded={settings} onClick={() => setSettings(s => !s)} title="Settings" aria-label="Settings">
                <Settings2 size={18} strokeWidth={1.8} />
              </button>
              {settings && <SettingsPanel onClose={() => setSettings(false)} />}
            </div>
            <button className="boss-btn" onClick={enterBoss} title="Boss key: instantly hide the arcade behind a spreadsheet" aria-label="Boss key: hide the arcade">
              <span className="lbl">Boss key</span><Kc>`</Kc>
            </button>
          </div>
        </header>

        <main className="main" id="main">{children}</main>

        <footer className="foot">
          <div className="foot-in">
            <div>
              <h4>ARCADIA</h4>
              <p>The arcade that lives in a browser tab. {GAMES.length} original cabinets inspired by the golden age. No installs, no accounts — your scores stay on your device.</p>
            </div>
            <div>
              <h4>PLAY</h4>
              <ul>
                <li><Link href="/games">Library</Link></li>
                <li><Link href="/play/daily">Daily challenge</Link></li>
                <li><Link href="/hall-of-fame">Profile &amp; achievements</Link></li>
              </ul>
            </div>
            <div>
              <h4>OFFICE MODE</h4>
              <ul>
                <li>Silent until you ask<Kc>M</Kc></li>
                <li>Boss key<Kc>`</Kc></li>
                <li>Pause<Kc>P</Kc></li>
                <li>Search<Kc>/</Kc></li>
              </ul>
            </div>
            <div>
              <h4>MORE</h4>
              <ul>
                <li><Link href="/about">Our story</Link></li>
                <li><Link href="/creator">The creator</Link></li>
              </ul>
            </div>
            <div className="legal"><span>© ARCADIA · INSERT COIN TO CONTINUE</span><span className="blink">FREE PLAY</span></div>
          </div>
        </footer>
      </div>

      {/* ── Tab bar for narrow windows, where the sidebar doesn't fit ── */}
      {!path.startsWith('/play') && <nav className="tabbar" aria-label="Primary">
        {NAV.slice(0, 4).map(({ href, label, icon: I }) => (
          <Link key={href} href={href} className={active(href) ? 'on' : ''} aria-current={active(href) ? 'page' : undefined}>
            <I size={20} strokeWidth={1.8} />{label}
            {href === '/play/daily' && today && !dailyDone && <span className="dot" />}
          </Link>
        ))}
      </nav>}

      {palette && <CommandPalette onClose={() => setPalette(false)} onBoss={enterBoss} />}

      <div className="toasts" aria-live="polite">
        {toasts.map(t => t.kind === 'msg'
          ? <div key={t.k} className="toast" role="status">{t.text}</div>
          : ACH_BY_ID[t.id] && (
            <div key={t.k} className="ach-toast" role="status">
              <AchIcon icon={ACH_BY_ID[t.id].icon} />
              <div><small>UNLOCKED · +{ACH_BY_ID[t.id].pts * 10} XP</small><b>{ACH_BY_ID[t.id].title}</b><p>{ACH_BY_ID[t.id].desc}</p></div>
            </div>
          ))}
      </div>
    </div>
    </>
  );
}
