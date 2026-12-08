import React, { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { BackupInfo, createBackup, listBackups, restoreBackup } from '../../services/backup';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DatabaseBackup } from 'lucide-react';

const KIND_LABEL: Record<BackupInfo['kind'], string> = {
  auto: 'Automatic',
  manual: 'Manual',
  safety: 'Before restore',
};

const formatSize = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1024)).toLocaleString()} KB`;

export const BackupPanel: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const flushPendingSave = useAppStore((s) => s.flushPendingSave);
  const notify = useAppStore((s) => s.notify);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [toRestore, setToRestore] = useState<BackupInfo | null>(null);

  const refresh = useCallback(async () => {
    try {
      setBackups(await listBackups());
    } catch (err) {
      notify('error', `Backups could not be listed. ${String(err)}`);
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const backUpNow = async () => {
    setBusy(true);
    try {
      if (!(await flushPendingSave())) throw new Error('Your latest changes could not be saved first.');
      const check = await createBackup('manual');
      notify('info', `Backup created and verified: ${check.books} books, ${check.sections} sections.`);
      await refresh();
    } catch (err) {
      notify('error', `The backup failed. ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!toRestore) return;
    try {
      if (!(await flushPendingSave())) throw new Error('Your latest changes could not be saved first.');
      await restoreBackup(toRestore);
      window.location.reload();
    } catch (err) {
      setToRestore(null);
      notify('error', `The backup could not be restored. Your current work was not changed. ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <section className="ls-card space-y-4 p-5 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex cursor-pointer items-center gap-2.5 text-ink">
          <input type="checkbox" checked={settings.autoBackup} onChange={(e) => void updateSettings({ autoBackup: e.target.checked })} />
          <span>Make an automatic backup each day (keeps the last 30)</span>
        </label>
        <button type="button" onClick={() => void backUpNow()} disabled={busy} className="ls-btn ls-btn-sm">
          <DatabaseBackup className="h-3.5 w-3.5" />
          <span>{busy ? 'Backing up...' : 'Back Up Now'}</span>
        </button>
      </div>

      {backups.length === 0 ? (
        <p className="text-xs text-faint">No backups yet.</p>
      ) : (
        <div className="max-h-52 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {backups.map((backup) => (
            <div key={`${backup.kind}/${backup.name}`} data-testid="backup-row" className="flex items-center justify-between px-3 py-2">
              <div>
                <span className="block text-ink">{new Date(backup.created_ms).toLocaleString()}</span>
                <span className="text-[11px] text-faint">
                  {KIND_LABEL[backup.kind]} · {formatSize(backup.size)}
                </span>
              </div>
              <button type="button" onClick={() => setToRestore(backup)} className="ls-btn ls-btn-ghost ls-btn-sm text-accent">
                Restore
              </button>
            </div>
          ))}
        </div>
      )}

      {toRestore && (
        <ConfirmDialog
          title="Restore this backup?"
          message={`All manuscripts will return to how they were on ${new Date(
            toRestore.created_ms
          ).toLocaleString()}. A safety backup of your current work is made first, and the app will reload.`}
          confirmLabel="Restore Backup"
          onConfirm={restore}
          onCancel={() => setToRestore(null)}
        />
      )}
    </section>
  );
};
