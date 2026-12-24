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

// ── Validation ──
// Saves come from older builds, other tabs and the occasional curious player
// with devtools open. Anything with the wrong shape is dropped field by field,
// so one bad value never costs the rest of the save (or crashes every page).
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown) => (isObj(v) ? v : {});
const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);
const cleanInitials = (v: unknown) => (typeof v === 'string' ? v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) : '');
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function numbers(v: unknown, key?: RegExp) {
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(obj(v))) {
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0 && (!key || key.test(k))) out[k] = n;
  }
  return out;
}

function tables(v: unknown) {
  const out: Record<string, TableEntry[]> = {};
  for (const [id, rows] of Object.entries(obj(v))) {
    if (!Array.isArray(rows)) continue;
    const ok = rows.filter(isObj).filter(r => num(r.s) > 0).map(r => ({ n: cleanInitials(r.n) || 'AAA', s: num(r.s), d: num(r.d) }));
    if (ok.length) out[id] = ok.sort((a, b) => b.s - a.s).slice(0, 5);
  }
  return out;
}

/** Turns whatever was in storage into a complete, well-typed save. */
export function normalize(raw: unknown): ArcadeData {
  if (!isObj(raw)) return EMPTY;
  const daily = obj(raw.daily), settings = obj(raw.settings), meta = obj(raw.meta);
  const crt = bool(settings.crt, bool(raw.crt, true));
  return {
    ...raw, // keep fields a newer build may have added
    v: 3,
    best: numbers(raw.best),
    plays: numbers(raw.plays),
    seconds: numbers(raw.seconds),
    tables: tables(raw.tables),
    favs: ids(raw.favs),
    recent: ids(raw.recent).slice(0, 8),
    initials: cleanInitials(raw.initials),
    daily: {
      streak: Math.floor(num(daily.streak)),
      last: typeof daily.last === 'string' && DAY.test(daily.last) ? daily.last : '',
      scores: numbers(daily.scores, DAY),
    },
    crt,
    settings: { crt, glow: bool(settings.glow, true), shake: bool(settings.shake, true) },
    ach: numbers(raw.ach),
    meta: { boss: num(meta.boss), longest: num(meta.longest) },
  };
}

function parse(raw: string | null): ArcadeData {
  if (!raw) return EMPTY;
  try { return normalize(JSON.parse(raw)); } catch { return EMPTY; }
}

// ── Storage ──
let data: ArcadeData = EMPTY;
let loaded = false;
/** The exact string `data` was last read from or written as. */
let lastRaw: string | null = null;
/** False once the browser has refused a read or write: progress is memory-only. */
let saving = true;
const subs = new Set<() => void>();
const notify = () => subs.forEach(s => s());

/**
 * Adopt whatever is in storage if it changed under us. `storage` events arrive
 * late (or not at all in a frozen tab), so every write re-syncs first;
 * otherwise the slower tab would overwrite the other one's scores.
 */
function sync() {
  if (typeof window === 'undefined') return;
  let raw: string | null;
  try { raw = localStorage.getItem(KEY); } catch { loaded = true; saving = false; return; }
  if (loaded && raw === lastRaw) return;
  loaded = true;
  lastRaw = raw;
  data = parse(raw);
}

function commit(change: (d: ArcadeData) => ArcadeData) {
  sync();
  data = change(data);
  const raw = JSON.stringify(data);
  try { localStorage.setItem(KEY, raw); lastRaw = raw; saving = true; } catch { saving = false; }
  notify();
}

export function getData() { if (!loaded) sync(); return data; }

const subscribe = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };
export function useArcadeStore(): ArcadeData {
  return useSyncExternalStore(subscribe, getData, () => EMPTY);
}

/** False when the browser blocks storage (or is out of quota): scores vanish with the tab. */
export function isSaving() { getData(); return saving; }
export function useSaving() { return useSyncExternalStore(subscribe, isSaving, () => true); }

// Cross-tab sync: scores earned (or site data cleared) in another tab show up here.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    sync();
    notify();
  });
}

// ── Dates ──
// The daily contract: a day is the player's *local calendar date*, so the
// challenge changes at their own midnight and everyone who plays on, say,
// 25 December gets the same cabinet and seed. Day keys are 'YYYY-MM-DD', and
// all arithmetic on them is calendar arithmetic: a local day can be 23 or 25
// hours long, so subtracting 86 400 000 ms is wrong twice a year.
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const utcOf = (key: string) => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); };
/** Calendar days from `a` to `b`. */
export function daysBetween(a: string, b: string) { return Math.round((utcOf(b) - utcOf(a)) / 86_400_000); }
export function addDays(key: string, n: number) { return new Date(utcOf(key) + n * 86_400_000).toISOString().slice(0, 10); }

export function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export interface RunResult { prevBest: number; isBest: boolean; rank: number; dailyBest?: boolean; dailyPrev?: number; xpBefore: number; xpAfter: number }

/**
 * Credits a daily run to `day`, the challenge it was started on. A run that
 * straddles midnight therefore still counts for the seed that was played.
 */
export function applyDaily(d: ArcadeData['daily'], day: string, score: number): ArcadeData['daily'] {
  const scores = { ...d.scores, [day]: Math.max(d.scores[day] ?? 0, score) };
  const gap = d.last ? daysBetween(d.last, day) : NaN;
  if (gap === 0) return { ...d, scores };
  // Finished late: a newer day was already counted (another tab, or a flight west).
  if (gap === -1) return { ...d, scores };
  return { streak: gap === 1 ? d.streak + 1 : 1, last: day, scores };
}

/** Records a finished run. `daily` is the day key for challenge runs, else null. rank is the 0-based top-5 slot it qualifies for, or -1. */
export function recordRun(id: string, score: number, seconds: number, daily: string | null, medals?: readonly [number, number, number]): RunResult {
  const extra = medals ? { [id]: medals } : undefined;
  let res: RunResult | undefined;
  commit((d) => {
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
      daily: daily ? applyDaily(d.daily, daily, score) : d.daily,
    };
    const dailyPrev = daily ? d.daily.scores[daily] : undefined;
    res = {
      prevBest, isBest: score > prevBest && score > 0, rank,
      dailyBest: daily ? score > (dailyPrev ?? 0) : undefined, dailyPrev,
      xpBefore: xpOf(d, extra), xpAfter: xpOf(next, extra),
    };
    return next;
  });
  return res!;
}

export function addToTable(id: string, initials: string, score: number) {
  commit((d) => {
    const t = [...(d.tables[id] ?? []), { n: initials, s: score, d: Date.now() }]
      .sort((a, b) => b.s - a.s).slice(0, 5);
    return { ...d, tables: { ...d.tables, [id]: t }, initials };
  });
}

export function setInitials(n: string) {
  commit(d => ({ ...d, initials: cleanInitials(n) }));
}

export function touchRecent(id: string) {
  commit(d => ({ ...d, recent: [id, ...d.recent.filter(r => r !== id)].slice(0, 8) }));
}

export function toggleFav(id: string) {
  commit(d => ({ ...d, favs: d.favs.includes(id) ? d.favs.filter(f => f !== id) : [...d.favs, id] }));
}

export function setSetting<K extends keyof Settings>(k: K, v: Settings[K]) {
  commit(d => ({ ...d, settings: { ...d.settings, [k]: v }, crt: k === 'crt' ? (v as boolean) : d.crt }));
}
/** @deprecated use setSetting('crt', on) */
export function setCrt(on: boolean) { setSetting('crt', on); }

export function bumpMeta(k: keyof ArcadeData['meta'], by = 1) {
  commit(d => ({ ...d, meta: { ...d.meta, [k]: d.meta[k] + by } }));
}

export function unlockMany(list: string[]) {
  if (!list.length) return;
  const now = Date.now();
  commit((d) => {
    const ach = { ...d.ach };
    list.forEach(id => { if (!ach[id]) ach[id] = now; });
    return { ...d, ach };
  });
}

export function resetAll() {
  commit(d => ({ ...EMPTY, settings: d.settings, crt: d.crt }));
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
