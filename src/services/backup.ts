import { invoke } from '@tauri-apps/api/core';
import Database from '@tauri-apps/plugin-sql';
import { closeDb, getDb, getSetting, setSetting } from './db';
import { localDateKey } from '../utils/dates';

export type BackupKind = 'auto' | 'manual' | 'safety';

export interface BackupInfo {
  kind: BackupKind;
  name: string;
  size: number;
  created_ms: number;
  relative: string;
}

interface PreparedBackup {
  kind: BackupKind;
  name: string;
  path: string;
  relative: string;
}

export interface BackupCheck {
  ok: boolean;
  books: number;
  sections: number;
  problem?: string;
}

const KEEP: Record<BackupKind, number | null> = { auto: 30, safety: 10, manual: null };
const REQUIRED_TABLES = ['books', 'sections', 'daily_stats', 'content_versions', 'settings'];
const LAST_AUTO_KEY = 'last_auto_backup_date';

/** Opens a backup on its own connection and proves it is a usable manuscript database. */
export async function validateBackup(relative: string): Promise<BackupCheck> {
  const failed = (problem: string): BackupCheck => ({ ok: false, books: 0, sections: 0, problem });
  const url = `sqlite:${relative}`;
  let backup: Database;
  try {
    backup = await Database.load(url);
  } catch (error) {
    return failed(`It could not be opened. ${String(error)}`);
  }
  try {
    const integrity = await backup.select<{ integrity_check: string }[]>('PRAGMA integrity_check');
    if (integrity[0]?.integrity_check !== 'ok') return failed('The file failed its integrity check.');

    const tables = await backup.select<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table'");
    const names = new Set(tables.map((t) => t.name));
    const missing = REQUIRED_TABLES.filter((t) => !names.has(t));
    if (missing.length > 0) return failed(`It is missing required data: ${missing.join(', ')}.`);

    const count = async (table: string) => (await backup.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n;
    return { ok: true, books: await count('books'), sections: await count('sections') };
  } catch (error) {
    return failed(`It could not be read. ${String(error)}`);
  } finally {
    await backup.close(url);
  }
}

/** Copies the database and keeps the copy only if it validates. */
export async function createBackup(kind: BackupKind): Promise<BackupCheck> {
  const db = await getDb();
  const target = await invoke<PreparedBackup>('backup_prepare', { kind });
  await db.execute('VACUUM INTO $1', [target.path]);

  const check = await validateBackup(target.relative);
  if (!check.ok) {
    await invoke('backup_delete', { kind, name: target.name });
    throw new Error(`The backup was not usable and was discarded. ${check.problem ?? ''}`);
  }
  const keep = KEEP[kind];
  if (keep !== null) await invoke('backup_prune', { kind, keep });
  return check;
}

export function listBackups(): Promise<BackupInfo[]> {
  return invoke<BackupInfo[]>('backup_list');
}

/**
 * Replaces the current data with a validated backup after saving a safety copy
 * of the current state. The caller must reload the app afterwards.
 */
export async function restoreBackup(backup: BackupInfo): Promise<void> {
  const check = await validateBackup(backup.relative);
  if (!check.ok) throw new Error(`This backup cannot be restored. ${check.problem ?? ''}`);

  await createBackup('safety');
  await closeDb();
  await invoke('backup_restore', { kind: backup.kind, name: backup.name });
}

/** Makes at most one automatic backup per local day, once there is something to protect. */
export async function runAutoBackupIfDue(now: Date = new Date()): Promise<boolean> {
  const today = localDateKey(now);
  if ((await getSetting<string | null>(LAST_AUTO_KEY, null)) === today) return false;

  const db = await getDb();
  const rows = await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM books');
  if (rows[0].n === 0) return false;

  await createBackup('auto');
  await setSetting(LAST_AUTO_KEY, today);
  return true;
}
