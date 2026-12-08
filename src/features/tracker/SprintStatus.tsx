import React from 'react';
import { Timer } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { sprintRemainingSeconds } from '../../services/sprint';

export function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

/** Shows a running sprint while writing. */
export const SprintStatus: React.FC = () => {
  const sprint = useAppStore((s) => s.activeSprint);
  const now = useAppStore((s) => s.sprintNow);
  if (!sprint) return null;
  return (
    <span data-testid="sprint-status" className="flex items-center gap-1 tabular-nums text-accent">
      <Timer className="w-3.5 h-3.5" />
      <span>{formatCountdown(sprintRemainingSeconds(sprint, now))}</span>
      {sprint.paused_at && <span className="font-sans">paused</span>}
    </span>
  );
};
