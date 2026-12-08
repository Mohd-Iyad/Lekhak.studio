import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rawQuery, resetDatabase } from './helpers/fakeSql';

vi.mock('@tauri-apps/plugin-sql', async () => ({ default: (await import('./helpers/fakeSql')).default }));

import * as db from '../../src/services/db';

beforeEach(async () => {
  await db.closeDb().catch(() => undefined);
  resetDatabase();
});

describe('local journal entries', () => {
  it('keeps multiple entries per day and orders them by date', async () => {
    const older = await db.saveJournalEntry({ entry_date: '2026-01-04', title: 'Earlier', content: 'A thought' });
    const todayFirst = await db.saveJournalEntry({ entry_date: '2026-01-05', title: 'Morning', content: 'A note' });
    const todaySecond = await db.saveJournalEntry({ entry_date: '2026-01-05', title: 'Evening', content: 'Another thought' });

    expect(new Set([older.id, todayFirst.id, todaySecond.id]).size).toBe(3);
    const sorted = (await db.getJournalEntries()).map((entry) => entry.id);
    expect(new Set(sorted.slice(0, 2))).toEqual(new Set([todayFirst.id, todaySecond.id]));
    expect(sorted[2]).toBe(older.id);
  });

  it('updates the same entry and preserves its creation time', async () => {
    const created = await db.saveJournalEntry({ entry_date: '2026-02-01', content: 'First draft' });
    await db.saveJournalEntry({ ...created, title: 'A day', content: 'Revised thought' });
    const [saved] = await db.getJournalEntries();
    expect(saved).toMatchObject({ id: created.id, entry_date: '2026-02-01', title: 'A day', content: 'Revised thought', created_at: created.created_at });
    expect(Date.parse(saved.updated_at)).toBeGreaterThanOrEqual(Date.parse(created.updated_at));
  });

  it('deletes explicitly and rejects edits after deletion', async () => {
    const entry = await db.saveJournalEntry({ entry_date: '2026-02-02', content: 'Keep or remove' });
    await db.deleteJournalEntry(entry.id);
    expect(await db.getJournalEntries()).toEqual([]);
    await expect(db.saveJournalEntry({ ...entry, content: 'Late write' })).rejects.toThrow(/no longer exists/);
    expect(rawQuery('SELECT * FROM journal_entries')).toHaveLength(0);
  });

  it('includes journal text in local global search without associating it with a manuscript', async () => {
    const entry = await db.saveJournalEntry({ entry_date: '2026-03-12', title: 'Rainy Thursday', content: 'Remember the blue umbrella.' });
    const [result] = await db.searchEverything('umbrella');
    expect(result).toMatchObject({ kind: 'journal', entity_id: entry.id, book_id: null, book_title: 'Journal' });
  });
});
