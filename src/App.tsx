import React, { useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useAppStore } from './stores/useAppStore';
import { LibraryView } from './features/library/LibraryView';
import { WritingWorkspace } from './features/editor/WritingWorkspace';
import { TrackerView } from './features/tracker/TrackerView';
import { ExportModal } from './features/export/ExportModal';
import { SettingsModal } from './features/settings/SettingsModal';
import { NotesView } from './features/notes/NotesView';
import { JournalView } from './features/journal/JournalView';
import { WorldView } from './features/world/WorldView';
import { FormatView } from './features/format/FormatView';
import { AppShell } from './components/AppShell';
import { BrandMark } from './components/BrandMark';
import { Notices } from './components/Notices';
import { CommandPalette } from './components/CommandPalette';
import { GlobalSearch } from './components/GlobalSearch';
import { OnboardingDialog } from './components/OnboardingDialog';
import { RecoveryDialog } from './components/RecoveryDialog';
import { getDb, getSetting } from './services/db';
import { runAutoBackupIfDue } from './services/backup';
import { AppSettings } from './types';
import { APP_NAME } from './brand';

const CLOSE_ANYWAY_WINDOW_MS = 30000;

export const App: React.FC = () => {
  const currentView = useAppStore((s) => s.currentView);
  const activeBook = useAppStore((s) => s.activeBook);
  const theme = useAppStore((s) => s.settings.theme);

  const [isInitializing, setIsInitializing] = useState(true);
  const [startupError, setStartupError] = useState<string | null>(null);
  const blockedCloseAt = useRef(0);

  // Open the database, then load everything that depends on it.
  useEffect(() => {
    async function init() {
      const store = useAppStore.getState();
      try {
        await getDb();
        const saved = await getSetting<Partial<AppSettings> | null>('app_settings', null);
        const settings = saved ? { ...store.settings, ...saved } : store.settings;
        useAppStore.setState({ settings });
        await store.loadBooks();
        await store.loadRecoveryDrafts();
        const onboardingCompleted = await getSetting<boolean>('onboarding_completed', false);
        if (useAppStore.getState().books.length === 0 && !onboardingCompleted) store.setOnboardingOpen(true);
        await store.loadOpenSprint();
        if (settings.autoBackup) {
          runAutoBackupIfDue().catch((err) => store.notify('error', `Today's automatic backup failed. ${String(err)}`));
        }
      } catch (err) {
        setStartupError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsInitializing(false);
      }
    }
    void init();
  }, []);

  // Sprint time is derived from stored timestamps; this only refreshes the display.
  useEffect(() => {
    const timer = setInterval(() => useAppStore.getState().tickSprint(), 1000);
    return () => clearInterval(timer);
  }, []);

  // Save before the window closes. If that fails, keep the window open so the text is not lost.
  useEffect(() => {
    const pendingListener = getCurrentWindow().onCloseRequested(async (event) => {
      const store = useAppStore.getState();
      if (await store.flushPendingSave()) return;
      if (Date.now() - blockedCloseAt.current < CLOSE_ANYWAY_WINDOW_MS) return;
      blockedCloseAt.current = Date.now();
      event.preventDefault();
      store.notify('error', 'Your latest changes could not be saved, so the window stayed open. Closing again within 30 seconds will discard them.');
    });
    return () => {
      void pendingListener.then((unlisten) => unlisten());
    };
  }, []);

  // Light, dark, or follow Windows (and keep following it while the app runs).
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => root.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches));
    apply();
    if (theme !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    document.title = activeBook && currentView !== 'library' ? `${activeBook.title} — ${APP_NAME}` : APP_NAME;
  }, [activeBook, currentView]);

  if (isInitializing) {
    return (
      <div className="flex h-screen items-center justify-center ls-backdrop text-accent">
        <div className="space-y-4 text-center">
          <BrandMark size="lg" />
          <div className="mx-auto h-1 w-28 overflow-hidden rounded-full bg-raised">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-accent" />
          </div>
          <p className="text-xs text-muted">Opening your studio…</p>
        </div>
      </div>
    );
  }

  if (startupError) {
    return (
      <div className="flex h-screen items-center justify-center p-8 ls-backdrop text-ink">
        <div role="alert" className="max-w-md space-y-3">
          <BrandMark size="md" />
          <h1 className="text-lg font-bold text-danger">{APP_NAME} could not open your manuscripts</h1>
          <p className="text-sm text-muted">Your files have not been changed. Restart the app, and if this keeps happening, keep this message for support.</p>
          <p className="break-words font-mono text-xs select-text">{startupError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden font-sans select-none">
      <AppShell>
        {currentView === 'library' && <LibraryView />}
        {currentView === 'editor' && <WritingWorkspace />}
        {currentView === 'tracker' && <TrackerView />}
        {currentView === 'notes' && <NotesView />}
        {currentView === 'journal' && <JournalView />}
        {currentView === 'world' && <WorldView />}
        {currentView === 'format' && <FormatView />}
        {currentView === 'export' && <ExportModal />}
        {currentView === 'settings' && <SettingsModal />}
      </AppShell>

      <Notices />
      <CommandPalette />
      <GlobalSearch />
      <OnboardingDialog />
      <RecoveryDialog />
    </div>
  );
};

export default App;
