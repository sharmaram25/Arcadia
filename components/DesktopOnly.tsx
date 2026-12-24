'use client';

import './desktop-only.css';
import { useSyncExternalStore } from 'react';

// Phones and tablets report a coarse *primary* pointer. Touchscreen laptops
// report a fine one, and a narrow desktop window is still a desktop window.
// Keep in step with the media query in desktop-only.css, which hides the app
// before any script has run.
const PHONE = '(pointer: coarse)';
const subscribe = (cb: () => void) => {
  const mq = matchMedia(PHONE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

/** Arcadia is a desktop arcade. Phones get sent back to their desks, politely-ish. */
export default function DesktopOnly({ games, children }: { games: number; children: React.ReactNode }) {
  const phone = useSyncExternalStore(subscribe, () => matchMedia(PHONE).matches, () => false);
  return (
    <>
      {!phone && <div className="desk-app">{children}</div>}
      <Gate games={games} />
    </>
  );
}

const FACE = ['.######.', '#......#', '#.#..#.#', '#......#', '#..##..#', '#.#..#.#', '#......#', '.######.'];

function Gate({ games }: { games: number }) {
  // Written at click time so it carries whichever game they were sent.
  const mail = () => {
    const body = `Per my last email, please review the attached numbers:\n\n${location.href}\n\n(Open on a real computer. Look busy.)`;
    location.href = `mailto:?subject=${encodeURIComponent('Q4 Forecast v3 (final)')}&body=${encodeURIComponent(body)}`;
  };
  return (
    <main className="gate">
      <section className="gate-badge" aria-label="Employee badge: access declined">
        <i className="gate-slot" aria-hidden="true" />
        <div className="gate-id">
          <svg viewBox="0 0 8 8" aria-hidden="true" shapeRendering="crispEdges">
            <path fill="currentColor" d={FACE.flatMap((r, y) => [...r].map((c, x) => (c === '#' ? `M${x} ${y}h1v1h-1z` : ''))).join('')} />
          </svg>
          <dl>
            <div><dt>Employee</dt><dd>You, allegedly</dd></div>
            <div><dt>Device</dt><dd>A phone. Really?</dd></div>
            <div><dt>Reason</dt><dd>&ldquo;Research&rdquo;</dd></div>
          </dl>
        </div>
        <b className="gate-stamp">Declined</b>
      </section>
      <h1>Nice try. Back to your desk.</h1>
      <p>
        Arcadia is strictly for hard-working office professionals. Playing games on your phone is slacking off.
        Playing them at your desk, behind a spreadsheet, is <em>multitasking</em>.
      </p>
      <p>Find a proper computer, sit up straight and look busy. Your {games} games will be in the Q4 folder.</p>
      <button type="button" onClick={mail}>Email it to my work computer</button>
      <small>Arcadia runs on desktop and laptop browsers only.</small>
    </main>
  );
}
