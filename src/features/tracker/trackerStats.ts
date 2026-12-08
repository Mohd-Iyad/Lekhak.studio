import type { DailyStat } from '../../types';
import { lastLocalDays, localDateKey } from '../../utils/dates';

export interface TrackerDay {
  date: string;
  words: number;
}

export interface TrackerSummary {
  days: TrackerDay[];
  wordsToday: number;
  currentStreak: number;
  longestStreak: number;
  totalWords: number;
}

/**
 * Words credited to each day, across every manuscript in scope. A day's credit
 * is its net change, floored at zero, so deleting and retyping earns nothing.
 */
export function wordsByDate(stats: DailyStat[]): Map<string, number> {
  const net = new Map<string, number>();
  for (const s of stats) net.set(s.date, (net.get(s.date) ?? 0) + (s.net_words || 0));
  for (const [date, words] of net) net.set(date, Math.max(0, words));
  return net;
}

export function summarizeTracker(stats: DailyStat[], now: Date = new Date()): TrackerSummary {
  const byDate = wordsByDate(stats);
  const days = lastLocalDays(365, now).map((date) => ({ date, words: byDate.get(date) ?? 0 }));

  let longestStreak = 0;
  let run = 0;
  for (const day of days) {
    run = day.words > 0 ? run + 1 : 0;
    longestStreak = Math.max(longestStreak, run);
  }

  // Today not having words yet does not break a streak.
  let currentStreak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].words > 0) currentStreak++;
    else if (i !== days.length - 1) break;
  }

  return {
    days,
    wordsToday: byDate.get(localDateKey(now)) ?? 0,
    currentStreak,
    longestStreak,
    totalWords: [...byDate.values()].reduce((sum, w) => sum + w, 0),
  };
}
