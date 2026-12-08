import React from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';

/** The visible channel for every failure and result that must reach the writer. */
export const Notices: React.FC = () => {
  const notices = useAppStore((s) => s.notices);
  const dismissNotice = useAppStore((s) => s.dismissNotice);
  if (notices.length === 0) return null;

  return (
    <div className="fixed bottom-14 right-4 z-[70] w-96 max-w-[calc(100vw-2rem)] space-y-2" aria-live="assertive">
      {notices.map((notice) => (
        <div
          key={notice.id}
          data-testid={`notice-${notice.kind}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-lg border p-3 text-xs shadow-[0_12px_32px_rgba(0,0,0,0.35)] select-text ${
            notice.kind === 'error' ? 'border-danger/50 bg-surface text-ink' : 'border-line bg-surface text-ink'
          }`}
        >
          {notice.kind === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-danger" />
          ) : (
            <Check className="h-4 w-4 shrink-0 text-success" />
          )}
          <span className="flex-1 break-words">{notice.message}</span>
          <button onClick={() => dismissNotice(notice.id)} title="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
