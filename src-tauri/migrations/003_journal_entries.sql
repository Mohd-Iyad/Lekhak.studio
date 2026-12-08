-- Version 3: standalone, offline journal entries. Existing manuscript data is untouched.
CREATE TABLE journal_entries (
  id TEXT PRIMARY KEY,
  entry_date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_journal_entries_date ON journal_entries(entry_date DESC, updated_at DESC);
