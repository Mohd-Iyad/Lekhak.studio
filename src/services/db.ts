import Database from '@tauri-apps/plugin-sql';
import { DB_URL } from '../brand';
import { localDateKey } from '../utils/dates';
import {
  Book,
  Section,
  DailyStat,
  WritingSession,
  Character,
  Location,
  Note,
  ContentVersion,
  JournalEntry,
  GlobalSearchResult,
  SectionRecoveryDraft,
} from '../types';

const MAX_VERSIONS_PER_SECTION = 50;
const EMPTY_DOCUMENT = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });

let dbPromise: Promise<Database> | null = null;

// Generate UUID v4
export function generateUUID(): string {
  return crypto.randomUUID();
}

async function openDatabase(): Promise<Database> {
  // Loading applies pending migrations (see src-tauri/migrations).
  const db = await Database.load(DB_URL);
  await db.execute('PRAGMA journal_mode = WAL;');
  return db;
}

/** Opens the database once. A failed open is not cached, so it can be retried. */
export function getDb(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = openDatabase().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

/** Releases the database file, as required before restoring a backup over it. */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise;
  dbPromise = null;
  await db.close();
}

// ==========================================
// BOOKS
// ==========================================

export async function getAllBooks(): Promise<Book[]> {
  const db = await getDb();
  return db.select<Book[]>("SELECT * FROM books WHERE status != 'deleted' ORDER BY updated_at DESC");
}

/** Searches manuscript, planning, and journal records locally in SQLite. */
export async function searchEverything(query: string, limit = 60): Promise<GlobalSearchResult[]> {
  const term = query.trim();
  if (term.length < 2) return [];
  const db = await getDb();
  return db.select<GlobalSearchResult[]>(
    `SELECT * FROM (
      SELECT 'book' AS kind, b.id AS entity_id, b.id AS book_id, NULL AS section_id,
        b.title AS title, COALESCE(b.genre, 'Manuscript') AS context,
        COALESCE(b.subtitle, '') AS excerpt, b.title AS book_title
      FROM books b WHERE b.status != 'deleted' AND (
        instr(lower(b.title), lower($1)) > 0 OR instr(lower(COALESCE(b.subtitle,'')), lower($1)) > 0 OR
        instr(lower(COALESCE(b.author,'')), lower($1)) > 0 OR instr(lower(COALESCE(b.genre,'')), lower($1)) > 0)
      UNION ALL
      SELECT 'section', s.id, s.book_id, s.id, s.title, s.type, s.content, b.title
      FROM sections s JOIN books b ON b.id=s.book_id
      WHERE b.status != 'deleted' AND s.deleted_at IS NULL AND (
        instr(lower(s.title), lower($1)) > 0 OR instr(lower(s.content), lower($1)) > 0)
      UNION ALL
      SELECT 'note', n.id, n.book_id, n.section_id, COALESCE(NULLIF(n.title,''),'Untitled note'), n.type, n.content, b.title
      FROM notes n JOIN books b ON b.id=n.book_id WHERE b.status != 'deleted' AND (
        instr(lower(COALESCE(n.title,'')), lower($1)) > 0 OR instr(lower(n.content), lower($1)) > 0)
      UNION ALL
      SELECT 'character', c.id, c.book_id, NULL, c.name, 'Character',
        COALESCE(c.description,'') || ' ' || COALESCE(c.personality,'') || ' ' || COALESCE(c.background,''), b.title
      FROM characters c JOIN books b ON b.id=c.book_id WHERE b.status != 'deleted' AND (
        instr(lower(c.name), lower($1)) > 0 OR instr(lower(COALESCE(c.description,'')), lower($1)) > 0 OR
        instr(lower(COALESCE(c.personality,'')), lower($1)) > 0 OR instr(lower(COALESCE(c.background,'')), lower($1)) > 0)
      UNION ALL
      SELECT 'location', l.id, l.book_id, NULL, l.name, 'Location',
        COALESCE(l.description,'') || ' ' || COALESCE(l.details,''), b.title
      FROM locations l JOIN books b ON b.id=l.book_id WHERE b.status != 'deleted' AND (
        instr(lower(l.name), lower($1)) > 0 OR instr(lower(COALESCE(l.description,'')), lower($1)) > 0 OR
        instr(lower(COALESCE(l.details,'')), lower($1)) > 0)
      UNION ALL
      SELECT 'journal', j.id, NULL, NULL, COALESCE(NULLIF(j.title,''), 'Journal entry'), j.entry_date, j.content, 'Journal'
      FROM journal_entries j WHERE instr(lower(j.title), lower($1)) > 0 OR instr(lower(j.content), lower($1)) > 0
    ) ORDER BY book_title COLLATE NOCASE, title COLLATE NOCASE LIMIT $2`,
    [term, Math.max(1, Math.min(200, Math.trunc(limit)))]
  );
}

export async function getDeletedBooks(): Promise<Book[]> {
  const db = await getDb();
  return db.select<Book[]>("SELECT * FROM books WHERE status = 'deleted' ORDER BY deleted_at DESC");
}

export async function getBookById(id: string): Promise<Book | null> {
  const db = await getDb();
  const rows = await db.select<Book[]>('SELECT * FROM books WHERE id = $1', [id]);
  return rows.length > 0 ? rows[0] : null;
}

export async function createBook(book: Partial<Book> & { title: string }): Promise<Book> {
  const db = await getDb();
  const now = new Date().toISOString();
  const newBook: Book = {
    id: book.id || generateUUID(),
    title: book.title.trim(),
    subtitle: book.subtitle?.trim() || '',
    author: book.author?.trim() || '',
    genre: book.genre?.trim() || '',
    description: book.description?.trim() || '',
    target_word_count: book.target_word_count || 80000,
    daily_word_goal: book.daily_word_goal || 1000,
    cover_image_path: book.cover_image_path || '',
    status: 'active',
    created_at: now,
    updated_at: now,
    last_opened_at: now,
    sort_order: 0,
  };

  await db.execute(
    `INSERT INTO books (id, title, subtitle, author, genre, description, target_word_count, daily_word_goal, cover_image_path, status, created_at, updated_at, last_opened_at, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      newBook.id,
      newBook.title,
      newBook.subtitle,
      newBook.author,
      newBook.genre,
      newBook.description,
      newBook.target_word_count,
      newBook.daily_word_goal,
      newBook.cover_image_path,
      newBook.status,
      newBook.created_at,
      newBook.updated_at,
      newBook.last_opened_at,
      newBook.sort_order,
    ]
  );

  // tauri-plugin-sql has no transaction spanning calls, so a failure here is
  // undone explicitly rather than leaving a book with no chapters.
  try {
    const part = await createSection({ book_id: newBook.id, type: 'part', title: 'Part 1', content: '' });
    await createSection({ book_id: newBook.id, parent_id: part.id, type: 'chapter', title: 'Chapter 1' });
  } catch (error) {
    await db.execute('DELETE FROM books WHERE id = $1', [newBook.id]);
    throw error;
  }

  return newBook;
}

export async function updateBook(id: string, updates: Partial<Book>): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  const fields: string[] = ['updated_at = $1'];
  const values: unknown[] = [now];
  let paramIdx = 2;

  const columns = [
    'title',
    'subtitle',
    'author',
    'genre',
    'description',
    'target_word_count',
    'daily_word_goal',
    'status',
    'last_opened_at',
    'cover_image_path',
  ] as const;
  for (const column of columns) {
    if (updates[column] !== undefined) {
      fields.push(`${column} = $${paramIdx++}`);
      values.push(updates[column]);
    }
  }

  values.push(id);
  await db.execute(`UPDATE books SET ${fields.join(', ')} WHERE id = $${paramIdx}`, values);
}

/** Moves a book to Trash. Nothing is destroyed; see restoreBook and purgeBook. */
export async function softDeleteBook(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE books SET status = 'deleted', deleted_at = $1 WHERE id = $2", [new Date().toISOString(), id]);
}

export async function restoreBook(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE books SET status = 'active', deleted_at = NULL WHERE id = $1", [id]);
}

/** Permanently removes a book already in Trash. Cascades to all its content. */
export async function purgeBook(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM books WHERE id = $1 AND status = 'deleted'", [id]);
}

// ==========================================
// SECTIONS
// ==========================================

export async function getSectionsByBook(bookId: string): Promise<Section[]> {
  const db = await getDb();
  return db.select<Section[]>(
    'SELECT * FROM sections WHERE book_id = $1 AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    [bookId]
  );
}

export async function getSectionById(id: string): Promise<Section | null> {
  const db = await getDb();
  const rows = await db.select<Section[]>('SELECT * FROM sections WHERE id = $1', [id]);
  return rows.length > 0 ? rows[0] : null;
}

export async function createSection(section: {
  book_id: string;
  parent_id?: string | null;
  type: Section['type'];
  title: string;
  content?: string;
  sort_order?: number;
  matter_kind?: Section['matter_kind'];
}): Promise<Section> {
  const db = await getDb();
  const now = new Date().toISOString();

  const newSection: Section = {
    id: generateUUID(),
    book_id: section.book_id,
    parent_id: section.parent_id || null,
    type: section.type,
    title: section.title.trim(),
    content: section.content ?? EMPTY_DOCUMENT,
    word_count: 0,
    sort_order: section.sort_order ?? 0,
    is_collapsed: false,
    created_at: now,
    updated_at: now,
    matter_kind: section.matter_kind ?? null,
  };

  await db.execute(
    `INSERT INTO sections (id, book_id, parent_id, type, title, content, word_count, sort_order, is_collapsed, created_at, updated_at, matter_kind)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      newSection.id,
      newSection.book_id,
      newSection.parent_id,
      newSection.type,
      newSection.title,
      newSection.content,
      newSection.word_count,
      newSection.sort_order,
      0,
      newSection.created_at,
      newSection.updated_at,
      newSection.matter_kind,
    ]
  );

  return newSection;
}

export async function updateSection(id: string, updates: Partial<Section>, updatedAt = new Date().toISOString()): Promise<string> {
  const db = await getDb();
  const fields: string[] = ['updated_at = $1'];
  const values: unknown[] = [updatedAt];
  let paramIdx = 2;

  const columns = ['title', 'content', 'word_count', 'sort_order', 'parent_id', 'matter_kind'] as const;
  for (const column of columns) {
    if (updates[column] !== undefined) {
      fields.push(`${column} = $${paramIdx++}`);
      values.push(updates[column]);
    }
  }
  if (updates.is_collapsed !== undefined) {
    fields.push(`is_collapsed = $${paramIdx++}`);
    values.push(updates.is_collapsed ? 1 : 0);
  }

  values.push(id);
  const result = await db.execute(`UPDATE sections SET ${fields.join(', ')} WHERE id = $${paramIdx}`, values);
  if (result.rowsAffected !== 1) throw new Error('The section being saved no longer exists.');
  return updatedAt;
}

/** Stores a temporary copy that remains tied to the section version it came from. */
export async function saveSectionRecoveryDraft(draft: {
  sectionId: string;
  bookId: string;
  content: string;
  baseUpdatedAt: string;
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO section_recovery_drafts (section_id, book_id, content, base_updated_at, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT(section_id) DO UPDATE SET
       book_id = excluded.book_id,
       content = excluded.content,
       base_updated_at = excluded.base_updated_at,
       updated_at = excluded.updated_at`,
    [draft.sectionId, draft.bookId, draft.content, draft.baseUpdatedAt, new Date().toISOString()]
  );
}

/** Lists only drafts based on the section version still stored in SQLite. */
export async function getSectionRecoveryDrafts(): Promise<SectionRecoveryDraft[]> {
  const db = await getDb();
  return db.select<SectionRecoveryDraft[]>(
    `SELECT d.section_id, d.book_id, b.title AS book_title, s.title AS section_title,
            d.content, d.base_updated_at, d.updated_at
     FROM section_recovery_drafts d
     JOIN sections s ON s.id = d.section_id AND s.book_id = d.book_id
     JOIN books b ON b.id = d.book_id
     WHERE d.base_updated_at = s.updated_at
       AND d.content <> s.content
       AND s.deleted_at IS NULL
       AND b.status <> 'deleted'
     ORDER BY d.updated_at DESC`
  );
}

export async function deleteSectionRecoveryDraft(sectionId: string): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM section_recovery_drafts WHERE section_id = $1', [sectionId]);
}

/** Reorders an exact set of same-parent parts, chapters, or scenes with one atomic UPDATE. */
export async function reorderSectionSiblings(args: {
  bookId: string;
  parentId: string | null;
  type: Section['type'];
  orderedIds: string[];
}): Promise<void> {
  if (!['part', 'chapter', 'scene'].includes(args.type)) throw new Error('Only parts, chapters, and scenes can be reordered.');
  const db = await getDb();
  const parentClause = args.parentId === null ? 'parent_id IS NULL' : 'parent_id = $2';
  const baseValues: unknown[] = args.parentId === null ? [args.bookId, args.type] : [args.bookId, args.parentId, args.type];
  const typeParam = args.parentId === null ? '$2' : '$3';
  const siblings = await db.select<Section[]>(
    `SELECT * FROM sections WHERE book_id = $1 AND ${parentClause} AND type = ${typeParam} AND deleted_at IS NULL`,
    baseValues
  );
  const expected = new Set(siblings.map((section) => section.id));
  const requested = new Set(args.orderedIds);
  if (requested.size !== args.orderedIds.length || requested.size !== expected.size || [...expected].some((id) => !requested.has(id))) {
    throw new Error('The requested order must contain every current sibling exactly once.');
  }
  if (args.orderedIds.length === 0) return;

  const values: unknown[] = [];
  const cases = args.orderedIds.map((id, index) => {
    values.push(id, index * 10);
    const idParam = `$${values.length - 1 + baseValues.length}`;
    const orderParam = `$${values.length + baseValues.length}`;
    return `WHEN ${idParam} THEN ${orderParam}`;
  });
  values.push(new Date().toISOString());
  const updatedAtParam = `$${baseValues.length + values.length}`;
  const idsStart = baseValues.length + 1;
  const ids = args.orderedIds.map((_, index) => `$${idsStart + index * 2}`).join(', ');
  await db.execute(
    `UPDATE sections SET sort_order = CASE id ${cases.join(' ')} ELSE sort_order END, updated_at = ${updatedAtParam}
     WHERE book_id = $1 AND ${parentClause} AND type = ${typeParam} AND deleted_at IS NULL AND id IN (${ids})`,
    [...baseValues, ...values]
  );
}

/** Moves a section and everything inside it to Recently Deleted, as one undoable group. */
export async function softDeleteSection(id: string): Promise<string> {
  const db = await getDb();
  const batch = generateUUID();
  await db.execute(
    `WITH RECURSIVE tree(id) AS (
       SELECT $1
       UNION ALL
       SELECT s.id FROM sections s JOIN tree ON s.parent_id = tree.id WHERE s.deleted_at IS NULL
     )
     UPDATE sections SET deleted_at = $2, deletion_batch = $3 WHERE id IN tree`,
    [id, new Date().toISOString(), batch]
  );
  return batch;
}

/** The top item of each deleted group for a book, newest first. */
export async function getDeletedSections(bookId: string): Promise<Section[]> {
  const db = await getDb();
  return db.select<Section[]>(
    `SELECT s.* FROM sections s
     WHERE s.book_id = $1 AND s.deleted_at IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM sections p WHERE p.id = s.parent_id AND p.deletion_batch = s.deletion_batch
       )
     ORDER BY s.deleted_at DESC`,
    [bookId]
  );
}

export async function restoreSectionBatch(batch: string): Promise<void> {
  const db = await getDb();
  // If the parent was deleted separately, the group returns at the top level instead of vanishing.
  await db.execute(
    `UPDATE sections SET parent_id = NULL
     WHERE deletion_batch = $1
       AND parent_id IN (SELECT id FROM sections WHERE deleted_at IS NOT NULL AND deletion_batch != $1)`,
    [batch]
  );
  await db.execute('UPDATE sections SET deleted_at = NULL, deletion_batch = NULL WHERE deletion_batch = $1', [batch]);
}

export async function purgeSectionBatch(batch: string): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM sections WHERE deletion_batch = $1', [batch]);
}

export async function getBookWordCount(bookId: string): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ total: number | null }[]>(
    'SELECT SUM(word_count) AS total FROM sections WHERE book_id = $1 AND deleted_at IS NULL',
    [bookId]
  );
  return rows[0]?.total ?? 0;
}

// ==========================================
// VERSION HISTORY
// ==========================================

export async function createVersion(sectionId: string, content: string, wordCount: number): Promise<void> {
  const db = await getDb();
  await db.execute(
    'INSERT INTO content_versions (id, section_id, content, word_count, created_at) VALUES ($1, $2, $3, $4, $5)',
    [generateUUID(), sectionId, content, wordCount, new Date().toISOString()]
  );
  await db.execute(
    `DELETE FROM content_versions WHERE section_id = $1 AND id NOT IN (
       SELECT id FROM content_versions WHERE section_id = $1 ORDER BY created_at DESC LIMIT $2
     )`,
    [sectionId, MAX_VERSIONS_PER_SECTION]
  );
}

export async function getVersions(sectionId: string): Promise<ContentVersion[]> {
  const db = await getDb();
  return db.select<ContentVersion[]>('SELECT * FROM content_versions WHERE section_id = $1 ORDER BY created_at DESC', [
    sectionId,
  ]);
}

// ==========================================
// DAILY STATS
// ==========================================

/** Adds a word change to the writer's current local day. */
export async function recordWordDelta(bookId: string, delta: number, now: Date = new Date()): Promise<void> {
  if (delta === 0) return;
  const db = await getDb();
  const book = await getBookById(bookId);
  const goal = book?.daily_word_goal || 1000;
  const written = Math.max(delta, 0);
  const deleted = Math.max(-delta, 0);

  await db.execute(
    `INSERT INTO daily_stats (id, book_id, date, words_written, words_deleted, net_words, writing_time_seconds, sessions_count, goal_target, goal_achieved)
     VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7, $8)
     ON CONFLICT(book_id, date) DO UPDATE SET
       words_written = words_written + excluded.words_written,
       words_deleted = words_deleted + excluded.words_deleted,
       net_words = net_words + excluded.net_words,
       goal_achieved = (net_words + excluded.net_words) >= goal_target`,
    [generateUUID(), bookId, localDateKey(now), written, deleted, delta, goal, delta >= goal ? 1 : 0]
  );
}

export async function getDailyStats(bookId?: string): Promise<DailyStat[]> {
  const db = await getDb();
  if (bookId) {
    return db.select<DailyStat[]>('SELECT * FROM daily_stats WHERE book_id = $1 ORDER BY date ASC', [bookId]);
  }
  return db.select<DailyStat[]>('SELECT * FROM daily_stats ORDER BY date ASC');
}

// ==========================================
// WRITING SPRINTS
// ==========================================

export async function startSprintSession(bookId: string | null, minutes: number, wordsStart: number): Promise<WritingSession> {
  const db = await getDb();
  const session: WritingSession = {
    id: generateUUID(),
    book_id: bookId,
    section_id: null,
    started_at: new Date().toISOString(),
    ended_at: null,
    duration_seconds: 0,
    words_start: wordsStart,
    words_end: wordsStart,
    words_added: 0,
    is_sprint: true,
    sprint_duration_minutes: minutes,
    paused_at: null,
    paused_seconds: 0,
  };
  await db.execute(
    `INSERT INTO writing_sessions (id, book_id, started_at, words_start, words_end, is_sprint, sprint_duration_minutes, paused_seconds)
     VALUES ($1, $2, $3, $4, $5, 1, $6, 0)`,
    [session.id, bookId, session.started_at, wordsStart, wordsStart, minutes]
  );
  return session;
}

export async function getOpenSprintSession(): Promise<WritingSession | null> {
  const db = await getDb();
  const rows = await db.select<WritingSession[]>(
    'SELECT * FROM writing_sessions WHERE is_sprint = 1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1'
  );
  return rows[0] ?? null;
}

/** Returns completed timed writing sessions in the selected manuscript scope. */
export async function getCompletedSprintStats(bookId?: string): Promise<{ sessions: number; durationSeconds: number }> {
  const db = await getDb();
  const bookFilter = bookId ? ' AND book_id = $1' : '';
  const values = bookId ? [bookId] : [];
  const rows = await db.select<Array<{ sessions: number; durationSeconds: number }>>(
    `SELECT COUNT(*) AS sessions, COALESCE(SUM(duration_seconds), 0) AS durationSeconds
     FROM writing_sessions
     WHERE is_sprint = 1 AND ended_at IS NOT NULL AND duration_seconds > 0${bookFilter}`,
    values
  );
  return rows[0] ?? { sessions: 0, durationSeconds: 0 };
}

export async function setSprintPause(id: string, pausedAt: string | null, pausedSeconds: number): Promise<void> {
  const db = await getDb();
  await db.execute('UPDATE writing_sessions SET paused_at = $1, paused_seconds = $2 WHERE id = $3', [
    pausedAt,
    pausedSeconds,
    id,
  ]);
}

export async function endSprintSession(id: string, endedAt: string, durationSeconds: number, wordsEnd: number, wordsAdded: number): Promise<void> {
  const db = await getDb();
  await db.execute(
    'UPDATE writing_sessions SET ended_at = $1, paused_at = NULL, duration_seconds = $2, words_end = $3, words_added = $4 WHERE id = $5',
    [endedAt, durationSeconds, wordsEnd, wordsAdded, id]
  );
}

// ==========================================
// CHARACTERS & LOCATIONS & NOTES
// ==========================================

export async function getCharactersByBook(bookId: string): Promise<Character[]> {
  const db = await getDb();
  return db.select<Character[]>('SELECT * FROM characters WHERE book_id = $1 ORDER BY sort_order ASC, created_at ASC', [
    bookId,
  ]);
}

export async function saveCharacter(character: Partial<Character> & { book_id: string; name: string }): Promise<Character> {
  const db = await getDb();
  const now = new Date().toISOString();
  if (character.id) {
    await db.execute(
      `UPDATE characters SET name = $1, description = $2, personality = $3, background = $4, updated_at = $5 WHERE id = $6`,
      [character.name, character.description || '', character.personality || '', character.background || '', now, character.id]
    );
    return (await db.select<Character[]>('SELECT * FROM characters WHERE id = $1', [character.id]))[0];
  }
  const newChar: Character = {
    id: generateUUID(),
    book_id: character.book_id,
    name: character.name,
    description: character.description || '',
    personality: character.personality || '',
    background: character.background || '',
    sort_order: 0,
    created_at: now,
    updated_at: now,
  };
  await db.execute(
    `INSERT INTO characters (id, book_id, name, description, personality, background, sort_order, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [newChar.id, newChar.book_id, newChar.name, newChar.description, newChar.personality, newChar.background, 0, now, now]
  );
  return newChar;
}

export async function deleteCharacter(id: string): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM characters WHERE id = $1', [id]);
}

export async function getLocationsByBook(bookId: string): Promise<Location[]> {
  const db = await getDb();
  return db.select<Location[]>('SELECT * FROM locations WHERE book_id = $1 ORDER BY sort_order ASC, created_at ASC', [
    bookId,
  ]);
}

export async function saveLocation(loc: Partial<Location> & { book_id: string; name: string }): Promise<Location> {
  const db = await getDb();
  const now = new Date().toISOString();
  if (loc.id) {
    await db.execute(`UPDATE locations SET name = $1, description = $2, details = $3, updated_at = $4 WHERE id = $5`, [
      loc.name,
      loc.description || '',
      loc.details || '',
      now,
      loc.id,
    ]);
    return (await db.select<Location[]>('SELECT * FROM locations WHERE id = $1', [loc.id]))[0];
  }
  const newLoc: Location = {
    id: generateUUID(),
    book_id: loc.book_id,
    name: loc.name,
    description: loc.description || '',
    details: loc.details || '',
    sort_order: 0,
    created_at: now,
    updated_at: now,
  };
  await db.execute(
    `INSERT INTO locations (id, book_id, name, description, details, sort_order, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [newLoc.id, newLoc.book_id, newLoc.name, newLoc.description, newLoc.details, 0, now, now]
  );
  return newLoc;
}

export async function deleteLocation(id: string): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM locations WHERE id = $1', [id]);
}

export async function getNotesByBook(bookId: string, sectionId?: string | null): Promise<Note[]> {
  const db = await getDb();
  if (sectionId) {
    return db.select<Note[]>('SELECT * FROM notes WHERE book_id = $1 AND section_id = $2 ORDER BY updated_at DESC', [
      bookId,
      sectionId,
    ]);
  }
  return db.select<Note[]>('SELECT * FROM notes WHERE book_id = $1 ORDER BY updated_at DESC', [bookId]);
}

export async function saveNote(note: Partial<Note> & { book_id: string; content: string }): Promise<Note> {
  const db = await getDb();
  const now = new Date().toISOString();
  if (note.id) {
    await db.execute(
      `UPDATE notes SET title = $1, content = $2, updated_at = $3,
         section_id = CASE WHEN $5 = 1 THEN $6 ELSE section_id END,
         type = COALESCE($7, type)
       WHERE id = $4`,
      [note.title || '', note.content, now, note.id, note.section_id !== undefined ? 1 : 0, note.section_id ?? null, note.type ?? null]
    );
    return (await db.select<Note[]>('SELECT * FROM notes WHERE id = $1', [note.id]))[0];
  }
  const newNote: Note = {
    id: generateUUID(),
    book_id: note.book_id,
    section_id: note.section_id || null,
    title: note.title || '',
    content: note.content,
    type: note.type || 'note',
    sort_order: 0,
    created_at: now,
    updated_at: now,
  };
  await db.execute(
    `INSERT INTO notes (id, book_id, section_id, title, content, type, sort_order, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [newNote.id, newNote.book_id, newNote.section_id, newNote.title, newNote.content, newNote.type, 0, now, now]
  );
  return newNote;
}

export async function deleteNote(id: string): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM notes WHERE id = $1', [id]);
}

// ==========================================
// JOURNAL
// ==========================================

/** Returns private journal entries newest first. Entries are independent of manuscripts. */
export async function getJournalEntries(): Promise<JournalEntry[]> {
  const db = await getDb();
  return db.select<JournalEntry[]>(
    'SELECT * FROM journal_entries ORDER BY entry_date DESC, updated_at DESC, created_at DESC'
  );
}

/** Creates or updates one local journal entry. Multiple entries may share a date. */
export async function saveJournalEntry(entry: Partial<JournalEntry> & { entry_date: string }): Promise<JournalEntry> {
  const db = await getDb();
  const now = new Date().toISOString();
  if (entry.id) {
    const result = await db.execute(
      'UPDATE journal_entries SET entry_date = $1, title = $2, content = $3, updated_at = $4 WHERE id = $5',
      [entry.entry_date, entry.title ?? '', entry.content ?? '', now, entry.id]
    );
    if (result.rowsAffected !== 1) throw new Error('The journal entry being saved no longer exists.');
    const rows = await db.select<JournalEntry[]>('SELECT * FROM journal_entries WHERE id = $1', [entry.id]);
    return rows[0];
  }

  const saved: JournalEntry = {
    id: generateUUID(),
    entry_date: entry.entry_date,
    title: entry.title ?? '',
    content: entry.content ?? '',
    created_at: now,
    updated_at: now,
  };
  await db.execute(
    'INSERT INTO journal_entries (id, entry_date, title, content, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6)',
    [saved.id, saved.entry_date, saved.title, saved.content, saved.created_at, saved.updated_at]
  );
  return saved;
}

export async function deleteJournalEntry(id: string): Promise<void> {
  const db = await getDb();
  const result = await db.execute('DELETE FROM journal_entries WHERE id = $1', [id]);
  if (result.rowsAffected !== 1) throw new Error('The journal entry no longer exists.');
}

// ==========================================
// SETTINGS
// ==========================================

export async function getSetting<T>(key: string, defaultValue: T): Promise<T> {
  const db = await getDb();
  const rows = await db.select<{ key: string; value: string }[]>('SELECT * FROM settings WHERE key = $1', [key]);
  return rows.length > 0 ? (JSON.parse(rows[0].value) as T) : defaultValue;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, $3)
     ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3`,
    [key, JSON.stringify(value), new Date().toISOString()]
  );
}
