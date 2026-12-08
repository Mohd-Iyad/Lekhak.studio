import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import * as db from '../../services/db';
import { ContentVersion } from '../../types';
import { ConfirmDialog } from '../../components/ConfirmDialog';

/** Earlier saved states of the open chapter, with safe restore. */
export const HistoryPanel: React.FC = () => {
  const sectionId = useAppStore((s) => s.activeSection?.id);
  const wordCount = useAppStore((s) => s.activeSection?.word_count);
  const reloadNonce = useAppStore((s) => s.editorReloadNonce);
  const restoreVersion = useAppStore((s) => s.restoreVersion);
  const notify = useAppStore((s) => s.notify);
  const [versions, setVersions] = useState<ContentVersion[]>([]);
  const [toRestore, setToRestore] = useState<ContentVersion | null>(null);

  useEffect(() => {
    if (!sectionId) return;
    let current = true;
    db.getVersions(sectionId)
      .then((rows) => {
        if (current) setVersions(rows);
      })
      .catch((error) => notify('error', `History could not be loaded. ${String(error)}`));
    return () => {
      current = false;
    };
  }, [sectionId, wordCount, reloadNonce, notify]);

  return (
    <div>
      <span className="font-semibold text-[#666273] dark:text-[#ccc] uppercase tracking-wider text-[10px]">
        Earlier versions of this chapter
      </span>
      {versions.length === 0 ? (
        <p className="text-center text-[#8c8798] py-8">Earlier versions appear here as you revise this chapter.</p>
      ) : (
        <div className="space-y-2 mt-3">
          {versions.map((version) => (
            <div
              key={version.id}
              data-testid="history-version"
              className="flex items-center justify-between p-3 bg-white dark:bg-[#222] rounded-lg border border-[#e6e2ed] dark:border-[#333]"
            >
              <div>
                <span className="block text-[#393746] dark:text-[#ddd]">{new Date(version.created_at).toLocaleString()}</span>
                <span className="text-[10px] text-[#aaa6b4]">{version.word_count.toLocaleString()} words</span>
              </div>
              <button
                onClick={() => setToRestore(version)}
                title="Restore this version"
                className="flex items-center space-x-1 text-[#8f75df] font-medium hover:underline"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restore</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {toRestore && (
        <ConfirmDialog
          title="Restore this version?"
          message={`The chapter will return to its ${toRestore.word_count.toLocaleString()}-word version from ${new Date(
            toRestore.created_at
          ).toLocaleString()}. Your current text is kept in History.`}
          confirmLabel="Restore Version"
          onConfirm={async () => {
            await restoreVersion(toRestore);
            setToRestore(null);
          }}
          onCancel={() => setToRestore(null)}
        />
      )}
    </div>
  );
};
