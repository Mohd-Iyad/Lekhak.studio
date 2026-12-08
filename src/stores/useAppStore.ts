import { create } from 'zustand';
import { Book, BookFormat, Section, Character, Location, Note, DailyStat, AppSettings, ContentVersion, WritingSession, JournalEntry, SectionRecoveryDraft } from '../types';
import { bookFormatKey, normalizeBookFormat } from '../services/bookFormat';
import * as db from '../services/db';
import { Autosave, JournalAutosave, PendingEdit } from '../services/autosave';
import { manuscriptOrder } from '../services/manuscriptOrder';
import { shouldSnapshot } from '../services/versioning';
import { pausedSeconds, sprintRemainingSeconds, sprintScheduledEnd } from '../services/sprint';
import { countWords } from '../utils/wordCount';

export interface Notice {
  id: number;
  kind: 'error' | 'info';
  message: string;
}

export type View = 'library' | 'editor' | 'tracker' | 'notes' | 'journal' | 'world' | 'format' | 'export' | 'settings';
type RightTab = 'notes' | 'characters' | 'locations' | 'stats' | 'history';

const SAVE_FAILED =
  'Your latest changes could not be saved. They are still in the editor and saving will be retried.';
const NOT_LEFT = 'Stayed on this chapter because your latest changes could not be saved.';

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const isEditable = (s: Section): boolean => s.type !== 'part';

interface AppState {
  currentView: View;
  /** Where Export and Settings return to when closed. */
  previousView: View;
  /** Formatting (theme, trim size, typography) of the open book. */
  bookFormat: BookFormat | null;
  books: Book[];
  activeBook: Book | null;
  sections: Section[];
  recoveryDrafts: SectionRecoveryDraft[];
  activeSection: Section | null;
  editorContent: string;
  /** Increments when stored text replaces what the open editor is showing. */
  editorReloadNonce: number;
  isSaving: 'idle' | 'saving' | 'saved' | 'error';
  journalSaveStatus: 'idle' | 'saving' | 'saved' | 'error';
  lastSavedAt: string | null;

  notices: Notice[];
  activeSprint: WritingSession | null;
  sprintNow: number;

  // UI states
  leftSidebarOpen: boolean;
  rightSidebarOpen: boolean;
  rightSidebarTab: RightTab;
  focusMode: boolean;
  isNewBookModalOpen: boolean;
  isGlobalSearchOpen: boolean;
  journalEntryTarget: string | null;
  isOnboardingOpen: boolean;

  // Secondary entities
  characters: Character[];
  locations: Location[];
  notes: Note[];
  dailyStats: DailyStat[];

  // Settings
  settings: AppSettings;

  // Actions
  setCurrentView: (view: View) => Promise<void>;
  loadBooks: () => Promise<void>;
  loadRecoveryDrafts: () => Promise<void>;
  recoverSectionDraft: (draft: SectionRecoveryDraft) => Promise<void>;
  discardSectionDraft: (draft: SectionRecoveryDraft) => Promise<void>;
  selectBook: (book: Book) => Promise<void>;
  loadSections: (bookId: string) => Promise<void>;
  selectSection: (section: Section) => Promise<boolean>;
  recordEdit: (sectionId: string, content: string) => void;
  recordJournalEdit: (entry: JournalEntry) => void;
  flushPendingSave: () => Promise<boolean>;
  flushJournalPending: () => Promise<boolean>;
  saveCurrentSection: () => Promise<void>;
  restoreVersion: (version: ContentVersion) => Promise<void>;

  notify: (kind: Notice['kind'], message: string) => void;
  dismissNotice: (id: number) => void;

  loadOpenSprint: () => Promise<void>;
  startSprint: (minutes: number) => Promise<void>;
  toggleSprintPause: () => Promise<void>;
  cancelSprint: () => Promise<void>;
  tickSprint: () => void;

  // Sidebar & modal toggles
  toggleLeftSidebar: () => void;
  toggleRightSidebar: () => void;
  setRightSidebarTab: (tab: RightTab) => void;
  toggleFocusMode: () => void;
  setExportModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  setNewBookModalOpen: (open: boolean) => void;
  setGlobalSearchOpen: (open: boolean) => void;
  setJournalEntryTarget: (entryId: string | null) => void;
  setOnboardingOpen: (open: boolean) => void;

  // Secondary entity loaders
  loadSecondaryEntities: (bookId: string) => Promise<void>;
  loadDailyStats: (bookId?: string) => Promise<void>;
  updateSettings: (newSettings: Partial<AppSettings>) => Promise<void>;
  loadBookFormat: (bookId: string) => Promise<void>;
  updateBookFormat: (changes: Partial<BookFormat>) => Promise<void>;
  /** Replaces a book record in memory after it was saved (title, cover, goals). */
  refreshBook: (bookId: string) => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => {
  let nextNoticeId = 1;
  let selectionRequest = 0;
  let sprintEnding = false;
  const lastSnapshotAt = new Map<string, number>();

  const notify = (kind: Notice['kind'], message: string): void => {
    set((state) =>
      state.notices.some((n) => n.message === message)
        ? state
        : { notices: [...state.notices, { id: nextNoticeId++, kind, message }] }
    );
  };

  // Keeps the text about to be overwritten. History must never block the save itself.
  const snapshotIfDue = async (before: Section, wordsAfter: number): Promise<void> => {
    const now = Date.now();
    if (!shouldSnapshot(lastSnapshotAt.get(before.id), now, before.word_count || 0, wordsAfter)) return;
    try {
      await db.createVersion(before.id, before.content, before.word_count);
      lastSnapshotAt.set(before.id, now);
    } catch (error) {
      notify('error', `A history snapshot could not be stored. Your text is still being saved. ${errorText(error)}`);
    }
  };

  const persistEdit = async (edit: PendingEdit): Promise<void> => {
    const before = get().sections.find((s) => s.id === edit.sectionId);
    if (before && before.content === edit.content) return;

    const words = countWords(edit.content);
    if (before) await snapshotIfDue(before, words);
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(before?.updated_at ?? '') + 1)).toISOString();
    await db.updateSection(edit.sectionId, { content: edit.content, word_count: words }, updatedAt);

    set((state) => ({
      sections: state.sections.map((s) => (s.id === edit.sectionId ? { ...s, content: edit.content, word_count: words, updated_at: updatedAt } : s)),
      activeSection:
        state.activeSection?.id === edit.sectionId
          ? { ...state.activeSection, content: edit.content, word_count: words, updated_at: updatedAt }
          : state.activeSection,
      lastSavedAt: new Date().toISOString(),
    }));

    const delta = words - (before?.word_count ?? 0);
    if (delta !== 0) {
      try {
        await db.recordWordDelta(edit.bookId, delta);
        await get().loadDailyStats(edit.bookId);
      } catch (error) {
        notify('error', `Your text was saved, but today's word count could not be updated. ${errorText(error)}`);
      }
    }
  };

  const autosave = new Autosave({
    persist: persistEdit,
    delayMs: () => (get().settings.autosaveIntervalSeconds || 2) * 1000,
    onSaved: () =>
      set((state) => ({
        isSaving: 'saved',
        notices: state.notices.filter((n) => n.message !== SAVE_FAILED),
      })),
    onFailed: () => {
      set({ isSaving: 'error' });
      notify('error', SAVE_FAILED);
    },
  });

  // A fast, independent SQLite draft narrows the crash window while canonical
  // manuscript autosave keeps its configured two-second idle delay.
  const recoveryAutosave = new Autosave({
    persist: async (edit) => {
      const section = get().sections.find((candidate) => candidate.id === edit.sectionId);
      if (!section) return;
      await db.saveSectionRecoveryDraft({
        sectionId: edit.sectionId,
        bookId: edit.bookId,
        content: edit.content,
        baseUpdatedAt: edit.baseUpdatedAt ?? section.updated_at,
      });
    },
    delayMs: () => 150,
    maxWaitMs: () => 750,
    onSaved: () => undefined,
    onFailed: (error) => notify('error', `A temporary recovery copy could not be updated. The regular autosave is still scheduled. ${errorText(error)}`),
  });

  const journalAutosave = new JournalAutosave({
    persist: async (edit) => { await db.saveJournalEntry(edit); },
    onSaved: () => set({ journalSaveStatus: 'saved' }),
    onFailed: (error) => {
      set({ journalSaveStatus: 'error' });
      notify('error', `Your journal entry could not be saved. It remains open and saving will be retried. ${errorText(error)}`);
    },
  });

  const endSprint = async (sprint: WritingSession, endedAt: Date, completed: boolean): Promise<void> => {
    if (sprintEnding) return;
    sprintEnding = true;
    try {
      await autosave.flush();
      const wordsEnd = sprint.book_id ? await db.getBookWordCount(sprint.book_id) : sprint.words_start;
      const added = wordsEnd - sprint.words_start;
      const worked = Math.max(0, Math.round((endedAt.getTime() - Date.parse(sprint.started_at)) / 1000 - pausedSeconds(sprint, endedAt.getTime())));
      await db.endSprintSession(sprint.id, endedAt.toISOString(), worked, wordsEnd, added);
      set({ activeSprint: null });
      if (completed) notify('info', `Sprint complete. Words added: ${Math.max(0, added).toLocaleString()}.`);
    } catch (error) {
      notify('error', `The sprint could not be recorded. ${errorText(error)}`);
    } finally {
      sprintEnding = false;
    }
  };

  return {
    currentView: 'library',
    previousView: 'library',
    bookFormat: null,
    books: [],
    activeBook: null,
    sections: [],
    recoveryDrafts: [],
    activeSection: null,
    editorContent: '',
    editorReloadNonce: 0,
    isSaving: 'idle',
    journalSaveStatus: 'idle',
    lastSavedAt: null,

    notices: [],
    activeSprint: null,
    sprintNow: Date.now(),

    leftSidebarOpen: true,
    rightSidebarOpen: true,
    rightSidebarTab: 'notes',
    focusMode: false,
    isNewBookModalOpen: false,
    isGlobalSearchOpen: false,
    journalEntryTarget: null,
    isOnboardingOpen: false,

    characters: [],
    locations: [],
    notes: [],
    dailyStats: [],

    settings: {
      // New installs open in the dark studio of the reference design; saved choices win.
      theme: 'dark',
      editorFont: 'serif',
      editorFontSize: 18,
      editorLineHeight: 1.8,
      editorWidth: 780,
      defaultDailyGoal: 1000,
      defaultBookTarget: 80000,
      defaultPaperTheme: 'classic-white',
      autosaveIntervalSeconds: 2,
      autoBackup: true,
      smartTypography: true,
    },

    setCurrentView: async (view) => {
      const from = get().currentView;
      if (from === view) return;
      if (from === 'editor' && !(await autosave.flush())) {
        notify('error', NOT_LEFT);
        return;
      }
      if (from === 'journal' && !(await journalAutosave.flush())) {
        notify('error', 'Stayed on the journal because your latest entry could not be saved.');
        return;
      }
      const transient = from === 'export' || from === 'settings';
      set({ currentView: view, previousView: transient ? get().previousView : from });
    },

    loadBooks: async () => {
      try {
        set({ books: await db.getAllBooks() });
      } catch (error) {
        notify('error', `Your manuscripts could not be loaded. ${errorText(error)}`);
      }
    },

    loadRecoveryDrafts: async () => {
      try {
        set({ recoveryDrafts: await db.getSectionRecoveryDrafts() });
      } catch (error) {
        notify('error', `Unsaved writing could not be checked for recovery. ${errorText(error)}`);
      }
    },

    recoverSectionDraft: async (draft) => {
      const book = get().books.find((candidate) => candidate.id === draft.book_id);
      if (!book) {
        notify('error', `“${draft.book_title}” is unavailable, so its recovery copy could not be opened.`);
        return;
      }
      try {
        await get().selectBook(book);
        const section = get().sections.find((candidate) => candidate.id === draft.section_id);
        if (!section) throw new Error('The chapter or section no longer exists.');
        const words = countWords(draft.content);
        const updatedAt = new Date(Math.max(Date.now(), Date.parse(section.updated_at) + 1)).toISOString();
        await db.updateSection(section.id, { content: draft.content, word_count: words }, updatedAt);
        await db.deleteSectionRecoveryDraft(section.id);
        const recovered = { ...section, content: draft.content, word_count: words, updated_at: updatedAt };
        set((state) => ({
          currentView: 'editor',
          activeSection: recovered,
          editorContent: draft.content,
          editorReloadNonce: state.editorReloadNonce + 1,
          sections: state.sections.map((candidate) => candidate.id === section.id ? recovered : candidate),
          recoveryDrafts: state.recoveryDrafts.filter((candidate) => candidate.section_id !== section.id),
          isSaving: 'saved',
          lastSavedAt: updatedAt,
        }));
        const delta = words - section.word_count;
        if (delta !== 0) {
          try {
            await db.recordWordDelta(book.id, delta);
            await get().loadDailyStats(book.id);
          } catch (error) {
            notify('error', `The recovered text was saved, but today's word count could not be updated. ${errorText(error)}`);
          }
        }
        notify('info', `Recovered the latest writing in “${section.title}”.`);
      } catch (error) {
        notify('error', `That recovery copy could not be restored. ${errorText(error)}`);
      }
    },

    discardSectionDraft: async (draft) => {
      try {
        await db.deleteSectionRecoveryDraft(draft.section_id);
        set((state) => ({ recoveryDrafts: state.recoveryDrafts.filter((candidate) => candidate.section_id !== draft.section_id) }));
      } catch (error) {
        notify('error', `That recovery copy could not be discarded. ${errorText(error)}`);
      }
    },

    selectBook: async (book: Book) => {
      if (!(await autosave.flush())) {
        notify('error', NOT_LEFT);
        return;
      }
      try {
        set({ activeBook: book, activeSection: null, sections: [], bookFormat: null, currentView: 'editor', previousView: get().currentView });
        await db.updateBook(book.id, { last_opened_at: new Date().toISOString() });
        await get().loadSections(book.id);
        await get().loadSecondaryEntities(book.id);
        await get().loadDailyStats(book.id);
        await get().loadBookFormat(book.id);
      } catch (error) {
        notify('error', `This manuscript could not be opened. ${errorText(error)}`);
      }
    },

    loadSections: async (bookId: string) => {
      await autosave.flush();
      try {
        const sections = await db.getSectionsByBook(bookId);
        const open = get().activeSection;
        const stillPresent = open ? sections.find((s) => s.id === open.id) : undefined;
        if (stillPresent) {
          set({ sections, activeSection: stillPresent });
          return;
        }
        const first = manuscriptOrder(sections).find(isEditable) ?? null;
        set({ sections, activeSection: first, editorContent: first?.content ?? '', isSaving: 'idle' });
      } catch (error) {
        notify('error', `The manuscript outline could not be loaded. ${errorText(error)}`);
      }
    },

    selectSection: async (section: Section) => {
      if (!isEditable(section)) return false;
      const request = ++selectionRequest;
      const saved = await autosave.flush();
      // A later click wins; its own flush has covered anything typed since.
      if (request !== selectionRequest) return false;
      if (!saved) {
        notify('error', NOT_LEFT);
        return false;
      }
      const current = get().sections.find((s) => s.id === section.id) ?? section;
      set({ activeSection: current, editorContent: current.content || '', isSaving: 'idle' });
      return true;
    },

    recordEdit: (sectionId: string, content: string) => {
      const state = get();
      const bookId = state.activeBook?.id;
      const section = state.sections.find((candidate) => candidate.id === sectionId);
      if (!bookId || !section) return;
      set({ editorContent: content, isSaving: 'saving' });
      autosave.edit({ bookId, sectionId, content });
      recoveryAutosave.edit({ bookId, sectionId, content, baseUpdatedAt: section.updated_at });
    },

    recordJournalEdit: (entry) => {
      set({ journalSaveStatus: 'saving' });
      journalAutosave.edit({ id: entry.id, entry_date: entry.entry_date, title: entry.title, content: entry.content });
    },

    flushPendingSave: async () => {
      const [manuscriptSaved, journalSaved] = await Promise.all([autosave.flush(), journalAutosave.flush()]);
      return manuscriptSaved && journalSaved;
    },
    flushJournalPending: () => journalAutosave.flush(),

    saveCurrentSection: async () => {
      if (await autosave.flush()) set({ isSaving: 'saved' });
    },

    restoreVersion: async (version: ContentVersion) => {
      const current = get().activeSection;
      if (!current || current.id !== version.section_id) return;
      if (!(await autosave.flush())) {
        notify('error', NOT_LEFT);
        return;
      }
      try {
        const latest = get().activeSection ?? current;
        await db.createVersion(latest.id, latest.content, latest.word_count);
        await db.updateSection(latest.id, { content: version.content, word_count: version.word_count });
        const restored = { content: version.content, word_count: version.word_count };
        set((state) => ({
          sections: state.sections.map((s) => (s.id === latest.id ? { ...s, ...restored } : s)),
          activeSection: { ...latest, ...restored },
          editorContent: version.content,
          editorReloadNonce: state.editorReloadNonce + 1,
          isSaving: 'saved',
        }));
        notify('info', 'Earlier version restored. The text it replaced was kept in History.');
      } catch (error) {
        notify('error', `That version could not be restored. Your current text is unchanged. ${errorText(error)}`);
      }
    },

    notify,
    dismissNotice: (id) => set((state) => ({ notices: state.notices.filter((n) => n.id !== id) })),

    loadOpenSprint: async () => {
      try {
        const sprint = await db.getOpenSprintSession();
        set({ activeSprint: sprint, sprintNow: Date.now() });
        if (sprint) get().tickSprint();
      } catch (error) {
        notify('error', `The running sprint could not be loaded. ${errorText(error)}`);
      }
    },

    startSprint: async (minutes: number) => {
      if (get().activeSprint) return;
      try {
        await autosave.flush();
        const book = get().activeBook;
        const words = book ? await db.getBookWordCount(book.id) : 0;
        const sprint = await db.startSprintSession(book?.id ?? null, minutes, words);
        set({ activeSprint: sprint, sprintNow: Date.now() });
      } catch (error) {
        notify('error', `The sprint could not be started. ${errorText(error)}`);
      }
    },

    toggleSprintPause: async () => {
      const sprint = get().activeSprint;
      if (!sprint) return;
      try {
        const nowMs = Date.now();
        const paused_at = sprint.paused_at ? null : new Date(nowMs).toISOString();
        const paused_seconds = sprint.paused_at ? Math.round(pausedSeconds(sprint, nowMs)) : sprint.paused_seconds;
        await db.setSprintPause(sprint.id, paused_at, paused_seconds);
        set({ activeSprint: { ...sprint, paused_at, paused_seconds }, sprintNow: nowMs });
      } catch (error) {
        notify('error', `The sprint could not be updated. ${errorText(error)}`);
      }
    },

    cancelSprint: async () => {
      const sprint = get().activeSprint;
      if (sprint) await endSprint(sprint, new Date(), false);
    },

    tickSprint: () => {
      const nowMs = Date.now();
      set({ sprintNow: nowMs });
      const sprint = get().activeSprint;
      if (sprint && !sprint.paused_at && sprintRemainingSeconds(sprint, nowMs) === 0) {
        void endSprint(sprint, sprintScheduledEnd(sprint), true);
      }
    },

    toggleLeftSidebar: () => set((state) => ({ leftSidebarOpen: !state.leftSidebarOpen })),
    toggleRightSidebar: () => set((state) => ({ rightSidebarOpen: !state.rightSidebarOpen })),
    setRightSidebarTab: (tab) => set({ rightSidebarTab: tab, rightSidebarOpen: true }),
    toggleFocusMode: () => set((state) => ({ focusMode: !state.focusMode })),
    // Export and Settings are full screens in the reference design; these keep the older names working.
    setExportModalOpen: (open) => {
      if (open && !get().activeBook) return;
      void get().setCurrentView(open ? 'export' : get().previousView);
    },
    setSettingsModalOpen: (open) => {
      void get().setCurrentView(open ? 'settings' : get().previousView);
    },
    setNewBookModalOpen: (open) => set({ isNewBookModalOpen: open }),
    setGlobalSearchOpen: (open) => set({ isGlobalSearchOpen: open }),
    setJournalEntryTarget: (entryId) => set({ journalEntryTarget: entryId }),
    setOnboardingOpen: (open) => set({ isOnboardingOpen: open }),

    loadSecondaryEntities: async (bookId: string) => {
      try {
        const [characters, locations, notes] = await Promise.all([
          db.getCharactersByBook(bookId),
          db.getLocationsByBook(bookId),
          db.getNotesByBook(bookId),
        ]);
        set({ characters, locations, notes });
      } catch (error) {
        notify('error', `Notes, characters or places could not be loaded. ${errorText(error)}`);
      }
    },

    loadDailyStats: async (bookId?: string) => {
      try {
        set({ dailyStats: await db.getDailyStats(bookId) });
      } catch (error) {
        notify('error', `Writing statistics could not be loaded. ${errorText(error)}`);
      }
    },

    loadBookFormat: async (bookId: string) => {
      try {
        const stored = await db.getSetting<Partial<BookFormat> | null>(bookFormatKey(bookId), null);
        if (get().activeBook?.id === bookId) set({ bookFormat: normalizeBookFormat(stored) });
      } catch (error) {
        set({ bookFormat: normalizeBookFormat(null) });
        notify('error', `This book's formatting could not be loaded, so defaults are shown. ${errorText(error)}`);
      }
    },

    updateBookFormat: async (changes: Partial<BookFormat>) => {
      const book = get().activeBook;
      if (!book) return;
      const updated = normalizeBookFormat({ ...(get().bookFormat ?? {}), ...changes });
      set({ bookFormat: updated });
      try {
        await db.setSetting(bookFormatKey(book.id), updated);
      } catch (error) {
        notify('error', `The book formatting could not be saved. ${errorText(error)}`);
      }
    },

    refreshBook: async (bookId: string) => {
      try {
        const book = await db.getBookById(bookId);
        if (!book) return;
        set((state) => ({
          books: state.books.map((b) => (b.id === bookId ? book : b)),
          activeBook: state.activeBook?.id === bookId ? book : state.activeBook,
        }));
      } catch (error) {
        notify('error', `The book details could not be reloaded. ${errorText(error)}`);
      }
    },

    updateSettings: async (newSettings: Partial<AppSettings>) => {
      const updated = { ...get().settings, ...newSettings };
      set({ settings: updated });
      try {
        await db.setSetting('app_settings', updated);
      } catch (error) {
        notify('error', `Your preferences could not be saved. ${errorText(error)}`);
      }
    },
  };
});
