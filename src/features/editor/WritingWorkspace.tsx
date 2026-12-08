import React, { useEffect } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { ManuscriptTree } from './ManuscriptTree';
import { TiptapEditor } from './TiptapEditor';
import { ContextSidebar } from './ContextSidebar';

/** Writing Studio: outline, manuscript canvas and context panel, as in the reference layout. */
export const WritingWorkspace: React.FC = () => {
  const activeBook = useAppStore((s) => s.activeBook);
  const leftSidebarOpen = useAppStore((s) => s.leftSidebarOpen);
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen);
  const focusMode = useAppStore((s) => s.focusMode);
  const setExportModalOpen = useAppStore((s) => s.setExportModalOpen);
  const saveCurrentSection = useAppStore((s) => s.saveCurrentSection);
  const toggleFocusMode = useAppStore((s) => s.toggleFocusMode);

  // Ctrl+S saves to the database; Ctrl+Shift+S is File → Save As (export). Esc leaves focus mode.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (e.shiftKey) setExportModalOpen(true);
        else void saveCurrentSection();
      } else if (e.key === 'Escape' && useAppStore.getState().focusMode) {
        toggleFocusMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [saveCurrentSection, setExportModalOpen, toggleFocusMode]);

  if (!activeBook) return null;

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-[#ece7df]">
      {leftSidebarOpen && !focusMode && (
        <aside className="h-full w-[224px] shrink-0 overflow-hidden border-r border-line bg-panel/90">
          <ManuscriptTree />
        </aside>
      )}
      <section className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-[#f5f1ea]">
        <TiptapEditor />
      </section>
      {rightSidebarOpen && !focusMode && (
        <aside className="h-full w-[268px] shrink-0 overflow-hidden border-l border-line bg-panel/90">
          <ContextSidebar />
        </aside>
      )}
    </div>
  );
};
