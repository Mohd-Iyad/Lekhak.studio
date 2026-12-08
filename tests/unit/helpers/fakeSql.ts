// A stand-in for tauri-plugin-sql that runs real SQL on a real SQLite engine,
// starting from the same migration file the application ships.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

// Every migration the app ships, applied in version order.
const MIGRATION = ['001_initial.sql', '002_matter_kind.sql', '003_journal_entries.sql', '004_section_recovery_drafts.sql']
  .map((file) => readFileSync(`src-tauri/migrations/${file}`, 'utf8'))
  .join('\n');
const APP_URL = 'sqlite:lekhakstudio.db';

interface SqlState {
  connections: Map<string, DatabaseSync>;
  shouldFail: ((sql: string) => boolean) | null;
}

// Held on globalThis so a module reset behaves like an app restart with the same file.
const holder = globalThis as unknown as { __fakeSql?: SqlState };
const state: SqlState = (holder.__fakeSql ??= { connections: new Map(), shouldFail: null });

// SQLite treats $1 as a named parameter; ?1 is the positional form the plugin's binding gives.
const positional = (sql: string) => sql.replace(/\$(\d+)/g, '?$1');

function connect(url: string): DatabaseSync {
  let db = state.connections.get(url);
  if (!db) {
    db = new DatabaseSync(url === APP_URL ? ':memory:' : url.replace(/^sqlite:/, ''));
    if (url === APP_URL) db.exec(MIGRATION);
    state.connections.set(url, db);
  }
  return db;
}

export default class FakeDatabase {
  constructor(private readonly url: string) {}

  static async load(url: string): Promise<FakeDatabase> {
    connect(url);
    return new FakeDatabase(url);
  }

  async execute(sql: string, values: unknown[] = []) {
    if (state.shouldFail?.(sql)) throw new Error('simulated database failure');
    const result = connect(this.url).prepare(positional(sql)).run(...(values as never[]));
    return { rowsAffected: Number(result.changes), lastInsertId: Number(result.lastInsertRowid) };
  }

  async select<T>(sql: string, values: unknown[] = []): Promise<T> {
    return connect(this.url).prepare(positional(sql)).all(...(values as never[])) as T;
  }

  async close(url?: string): Promise<boolean> {
    const target = url ?? this.url;
    state.connections.get(target)?.close();
    state.connections.delete(target);
    return true;
  }
}

/** Starts a test from an empty, freshly migrated database. */
export function resetDatabase(): void {
  for (const db of state.connections.values()) db.close();
  state.connections.clear();
  state.shouldFail = null;
}

export function failWhen(predicate: ((sql: string) => boolean) | null): void {
  state.shouldFail = predicate;
}

export function rawQuery<T>(sql: string, url: string = APP_URL): T[] {
  return connect(url).prepare(sql).all() as T[];
}
