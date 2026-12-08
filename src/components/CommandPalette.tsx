import React, { useEffect, useMemo, useState } from 'react';
import { House, ChartNoAxesColumn, PenLine, Upload, Settings, Save, Search, Palette, NotebookText, BookHeart, Layers, Plus, Eye } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { openView } from './AppShell';
import { useDialogFocus } from '../hooks/useDialogFocus';

type Command = { id: string; label: string; hint: string; run: () => void; icon: React.ElementType };

export const CommandPalette: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const dialogRef = useDialogFocus(open, () => setOpen(false));
  const activeBook = useAppStore((state) => state.activeBook);
  const focusMode = useAppStore((state) => state.focusMode);
  const setCurrentView = useAppStore((state) => state.setCurrentView);
  const saveCurrentSection = useAppStore((state) => state.saveCurrentSection);
  const toggleFocusMode = useAppStore((state) => state.toggleFocusMode);
  const setNewBookModalOpen = useAppStore((state) => state.setNewBookModalOpen);

  useEffect(() => {
    const createBook = () => {
      void (async () => {
        await setCurrentView('library');
        if (useAppStore.getState().currentView === 'library') setNewBookModalOpen(true);
      })();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuery('');
        setCursor(0);
        setOpen(true);
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setOpen(false);
        useAppStore.getState().setGlobalSearchOpen(true);
      } else if (mod && !event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        setOpen(false);
        createBook();
      } else if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCurrentView, setNewBookModalOpen]);

  const commands: Command[] = useMemo(() => [
    { id: 'library', label: 'Open Library', hint: 'Navigate', icon: House, run: () => void openView('library') },
    { id: 'create-book', label: 'Create Book', hint: 'New manuscript', icon: Plus, run: () => {
      void (async () => {
        await setCurrentView('library');
        if (useAppStore.getState().currentView === 'library') setNewBookModalOpen(true);
      })();
    } },
    { id: 'tracker', label: 'Open Tracker', hint: 'Navigate', icon: ChartNoAxesColumn, run: () => void openView('tracker') },
    { id: 'journal', label: 'Open Journal', hint: 'Private daily entries', icon: BookHeart, run: () => void openView('journal') },
    ...(activeBook ? [
      { id: 'writing', label: 'Open Writing Studio', hint: activeBook.title, icon: PenLine, run: () => void openView('editor') },
      { id: 'format', label: 'Format & Preview', hint: 'Themes, trim size, previewer', icon: Palette, run: () => void openView('format') },
      { id: 'notes', label: 'Open Notes', hint: activeBook.title, icon: NotebookText, run: () => void openView('notes') },
      { id: 'world', label: 'Open World-building', hint: 'Cast and locations', icon: Layers, run: () => void openView('world') },
      { id: 'export', label: 'Export manuscript', hint: 'PDF, DOCX or EPUB', icon: Upload, run: () => void openView('export') },
      { id: 'save', label: 'Save current chapter', hint: 'Ctrl+S', icon: Save, run: () => void saveCurrentSection() },
      { id: 'focus', label: focusMode ? 'Exit Focus Mode' : 'Enter Focus Mode', hint: 'Toggle', icon: Eye, run: () => toggleFocusMode() },
    ] : []),
    { id: 'settings', label: 'Open Settings', hint: 'Preferences and backup', icon: Settings, run: () => void openView('settings') },
    { id: 'global-search', label: 'Search all content', hint: 'Books, chapters, notes, characters, locations', icon: Search, run: () => useAppStore.getState().setGlobalSearchOpen(true) },
  ], [activeBook, focusMode, setCurrentView, setNewBookModalOpen, saveCurrentSection, toggleFocusMode]);

  const filtered = useMemo(
    () => commands.filter((command) => `${command.label} ${command.hint}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())),
    [commands, query]
  );

  if (!open) return null;

  const run = (command: Command) => {
    setOpen(false);
    command.run();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/55 p-4 pt-[14vh] backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-label="Command palette" tabIndex={-1} className="ls-modal w-full max-w-xl overflow-hidden">
        <label className="flex items-center gap-3 border-b border-line px-4">
          <Search className="h-4 w-4 text-faint" />
          <input
            data-dialog-initial-focus
            value={query}
            onChange={(event) => { setQuery(event.target.value); setCursor(0); }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setCursor((c) => Math.min(filtered.length - 1, c + 1)); }
              if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
              if (event.key === 'Enter' && filtered[cursor]) { event.preventDefault(); run(filtered[cursor]); }
            }}
            placeholder="Search commands…"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
            aria-label="Search commands"
          />
          <kbd className="ls-kbd">ESC</kbd>
        </label>
        <div className="max-h-[50vh] overflow-y-auto p-1.5">
          {filtered.length ? filtered.map((command, index) => (
            <button
              key={command.id}
              type="button"
              onMouseEnter={() => setCursor(index)}
              onClick={() => run(command)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left ${index === cursor ? 'bg-hover' : ''}`}
            >
              <command.icon className="h-4 w-4 text-accent" />
              <span className="flex-1 text-[13px]">{command.label}</span>
              <span className="text-xs text-faint">{command.hint}</span>
            </button>
          )) : <p className="px-3 py-8 text-center text-sm text-muted">No matching commands.</p>}
        </div>
        <footer className="border-t border-line px-4 py-2 text-[11px] text-faint">↑ ↓ to choose · Enter to run · Ctrl+K</footer>
      </section>
    </div>
  );
};
