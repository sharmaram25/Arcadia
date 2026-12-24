'use client';

import { useEffect, useRef, useState } from 'react';
import { Volume2, Music, Sparkles, Tv, Vibrate } from 'lucide-react';
import { getVolume, isMuted, onMuteChange, setMuted, setVolume } from '@/arcade/core/audio';
import { music } from '@/arcade/core/music';
import { setSetting, useArcadeStore } from '@/arcade/store';
import { useReducedMotion } from './hooks';

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button className="switch" role="switch" disabled={disabled} aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export default function SettingsPanel({ onClose }: { onClose: () => void }) {
  const store = useArcadeStore();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [muted, setM] = useState(isMuted());
  const [vol, setVol] = useState(getVolume());
  const [mus, setMus] = useState(music.enabled);

  useEffect(() => onMuteChange(setM), []);
  useEffect(() => music.onEnabledChange(setMus), []);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current && !ref.current.contains(t) && !(t as HTMLElement).closest?.('[aria-label="Settings"]')) onClose();
    };
    const onKey = (e: KeyboardEvent) => { 
      if (e.key !== 'Escape') return;
      e.preventDefault(); // or the paused game behind us would take it as "resume"
      onClose();
      document.querySelector<HTMLElement>('[aria-label="Settings"]')?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  const s = store.settings;
  return (
    <div className="popover" ref={ref} role="dialog" aria-label="Settings">
      <div className="pop-h">AUDIO</div>
      <div className="set-row">
        <span className="set-ico"><Volume2 size={16} /></span>
        <span className="set-t"><b>Sound</b><small>{muted ? 'Off — office safe' : 'On'}</small></span>
        <Switch on={!muted} onChange={v => setMuted(!v)} label="Sound" />
      </div>
      <div className="set-row" style={{ paddingTop: 2 }}>
        <span className="set-ico" style={{ visibility: 'hidden' }} />
        <input
          className="range" type="range" min={0} max={100} value={Math.round(vol * 100)} aria-label="Volume"
          style={{ ['--v' as string]: `${vol * 100}%` }}
          onChange={e => { const v = +e.target.value / 100; setVol(v); setVolume(v); if (muted && v > 0) setMuted(false); }}
        />
      </div>
      <div className="set-row">
        <span className="set-ico"><Music size={16} /></span>
        <span className="set-t"><b>Soundtrack</b><small>Adaptive chiptune per cabinet</small></span>
        <Switch on={mus} onChange={v => music.setEnabled(v)} label="Soundtrack" />
      </div>
      <div className="pop-sep" />
      <div className="pop-h">VIDEO</div>
      <div className="set-row">
        <span className="set-ico"><Sparkles size={16} /></span>
        <span className="set-t"><b>Neon glow</b><small>Bloom pass · auto-off on slow devices</small></span>
        <Switch on={s.glow} onChange={v => setSetting('glow', v)} label="Neon glow" />
      </div>
      <div className="set-row">
        <span className="set-ico"><Tv size={16} /></span>
        <span className="set-t"><b>CRT scanlines</b><small>Tube curvature and glass</small></span>
        <Switch on={s.crt} onChange={v => setSetting('crt', v)} label="CRT scanlines" />
      </div>
      <div className="set-row">
        <span className="set-ico"><Vibrate size={16} /></span>
        <span className="set-t"><b>Screen shake &amp; flashes</b><small>{reduced ? 'Off: your system asks for reduced motion' : 'Turn off for reduced motion'}</small></span>
        <Switch on={s.shake && !reduced} disabled={reduced} onChange={v => setSetting('shake', v)} label="Screen shake" />
      </div>
    </div>
  );
}
