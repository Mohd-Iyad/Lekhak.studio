import type { WritingSession } from '../types';

type SprintTiming = Pick<WritingSession, 'started_at' | 'sprint_duration_minutes' | 'paused_at' | 'paused_seconds'>;

/** Seconds spent paused, including a pause still in progress. */
export function pausedSeconds(sprint: SprintTiming, nowMs: number): number {
  const current = sprint.paused_at ? Math.max(0, (nowMs - Date.parse(sprint.paused_at)) / 1000) : 0;
  return (sprint.paused_seconds ?? 0) + current;
}

/**
 * Remaining time derived from persisted timestamps, not from a running counter,
 * so navigation, unmounting or restarting the app cannot reset a sprint.
 */
export function sprintRemainingSeconds(sprint: SprintTiming, nowMs: number): number {
  const total = (sprint.sprint_duration_minutes ?? 0) * 60;
  const elapsed = (nowMs - Date.parse(sprint.started_at)) / 1000 - pausedSeconds(sprint, nowMs);
  return Math.max(0, Math.ceil(total - elapsed));
}

/** The moment a finished sprint actually ended, even if the app was closed then. */
export function sprintScheduledEnd(sprint: SprintTiming): Date {
  const totalMs = ((sprint.sprint_duration_minutes ?? 0) * 60 + (sprint.paused_seconds ?? 0)) * 1000;
  return new Date(Date.parse(sprint.started_at) + totalMs);
}
