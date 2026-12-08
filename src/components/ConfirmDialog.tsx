import React, { useState } from 'react';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface ConfirmDialogProps {
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  /** When set, the writer must type this exact text before confirming. */
  requireTyping?: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  title,
  message,
  confirmLabel,
  requireTyping,
  onConfirm,
  onCancel,
}) => {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const blocked = busy || (requireTyping !== undefined && typed !== requireTyping);
  const dialogRef = useDialogFocus<HTMLDivElement>(true, onCancel);

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 text-ink backdrop-blur-[2px]"
    >
      <div className="ls-modal w-full max-w-sm p-6">
        <h3 className="text-base font-semibold text-danger">{title}</h3>
        <div className="mt-2 text-[13px] leading-relaxed text-muted">{message}</div>
        {requireTyping !== undefined && (
          <div className="mt-3">
            <label className="block text-xs font-semibold mb-1">
              Type <strong>{requireTyping}</strong> to confirm
            </label>
            <input
              type="text"
              data-testid="confirm-typing"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="ls-input"
            />
          </div>
        )}
        <div className="mt-6 flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className="ls-btn ls-btn-ghost">
            Cancel
          </button>
          <button type="button" onClick={confirm} disabled={blocked} className="ls-btn ls-btn-danger">
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
