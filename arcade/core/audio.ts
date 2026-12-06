// Shared procedural audio. One lazily-created AudioContext for the whole arcade,
// created only after a user gesture (no autoplay warnings), with a global mute
// that defaults to ON so the arcade is office-safe out of the box.
//
// Signal graph:
//   sfx voices ─┬──────────────► sfxBus ─┐
//               └─► space (delay) ───────┤
//   music ─────────────────────► musicBus┴─► master ─► compressor ─► out

const MUTE_KEY = 'arcadia.muted';
const VOL_KEY = 'arcadia.volume';

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let space: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = true;
let volume = 0.8;
const listeners = new Set<(m: boolean) => void>();

if (typeof window !== 'undefined') {
  try {
    const v = localStorage.getItem(MUTE_KEY);
    muted = v === null ? true : v === '1';
    const vol = parseFloat(localStorage.getItem(VOL_KEY) ?? '');
    if (!Number.isNaN(vol)) volume = Math.min(1, Math.max(0, vol));
  } catch { /* storage blocked */ }
}

function build(a: AudioContext) {
  const comp = a.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 5;
  comp.attack.value = 0.003; comp.release.value = 0.18;
  comp.connect(a.destination);
  master = a.createGain();
  master.gain.value = 0.32 * volume;
  master.connect(comp);
  sfxBus = a.createGain(); sfxBus.connect(master);
  musicBus = a.createGain(); musicBus.gain.value = 0.55; musicBus.connect(master);
  // a short slap-back "room": makes chiptune bleeps feel like they live in a cabinet
  const d = a.createDelay(0.5); d.delayTime.value = 0.085;
  const fb = a.createGain(); fb.gain.value = 0.28;
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2800;
  const wet = a.createGain(); wet.gain.value = 0.16;
  space = a.createGain();
  space.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet); wet.connect(master);
}

export function audioCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  if (!ac) {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ac = new AC();
      build(ac);
    } catch {
      return null;
    }
  }
  if (ac.state === 'suspended') void ac.resume();
  return ac;
}
export function musicOut() { return musicBus; }

export function noiseBuffer(a: AudioContext) {
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

export function isMuted() { return muted; }

export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* ignore */ }
  if (m && ac) void ac.suspend();
  if (!m) audioCtx();
  listeners.forEach(l => l(m));
}

export function onMuteChange(fn: (m: boolean) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function getVolume() { return volume; }
export function setVolume(v: number) {
  volume = Math.min(1, Math.max(0, v));
  try { localStorage.setItem(VOL_KEY, String(volume)); } catch { /* ignore */ }
  if (master && ac) master.gain.setTargetAtTime(0.32 * volume, ac.currentTime, 0.02);
}

interface ToneOpts { type?: OscillatorType; vol?: number; to?: number; delay?: number; vary?: number; wet?: boolean; attack?: number }

/** Random detune so repeated effects never sound machine-gunned. */
const jitter = (cents: number) => (cents ? Math.pow(2, ((Math.random() * 2 - 1) * cents) / 1200) : 1);

export function tone(freq: number, dur: number, { type = 'square', vol = 0.25, to, delay = 0, vary = 0, wet = true, attack = 0.004 }: ToneOpts = {}) {
  const a = audioCtx();
  if (!a || !sfxBus) return;
  const t = a.currentTime + delay;
  const k = jitter(vary);
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq * k, t);
  if (to) o.frequency.exponentialRampToValueAtTime(Math.max(to * k, 1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(sfxBus);
  if (wet && space) g.connect(space);
  o.start(t);
  o.stop(t + dur + 0.03);
}

export function noise(dur: number, vol = 0.3, cutoff = 1200, delay = 0, type: BiquadFilterType = 'lowpass') {
  const a = audioCtx();
  if (!a || !sfxBus) return;
  const t = a.currentTime + delay;
  const s = a.createBufferSource();
  s.buffer = noiseBuffer(a);
  s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = a.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(cutoff, t);
  if (type === 'lowpass') f.frequency.exponentialRampToValueAtTime(80, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(sfxBus);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.03);
}

function arp(notes: number[], step: number, dur: number, type: OscillatorType = 'square', vol = 0.18) {
  notes.forEach((n, i) => tone(n, dur, { type, vol, delay: i * step }));
}

// A small vocabulary every game shares, so the arcade sounds coherent.
export const sfx = {
  blip: () => tone(660, 0.05, { vol: 0.12, vary: 40 }),
  tick: () => tone(1200, 0.025, { type: 'triangle', vol: 0.1, vary: 30, wet: false }),
  select: () => arp([523, 784], 0.05, 0.08, 'square', 0.12),
  coin: () => arp([988, 1319], 0.06, 0.12, 'square', 0.14),
  power: () => arp([523, 659, 784, 1047], 0.05, 0.1, 'square', 0.14),
  jump: () => tone(300, 0.15, { to: 700, vol: 0.14, vary: 25 }),
  flap: () => tone(420, 0.08, { to: 620, type: 'triangle', vol: 0.18, vary: 30 }),
  shoot: () => tone(900, 0.09, { to: 180, vol: 0.1, vary: 60 }),
  laser: () => tone(1400, 0.12, { to: 300, type: 'sawtooth', vol: 0.07, vary: 50 }),
  hit: () => { tone(180, 0.12, { to: 60, type: 'sawtooth', vol: 0.18, vary: 80 }); noise(0.08, 0.12, 2000); },
  boom: () => { noise(0.45, 0.35, 900); tone(120, 0.4, { to: 30, type: 'sawtooth', vol: 0.2, vary: 60 }); },
  bigBoom: () => { noise(0.9, 0.45, 1400); tone(90, 0.8, { to: 22, type: 'sawtooth', vol: 0.24 }); tone(45, 0.9, { to: 20, type: 'sine', vol: 0.3, wet: false }); },
  thud: () => { tone(110, 0.12, { to: 50, type: 'sine', vol: 0.3, wet: false }); noise(0.05, 0.08, 600); },
  bounce: () => tone(440, 0.05, { type: 'triangle', vol: 0.18, vary: 35 }),
  lose: () => arp([392, 330, 262, 196], 0.12, 0.2, 'triangle', 0.2),
  win: () => arp([523, 659, 784, 1047, 1319], 0.08, 0.18, 'square', 0.15),
  levelUp: () => { arp([392, 523, 659, 784, 1047], 0.06, 0.14, 'square', 0.13); tone(1568, 0.4, { type: 'triangle', vol: 0.1, delay: 0.3 }); },
  key: () => tone(1500 + Math.random() * 300, 0.02, { type: 'square', vol: 0.05, wet: false }),
  pad: (i: number) => tone([330, 392, 494, 587, 659][i % 5], 0.35, { type: 'triangle', vol: 0.25 }),
  note: (freq: number, dur = 0.12) => tone(freq, dur, { type: 'square', vol: 0.12 }),
  /** Rising pitch for combos/chains: call with the chain index. */
  chain: (n: number) => tone(440 * Math.pow(2, Math.min(n, 14) / 12), 0.1, { type: 'square', vol: 0.12 }),
  whoosh: () => noise(0.18, 0.1, 3000, 0, 'bandpass'),
  graze: () => tone(2200, 0.03, { type: 'sine', vol: 0.05, vary: 100, wet: false }),
};

export type Sfx = typeof sfx;
