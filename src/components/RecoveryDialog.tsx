import React from 'react';
import { Clock3, RotateCcw, Trash2 } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { useDialogFocus } from '../hooks/useDialogFocus';

const formatTime = (value: string): string => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Previous session' : date.toLocaleString();
};

export const RecoveryDialog: React.FC = () => {
  const drafts = useAppStore((state) => state.recoveryDrafts);
  const recover = useAppStore((state) => state.recoverSectionDraft);
  const discard = useAppStore((state) => state.discardSectionDraft);
  const dialogRef = useDialogFocus(drafts.length > 0, () => undefined);

  if (drafts.length === 0) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 text-ink backdrop-blur-[2px]">
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="recovery-title" tabIndex={-1} className="ls-modal w-full max-w-xl overflow-hidden">
        <header className="border-b border-line px-6 py-5">
          <div className="flex items-center gap-2 text-accent">
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em]">Writing recovery</span>
          </div>
          <h1 id="recovery-title" className="mt-2 text-xl font-semibold tracking-tight">Unsaved writing found</h1>
          <p className="mt-1 text-sm text-muted">The app closed before these changes reached your manuscript. Choose which copies to restore.</p>
        </header>

        <ul className="max-h-[50vh] space-y-3 overflow-y-auto p-4" aria-label="Recoverable sections">
          {drafts.map((draft) => (
            <li key={draft.section_id} className="rounded-xl border border-line bg-raised/40 p-4">
              <div className="flex items-start gap-3">
                <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-sm font-medium">{draft.section_title}</h2>
                  <p className="truncate text-xs text-muted">{draft.book_title} · {formatTime(draft.updated_at)}</p>
                </div>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => void discard(draft)} className="ls-btn ls-btn-ghost" aria-label={`Discard recovery copy for ${draft.section_title}`}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Discard
                </button>
                <button type="button" data-dialog-initial-focus={draft === drafts[0] ? '' : undefined} onClick={() => void recover(draft)} className="ls-btn ls-btn-primary">
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Recover
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};
