import { afterEach, describe, expect, it } from 'vitest';
import { lastLocalDays, localDateKey } from '../../src/utils/dates';
import { summarizeTracker, wordsByDate } from '../../src/features/tracker/trackerStats';
import { pausedSeconds, sprintRemainingSeconds, sprintScheduledEnd } from '../../src/services/sprint';
import { shouldSnapshot } from '../../src/services/versioning';
import { countWords } from '../../src/utils/wordCount';
import type { DailyStat } from '../../src/types';

const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

const stat = (date: string, net: number, book = 'b1'): DailyStat => ({
  id: `${book}-${date}`,
  book_id: book,
  date,
  words_written: Math.max(net, 0),
  words_deleted: 0,
  net_words: net,
  writing_time_seconds: 0,
  sessions_count: 0,
  goal_target: 1000,
  goal_achieved: false,
});

describe('local calendar days', () => {
  it('changes date at midnight in India, not at UTC midnight', () => {
    process.env.TZ = 'Asia/Kolkata';
    expect(localDateKey(new Date('2026-03-01T18:29:59Z'))).toBe('2026-03-01');
    expect(localDateKey(new Date('2026-03-01T18:30:00Z'))).toBe('2026-03-02');
  });

  it('credits 1 am in India to that calendar day', () => {
    process.env.TZ = 'Asia/Kolkata';
    expect(localDateKey(new Date('2026-03-01T19:30:00Z'))).toBe('2026-03-02');
  });

  it('works west of UTC', () => {
    process.env.TZ = 'America/New_York';
    expect(localDateKey(new Date('2026-03-02T04:59:59Z'))).toBe('2026-03-01');
    expect(localDateKey(new Date('2026-03-02T05:00:00Z'))).toBe('2026-03-02');
  });

  it('works far east of UTC', () => {
    process.env.TZ = 'Pacific/Auckland';
    expect(localDateKey(new Date('2026-03-01T11:00:00Z'))).toBe('2026-03-02');
  });

  it('never skips or repeats a day across daylight-saving changes', () => {
    process.env.TZ = 'America/New_York';
    const days = lastLocalDays(365, new Date(2026, 11, 31, 12));
    expect(new Set(days).size).toBe(365);
    expect(days).toContain('2026-03-08');
    expect(days).toContain('2026-11-01');
    expect(days[364]).toBe('2026-12-31');
  });

  it('handles leap day and year boundaries', () => {
    process.env.TZ = 'Asia/Kolkata';
    expect(lastLocalDays(3, new Date(2028, 2, 1, 12))).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(lastLocalDays(2, new Date(2027, 0, 1, 12))).toEqual(['2026-12-31', '2027-01-01']);
  });
});

describe('tracker calculations', () => {
  const now = new Date(2026, 5, 10, 12);

  it('adds every manuscript for the same day in All Manuscripts', () => {
    const summary = summarizeTracker([stat('2026-06-10', 300, 'b1'), stat('2026-06-10', 200, 'b2')], now);
    expect(summary.wordsToday).toBe(500);
  });

  it('floors a net-negative day at zero', () => {
    expect(wordsByDate([stat('2026-06-10', -40)]).get('2026-06-10')).toBe(0);
  });

  it('lets a negative book offset another on the same day', () => {
    expect(wordsByDate([stat('2026-06-10', 100, 'b1'), stat('2026-06-10', -30, 'b2')]).get('2026-06-10')).toBe(70);
  });

  it('counts a streak ending today', () => {
    const s = summarizeTracker([stat('2026-06-08', 10), stat('2026-06-09', 10), stat('2026-06-10', 10)], now);
    expect(s.currentStreak).toBe(3);
    expect(s.longestStreak).toBe(3);
  });

  it('does not break a streak just because today is empty', () => {
    expect(summarizeTracker([stat('2026-06-08', 10), stat('2026-06-09', 10)], now).currentStreak).toBe(2);
  });

  it('breaks a streak after a missed day', () => {
    const s = summarizeTracker([stat('2026-06-05', 10), stat('2026-06-06', 10), stat('2026-06-09', 10)], now);
    expect(s.currentStreak).toBe(1);
    expect(s.longestStreak).toBe(2);
  });

  it('shows 365 days', () => {
    expect(summarizeTracker([], now).days).toHaveLength(365);
  });
});

describe('sprint timing', () => {
  const sprint = { started_at: '2026-01-01T10:00:00.000Z', sprint_duration_minutes: 25, paused_at: null, paused_seconds: 0 };
  const at = (iso: string) => Date.parse(iso);

  it('derives remaining time from the start timestamp', () => {
    expect(sprintRemainingSeconds(sprint, at('2026-01-01T10:10:00.000Z'))).toBe(15 * 60);
  });

  it('never goes below zero', () => {
    expect(sprintRemainingSeconds(sprint, at('2026-01-01T12:00:00.000Z'))).toBe(0);
  });

  it('freezes while paused', () => {
    const paused = { ...sprint, paused_at: '2026-01-01T10:05:00.000Z' };
    expect(sprintRemainingSeconds(paused, at('2026-01-01T10:06:00.000Z'))).toBe(20 * 60);
    expect(sprintRemainingSeconds(paused, at('2026-01-01T11:00:00.000Z'))).toBe(20 * 60);
    expect(pausedSeconds(paused, at('2026-01-01T10:06:00.000Z'))).toBe(60);
  });

  it('extends the scheduled end by completed pauses', () => {
    expect(sprintScheduledEnd({ ...sprint, paused_seconds: 60 }).toISOString()).toBe('2026-01-01T10:26:00.000Z');
  });
});

describe('snapshot policy', () => {
  const t = 1_000_000_000;
  it('skips empty text', () => expect(shouldSnapshot(undefined, t, 0, 5)).toBe(false));
  it('keeps the first state of a session', () => expect(shouldSnapshot(undefined, t, 5, 6)).toBe(true));
  it('does not snapshot every keystroke', () => expect(shouldSnapshot(t - 1000, t, 5, 6)).toBe(false));
  it('snapshots every ten minutes', () => expect(shouldSnapshot(t - 600000, t, 5, 6)).toBe(true));
  it('snapshots before a large removal', () => expect(shouldSnapshot(t - 1000, t, 500, 100)).toBe(true));
});

describe('word count', () => {
  const doc = (...content: unknown[]) => JSON.stringify({ type: 'doc', content });
  it('is zero for empty content', () => {
    expect(countWords('')).toBe(0);
    expect(countWords(doc({ type: 'paragraph' }))).toBe(0);
  });
  it('separates paragraphs', () => {
    const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    expect(countWords(doc(p('one two'), p('three')))).toBe(3);
  });
  it('separates words at a line break', () => {
    expect(countWords(doc({ type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }] }))).toBe(2);
  });
  it('counts Devanagari words', () => {
    expect(countWords(doc({ type: 'paragraph', content: [{ type: 'text', text: 'नमस्ते दुनिया' }] }))).toBe(2);
  });
});
