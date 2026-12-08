import React from 'react';
import { House, PenLine, ChartNoAxesColumn, NotebookText, BookHeart, Layers, Palette, Upload, Settings } from 'lucide-react';
import { useAppStore, View } from '../stores/useAppStore';
import { TitleBar } from './TitleBar';

interface NavItem {
  view: View;
  label: string;
  icon: React.ElementType;
  /** Needs an open book; with none open, the most recent book is opened first. */
  needsBook: boolean;
}

const NAV: NavItem[] = [
  { view: 'library', label: 'Library', icon: House, needsBook: false },
  { view: 'editor', label: 'Writing Studio', icon: PenLine, needsBook: true },
  { view: 'tracker', label: 'Tracker', icon: ChartNoAxesColumn, needsBook: false },
  { view: 'notes', label: 'Notes', icon: NotebookText, needsBook: true },
  { view: 'journal', label: 'Journal', icon: BookHeart, needsBook: false },
  { view: 'world', label: 'World-building', icon: Layers, needsBook: true },
  { view: 'format', label: 'Format & Preview', icon: Palette, needsBook: true },
  { view: 'export', label: 'Export', icon: Upload, needsBook: true },
];

const VIEW_TITLE: Record<View, string> = {
  library: '',
  editor: 'Writing Studio',
  tracker: 'Writing Tracker',
  notes: 'Notes',
  journal: 'Journal',
  world: 'World-building',
  format: 'Format & Preview',
  export: 'Export',
  settings: 'Studio Preferences',
};

export async function openView(view: View): Promise<void> {
  const store = useAppStore.getState();
  const item = NAV.find((n) => n.view === view);
  if (item?.needsBook && !store.activeBook) {
    const recent = [...store.books].sort((a, b) => (b.last_opened_at ?? b.updated_at).localeCompare(a.last_opened_at ?? a.updated_at))[0];
    if (!recent) {
      await store.setCurrentView('library');
      store.setNewBookModalOpen(true);
      return;
    }
    await store.selectBook(recent);
  }
  await useAppStore.getState().setCurrentView(view);
}

/** Window frame for every screen: title bar, navigation, and the screen itself. */
export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const currentView = useAppStore((s) => s.currentView);
  const activeBook = useAppStore((s) => s.activeBook);
  const focusMode = useAppStore((s) => s.focusMode);
  const expanded = currentView === 'library';
  const hideNav = focusMode && currentView === 'editor';

  const context = VIEW_TITLE[currentView];
  const title = context && activeBook && currentView !== 'tracker' && currentView !== 'settings' && currentView !== 'journal' ? `${context} — ${activeBook.title}` : context;

  const item = (nav: NavItem | { view: View; label: string; icon: React.ElementType }) => {
    const active = currentView === nav.view;
    const Icon = nav.icon;
    return (
      <button
        key={nav.view}
        type="button"
        onClick={() => void openView(nav.view)}
        aria-current={active ? 'page' : undefined}
        aria-label={nav.label}
        title={expanded ? undefined : nav.label}
        className={`group flex items-center rounded-lg transition-colors ${
          expanded ? 'h-10 w-full gap-3 px-3 text-[13px]' : 'h-9 w-9 justify-center'
        } ${active ? 'bg-accent-soft text-ink ring-1 ring-inset ring-accent/40' : 'text-muted hover:bg-hover hover:text-ink'}`}
      >
        <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-accent-ink' : ''}`} strokeWidth={1.7} />
        {expanded && <span className="truncate">{nav.label}</span>}
      </button>
    );
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden ls-backdrop text-ink">
      <TitleBar title={title} />
      <div className="flex min-h-0 flex-1">
        {!hideNav && (
          <nav aria-label="Main" className={`flex shrink-0 flex-col border-r border-line bg-panel/80 ${expanded ? 'w-[208px] px-3 py-4' : 'w-14 items-center px-2 py-3'}`}>
            <div className={`flex flex-col ${expanded ? 'gap-1' : 'gap-1.5'}`}>{NAV.map(item)}</div>
            <div className={`mt-auto flex flex-col ${expanded ? '' : 'items-center'}`}>
              {item({ view: 'settings', label: 'Settings', icon: Settings })}
            </div>
          </nav>
        )}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">{children}</main>
      </div>
    </div>
  );
};
