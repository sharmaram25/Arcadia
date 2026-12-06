// Achievements: evaluated after every run (and on a few UI events). Each one is
// a pure predicate over the persisted data plus the run that just finished, so
// they are retroactive — old saves unlock what they already earned.
import { GAMES, GAME_BY_ID, type Tag } from './catalog';
import { getData, medalFor, setProgressionTables, unlockMany, type ArcadeData } from './store';
import type { EndInfo } from './core/types';

export interface RunCtx { id: string; score: number; info: EndInfo; seconds: number; prevBest: number; rank: number; daily: boolean }

export interface Achievement {
  id: string;
  title: string;
  desc: string;
  pts: 10 | 25 | 50;
  icon: keyof typeof ICONS;
  /** progress 0..1 for the locked display (optional) */
  progress?: (d: ArcadeData) => number;
  test: (d: ArcadeData, run?: RunCtx) => boolean;
}

export const ICONS = {
  coin: ['..####..', '.#....#.', '#..##..#', '#.#..#.#', '#.#..#.#', '#..##..#', '.#....#.', '..####..'],
  star: ['...##...', '...##...', '########', '.######.', '..####..', '.##..##.', '##....##', '........'],
  trophy: ['########', '#.####.#', '#.####.#', '.######.', '..####..', '...##...', '..####..', '.######.'],
  flame: ['...#....', '..##....', '..###.#.', '.######.', '.######.', '########', '.######.', '..####..'],
  clock: ['..####..', '.#....#.', '#..#...#', '#..#...#', '#..###.#', '#......#', '.#....#.', '..####..'],
  moon: ['..###...', '.##.....', '##......', '##......', '##......', '.##...#.', '..#####.', '........'],
  key: ['.###....', '#...#...', '#...#...', '.###....', '...#....', '...###..', '...#....', '...##...'],
  brain: ['.##.##..', '#..#..#.', '#.##.#.#', '#..#...#', '.#.##.#.', '..#..#..', '...##...', '........'],
  bolt: ['....##..', '...##...', '..##....', '.######.', '....##..', '...##...', '..##....', '.##.....'],
  map: ['#.##.##.', '##.##.##', '#.##.##.', '##.##.##', '#.##.##.', '##.##.##', '#.##.##.', '........'],
};

const playedCount = (d: ArcadeData) => GAMES.filter(g => (d.plays[g.id] ?? 0) > 0).length;
const medalCount = (d: ArcadeData, min: 1 | 2 | 3) => GAMES.filter(g => medalFor(d.best[g.id] ?? 0, g.medals) >= min).length;
const totalRuns = (d: ArcadeData) => Object.values(d.plays).reduce((a, b) => a + b, 0);
const totalSecs = (d: ArcadeData) => Object.values(d.seconds).reduce((a, b) => a + b, 0);
const medalInTag = (d: ArcadeData, t: Tag) => GAMES.some(g => g.tags.includes(t) && medalFor(d.best[g.id] ?? 0, g.medals) >= 1);
const st = (r: RunCtx | undefined, id: string, k: string) => (r && r.id === id ? r.info.stats?.[k] ?? 0 : 0);

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-run', title: 'Insert Coin', desc: 'Finish your first run.', pts: 10, icon: 'coin', test: d => totalRuns(d) >= 1 },
  { id: 'explore-5', title: 'Window Shopper', desc: 'Play 5 different cabinets.', pts: 10, icon: 'map', progress: d => playedCount(d) / 5, test: d => playedCount(d) >= 5 },
  { id: 'explore-15', title: 'Regular', desc: 'Play 15 different cabinets.', pts: 25, icon: 'map', progress: d => playedCount(d) / 15, test: d => playedCount(d) >= 15 },
  { id: 'explore-all', title: 'Completionist', desc: 'Play every cabinet in the arcade.', pts: 50, icon: 'map', progress: d => playedCount(d) / GAMES.length, test: d => playedCount(d) >= GAMES.length },
  { id: 'medal-1', title: 'On the Board', desc: 'Earn any medal.', pts: 10, icon: 'star', test: d => medalCount(d, 1) >= 1 },
  { id: 'gold-1', title: 'Gilded', desc: 'Earn your first gold medal.', pts: 25, icon: 'trophy', test: d => medalCount(d, 3) >= 1 },
  { id: 'gold-5', title: 'Treasure Hunter', desc: 'Hold 5 gold medals.', pts: 50, icon: 'trophy', progress: d => medalCount(d, 3) / 5, test: d => medalCount(d, 3) >= 5 },
  { id: 'gold-15', title: 'Golden Age', desc: 'Hold 15 gold medals.', pts: 50, icon: 'trophy', progress: d => medalCount(d, 3) / 15, test: d => medalCount(d, 3) >= 15 },
  { id: 'renaissance', title: 'Renaissance', desc: 'Medal in an action, puzzle, brain and classic cabinet.', pts: 25, icon: 'star', progress: d => (['action', 'puzzle', 'brain', 'classic'] as Tag[]).filter(t => medalInTag(d, t)).length / 4, test: d => (['action', 'puzzle', 'brain', 'classic'] as Tag[]).every(t => medalInTag(d, t)) },
  { id: 'runs-50', title: 'Frequent Flyer', desc: 'Finish 50 runs.', pts: 10, icon: 'coin', progress: d => totalRuns(d) / 50, test: d => totalRuns(d) >= 50 },
  { id: 'runs-250', title: 'Arcade Rat', desc: 'Finish 250 runs.', pts: 25, icon: 'coin', progress: d => totalRuns(d) / 250, test: d => totalRuns(d) >= 250 },
  { id: 'time-1h', title: 'Long Lunch', desc: 'Play for an hour in total.', pts: 25, icon: 'clock', progress: d => totalSecs(d) / 3600, test: d => totalSecs(d) >= 3600 },
  { id: 'marathon', title: 'Marathon', desc: 'Keep a single run going for 10 minutes.', pts: 25, icon: 'clock', test: d => d.meta.longest >= 600 },
  { id: 'daily-1', title: 'Daily Driver', desc: 'Complete a daily challenge.', pts: 10, icon: 'flame', test: d => Object.keys(d.daily.scores).length >= 1 },
  { id: 'streak-3', title: 'Hat Trick', desc: 'Reach a 3-day daily streak.', pts: 25, icon: 'flame', progress: d => d.daily.streak / 3, test: d => d.daily.streak >= 3 },
  { id: 'streak-7', title: 'Week Warrior', desc: 'Reach a 7-day daily streak.', pts: 50, icon: 'flame', progress: d => d.daily.streak / 7, test: d => d.daily.streak >= 7 },
  { id: 'pb', title: 'Personal Record', desc: 'Beat one of your own best scores.', pts: 10, icon: 'bolt', test: (_d, r) => !!r && r.prevBest > 0 && r.score > r.prevBest },
  { id: 'night-owl', title: 'Night Owl', desc: 'Finish a run between midnight and 5 am.', pts: 10, icon: 'moon', test: (_d, r) => !!r && new Date().getHours() < 5 },
  { id: 'boss', title: 'Nothing to See Here', desc: 'Hide the arcade with the boss key.', pts: 10, icon: 'key', test: d => d.meta.boss >= 1 },
  // cabinet feats
  { id: 'fuse-2048', title: 'Two Oh Four Eight', desc: 'Make the 2048 tile in Fuse.', pts: 50, icon: 'brain', test: (_d, r) => st(r, 'fuse', 'tile') >= 2048 },
  { id: 'lexicon-2', title: 'Mind Reader', desc: 'Solve Lexicon in two guesses or fewer.', pts: 50, icon: 'brain', test: (_d, r) => !!r && r.id === 'lexicon' && !!r.info.win && st(r, 'lexicon', 'guesses') <= 2 },
  { id: 'sweeper-win', title: 'Defused', desc: 'Clear a Sweeper board.', pts: 25, icon: 'brain', test: (_d, r) => !!r && r.id === 'sweeper' && !!r.info.win },
  { id: 'solitaire-win', title: 'Patience', desc: 'Solve a game of Solitaire.', pts: 25, icon: 'brain', test: (_d, r) => !!r && r.id === 'solitaire' && !!r.info.win },
  { id: 'fourup-3', title: 'Bot Breaker', desc: 'Beat the Four Up bot three times in one run.', pts: 25, icon: 'trophy', test: (_d, r) => st(r, 'fourup', 'wins') >= 3 },
  { id: 'echo-15', title: 'Total Recall', desc: 'Repeat a 15-step Echo sequence.', pts: 25, icon: 'brain', test: (_d, r) => !!r && r.id === 'echo' && r.score >= 15 },
  { id: 'stack-quad', title: 'Four at Once', desc: 'Clear four lines with one piece in Stack Panic.', pts: 25, icon: 'bolt', test: (_d, r) => st(r, 'stackpanic', 'quads') >= 1 },
  { id: 'type-80', title: 'Keyboard Warrior', desc: 'Type 80 WPM or faster in Type Storm.', pts: 50, icon: 'bolt', test: (_d, r) => st(r, 'typestorm', 'wpm') >= 80 },
  { id: 'reflex-fast', title: 'Lightning Hands', desc: 'Average under 450 ms over 20+ hits in Reflex.', pts: 25, icon: 'bolt', test: (_d, r) => st(r, 'reflex', 'hits') >= 20 && st(r, 'reflex', 'react') > 0 && st(r, 'reflex', 'react') < 450 },
  { id: 'chomp-clear', title: 'Clean Plate', desc: 'Clear a Void Chomp maze.', pts: 25, icon: 'star', test: (_d, r) => st(r, 'voidchomp', 'levels') >= 1 },
  { id: 'prism-clear', title: 'Wall Breaker', desc: 'Clear a Prism Break wall.', pts: 25, icon: 'star', test: (_d, r) => st(r, 'prismbreak', 'levels') >= 1 },
  { id: 'river-home', title: 'Safe Harbour', desc: 'Fill all five bays in River Dash.', pts: 25, icon: 'star', test: (_d, r) => st(r, 'river', 'levels') >= 1 },
];

export const ACH_BY_ID: Record<string, Achievement> = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a]));
export const ACH_TOTAL_PTS = ACHIEVEMENTS.reduce((s, a) => s + a.pts, 0);

setProgressionTables(
  Object.fromEntries(GAMES.map(g => [g.id, g.medals])),
  Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a.pts])),
);

/** Evaluate everything; persist and announce new unlocks. Returns the new ones. */
export function evaluate(run?: RunCtx): Achievement[] {
  const d = getData();
  const fresh = ACHIEVEMENTS.filter(a => !d.ach[a.id] && a.test(d, run));
  if (fresh.length) {
    unlockMany(fresh.map(a => a.id));
    if (typeof window !== 'undefined') {
      fresh.forEach((a, i) => setTimeout(() => window.dispatchEvent(new CustomEvent('arcadia:achievement', { detail: a.id })), 400 + i * 900));
    }
  }
  return fresh;
}

export function gameTitle(id: string) { return GAME_BY_ID[id]?.title ?? id; }
