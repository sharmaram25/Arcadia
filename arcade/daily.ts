import { dailyGameId } from './catalog';
import { addDays, dayKey, daysBetween, hashStr, type ArcadeData } from './store';

const EPOCH = '2026-01-01';

export interface Daily { key: string; seed: number; no: number; id: string }

/** The shared challenge for a calendar date: same cabinet + seed for every player on that local date. */
export function dailyOn(key: string): Daily {
  const seed = hashStr('arcadia:' + key);
  return { key, seed, no: daysBetween(EPOCH, key) + 1, id: dailyGameId(seed) };
}

export function today() { return dailyOn(dayKey()); }

export const playedOn = (d: ArcadeData, key: string) => key in d.daily.scores;

/** The streak still standing on `key`: played that day, or the day before (so there is still time to extend it). */
export function streakOf(d: ArcadeData, key = dayKey()) {
  if (!d.daily.last) return 0;
  const gap = daysBetween(d.daily.last, key);
  return gap >= -1 && gap <= 1 ? d.daily.streak : 0;
}

export interface DayLog extends Daily { score: number | null }
/** The last `n` challenges, oldest first, ending on `key`. */
export function dailyLog(d: ArcadeData, key: string, n: number): DayLog[] {
  return Array.from({ length: n }, (_, i) => {
    const day = dailyOn(addDays(key, i - n + 1));
    return { ...day, score: d.daily.scores[day.key] ?? null };
  });
}
