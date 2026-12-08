-- Short-lived snapshots for edits interrupted before canonical autosave completes.
-- A draft is valid only while its base section timestamp remains current.
CREATE TABLE section_recovery_drafts (
  section_id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  content TEXT NOT NULL,
  base_updated_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE,
  FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE INDEX idx_section_recovery_drafts_book ON section_recovery_drafts(book_id);
