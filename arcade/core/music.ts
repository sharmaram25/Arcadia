// Procedural, adaptive chiptune soundtrack.
//
// Every cabinet declares a mood; the track itself (motif, chord voicing, drum
// fills) is generated from a hash of the game id, so each game has its own tune
// while the arcade keeps one coherent sound. Layers fade in with intensity:
//   0.00 pad + bass   0.30 hats   0.50 kick/snare   0.70 lead arp
// Scheduling uses the classic look-ahead pattern (setInterval feeds the
// AudioContext clock ~120 ms ahead), so timing is sample-accurate even when the
// main thread is busy rendering.
import { audioCtx, isMuted, musicOut, noiseBuffer, onMuteChange } from './audio';

export type Mood = 'drive' | 'chill' | 'tense' | 'retro' | 'space' | 'none';

interface Style {
  bpm: number;
  scale: number[];      // semitone offsets
  prog: number[];       // scale degrees per bar (4 bars)
  root: number;         // MIDI note of tonic (bass octave)
  bass: string;         // 16 steps: R root, F fifth, O octave, . rest
  kick: string; snare: string; hat: string;
  pad: boolean;
  lead: OscillatorType;
  swing: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const PHRYG = [0, 1, 3, 5, 7, 8, 10];

const STYLES: Record<Exclude<Mood, 'none'>, Style> = {
  drive: { bpm: 138, scale: MINOR, prog: [0, 5, 3, 4], root: 33, bass: 'R.RO.RR.R.RO.RF.', kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...xx', pad: false, lead: 'square', swing: 0 },
  chill: { bpm: 92, scale: MAJOR, prog: [0, 5, 3, 4], root: 36, bass: 'R.....F...R.....', kick: 'x.........x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', pad: true, lead: 'triangle', swing: 0.12 },
  tense: { bpm: 124, scale: PHRYG, prog: [0, 1, 0, 6], root: 31, bass: 'RRRRRRRRRRRRRRRR', kick: 'x..x..x.x..x..x.', snare: '....x.......x..x', hat: 'xxxxxxxxxxxxxxxx', pad: true, lead: 'sawtooth', swing: 0 },
  retro: { bpm: 150, scale: DORIAN, prog: [0, 3, 4, 3], root: 35, bass: 'R.O.R.O.F.O.F.O.', kick: 'x.......x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', pad: false, lead: 'square', swing: 0.06 },
  space: { bpm: 104, scale: MINOR, prog: [0, 6, 5, 6], root: 33, bass: 'R.......R...F...', kick: 'x.......x.......', snare: '............x...', hat: '..x...x...x...x.', pad: true, lead: 'triangle', swing: 0 },
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const ENABLED_KEY = 'arcadia.music';
let enabled = true;
if (typeof window !== 'undefined') {
  try { enabled = localStorage.getItem(ENABLED_KEY) !== '0'; } catch { /* ignore */ }
}
const enabledListeners = new Set<(on: boolean) => void>();

let style: Style | null = null;
let motif: number[] = [];   // 16-step lead pattern: scale-degree offset or -99 rest
let step = 0, bar = 0, nextT = 0, timer = 0;
let intensity = 0.4, target = 0.4;
let bus: GainNode | null = null;
let wanted: { mood: Mood; id: string } | null = null;
let playing = false;

function voice(a: AudioContext, out: AudioNode, freq: number, t: number, dur: number, type: OscillatorType, vol: number, cutoff = 0) {
  const o = a.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + Math.min(0.01, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  let node: AudioNode = o;
  if (cutoff) { const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; o.connect(f); node = f; }
  node.connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.05);
}

function drum(a: AudioContext, out: AudioNode, kind: 'k' | 's' | 'h', t: number, vol: number) {
  if (kind === 'k') {
    const o = a.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = a.createGain(); g.gain.setValueAtTime(vol * 1.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.2);
    return;
  }
  const s = a.createBufferSource(); s.buffer = noiseBuffer(a);
  const f = a.createBiquadFilter();
  f.type = kind === 'h' ? 'highpass' : 'bandpass';
  f.frequency.value = kind === 'h' ? 7000 : 1800;
  const g = a.createGain();
  const d = kind === 'h' ? 0.035 : 0.13;
  g.gain.setValueAtTime(vol * (kind === 'h' ? 0.5 : 0.9), t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.4); s.stop(t + d + 0.02);
}

function schedule() {
  const a = audioCtx();
  if (!a || !style || !bus) return;
  intensity += (target - intensity) * 0.08;
  const spb = 60 / style.bpm / 4; // seconds per 16th
  while (nextT < a.currentTime + 0.12) {
    const t = nextT + (step % 2 ? style.swing * spb : 0);
    const deg = style.prog[bar % 4];
    const chordRoot = style.root + style.scale[deg % 7] + (deg >= 7 ? 12 : 0);
    const sd = (d: number) => { const o = Math.floor(d / 7); return style!.scale[((d % 7) + 7) % 7] + o * 12; };

    // pad: sustained triad on bar starts
    if (style.pad && step === 0) {
      for (const k of [0, 2, 4]) voice(a, bus, mtof(style.root + 24 + sd(deg + k)), t, spb * 16 * 0.98, 'sawtooth', 0.025, 1100);
    }
    // bass
    const bc = style.bass[step];
    if (bc !== '.') {
      const off = bc === 'F' ? 7 : bc === 'O' ? 12 : 0;
      voice(a, bus, mtof(chordRoot + off), t, spb * 1.6, 'triangle', 0.22);
      voice(a, bus, mtof(chordRoot + off), t, spb * 0.9, 'square', 0.045, 600);
    }
    // drums
    const I = intensity;
    if (I > 0.3 && style.hat[step] === 'x') drum(a, bus, 'h', t, 0.1 * Math.min(1, (I - 0.3) * 4));
    if (I > 0.5) {
      if (style.kick[step] === 'x') drum(a, bus, 'k', t, 0.32);
      if (style.snare[step] === 'x') drum(a, bus, 's', t, 0.16);
      if (bar % 4 === 3 && step >= 12 && I > 0.75) drum(a, bus, 's', t, 0.1); // fill
    }
    // lead motif over the chord
    if (I > 0.68) {
      const m = motif[step];
      if (m !== -99) voice(a, bus, mtof(style.root + 36 + sd(deg + m)), t, spb * 1.4, style.lead, style.lead === 'sawtooth' ? 0.03 : 0.05, style.lead === 'sawtooth' ? 2200 : 0);
    }

    nextT += spb;
    step = (step + 1) % 16;
    if (step === 0) bar++;
  }
}

function begin() {
  const a = audioCtx();
  const out = musicOut();
  if (!a || !out || !wanted || wanted.mood === 'none' || !enabled) return;
  style = STYLES[wanted.mood];
  const r = rng(hash(wanted.id));
  // Motif: a stepwise, singable 16-step line built from chord tones.
  const tones = [0, 2, 4, 7, 4, 2];
  motif = Array.from({ length: 16 }, (_, i) => (i % 2 && r() < 0.45) || r() < 0.18 ? -99 : tones[Math.floor(r() * tones.length)] + (r() < 0.15 ? 1 : 0));
  bus?.disconnect();
  bus = a.createGain(); bus.gain.value = 0;
  bus.gain.setTargetAtTime(1, a.currentTime, 0.4);
  bus.connect(out);
  step = 0; bar = 0; nextT = a.currentTime + 0.08;
  playing = true;
  clearInterval(timer);
  timer = window.setInterval(schedule, 25);
}

function halt(fade = 0.25) {
  clearInterval(timer); timer = 0;
  playing = false;
  const a = audioCtx();
  if (bus && a) {
    const b = bus;
    b.gain.setTargetAtTime(0, a.currentTime, fade / 3);
    setTimeout(() => b.disconnect(), fade * 1000 + 200);
  } else bus?.disconnect();
  bus = null;
}

export const music = {
  play(mood: Mood, id: string) {
    wanted = { mood, id };
    target = intensity = 0.45;
    if (!isMuted()) begin();
  },
  /** Pause keeps the requested track so resume continues the same tune. */
  pause() { if (playing) halt(0.15); },
  resume() { if (wanted && !playing && !isMuted()) begin(); },
  stop() { wanted = null; if (playing) halt(0.6); },
  setIntensity(v: number) { target = Math.max(0, Math.min(1, v)); },
  get enabled() { return enabled; },
  setEnabled(on: boolean) {
    enabled = on;
    try { localStorage.setItem(ENABLED_KEY, on ? '1' : '0'); } catch { /* ignore */ }
    if (!on) { if (playing) halt(0.3); } else if (wanted && !playing && !isMuted()) begin();
    enabledListeners.forEach(f => f(on));
  },
  onEnabledChange(fn: (on: boolean) => void) { enabledListeners.add(fn); return () => { enabledListeners.delete(fn); }; },
};

if (typeof window !== 'undefined') {
  onMuteChange(m => { if (m) { if (playing) halt(0.05); } else if (wanted && !playing) begin(); });
}
