'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { today, type Daily } from '@/arcade/daily';
import { dayKey } from '@/arcade/store';
import { onPadChange, pollPad } from '@/arcade/core/gamepad';
import type { Device } from '@/arcade/controls';

const never = () => () => {};
/** False in the prerendered HTML and during hydration, true afterwards. */
export function useMounted() { return useSyncExternalStore(never, () => true, () => false); }

export function useMedia(query: string) {
  const sub = useCallback((cb: () => void) => {
    const mq = matchMedia(query);
    mq.addEventListener('change', cb);
    return () => mq.removeEventListener('change', cb);
  }, [query]);
  return useSyncExternalStore(sub, () => matchMedia(query).matches, () => false);
}
export const useReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)');

// ── Today ──
// The pages are prerendered, so the date at build time is not the player's
// date. The server snapshot is null and pages render a placeholder for it.
let cached: Daily | null = null;
function currentDay() {
  const key = dayKey();
  if (!cached || cached.key !== key) cached = today();
  return cached;
}
function onNewDay(cb: () => void) {
  let timer = 0;
  const arm = () => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = window.setTimeout(() => { cb(); arm(); }, midnight.getTime() - now.getTime() + 50);
  };
  // Timers don't run while a laptop sleeps, so check again whenever we're looked at.
  const wake = () => { if (!document.hidden) cb(); };
  arm();
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); };
}
/** The current daily challenge; rolls over at local midnight. Null until hydrated. */
export function useToday(): Daily | null { return useSyncExternalStore(onNewDay, currentDay, () => null); }

/** Which device to write prompts for: the pad while one is connected, until a key is pressed. */
export function useDevice(): [Device, (d: Device) => void] {
  const [device, setDevice] = useState<Device>('keys');
  useEffect(() => {
    const off = onPadChange(c => setDevice(c ? 'pad' : 'keys'));
    const onKey = () => setDevice('keys');
    // Already-connected pads fire no event; look once the page has settled.
    const t = setTimeout(() => { if (pollPad().connected) setDevice('pad'); }, 0);
    window.addEventListener('keydown', onKey);
    return () => { off(); clearTimeout(t); window.removeEventListener('keydown', onKey); };
  }, []);
  return [device, setDevice];
}
