// Local-first persistence: bests, initials tables, favourites, recents, daily
// streak, settings and achievements. Exposed to React via useSyncExternalStore.
import { useSyncExternalStore } from 'react';

export interface TableEntry { n: string; s: number; d: number }

export interface Settings {
  crt: boolean;
  glow: boolean;
  shake: boolean;
}

export interface ArcadeData {
  v: 3;
  best: Record<string, number>;
  plays: Record<string, number>;
  seconds: Record<string, number>;
  tables: Record<string, TableEntry[]>;
  favs: string[];
  recent: string[];
  initials: string;
  daily: { streak: number; last: string; scores: Record<string, number> };
  /** @deprecated kept for v3 data compatibility; use settings.crt */
  crt: boolean;
  settings: Settings;
  /** achievement id → unlock timestamp */
  ach: Record<string, number>;
  /** misc counters used by achievements */
  meta: { boss: number; longest: number };
}

const KEY = 'arcadia.v3';
const EMPTY: ArcadeData = {
  v: 3, best: {}, plays: {}, seconds: {}, tables: {}, favs: [], recent: [], initials: '',
  daily: { streak: 0, last: '', scores: {} }, crt: true,
  settings: { crt: true, glow: true, shake: true },
  ach: {}, meta: { boss: 0, longest: 0 },
};

let data: ArcadeData = EMPTY;
let loaded = false;
const subs = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ArcadeData>;
      data = {
        ...EMPTY, ...p,
        settings: { ...EMPTY.settings, crt: p.crt ?? true, ...(p.settings ?? {}) },
        meta: { ...EMPTY.meta, ...(p.meta ?? {}) },
        ach: p.ach ?? {},
        daily: { ...EMPTY.daily, ...(p.daily ?? {}) },
      };
    }
  } catch { /* private mode / corrupted: start fresh */ }
}

function commit(next: ArcadeData) {
  data = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* quota / blocked */ }
  subs.forEach(s => s());
}

export function getData() { load(); return data; }

const subscribe = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };
export function useArcadeStore(): ArcadeData {
  return useSyncExternalStore(subscribe, () => getData(), () => EMPTY);
}

// Cross-tab sync: scores earned in another tab show up here.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    loaded = false; load();
    subs.forEach(s => s());
  });
}

// ── Dates (local time; the daily resets at the viewer's midnight) ──
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export interface RunResult { prevBest: number; isBest: boolean; rank: number; dailyBest?: boolean; xpBefore: number; xpAfter: number }

/** Records a finished run. rank is the 0-based top-5 slot it qualifies for, or -1. */
export function recordRun(id: string, score: number, seconds: number, daily: boolean, medals?: readonly [number, number, number]): RunResult {
  const d = getData();
  const xpBefore = xpOf(d, medals ? { [id]: medals } : undefined);
  const prevBest = d.best[id] ?? 0;
  const table = d.tables[id] ?? [];
  let rank = table.findIndex(e => score > e.s);
  if (rank === -1 && table.length < 5) rank = table.length;
  if (score <= 0) rank = -1;

  const next: ArcadeData = {
    ...d,
    best: { ...d.best, [id]: Math.max(prevBest, score) },
    plays: { ...d.plays, [id]: (d.plays[id] ?? 0) + 1 },
    seconds: { ...d.seconds, [id]: (d.seconds[id] ?? 0) + seconds },
    meta: { ...d.meta, longest: Math.max(d.meta.longest, seconds) },
  };
  let dailyBest: boolean | undefined;
  if (daily) {
    const today = dayKey();
    const y = new Date(); y.setDate(y.getDate() - 1);
    const streak = d.daily.last === today ? d.daily.streak : d.daily.last === dayKey(y) ? d.daily.streak + 1 : 1;
    const prev = d.daily.scores[today] ?? 0;
    dailyBest = score > prev;
    next.daily = { streak, last: today, scores: { ...d.daily.scores, [today]: Math.max(prev, score) } };
  }
  commit(next);
  return { prevBest, isBest: score > prevBest && score > 0, rank, dailyBest, xpBefore, xpAfter: xpOf(next, medals ? { [id]: medals } : undefined) };
}

export function addToTable(id: string, initials: string, score: number) {
  const d = getData();
  const t = [...(d.tables[id] ?? []), { n: initials, s: score, d: Date.now() }]
    .sort((a, b) => b.s - a.s).slice(0, 5);
  commit({ ...d, tables: { ...d.tables, [id]: t }, initials });
}

export function setInitials(n: string) {
  commit({ ...getData(), initials: n.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) });
}

export function touchRecent(id: string) {
  const d = getData();
  commit({ ...d, recent: [id, ...d.recent.filter(r => r !== id)].slice(0, 8) });
}

export function toggleFav(id: string) {
  const d = getData();
  commit({ ...d, favs: d.favs.includes(id) ? d.favs.filter(f => f !== id) : [...d.favs, id] });
}

export function setSetting<K extends keyof Settings>(k: K, v: Settings[K]) {
  const d = getData();
  commit({ ...d, settings: { ...d.settings, [k]: v }, crt: k === 'crt' ? (v as boolean) : d.crt });
}
/** @deprecated use setSetting('crt', on) */
export function setCrt(on: boolean) { setSetting('crt', on); }

export function bumpMeta(k: keyof ArcadeData['meta'], by = 1) {
  const d = getData();
  commit({ ...d, meta: { ...d.meta, [k]: d.meta[k] + by } });
}

export function unlockMany(ids: string[]) {
  if (!ids.length) return;
  const d = getData();
  const now = Date.now();
  const ach = { ...d.ach };
  ids.forEach(id => { if (!ach[id]) ach[id] = now; });
  commit({ ...d, ach });
}

export function resetAll() {
  commit({ ...EMPTY, settings: getData().settings });
}

export function medalFor(score: number, m: readonly [number, number, number]): 0 | 1 | 2 | 3 {
  return score >= m[2] ? 3 : score >= m[1] ? 2 : score >= m[0] ? 1 : 0;
}

// ── Progression: XP and player level ──
// Kept here (not in catalog) to avoid an import cycle; medal thresholds are
// supplied by callers through `setMedalTable` once the catalog loads.
let MEDALS: Record<string, readonly [number, number, number]> = {};
let ACH_PTS: Record<string, number> = {};
export function setProgressionTables(medals: Record<string, readonly [number, number, number]>, achPts: Record<string, number>) {
  MEDALS = medals; ACH_PTS = achPts;
}

const MEDAL_XP = [0, 60, 150, 300];
export function xpOf(d: ArcadeData, extra?: Record<string, readonly [number, number, number]>) {
  const table = extra ? { ...MEDALS, ...extra } : MEDALS;
  let xp = 0;
  for (const id in d.plays) xp += Math.min(d.plays[id], 40) * 6;
  for (const id in d.best) { const m = table[id]; if (m) xp += MEDAL_XP[medalFor(d.best[id], m)]; }
  for (const id in d.ach) xp += (ACH_PTS[id] ?? 10) * 10;
  return xp;
}

export const RANKS = ['Rookie', 'Contender', 'Challenger', 'Ace', 'Veteran', 'Elite', 'Master', 'Legend', 'Mythic'];
export function levelOf(xp: number) {
  const level = Math.floor(Math.sqrt(xp / 80)) + 1;
  const cur = (level - 1) ** 2 * 80, nxt = level ** 2 * 80;
  return { level, into: xp - cur, need: nxt - cur, pct: (xp - cur) / (nxt - cur), rank: RANKS[Math.min(RANKS.length - 1, Math.floor((level - 1) / 3))] };
}
