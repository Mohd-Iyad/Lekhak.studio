import { beforeEach, describe, expect, it, vi } from 'vitest';
import { failWhen, rawQuery, resetDatabase } from './helpers/fakeSql';

vi.mock('@tauri-apps/plugin-sql', async () => ({ default: (await import('./helpers/fakeSql')).default }));

import * as db from '../../src/services/db';

beforeEach(async () => {
  await db.closeDb().catch(() => undefined);
  resetDatabase();
});

const makeBook = (title = 'Novel') => db.createBook({ title });

describe('database initialization', () => {
  it('creates every table on a clean database', async () => {
    await db.getDb();
    const names = rawQuery<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
    for (const table of ['books', 'sections', 'writing_sessions', 'daily_stats', 'goals', 'characters', 'locations', 'notes', 'content_versions', 'settings', 'journal_entries', 'section_recovery_drafts']) {
      expect(names).toContain(table);
    }
  });

  it('enforces foreign keys', async () => {
    const database = await db.getDb();
    await expect(
      database.execute(`INSERT INTO sections (id, book_id, type, title, created_at, updated_at) VALUES ('x', 'missing', 'chapter', 't', 'n', 'n')`)
    ).rejects.toThrow();
  });

  it('retries opening after a failure instead of caching it', async () => {
    failWhen((sql) => sql.includes('journal_mode'));
    await expect(db.getDb()).rejects.toThrow();
    failWhen(null);
    await expect(db.getDb()).resolves.toBeDefined();
  });
});

describe('book CRUD', () => {
  it('creates a book with a part and an editable first chapter', async () => {
    const book = await makeBook();
    const sections = await db.getSectionsByBook(book.id);
    expect(sections.map((s) => s.type).sort()).toEqual(['chapter', 'part']);
    const chapter = sections.find((s) => s.type === 'chapter')!;
    expect(chapter.parent_id).toBe(sections.find((s) => s.type === 'part')!.id);
    // ProseMirror rejects empty text nodes, so stored content must not contain one.
    expect(chapter.content).not.toContain('"text":""');
  });

  it('removes the book if its chapters cannot be created', async () => {
    failWhen((sql) => sql.includes('INSERT INTO sections'));
    await expect(makeBook()).rejects.toThrow();
    failWhen(null);
    expect(await db.getAllBooks()).toHaveLength(0);
  });

  it('reads and updates a book', async () => {
    const book = await makeBook('Before');
    await db.updateBook(book.id, { title: 'After', daily_word_goal: 500 });
    const stored = await db.getBookById(book.id);
    expect(stored?.title).toBe('After');
    expect(stored?.daily_word_goal).toBe(500);
  });

  it('keeps a deleted book recoverable until it is purged', async () => {
    const book = await makeBook();
    await db.softDeleteBook(book.id);
    expect(await db.getAllBooks()).toHaveLength(0);
    expect((await db.getDeletedBooks()).map((b) => b.id)).toEqual([book.id]);
    expect(await db.getSectionsByBook(book.id)).toHaveLength(2);

    await db.restoreBook(book.id);
    expect((await db.getAllBooks()).map((b) => b.id)).toEqual([book.id]);
  });

  it('refuses to purge a book that is not in Trash', async () => {
    const book = await makeBook();
    await db.purgeBook(book.id);
    expect(await db.getBookById(book.id)).not.toBeNull();
  });

  it('purging cascades to all content', async () => {
    const book = await makeBook();
    await db.saveNote({ book_id: book.id, content: 'note' });
    await db.softDeleteBook(book.id);
    await db.purgeBook(book.id);
    expect(rawQuery('SELECT * FROM sections')).toHaveLength(0);
    expect(rawQuery('SELECT * FROM notes')).toHaveLength(0);
  });
});

describe('section recovery drafts', () => {
  it('offers only drafts based on the current canonical section version', async () => {
    const book = await makeBook('Recovery Novel');
    const chapter = (await db.getSectionsByBook(book.id)).find((section) => section.type === 'chapter')!;
    const content = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'unsaved recovery line' }] }] });

    await db.saveSectionRecoveryDraft({
      sectionId: chapter.id,
      bookId: book.id,
      content,
      baseUpdatedAt: chapter.updated_at,
    });
    expect(await db.getSectionRecoveryDrafts()).toEqual([
      expect.objectContaining({ section_id: chapter.id, book_id: book.id, book_title: book.title, section_title: chapter.title, content }),
    ]);

    const savedAt = new Date(Date.parse(chapter.updated_at) + 10).toISOString();
    await db.updateSection(chapter.id, { content, word_count: 3 }, savedAt);
    expect(await db.getSectionRecoveryDrafts()).toEqual([]);
  });

  it('removes a dismissed recovery copy and cascades drafts when a book is purged', async () => {
    const book = await makeBook('Discard Recovery Novel');
    const chapter = (await db.getSectionsByBook(book.id)).find((section) => section.type === 'chapter')!;
    await db.saveSectionRecoveryDraft({ sectionId: chapter.id, bookId: book.id, content: 'recovery', baseUpdatedAt: chapter.updated_at });
    await db.deleteSectionRecoveryDraft(chapter.id);
    expect(rawQuery('SELECT * FROM section_recovery_drafts')).toHaveLength(0);

    await db.saveSectionRecoveryDraft({ sectionId: chapter.id, bookId: book.id, content: 'recovery', baseUpdatedAt: chapter.updated_at });
    await db.softDeleteBook(book.id);
    await db.purgeBook(book.id);
    expect(rawQuery('SELECT * FROM section_recovery_drafts')).toHaveLength(0);
  });
});

describe('global local search', () => {
  it('finds real manuscript text and planning records across books', async () => {
    const book = await makeBook('Harbor Story');
    const chapter = (await db.getSectionsByBook(book.id)).find((section) => section.type === 'chapter')!;
    await db.updateSection(chapter.id, {
      content: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A silver lantern guarded the harbor.' }] }] }),
    });
    await db.saveNote({ book_id: book.id, section_id: chapter.id, title: 'Lantern research', content: 'Old lamps used whale oil.' });
    await db.saveCharacter({ book_id: book.id, name: 'Mira Vale', description: 'Keeper of the silver light.' });
    await db.saveLocation({ book_id: book.id, name: 'The North Pier', details: 'A harbor wall with an old beacon.' });

    const matches = await db.searchEverything('silver');
    expect(matches.map((item) => item.kind).sort()).toEqual(['character', 'section']);
    expect(matches.every((item) => item.book_id === book.id && item.book_title === 'Harbor Story')).toBe(true);
    expect(await db.searchEverything('x')).toEqual([]);
  });

  it('excludes manuscripts in Trash and caps result counts', async () => {
    const book = await makeBook('Hidden lantern manuscript');
    await db.softDeleteBook(book.id);
    expect(await db.searchEverything('lantern')).toEqual([]);
    expect(await db.searchEverything('lantern', 999)).toEqual([]);
  });
});

describe('atomic manuscript reordering', () => {
  it('reorders only siblings and preserves their parent hierarchy', async () => {
    const book = await makeBook('Ordering Novel');
    const firstPart = (await db.getSectionsByBook(book.id)).find((section) => section.type === 'part')!;
    const secondPart = await db.createSection({ book_id: book.id, type: 'part', title: 'Part Two', sort_order: 20 });
    const chapterA = (await db.getSectionsByBook(book.id)).find((section) => section.type === 'chapter')!;
    const chapterB = await db.createSection({ book_id: book.id, parent_id: firstPart.id, type: 'chapter', title: 'Chapter Two', sort_order: 20 });

    await db.reorderSectionSiblings({ bookId: book.id, parentId: null, type: 'part', orderedIds: [secondPart.id, firstPart.id] });
    await db.reorderSectionSiblings({ bookId: book.id, parentId: firstPart.id, type: 'chapter', orderedIds: [chapterB.id, chapterA.id] });

    const rows = await db.getSectionsByBook(book.id);
    expect(rows.find((section) => section.id === secondPart.id)?.sort_order).toBe(0);
    expect(rows.find((section) => section.id === firstPart.id)?.sort_order).toBe(10);
    expect(rows.find((section) => section.id === chapterB.id)?.sort_order).toBe(0);
    expect(rows.find((section) => section.id === chapterA.id)?.sort_order).toBe(10);
    expect(rows.find((section) => section.id === chapterB.id)?.parent_id).toBe(firstPart.id);
  });

  it('rejects incomplete sibling lists without changing order', async () => {
    const book = await makeBook('Safe Ordering Novel');
    const part = (await db.getSectionsByBook(book.id)).find((section) => section.type === 'part')!;
    const before = part.sort_order;
    await expect(db.reorderSectionSiblings({ bookId: book.id, parentId: null, type: 'part', orderedIds: [] })).rejects.toThrow(/every current sibling/);
    expect((await db.getSectionsByBook(book.id)).find((section) => section.id === part.id)?.sort_order).toBe(before);
  });
});

describe('section deletion', () => {
  async function tree() {
    const book = await makeBook();
    const [part] = (await db.getSectionsByBook(book.id)).filter((s) => s.type === 'part');
    const chapter = (await db.getSectionsByBook(book.id)).find((s) => s.type === 'chapter')!;
    const scene = await db.createSection({ book_id: book.id, parent_id: chapter.id, type: 'scene', title: 'Scene' });
    return { book, part, chapter, scene };
  }

  it('soft-deletes a section with everything inside it, as one group', async () => {
    const { book, part } = await tree();
    await db.softDeleteSection(part.id);
    expect(await db.getSectionsByBook(book.id)).toHaveLength(0);
    const groups = await db.getDeletedSections(book.id);
    expect(groups.map((s) => s.id)).toEqual([part.id]);
    expect(rawQuery('SELECT * FROM sections')).toHaveLength(3);
  });

  it('restores the whole group', async () => {
    const { book, part } = await tree();
    const batch = await db.softDeleteSection(part.id);
    await db.restoreSectionBatch(batch);
    expect(await db.getSectionsByBook(book.id)).toHaveLength(3);
    expect(await db.getDeletedSections(book.id)).toHaveLength(0);
  });

  it('brings a chapter back at the top level if its part is still deleted', async () => {
    const { book, part, chapter } = await tree();
    const chapterBatch = await db.softDeleteSection(chapter.id);
    await db.softDeleteSection(part.id);
    await db.restoreSectionBatch(chapterBatch);
    const visible = await db.getSectionsByBook(book.id);
    expect(visible.find((s) => s.id === chapter.id)?.parent_id).toBeNull();
  });

  it('purges only the chosen group', async () => {
    const { book, scene, part } = await tree();
    const batch = await db.softDeleteSection(scene.id);
    await db.purgeSectionBatch(batch);
    expect(await db.getSectionById(scene.id)).toBeNull();
    expect(await db.getSectionById(part.id)).not.toBeNull();
    expect(await db.getDeletedSections(book.id)).toHaveLength(0);
  });

  it('reports a save to a section that no longer exists', async () => {
    await expect(db.updateSection('missing', { content: 'x' })).rejects.toThrow();
  });
});

describe('version history', () => {
  it('keeps the newest 50 versions per section', async () => {
    const book = await makeBook();
    const chapter = (await db.getSectionsByBook(book.id)).find((s) => s.type === 'chapter')!;
    for (let i = 0; i < 53; i++) await db.createVersion(chapter.id, `v${i}`, i);
    const versions = await db.getVersions(chapter.id);
    expect(versions).toHaveLength(50);
  });
});

describe('secondary records', () => {
  it('creates, edits and deletes characters, places and notes', async () => {
    const book = await makeBook();
    const character = await db.saveCharacter({ book_id: book.id, name: 'Asha' });
    await db.saveCharacter({ ...character, name: 'Asha Rao' });
    expect((await db.getCharactersByBook(book.id))[0].name).toBe('Asha Rao');
    await db.deleteCharacter(character.id);
    expect(await db.getCharactersByBook(book.id)).toHaveLength(0);

    const place = await db.saveLocation({ book_id: book.id, name: 'Mangalore' });
    await db.deleteLocation(place.id);
    expect(await db.getLocationsByBook(book.id)).toHaveLength(0);

    const note = await db.saveNote({ book_id: book.id, content: 'idea' });
    await db.deleteNote(note.id);
    expect(await db.getNotesByBook(book.id)).toHaveLength(0);
  });

  it('stores and overwrites settings', async () => {
    await db.setSetting('k', { a: 1 });
    await db.setSetting('k', { a: 2 });
    expect(await db.getSetting('k', null)).toEqual({ a: 2 });
  });
});
