-- Version 1 of the lekhakstudio schema. Applied by tauri-plugin-sql when the database opens.
-- Never edit this file after a release; add a new numbered migration instead.

CREATE TABLE books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT,
  author TEXT,
  genre TEXT,
  description TEXT,
  target_word_count INTEGER DEFAULT 80000,
  daily_word_goal INTEGER DEFAULT 1000,
  cover_image_path TEXT,
  status TEXT DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_opened_at TEXT,
  sort_order INTEGER DEFAULT 0,
  deleted_at TEXT
);

CREATE TABLE sections (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  parent_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT DEFAULT '',
  word_count INTEGER DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  is_collapsed BOOLEAN DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  deletion_batch TEXT,
  FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES sections(id) ON DELETE CASCADE
);

CREATE TABLE writing_sessions (
  id TEXT PRIMARY KEY,
  book_id TEXT,
  section_id TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  duration_seconds INTEGER DEFAULT 0,
  words_start INTEGER DEFAULT 0,
  words_end INTEGER DEFAULT 0,
  words_added INTEGER DEFAULT 0,
  is_sprint BOOLEAN DEFAULT 0,
  sprint_duration_minutes INTEGER,
  paused_at TEXT,
  paused_seconds INTEGER DEFAULT 0,
  FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE SET NULL
);

CREATE TABLE daily_stats (
  id TEXT PRIMARY KEY,
  book_id TEXT,
  date TEXT NOT NULL,
  words_written INTEGER DEFAULT 0,
  words_deleted INTEGER DEFAULT 0,
  net_words INTEGER DEFAULT 0,
  writing_time_seconds INTEGER DEFAULT 0,
  sessions_count INTEGER DEFAULT 0,
  goal_target INTEGER DEFAULT 0,
  goal_achieved BOOLEAN DEFAULT 0,
  FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  UNIQUE(book_id, date)
);

CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  book_id TEXT,
  type TEXT NOT NULL,
  target_words INTEGER NOT NULL,
  is_active BOOLEAN DEFAULT 1,
  created_at TEXT NOT NULL,
  FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE TABLE characters (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  personality TEXT,
  background TEXT,
  relationships TEXT,
  custom_fields TEXT,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE TABLE locations (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  details TEXT,
  associated_chapters TEXT,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  section_id TEXT,
  title TEXT,
  content TEXT DEFAULT '',
  type TEXT DEFAULT 'note',
  sort_order INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE SET NULL
);

CREATE TABLE content_versions (
  id TEXT PRIMARY KEY,
  section_id TEXT NOT NULL,
  content TEXT NOT NULL,
  word_count INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_sections_book ON sections(book_id);
CREATE INDEX idx_sections_parent ON sections(parent_id);
CREATE INDEX idx_sections_batch ON sections(deletion_batch);
CREATE INDEX idx_daily_stats_date ON daily_stats(date);
CREATE INDEX idx_books_status ON books(status);
CREATE INDEX idx_versions_section ON content_versions(section_id, created_at);
CREATE INDEX idx_sessions_open ON writing_sessions(ended_at);
