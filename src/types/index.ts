export type SectionType = 'front_matter' | 'part' | 'chapter' | 'scene' | 'back_matter';

/** Book elements a front/back matter section can be. NULL/undefined is an ordinary titled section. */
export type MatterKind =
  | 'title_page'
  | 'copyright'
  | 'dedication'
  | 'epigraph'
  | 'foreword'
  | 'preface'
  | 'prologue'
  | 'introduction'
  | 'epilogue'
  | 'afterword'
  | 'acknowledgments'
  | 'about_author'
  | 'also_by'
  | 'glossary';

export interface Book {
  id: string;
  title: string;
  subtitle?: string;
  author?: string;
  genre?: string;
  description?: string;
  target_word_count: number;
  daily_word_goal: number;
  cover_image_path?: string;
  status: 'active' | 'archived' | 'deleted';
  created_at: string;
  updated_at: string;
  last_opened_at?: string;
  sort_order: number;
  deleted_at?: string | null;
}

export interface Section {
  id: string;
  book_id: string;
  parent_id?: string | null;
  type: SectionType;
  title: string;
  content: string; // Tiptap JSON string
  word_count: number;
  sort_order: number;
  is_collapsed: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  deletion_batch?: string | null;
  matter_kind?: MatterKind | null;
  children?: Section[];
}

export interface SectionRecoveryDraft {
  section_id: string;
  book_id: string;
  book_title: string;
  section_title: string;
  content: string;
  base_updated_at: string;
  updated_at: string;
}

export interface WritingSession {
  id: string;
  book_id: string | null;
  section_id?: string | null;
  started_at: string;
  ended_at?: string | null;
  duration_seconds: number;
  words_start: number;
  words_end: number;
  words_added: number;
  is_sprint: boolean;
  sprint_duration_minutes?: number | null;
  paused_at?: string | null;
  paused_seconds: number;
}

export interface DailyStat {
  id: string;
  book_id?: string | null;
  date: string; // YYYY-MM-DD
  words_written: number;
  words_deleted: number;
  net_words: number;
  writing_time_seconds: number;
  sessions_count: number;
  goal_target: number;
  goal_achieved: boolean;
}

export interface Goal {
  id: string;
  book_id?: string | null;
  type: 'daily' | 'weekly' | 'monthly' | 'book';
  target_words: number;
  is_active: boolean;
  created_at: string;
}

export interface Character {
  id: string;
  book_id: string;
  name: string;
  description?: string;
  personality?: string;
  background?: string;
  relationships?: string; // JSON
  custom_fields?: string; // JSON
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Location {
  id: string;
  book_id: string;
  name: string;
  description?: string;
  details?: string;
  associated_chapters?: string; // JSON array of section IDs
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  book_id: string;
  section_id?: string | null;
  title?: string;
  content: string;
  type: 'note' | 'research';
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface JournalEntry {
  id: string;
  entry_date: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export type GlobalSearchKind = 'book' | 'section' | 'note' | 'character' | 'location' | 'journal';

export interface GlobalSearchResult {
  kind: GlobalSearchKind;
  entity_id: string;
  book_id: string | null;
  section_id: string | null;
  title: string;
  context: string;
  excerpt: string;
  book_title: string;
}

export interface ContentVersion {
  id: string;
  section_id: string;
  content: string;
  word_count: number;
  created_at: string;
}

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  editorFont: 'serif' | 'merriweather' | 'sans' | 'mono';
  editorFontSize: number;
  editorLineHeight: number;
  editorWidth: number; // in pixels, e.g. 750
  defaultDailyGoal: number;
  defaultBookTarget: number;
  defaultPaperTheme: PaperThemeId;
  autosaveIntervalSeconds: number;
  autoBackup: boolean;
  /** Curly quotes, em dashes and ellipses as you type. */
  smartTypography: boolean;
}

export type ExportFormat = 'docx' | 'pdf' | 'epub';

/** Print trim sizes offered by self-publishing printers, plus office paper. */
export type TrimSize = '5x8' | '5.25x8' | '5.5x8.5' | '6x9' | 'A5' | 'A4' | 'Letter';

export type ThemeId = 'classic' | 'modern' | 'romance' | 'fantasy' | 'minimal' | 'literary';
export type PaperThemeId = 'classic-white' | 'warm-ivory' | 'coffee-paper' | 'vintage-parchment' | 'soft-cream' | 'cool-mist' | 'midnight-ink';
export type ChapterNumberStyle = 'word' | 'numeral' | 'roman' | 'none';
export type BookFont = 'lora' | 'merriweather' | 'inter';

/** The look of a formatted book. A theme is a preset of these values; writers can adjust each one. */
export interface BookStyle {
  headingFont: BookFont;
  bodyFont: BookFont;
  numberStyle: ChapterNumberStyle;
  /** Show "Chapter" before the number ("Chapter One") or the number alone ("One"). */
  numberLabel: boolean;
  headingAlign: 'center' | 'left';
  headingUppercase: boolean;
  /** A thin rule under the chapter heading. */
  headingRule: boolean;
  sceneBreak: string;
  dropCap: boolean;
  leadInSmallCaps: boolean;
  paragraphStyle: 'indent' | 'spaced';
}

export interface BookFormat extends BookStyle {
  themeId: ThemeId;
  paperThemeId: PaperThemeId;
  trimSize: TrimSize;
  /** Body text size in points. */
  fontSize: number;
  lineSpacing: number;
  includeToc: boolean;
  runningHeads: 'title' | 'author-title' | 'none';
  pageNumbers: boolean;
  /** Start parts and chapters on a new page in print. */
  chapterBreaks: boolean;
}

export interface ExportConfig {
  format: ExportFormat;
  includeTitlePage: boolean;
  includeAuthor: boolean;
  pageSize: 'A4' | 'A5' | 'Letter';
  /** Book formatting (theme, trim size, typography). Absent means plain manuscript defaults. */
  bookFormat?: BookFormat;
  margins: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  selectedSectionIds?: string[]; // If undefined/empty, export all
}
