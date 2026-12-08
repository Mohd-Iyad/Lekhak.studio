import React, { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import * as db from '../../services/db';
import { sprintRemainingSeconds } from '../../services/sprint';
import { summarizeTracker, TrackerDay } from './trackerStats';
import { formatCountdown } from './SprintStatus';
import { Play, Pause, Square } from 'lucide-react';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// 53 week columns fit the card at the minimum window width (960 px).
const CELL = 11;
const GAP = 3;
const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function level(words: number, goal: number): number {
  if (words <= 0) return 0;
  const ratio = words / Math.max(1, goal);
  if (ratio < 0.25) return 1;
  if (ratio < 0.6) return 2;
  if (ratio < 1) return 3;
  return 4;
}

const LEVEL_STYLE = [
  'bg-raised',
  'bg-[color-mix(in_srgb,var(--ls-accent)_28%,var(--ls-raised))]',
  'bg-[color-mix(in_srgb,var(--ls-accent)_50%,var(--ls-raised))]',
  'bg-[color-mix(in_srgb,var(--ls-accent)_75%,var(--ls-raised))]',
  'bg-accent',
];

/** A year of writing days in week columns (Sunday at the top), labelled by month. */
const Heatmap: React.FC<{ days: TrackerDay[]; goal: number }> = ({ days, goal }) => {
  const { weeks, monthLabels } = useMemo(() => {
    const cols: Array<Array<TrackerDay | null>> = [];
    const labels: Array<{ col: number; label: string }> = [];
    if (days.length === 0) return { weeks: cols, monthLabels: labels };
    const first = new Date(`${days[0].date}T12:00:00`);
    const padded: Array<TrackerDay | null> = [...Array<null>(first.getDay()).fill(null), ...days];
    for (let i = 0; i < padded.length; i += 7) cols.push(padded.slice(i, i + 7));
    let lastMonth = -1;
    cols.forEach((week, col) => {
      const day = week.find((d): d is TrackerDay => d !== null);
      if (!day) return;
      const month = Number(day.date.slice(5, 7)) - 1;
      if (month !== lastMonth) {
        const fits = col <= cols.length - 3;
        if (fits && (labels.length === 0 || col - labels[labels.length - 1].col >= 3)) labels.push({ col, label: MONTHS[month] });
        lastMonth = month;
      }
    });
    return { weeks: cols, monthLabels: labels };
  }, [days]);

  return (
    <div className="ls-no-scrollbar overflow-x-auto pb-1">
      <div className="relative" style={{ width: weeks.length * (CELL + GAP) }}>
        <div className="relative mb-2 h-4 text-[11px] text-muted">
          {monthLabels.map((m) => (
            <span key={`${m.col}-${m.label}`} className="absolute" style={{ left: m.col * (CELL + GAP) }}>{m.label}</span>
          ))}
        </div>
        <div className="flex" style={{ gap: GAP }} role="img" aria-label="Words written per day over the past year">
          {weeks.map((week, col) => (
            <div key={col} className="flex flex-col" style={{ gap: GAP }}>
              {week.map((day, row) =>
                day ? (
                  <div key={day.date} title={`${day.date}: ${day.words.toLocaleString()} words`} className={`rounded-[3px] ${LEVEL_STYLE[level(day.words, goal)]}`} style={{ width: CELL, height: CELL }} />
                ) : (
                  <div key={`pad-${row}`} style={{ width: CELL, height: CELL }} />
                )
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const Ring: React.FC<{ pct: number }> = ({ pct }) => {
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 48 48" className="h-12 w-12 -rotate-90" aria-hidden="true">
      <circle cx="24" cy="24" r={r} fill="none" stroke="var(--ls-raised)" strokeWidth="5" />
      <circle cx="24" cy="24" r={r} fill="none" stroke="var(--ls-accent)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(Math.min(100, pct) / 100) * c} ${c}`} />
    </svg>
  );
};

export const TrackerView: React.FC = () => {
  const { books, activeBook, dailyStats, loadDailyStats, setCurrentView, activeSprint, sprintNow, startSprint, toggleSprintPause, cancelSprint, notify } = useAppStore();

  const [selectedBookId, setSelectedBookId] = useState<string>(activeBook?.id || '');
  const [sprintMinutes, setSprintMinutes] = useState<number>(25);
  const [sessionStats, setSessionStats] = useState<{ sessions: number; durationSeconds: number } | null>(null);

  useEffect(() => {
    void loadDailyStats(selectedBookId || undefined);
  }, [selectedBookId, loadDailyStats]);

  useEffect(() => {
    let current = true;
    void db.getCompletedSprintStats(selectedBookId || undefined)
      .then((stats) => { if (current) setSessionStats(stats); })
      .catch((error: unknown) => { if (current) notify('error', `Writing session statistics could not be loaded. ${errorText(error)}`); });
    return () => { current = false; };
  }, [selectedBookId, activeSprint, notify]);

  const isSprintRunning = activeSprint !== null && !activeSprint.paused_at;
  const sprintSecondsLeft = activeSprint ? sprintRemainingSeconds(activeSprint, sprintNow) : sprintMinutes * 60;

  const { days, wordsToday, currentStreak, longestStreak, totalWords } = summarizeTracker(dailyStats);
  const scopeBook = books.find((b) => b.id === selectedBookId);
  const dailyGoal = scopeBook?.daily_word_goal || activeBook?.daily_word_goal || 1000;
  const goalPct = Math.round((wordsToday / dailyGoal) * 100);
  const daysPlural = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  const totalSessionSeconds = sessionStats?.durationSeconds ?? 0;
  const totalSessionMinutes = Math.floor(totalSessionSeconds / 60);
  const sessionTimeLabel = totalSessionSeconds < 60
    ? `${totalSessionSeconds} sec total`
    : totalSessionMinutes >= 60
      ? `${Math.floor(totalSessionMinutes / 60)}h ${totalSessionMinutes % 60}m total`
      : `${totalSessionMinutes} min total`;

  const toggleSprint = () => {
    if (activeSprint) void toggleSprintPause();
    else void startSprint(sprintMinutes);
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 py-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">Writing Tracker</h1>
            <p className="mt-1 text-[13px] text-muted">{totalWords.toLocaleString()} words recorded in the last year</p>
          </div>
          <div className="flex items-center gap-2">
            {activeBook && (
              <button type="button" onClick={() => void setCurrentView('editor')} className="ls-btn ls-btn-sm">Back to Writing</button>
            )}
            {books.length > 0 && (
              <select aria-label="Tracker scope" value={selectedBookId} onChange={(e) => setSelectedBookId(e.target.value)} className="ls-input h-[30px] w-auto py-0 text-xs">
                <option value="">All Manuscripts</option>
                {books.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_200px]">
          <section className="ls-card min-w-0 p-5">
            <Heatmap days={days} goal={dailyGoal} />
            <div className="mt-3 flex items-center justify-end gap-1.5 text-[11px] text-faint">
              <span>Less</span>
              {LEVEL_STYLE.map((style, i) => <span key={i} className={`h-[11px] w-[11px] rounded-[3px] ${style}`} />)}
              <span>Goal met</span>
            </div>
          </section>
          <section className="ls-card flex flex-col justify-center gap-6 p-5">
            <div>
              <p className="text-xs text-muted">Current Streak</p>
              <p className="mt-1 text-[26px] font-semibold tabular-nums">{daysPlural(currentStreak)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Longest Streak</p>
              <p className="mt-1 text-[26px] font-semibold tabular-nums">{daysPlural(longestStreak)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Completed Sessions</p>
              <p data-testid="completed-session-count" className="mt-1 text-[26px] font-semibold tabular-nums">{sessionStats?.sessions ?? '—'}</p>
              <p data-testid="completed-session-time" className="text-xs text-faint">{sessionStats ? sessionTimeLabel : 'Loading'}</p>
            </div>
          </section>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <section className="ls-card p-5">
            <p className="text-xs text-muted">Today</p>
            <p className="mt-1 text-[22px] font-semibold tabular-nums">{wordsToday.toLocaleString()} words</p>
            <p className="mt-1 text-xs text-faint">{wordsToday >= dailyGoal ? 'Daily goal reached' : `${(dailyGoal - wordsToday).toLocaleString()} to go`}</p>
          </section>
          <section className="ls-card flex items-center justify-between p-5">
            <div>
              <p className="text-xs text-muted">Goal</p>
              <p className="mt-1 text-[22px] font-semibold tabular-nums">{dailyGoal.toLocaleString()} words</p>
              <p className="mt-1 text-xs text-faint">{goalPct}% today</p>
            </div>
            <Ring pct={goalPct} />
          </section>
          <section className="ls-card p-5">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={toggleSprint}
                aria-label={isSprintRunning ? 'Pause Sprint' : activeSprint ? 'Resume Sprint' : 'Start Sprint'}
                title={isSprintRunning ? 'Pause Sprint' : activeSprint ? 'Resume Sprint' : 'Start Sprint'}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-ink ring-1 ring-accent/50 hover:bg-hover"
              >
                {isSprintRunning ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">Sprint Timer{activeSprint?.paused_at ? ' · paused' : ''}</p>
                <p data-testid="sprint-clock" className="mt-0.5 text-[26px] font-semibold tabular-nums">{formatCountdown(sprintSecondsLeft)}</p>
              </div>
              {activeSprint && (
                <button type="button" onClick={() => void cancelSprint()} className="ls-icon-btn" title="End sprint" aria-label="End sprint">
                  <Square className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="mt-4 flex gap-1.5">
              {[15, 25, 45].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => { setSprintMinutes(mins); void startSprint(mins); }}
                  disabled={activeSprint !== null}
                  aria-pressed={sprintMinutes === mins && !activeSprint}
                  className={`ls-btn ls-btn-sm flex-1 ${sprintMinutes === mins && !activeSprint ? 'border-accent bg-accent-soft' : ''}`}
                >
                  {mins} mins
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
