// What to chase next. Everything here is a pure function of the save data, so
// suggestions need no extra persistence and can never disagree with the records.
import { GAMES, GAME_BY_ID, type GameMeta, type Tag } from './catalog';
import { streakOf, playedOn } from './daily';
import { medalFor, type ArcadeData } from './store';

export const MEDAL_NAME = ['', 'Bronze', 'Silver', 'Gold'] as const;

// ── During a run ──
/** `at` is the score that crosses the line; `shown` is the number to print for it. */
export interface Target { label: 'Bronze' | 'Silver' | 'Gold' | 'Best'; at: number; shown: number; pct: number }

/** The next line to cross from `score`: a medal, or your own best. Null when there is nothing left above you. */
export function nextTarget(score: number, medals: readonly [number, number, number], best: number): Target | null {
  const lines: Omit<Target, 'pct'>[] = (['Bronze', 'Silver', 'Gold'] as const).map((label, i) => ({ label, at: medals[i], shown: medals[i] }));
  // A medal is earned by reaching it; a best is only beaten by passing it.
  if (best > 0) lines.push({ label: 'Best', at: best + 1, shown: best });
  lines.sort((a, b) => a.at - b.at);
  const i = lines.findIndex(l => score < l.at);
  if (i < 0) return null;
  const from = i === 0 ? 0 : lines[i - 1].at;
  return { ...lines[i], pct: (score - from) / (lines[i].at - from) };
}

// ── Between runs ──
export interface Goal {
  kind: 'daily' | 'medal' | 'try';
  game: GameMeta;
  href: string;
  title: string;
  detail: string;
  /** 0..1 towards the goal, when there is a distance to show. */
  pct?: number;
}

/** First cabinets for someone who has never played: one or two inputs, short runs, instantly readable. */
const STARTERS = ['snake', 'prismbreak', 'fuse', 'glide', 'voidchomp'];

function medalGoals(d: ArcadeData): Goal[] {
  return GAMES.flatMap((game): Goal[] => {
    const best = d.best[game.id] ?? 0;
    const m = medalFor(best, game.medals);
    if (best <= 0 || m === 3) return [];
    const at = game.medals[m], from = m === 0 ? 0 : game.medals[m - 1];
    return [{
      kind: 'medal', game, href: `/play/${game.id}`, title: `${MEDAL_NAME[m + 1]} in ${game.title}`,
      detail: `${(at - best).toLocaleString('en-US')} more than your best`, pct: (best - from) / (at - from),
    }];
  }).sort((a, b) => b.pct! - a.pct!);
}

function tryGoals(d: ArcadeData): Goal[] {
  const liking: Partial<Record<Tag, number>> = {};
  for (const id of Object.keys(d.plays)) {
    // Capped, so one obsession doesn't drown out every other taste.
    for (const t of GAME_BY_ID[id]?.tags ?? []) liking[t] = (liking[t] ?? 0) + Math.min(d.plays[id], 10);
  }
  const fresh = Object.keys(d.plays).length === 0;
  const rank = (g: GameMeta) => fresh
    ? (STARTERS.includes(g.id) ? STARTERS.length - STARTERS.indexOf(g.id) : 0)
    : g.tags.reduce((s, t) => s + (liking[t] ?? 0), 0) / g.tags.length;
  return GAMES.filter(g => !d.plays[g.id])
    .map(game => ({ game, r: rank(game) }))
    .sort((a, b) => b.r - a.r) // stable: ties keep catalog order
    .map(({ game }): Goal => ({ kind: 'try', game, href: `/play/${game.id}`, title: fresh ? game.title : `Try ${game.title}`, detail: game.tagline }));
}

/** Up to `n` suggestions, closest medal first, always leaving room for something new. */
export function nextGoals(d: ArcadeData, n = 3, exclude?: string): Goal[] {
  const not = (g: Goal) => g.game.id !== exclude;
  const medals = medalGoals(d).filter(not), tries = tryGoals(d).filter(not);
  const picked = medals.slice(0, Math.max(1, n - 1));
  picked.push(...tries.slice(0, n - picked.length));
  if (picked.length < n) picked.push(...medals.slice(picked.length, n));
  return picked;
}

/** The one thing to offer when a run ends: save the streak first, then the nearest medal, then something new. */
export function nextUp(d: ArcadeData, todayId: string, todayKey: string, current: string): Goal {
  if (!playedOn(d, todayKey)) {
    const streak = streakOf(d, todayKey), game = GAME_BY_ID[todayId];
    return {
      kind: 'daily', game, href: '/play/daily', title: `Daily challenge: ${game.title}`,
      detail: streak > 0 ? `Keep your ${streak}-day streak going` : 'Same seed for everyone today',
    };
  }
  const goal = nextGoals(d, 1, current)[0];
  if (goal) return goal;
  // Every medal is gold: send them back to whatever they have neglected.
  const game = [...GAMES].filter(g => g.id !== current).sort((a, b) => (d.plays[a.id] ?? 0) - (d.plays[b.id] ?? 0))[0];
  return { kind: 'try', game, href: `/play/${game.id}`, title: game.title, detail: 'Beat your best' };
}
