import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono, Press_Start_2P, Unbounded } from 'next/font/google';
import { GAMES } from '@/arcade/catalog';
import DesktopOnly from '@/components/DesktopOnly';
import './globals.css';

// Unbounded for display, Geist for the interface, Press Start 2P only where an
// arcade cabinet would use it (scores, marquees), Geist Mono for keycaps.
const display = Unbounded({ subsets: ['latin'], variable: '--font-display', display: 'swap' });
const pixel = Press_Start_2P({ weight: '400', subsets: ['latin'], variable: '--font-pixel', display: 'swap' });
const code = Geist_Mono({ subsets: ['latin'], variable: '--font-code', display: 'swap' });
const ui = Geist({ subsets: ['latin'], variable: '--font-ui', display: 'swap' });

const N = GAMES.length;

export const metadata: Metadata = {
  title: `Arcadia — ${N} arcade games in your browser tab`,
  description: `A free, instant browser arcade. ${N} games, no installs, no sign-up, no sound until you want it — and a boss key for when you need it.`,
  applicationName: 'Arcadia',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.png', type: 'image/png' }],
    shortcut: '/favicon.png',
    apple: '/favicon.png',
  },
  openGraph: {
    title: 'Arcadia — the browser arcade',
    description: `${N} instant arcade games. Daily challenge, achievements, high-score tables, a boss key.`,
    type: 'website',
  },
};

export const viewport: Viewport = {
  themeColor: '#07070b',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${pixel.variable} ${code.variable} ${ui.variable}`}>
      <body><DesktopOnly games={N}>{children}</DesktopOnly></body>
    </html>
  );
}
