import { beforeEach, describe, expect, it, vi } from 'vitest';
import { failWhen, rawQuery, resetDatabase } from './helpers/fakeSql';
import type { Section } from '../../src/types';

vi.mock('@tauri-apps/plugin-sql', async () => ({ default: (await import('./helpers/fakeSql')).default }));

type Store = typeof import('../../src/stores/useAppStore').useAppStore;
type Db = typeof import('../../src/services/db');

let store: Store;
let db: Db;

const doc = (...paragraphs: string[]) =>
  JSON.stringify({ type: 'doc', content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });

const stored = (id: string) => rawQuery<Section>(`SELECT * FROM sections WHERE id = '${id}'`)[0];

/** Simulates quitting and relaunching: all in-memory state is lost, the database stays. */
async function restartApp(): Promise<void> {
  vi.resetModules();
  store = (await import('../../src/stores/useAppStore')).useAppStore;
  db = await import('../../src/services/db');
}

async function openBook(chapters = 3) {
  const book = await db.createBook({ title: 'Book' });
  const part = (await db.getSectionsByBook(book.id)).find((s) => s.type === 'part')!;
  for (let i = 2; i <= chapters; i++) {
    await db.createSection({ book_id: book.id, parent_id: part.id, type: 'chapter', title: `Chapter ${i}`, sort_order: i });
  }
  await store.getState().selectBook(book);
  return { book, list: store.getState().sections.filter((s) => s.type === 'chapter') };
}

beforeEach(async () => {
  resetDatabase();
  await restartApp();
});

describe('getting started guide', () => {
  it('opens and dismisses the onboarding dialog through application state', () => {
    expect(store.getState().isOnboardingOpen).toBe(false);
    store.getState().setOnboardingOpen(true);
    expect(store.getState().isOnboardingOpen).toBe(true);
    store.getState().setOnboardingOpen(false);
    expect(store.getState().isOnboardingOpen).toBe(false);
  });
});

describe('saving before navigation', () => {
  it('keeps text typed immediately before switching chapters', async () => {
    const { list } = await openBook();
    store.getState().recordEdit(list[0].id, doc('typed just now'));
    expect(await store.getState().selectSection(list[1])).toBe(true);
    expect(stored(list[0].id).content).toBe(doc('typed just now'));
    expect(store.getState().activeSection?.id).toBe(list[1].id);
  });

  it('survives rapid switching across several chapters', async () => {
    const { list } = await openBook(4);
    store.getState().recordEdit(list[0].id, doc('first chapter text'));
    const clicks = [store.getState().selectSection(list[1]), store.getState().selectSection(list[2]), store.getState().selectSection(list[3])];
    await Promise.all(clicks);
    expect(stored(list[0].id).content).toBe(doc('first chapter text'));
    expect(store.getState().activeSection?.id).toBe(list[3].id);
  });

  it('never writes one chapter over another', async () => {
    const { list } = await openBook();
    store.getState().recordEdit(list[0].id, doc('alpha'));
    await store.getState().selectSection(list[1]);
    store.getState().recordEdit(list[1].id, doc('beta'));
    await store.getState().selectSection(list[0]);
    expect(stored(list[0].id).content).toBe(doc('alpha'));
    expect(stored(list[1].id).content).toBe(doc('beta'));
    expect(store.getState().activeSection?.content).toBe(doc('alpha'));
  });

  it('stays on the chapter and tells the writer when saving fails', async () => {
    const { list } = await openBook();
    failWhen((sql) => sql.startsWith('UPDATE sections'));
    store.getState().recordEdit(list[0].id, doc('unsaved'));
    expect(await store.getState().selectSection(list[1])).toBe(false);
    expect(store.getState().activeSection?.id).toBe(list[0].id);
    expect(store.getState().isSaving).toBe('error');
    expect(store.getState().notices.some((n) => n.kind === 'error')).toBe(true);

    failWhen(null);
    expect(await store.getState().flushPendingSave()).toBe(true);
    expect(stored(list[0].id).content).toBe(doc('unsaved'));
  });

  it('flushes before leaving the editor view', async () => {
    const { list } = await openBook();
    store.getState().recordEdit(list[0].id, doc('leaving'));
    await store.getState().setCurrentView('tracker');
    expect(store.getState().currentView).toBe('tracker');
    expect(stored(list[0].id).content).toBe(doc('leaving'));
  });

  it('does not leave the editor when the save fails', async () => {
    const { list } = await openBook();
    failWhen((sql) => sql.startsWith('UPDATE sections'));
    store.getState().recordEdit(list[0].id, doc('leaving'));
    await store.getState().setCurrentView('library');
    expect(store.getState().currentView).toBe('editor');
  });

  it('persists text across an app restart', async () => {
    const { book, list } = await openBook();
    store.getState().recordEdit(list[0].id, doc('still here'));
    await store.getState().flushPendingSave();
    await restartApp();
    await store.getState().selectBook((await db.getBookById(book.id))!);
    expect(store.getState().activeSection?.content).toBe(doc('still here'));
  });

  it('keeps the writer on the same chapter after a tree change', async () => {
    const { book, list } = await openBook();
    await store.getState().selectSection(list[2]);
    await db.updateSection(list[0].id, { title: 'Renamed' });
    await store.getState().loadSections(book.id);
    expect(store.getState().activeSection?.id).toBe(list[2].id);
  });

  it('does not open a part for editing', async () => {
    await openBook();
    const part = store.getState().sections.find((s) => s.type === 'part')!;
    expect(await store.getState().selectSection(part)).toBe(false);
  });
});

describe('word counting through saves', () => {
  it('counts a partly bolded word as one word', async () => {
    const { list } = await openBook();
    const content = JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'un' }, { type: 'text', marks: [{ type: 'bold' }], text: 'believable' }] }],
    });
    store.getState().recordEdit(list[0].id, content);
    await store.getState().flushPendingSave();
    expect(stored(list[0].id).word_count).toBe(1);
  });

  it('gives no net credit for deleting and retyping', async () => {
    const { list } = await openBook();
    const state = store.getState();
    state.recordEdit(list[0].id, doc('one two three'));
    await state.flushPendingSave();
    state.recordEdit(list[0].id, doc('one'));
    await state.flushPendingSave();
    state.recordEdit(list[0].id, doc('one two three'));
    await state.flushPendingSave();
    const [row] = rawQuery<{ net_words: number }>('SELECT net_words FROM daily_stats');
    expect(row.net_words).toBe(3);
  });
});

describe('version history', () => {
  it('snapshots the previous text and restores it, keeping the replaced text', async () => {
    const { list } = await openBook();
    const state = store.getState();
    state.recordEdit(list[0].id, doc('original draft'));
    await state.flushPendingSave();
    state.recordEdit(list[0].id, doc('rewritten draft here'));
    await state.flushPendingSave();

    const [version] = await db.getVersions(list[0].id);
    expect(version.content).toBe(doc('original draft'));

    const statsBefore = rawQuery('SELECT * FROM daily_stats');
    await state.restoreVersion(version);
    expect(stored(list[0].id).content).toBe(doc('original draft'));
    expect(store.getState().editorReloadNonce).toBe(1);
    expect((await db.getVersions(list[0].id)).map((v) => v.content)).toContain(doc('rewritten draft here'));
    expect(rawQuery('SELECT * FROM daily_stats')).toEqual(statsBefore);
  });
});

describe('per-book paper themes', () => {
  it('keeps paper themes independent when books are switched and after restart', async () => {
    const first = await db.createBook({ title: 'First Book' });
    const second = await db.createBook({ title: 'Second Book' });

    await store.getState().selectBook(first);
    await store.getState().updateBookFormat({ paperThemeId: 'coffee-paper' });
    await store.getState().selectBook(second);
    expect(store.getState().bookFormat?.paperThemeId).toBe('classic-white');

    await store.getState().updateBookFormat({ paperThemeId: 'midnight-ink' });
    await store.getState().selectBook(first);
    expect(store.getState().bookFormat?.paperThemeId).toBe('coffee-paper');

    await restartApp();
    await store.getState().selectBook((await db.getBookById(second.id))!);
    expect(store.getState().bookFormat?.paperThemeId).toBe('midnight-ink');
    await store.getState().selectBook((await db.getBookById(first.id))!);
    expect(store.getState().bookFormat?.paperThemeId).toBe('coffee-paper');
  });
});

describe('sprints', () => {
  it('summarizes completed sessions for all manuscripts and the selected book', async () => {
    const { book } = await openBook();
    const otherBook = await db.createBook({ title: 'Other book' });
    const first = await db.startSprintSession(book.id, 25, 0);
    const second = await db.startSprintSession(otherBook.id, 15, 0);
    const open = await db.startSprintSession(book.id, 15, 0);
    const zeroDuration = await db.startSprintSession(book.id, 15, 0);
    await db.endSprintSession(first.id, new Date().toISOString(), 125, 10, 10);
    await db.endSprintSession(second.id, new Date().toISOString(), 60, 5, 5);
    await db.endSprintSession(zeroDuration.id, new Date().toISOString(), 0, 0, 0);

    expect(await db.getCompletedSprintStats(book.id)).toEqual({ sessions: 1, durationSeconds: 125 });
    expect(await db.getCompletedSprintStats(otherBook.id)).toEqual({ sessions: 1, durationSeconds: 60 });
    expect(await db.getCompletedSprintStats()).toEqual({ sessions: 2, durationSeconds: 185 });
    expect((await db.getOpenSprintSession())?.id).toBe(open.id);
  });

  it('keeps running when the tracker screen is left', async () => {
    await openBook();
    await store.getState().startSprint(25);
    const id = store.getState().activeSprint?.id;
    await store.getState().setCurrentView('library');
    await store.getState().setCurrentView('tracker');
    expect(store.getState().activeSprint?.id).toBe(id);
  });

  it('resumes from its stored start time after an app restart', async () => {
    await openBook();
    await store.getState().startSprint(25);
    const id = store.getState().activeSprint?.id;
    const earlier = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    (await db.getDb()).execute('UPDATE writing_sessions SET started_at = $1', [earlier]);
    await restartApp();
    await store.getState().loadOpenSprint();
    expect(store.getState().activeSprint?.id).toBe(id);
    const { sprintRemainingSeconds } = await import('../../src/services/sprint');
    const remaining = sprintRemainingSeconds(store.getState().activeSprint!, Date.now());
    expect(remaining).toBeGreaterThan(14 * 60);
    expect(remaining).toBeLessThanOrEqual(15 * 60);
  });

  it('records a sprint that ended while the app was closed, at its real end time', async () => {
    await openBook();
    await store.getState().startSprint(15);
    const started = new Date(Date.now() - 60 * 60 * 1000);
    (await db.getDb()).execute('UPDATE writing_sessions SET started_at = $1', [started.toISOString()]);
    await restartApp();
    await store.getState().loadOpenSprint();
    await vi.waitFor(() => expect(store.getState().activeSprint).toBeNull());
    const [row] = rawQuery<{ ended_at: string; duration_seconds: number }>('SELECT ended_at, duration_seconds FROM writing_sessions');
    expect(Date.parse(row.ended_at)).toBe(started.getTime() + 15 * 60 * 1000);
    expect(row.duration_seconds).toBe(15 * 60);
  });

  it('records words added during the sprint', async () => {
    const { list } = await openBook();
    await store.getState().startSprint(25);
    store.getState().recordEdit(list[0].id, doc('four words right here'));
    await store.getState().cancelSprint();
    const [row] = rawQuery<{ words_added: number }>('SELECT words_added FROM writing_sessions');
    expect(row.words_added).toBe(4);
  });

  it('does not count paused time', async () => {
    await openBook();
    await store.getState().startSprint(25);
    await store.getState().toggleSprintPause();
    expect(store.getState().activeSprint?.paused_at).toBeTruthy();
    await store.getState().toggleSprintPause();
    expect(store.getState().activeSprint?.paused_at).toBeNull();
  });
});
