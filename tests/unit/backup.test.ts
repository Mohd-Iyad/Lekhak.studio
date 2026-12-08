import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { failWhen, resetDatabase } from './helpers/fakeSql';

const commands: Record<string, (args: Record<string, unknown>) => unknown> = {};

vi.mock('@tauri-apps/plugin-sql', async () => ({ default: (await import('./helpers/fakeSql')).default }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (name: string, args: Record<string, unknown>) => commands[name]?.(args),
}));

import * as db from '../../src/services/db';
import { createBackup, restoreBackup, runAutoBackupIfDue, validateBackup, BackupInfo } from '../../src/services/backup';

let dir: string;
let order: string[];

beforeEach(async () => {
  await db.closeDb().catch(() => undefined);
  resetDatabase();
  dir = mkdtempSync(join(tmpdir(), 'lekhak-'));
  order = [];
  let n = 0;
  commands.backup_prepare = ({ kind }) => {
    const name = `b${n++}.db`;
    const path = join(dir, name);
    return { kind, name, path, relative: path };
  };
  commands.backup_delete = ({ name }) => {
    order.push('delete');
    rmSync(join(dir, name as string), { force: true });
  };
  commands.backup_prune = () => {
    order.push('prune');
    return 0;
  };
  commands.backup_restore = () => {
    order.push('restore');
  };
});

afterEach(() => {
  resetDatabase();
  rmSync(dir, { recursive: true, force: true });
});

const info = (relative: string): BackupInfo => ({ kind: 'manual', name: 'x.db', size: 1, created_ms: 1, relative });

describe('backups', () => {
  it('creates a backup containing the real manuscript and validates it', async () => {
    const book = await db.createBook({ title: 'Kept' });
    const check = await createBackup('manual');
    expect(check).toMatchObject({ ok: true, books: 1, sections: 2 });
    expect(existsSync(join(dir, 'b0.db'))).toBe(true);
    expect(book.title).toBe('Kept');
  });

  it('prunes automatic backups but never manual ones', async () => {
    await db.createBook({ title: 'A' });
    await createBackup('manual');
    expect(order).not.toContain('prune');
    await createBackup('auto');
    expect(order).toContain('prune');
  });

  it('rejects a file that is not a database', async () => {
    const path = join(dir, 'junk.db');
    writeFileSync(path, 'not a database at all, just some text that is long enough');
    expect((await validateBackup(path)).ok).toBe(false);
  });

  it('rejects a valid database that is not a manuscript store', async () => {
    const path = join(dir, 'other.db');
    const { default: Fake } = await import('./helpers/fakeSql');
    const other = await Fake.load(`sqlite:${path}`);
    await other.execute('CREATE TABLE unrelated (id INTEGER)');
    await other.close();
    const result = await validateBackup(path);
    expect(result.ok).toBe(false);
    expect(result.problem).toContain('books');
  });

  it('refuses to restore an invalid backup and leaves the database open', async () => {
    await db.createBook({ title: 'Current' });
    const path = join(dir, 'junk.db');
    writeFileSync(path, 'garbage garbage garbage garbage garbage');
    await expect(restoreBackup(info(path))).rejects.toThrow(/cannot be restored/);
    expect(order).not.toContain('restore');
    expect(await db.getAllBooks()).toHaveLength(1);
  });

  it('takes a safety backup before restoring', async () => {
    await db.createBook({ title: 'Current' });
    await createBackup('manual');
    const prepare = vi.spyOn(commands, 'backup_prepare');
    await restoreBackup(info(join(dir, 'b0.db')));
    expect(prepare).toHaveBeenCalledWith({ kind: 'safety' });
    expect(order.at(-1)).toBe('restore');
  });

  it('does not restore if the safety backup fails', async () => {
    await db.createBook({ title: 'Current' });
    await createBackup('manual');
    failWhen((sql) => sql.startsWith('VACUUM'));
    await expect(restoreBackup(info(join(dir, 'b0.db')))).rejects.toThrow();
    expect(order).not.toContain('restore');
  });

  it('makes one automatic backup per local day, only when there is data', async () => {
    const day1 = new Date(2026, 0, 1, 12);
    expect(await runAutoBackupIfDue(day1)).toBe(false);
    await db.createBook({ title: 'A' });
    expect(await runAutoBackupIfDue(day1)).toBe(true);
    expect(await runAutoBackupIfDue(day1)).toBe(false);
    expect(await runAutoBackupIfDue(new Date(2026, 0, 2, 12))).toBe(true);
  });
});
