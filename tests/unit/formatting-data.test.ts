import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rawQuery, resetDatabase } from './helpers/fakeSql';

vi.mock('@tauri-apps/plugin-sql', async () => ({ default: (await import('./helpers/fakeSql')).default }));

import * as db from '../../src/services/db';
import { bookFormatKey, normalizeBookFormat } from '../../src/services/bookFormat';

beforeEach(async () => {
  await db.closeDb().catch(() => undefined);
  resetDatabase();
});

describe('migration 002: matter kinds', () => {
  it('adds a nullable column and keeps every existing row unchanged', () => {
    // A version-1 database with data, then the new migration on top, as an upgrade does.
    const legacy = new DatabaseSync(':memory:');
    legacy.exec(readFileSync('src-tauri/migrations/001_initial.sql', 'utf8'));
    legacy.exec(`INSERT INTO books (id, title, created_at, updated_at) VALUES ('b', 'Kept', 'n', 'n');
      INSERT INTO sections (id, book_id, type, title, content, created_at, updated_at) VALUES ('s', 'b', 'front_matter', 'Dedication', 'x', 'n', 'n');`);
    legacy.exec(readFileSync('src-tauri/migrations/002_matter_kind.sql', 'utf8'));
    const row = legacy.prepare("SELECT title, content, matter_kind FROM sections WHERE id = 's'").get() as Record<string, unknown>;
    expect(row).toEqual({ title: 'Dedication', content: 'x', matter_kind: null });
    legacy.close();
  });

  it('is registered with the app after migration 1', () => {
    const lib = readFileSync('src-tauri/src/lib.rs', 'utf8');
    expect(lib.indexOf('001_initial.sql')).toBeGreaterThan(0);
    expect(lib.indexOf('002_matter_kind.sql')).toBeGreaterThan(lib.indexOf('001_initial.sql'));
    expect(lib).toMatch(/version:\s*2,/);
    expect(lib.indexOf('003_journal_entries.sql')).toBeGreaterThan(lib.indexOf('002_matter_kind.sql'));
    expect(lib).toMatch(/version:\s*3,/);
  });

  it('stores and changes the element kind of a section', async () => {
    const book = await db.createBook({ title: 'Novel' });
    const created = await db.createSection({ book_id: book.id, type: 'front_matter', title: 'Copyright', matter_kind: 'copyright', content: '{"type":"doc"}' });
    expect((await db.getSectionById(created.id))?.matter_kind).toBe('copyright');
    await db.updateSection(created.id, { matter_kind: 'dedication' });
    expect(rawQuery<{ matter_kind: string }>(`SELECT matter_kind FROM sections WHERE id = '${created.id}'`)[0].matter_kind).toBe('dedication');
    const plain = await db.createSection({ book_id: book.id, type: 'chapter', title: 'Chapter 2' });
    expect((await db.getSectionById(plain.id))?.matter_kind ?? null).toBeNull();
  });
});

describe('migration 003: standalone journal entries', () => {
  it('adds the journal table without changing existing manuscript records', () => {
    const legacy = new DatabaseSync(':memory:');
    legacy.exec(readFileSync('src-tauri/migrations/001_initial.sql', 'utf8'));
    legacy.exec(`INSERT INTO books (id, title, created_at, updated_at) VALUES ('kept-book', 'Kept', 'c', 'u');
      INSERT INTO sections (id, book_id, type, title, content, created_at, updated_at) VALUES ('kept-section', 'kept-book', 'chapter', 'Chapter One', '{"type":"doc"}', 'c', 'u');`);
    legacy.exec(readFileSync('src-tauri/migrations/002_matter_kind.sql', 'utf8'));
    legacy.exec(readFileSync('src-tauri/migrations/003_journal_entries.sql', 'utf8'));
    const book = legacy.prepare("SELECT id, title FROM books WHERE id = 'kept-book'").get();
    const section = legacy.prepare("SELECT id, title, content, matter_kind FROM sections WHERE id = 'kept-section'").get();
    const journal = legacy.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'journal_entries'").get();
    expect(book).toEqual({ id: 'kept-book', title: 'Kept' });
    expect(section).toEqual({ id: 'kept-section', title: 'Chapter One', content: '{"type":"doc"}', matter_kind: null });
    expect(journal).toEqual({ name: 'journal_entries' });
    legacy.close();
  });
});

describe('book details used by formatting', () => {
  it('saves a cover image and clears it again', async () => {
    const book = await db.createBook({ title: 'Covered' });
    await db.updateBook(book.id, { cover_image_path: 'data:image/jpeg;base64,/9j/' });
    expect((await db.getBookById(book.id))?.cover_image_path).toBe('data:image/jpeg;base64,/9j/');
    await db.updateBook(book.id, { cover_image_path: '' });
    expect((await db.getBookById(book.id))?.cover_image_path).toBe('');
  });

  it('keeps per-book formatting in settings, separately for each book', async () => {
    const book = await db.createBook({ title: 'Formatted' });
    const other = await db.createBook({ title: 'Other' });
    await db.setSetting(bookFormatKey(book.id), { ...normalizeBookFormat(null), themeId: 'fantasy', trimSize: '6x9' });
    expect(normalizeBookFormat(await db.getSetting(bookFormatKey(other.id), null)).themeId).toBe('classic');
    const restored = normalizeBookFormat(await db.getSetting(bookFormatKey(book.id), null));
    expect(restored.themeId).toBe('fantasy');
    expect(restored.trimSize).toBe('6x9');
  });

  it('moves a note to another chapter when it is edited', async () => {
    const book = await db.createBook({ title: 'Noted' });
    const [, first] = await db.getSectionsByBook(book.id);
    const note = await db.saveNote({ book_id: book.id, content: 'Idea', section_id: first.id });
    await db.saveNote({ id: note.id, book_id: book.id, content: 'Idea, revised', section_id: null, type: 'research' });
    const [saved] = await db.getNotesByBook(book.id);
    expect(saved).toMatchObject({ content: 'Idea, revised', section_id: null, type: 'research' });
    // Editing without naming a chapter keeps the link.
    await db.saveNote({ id: note.id, book_id: book.id, content: 'Again', section_id: first.id });
    await db.saveNote({ id: note.id, book_id: book.id, content: 'Again 2' });
    expect((await db.getNotesByBook(book.id))[0].section_id).toBe(first.id);
  });
});
