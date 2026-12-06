'use client';

import { memo, useId } from 'react';
import { ICONS } from '@/arcade/achievements';

export function Kc({ children, lg }: { children: React.ReactNode; lg?: boolean }) {
  return <kbd className={`kc${lg ? ' lg' : ''}`}>{children}</kbd>;
}

export function Medals({ n, lg }: { n: number; lg?: boolean }) {
  return (
    <span className={`medals${lg ? ' lg' : ''}`} aria-label={`${['No', 'Bronze', 'Silver', 'Gold'][n]} medal`}>
      {[1, 2, 3].map(i => <i key={i} className={`medal m${i}${n >= i ? ' on' : ''}`} />)}
    </span>
  );
}

export function Bar({ pct, tone }: { pct: number; tone?: 'brand' | 'gold' }) {
  return <div className={`bar${tone ? ' ' + tone : ''}`} role="progressbar" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(0, Math.min(1, pct)) * 100}%` }} /></div>;
}

/** Renders an 8x8 bitmap as a single SVG path (one DOM node, crisp at any size). */
export const PixelIcon = memo(function PixelIcon({ rows, color, className = 'pix' }: { rows: string[]; color: string; className?: string }) {
  let d = '';
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) if (r[x] === '#') d += `M${x} ${y}h1v1h-1z`;
  });
  return (
    <svg viewBox="0 0 8 8" aria-hidden="true" className={className} shapeRendering="crispEdges">
      <path d={d} fill={color} />
    </svg>
  );
});

export function AchIcon({ icon, locked, className = '' }: { icon: keyof typeof ICONS; locked?: boolean; className?: string }) {
  return (
    <span className={`ach-ico${locked ? ' locked' : ''} ${className}`}>
      <PixelIcon rows={ICONS[icon]} color={locked ? '#8a8a9c' : '#ffcf4a'} />
    </span>
  );
}

const LOGO = ['..####..', '.#....#.', '#.#..#.#', '#......#', '#.####.#', '.#....#.', '..####..', '...##...'];
export function Logo() {
  // unique gradient id per instance: a shared id breaks when the first copy sits in a display:none subtree
  const gid = 'lg' + useId().replace(/:/g, '');
  return (
    <span className="brand-mark">
      <svg viewBox="0 0 8 8" aria-hidden="true" shapeRendering="crispEdges">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff3d8b" /><stop offset="0.5" stopColor="#8b5cf6" /><stop offset="1" stopColor="#22d3ee" />
          </linearGradient>
        </defs>
        <path d={LOGO.flatMap((r, y) => [...r].map((c, x) => (c === '#' ? `M${x} ${y}h1v1h-1z` : ''))).join('')} fill={`url(#${gid})`} />
      </svg>
    </span>
  );
}

export const fmt = (n: number) => n.toLocaleString('en-US');
export const fmtDur = (s: number) => (s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
