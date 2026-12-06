// Gamepad polling with edge detection. Standard mapping (Xbox / PlayStation /
// Switch Pro all report it in modern browsers). Polled from the rAF loop, so
// it costs nothing when no controller is connected.
import type { Btn } from './input';

export interface PadState {
  connected: boolean;
  btn: Record<Btn, boolean>;
  start: boolean;
  /** Buttons that went down this poll. */
  hit: Set<Btn | 'start'>;
}

const DEAD = 0.45;
let prev: Record<string, boolean> = {};

function empty(): PadState {
  return { connected: false, btn: { left: false, right: false, up: false, down: false, a: false, b: false }, start: false, hit: new Set() };
}

export function hasPadApi() {
  return typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
}

export function pollPad(): PadState {
  const s = empty();
  if (!hasPadApi()) return s;
  let pads: (Gamepad | null)[] = [];
  try { pads = Array.from(navigator.getGamepads()); } catch { return s; }
  for (const p of pads) {
    if (!p || !p.connected) continue;
    s.connected = true;
    const b = (i: number) => !!p.buttons[i]?.pressed;
    const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
    s.btn.left ||= b(14) || ax < -DEAD;
    s.btn.right ||= b(15) || ax > DEAD;
    s.btn.up ||= b(12) || ay < -DEAD;
    s.btn.down ||= b(13) || ay > DEAD;
    s.btn.a ||= b(0) || b(7);
    s.btn.b ||= b(1) || b(2) || b(3) || b(6);
    s.start ||= b(9);
  }
  const cur: Record<string, boolean> = { ...s.btn, start: s.start };
  for (const k in cur) if (cur[k] && !prev[k]) s.hit.add(k as Btn | 'start');
  prev = cur;
  return s;
}

let listeners = 0;
/** Fires `fn(connected)` when any controller connects/disconnects. */
export function onPadChange(fn: (connected: boolean) => void) {
  if (typeof window === 'undefined') return () => {};
  const on = () => fn(true);
  const off = () => fn(pollPad().connected);
  window.addEventListener('gamepadconnected', on);
  window.addEventListener('gamepaddisconnected', off);
  listeners++;
  return () => {
    listeners--;
    window.removeEventListener('gamepadconnected', on);
    window.removeEventListener('gamepaddisconnected', off);
  };
}
