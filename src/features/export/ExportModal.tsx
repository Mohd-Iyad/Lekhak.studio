import React, { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { ExportConfig, ExportFormat } from '../../types';
import { writeAndVerify } from '../../services/exportFile';
import { getSectionsByBook, getSetting, setSetting } from '../../services/db';
import { manuscriptOrder } from '../../services/manuscriptOrder';
import { TRIM_SIZES, themeById, partLabel, partNumbers } from '../../services/bookFormat';
import { save } from '@tauri-apps/plugin-dialog';
import { readFile, writeFile } from '@tauri-apps/plugin-fs';
import { FileText, BookOpen, Upload, Check, AlertCircle, Loader2, FileType2 } from 'lucide-react';

type Scope = 'all' | 'parts' | 'chapters';
type Style = 'book' | 'manuscript';

interface ExportPrefs {
  format: ExportFormat;
  includeTitlePage: boolean;
  includeAuthor: boolean;
  pageSize: 'A4' | 'A5' | 'Letter';
  style?: Style;
}

const PREFS_KEY = 'export_prefs';

const FORMATS: Array<{ id: ExportFormat; name: string; blurb: string; icon: React.ElementType; filter: string }> = [
  { id: 'pdf', name: 'PDF', blurb: 'Print-ready, with proper layout and pagination.', icon: FileText, filter: 'PDF Document' },
  { id: 'docx', name: 'DOCX', blurb: 'Editable document for further editing or publishing.', icon: FileType2, filter: 'Microsoft Word Document' },
  { id: 'epub', name: 'EPUB', blurb: 'Reflowable ebook for Kindle, Apple Books, Kobo and more.', icon: BookOpen, filter: 'EPUB ebook' },
];

/** Export screen. Exports are copies; the manuscript in the database is never changed. */
export const ExportModal: React.FC = () => {
  const { activeBook, sections, bookFormat, previousView, setCurrentView, flushPendingSave, notify } = useAppStore();

  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [style, setStyle] = useState<Style>('book');
  const [includeTitlePage, setIncludeTitlePage] = useState(true);
  const [includeAuthor, setIncludeAuthor] = useState(true);
  const [pageSize, setPageSize] = useState<'A4' | 'A5' | 'Letter'>('Letter');
  const [scope, setScope] = useState<Scope>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  useEffect(() => {
    getSetting<ExportPrefs | null>(PREFS_KEY, null)
      .then((prefs) => {
        if (!prefs) return;
        setFormat(prefs.format);
        setIncludeTitlePage(prefs.includeTitlePage);
        setIncludeAuthor(prefs.includeAuthor);
        setPageSize(prefs.pageSize);
        if (prefs.style) setStyle(prefs.style);
      })
      .catch((err) => notify('error', `Your last export settings could not be loaded. ${String(err)}`));
  }, [notify]);

  const ordered = useMemo(() => manuscriptOrder(sections), [sections]);
  const partNo = useMemo(() => partNumbers(sections), [sections]);
  const parts = ordered.filter((s) => s.type === 'part');
  const chapters = ordered.filter((s) => s.type !== 'part' && s.type !== 'scene');
  const choices = scope === 'parts' ? parts : chapters;

  if (!activeBook) return null;

  const effectiveStyle: Style = format === 'epub' ? 'book' : style;
  const theme = bookFormat ? themeById(bookFormat.themeId) : null;
  const close = () => void setCurrentView(previousView === 'export' ? 'editor' : previousView);
  const toggle = (id: string) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));

  const handleExport = async () => {
    setExportError(null);
    setExportSuccess(null);
    const chosen = selectedIds.filter((id) => choices.some((c) => c.id === id));
    if (scope !== 'all' && chosen.length === 0) {
      setExportError(scope === 'parts' ? 'Choose at least one part to export.' : 'Choose at least one chapter to export.');
      return;
    }

    try {
      setIsExporting(true);
      if (!(await flushPendingSave())) throw new Error('Your latest changes could not be saved, so the export was stopped.');

      const spec = FORMATS.find((f) => f.id === format) ?? FORMATS[0];
      const filePath = await save({
        defaultPath: `${activeBook.title.replace(/[^a-zA-Z0-9_\- ]/g, '_').trim() || 'manuscript'}.${format}`,
        filters: [{ name: spec.filter, extensions: [format] }],
      });
      if (!filePath) return; // The writer cancelled the dialog.

      const config: ExportConfig = {
        format,
        includeTitlePage,
        includeAuthor,
        pageSize,
        bookFormat: effectiveStyle === 'book' && bookFormat ? bookFormat : undefined,
        margins: { top: 54, bottom: 54, left: 54, right: 54 },
        fontFamily: 'Times New Roman',
        fontSize: 12,
        lineHeight: 1.5,
        selectedSectionIds: scope === 'all' ? undefined : chosen,
      };

      // Read from the database so the export is exactly what was saved.
      const current = await getSectionsByBook(activeBook.id);
      const blob =
        format === 'docx'
          ? await (await import('../../services/exportDocx')).generateDocxBlob(activeBook, current, config)
          : format === 'pdf'
            ? await (await import('../../services/exportPdf')).generatePdfBlob(activeBook, current, config)
            : await (await import('../../services/exportEpub')).generateEpubBlob(activeBook, current, config);

      await writeAndVerify(filePath, new Uint8Array(await blob.arrayBuffer()), {
        writeFile: (path, data) => writeFile(path, data),
        readFile: (path) => readFile(path),
      });
      setExportSuccess(filePath);

      setSetting<ExportPrefs>(PREFS_KEY, { format, includeTitlePage, includeAuthor, pageSize, style }).catch((err) =>
        notify('error', `Your export settings could not be remembered. ${String(err)}`)
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExporting(false);
    }
  };

  const radio = (value: Scope, label: string) => (
    <label className="flex cursor-pointer items-center gap-2.5 py-1.5 text-[13px]">
      <input type="radio" name="scope" checked={scope === value} onChange={() => { setScope(value); setSelectedIds([]); }} />
      <span>{label}</span>
    </label>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[920px] px-8 py-8">
        <h1 className="text-[22px] font-semibold tracking-tight">Export Your Manuscript</h1>
        <p className="mt-1 text-[13px] text-muted">Choose a format and settings for your book. Exports are copies; your manuscript is never changed.</p>

        <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-[1fr_280px]">
          <div className="space-y-3">
            {FORMATS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFormat(f.id)}
                aria-pressed={format === f.id}
                className={`flex w-full items-start gap-4 rounded-xl border p-4 text-left transition-colors ${format === f.id ? 'border-accent bg-accent-soft/60' : 'border-line bg-surface hover:border-line-strong'}`}
              >
                <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${format === f.id ? 'border-accent text-accent-ink' : 'border-line-strong text-muted'}`}>
                  <f.icon className="h-5 w-5" strokeWidth={1.6} />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{f.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">{f.blurb}</span>
                </span>
              </button>
            ))}

            <section className="ls-card space-y-4 p-4">
              {format !== 'epub' && (
                <div>
                  <p className="ls-label">Style</p>
                  <div className="ls-segment">
                    <button type="button" aria-pressed={style === 'book'} onClick={() => setStyle('book')}>Formatted book</button>
                    <button type="button" aria-pressed={style === 'manuscript'} onClick={() => setStyle('manuscript')}>Standard manuscript</button>
                  </div>
                </div>
              )}
              {effectiveStyle === 'book' ? (
                <p className="text-xs leading-relaxed text-muted">
                  Uses the <strong className="text-ink">{theme?.name ?? 'Classic'}</strong> theme
                  {format !== 'epub' && bookFormat ? <> on <strong className="text-ink">{TRIM_SIZES[bookFormat.trimSize].label}</strong> pages</> : null}
                  {bookFormat?.includeToc ? ', with a table of contents' : ''}.{' '}
                  <button type="button" onClick={() => void setCurrentView('format')} className="text-accent underline-offset-2 hover:underline">Change in Format &amp; Preview</button>
                </p>
              ) : (
                <div>
                  <p className="ls-label">Page size</p>
                  <div className="flex gap-4 text-[13px]">
                    {(['Letter', 'A4', 'A5'] as const).map((size) => (
                      <label key={size} className="flex cursor-pointer items-center gap-1.5">
                        <input type="radio" name="pageSize" checked={pageSize === size} onChange={() => setPageSize(size)} />
                        <span>{size}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={includeTitlePage} onChange={(e) => setIncludeTitlePage(e.target.checked)} />
                  <span>Generate title page</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={includeAuthor} onChange={(e) => setIncludeAuthor(e.target.checked)} />
                  <span>Include author name{activeBook.author ? ` (${activeBook.author})` : ''}</span>
                </label>
              </div>
            </section>
          </div>

          <div className="space-y-4">
            <section className="ls-card p-4">
              <p className="mb-1 text-xs font-medium text-muted">Export Scope</p>
              {radio('all', 'Entire Book')}
              {radio('parts', 'Selected Parts')}
              {radio('chapters', 'Selected Chapters')}
              {scope !== 'all' && (
                <div className="mt-2 max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-line p-1.5">
                  {choices.length === 0 && <p className="p-2 text-xs text-faint">{scope === 'parts' ? 'This book has no parts.' : 'This book has no chapters.'}</p>}
                  {choices.map((c) => (
                    <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-hover">
                      <input type="checkbox" checked={selectedIds.includes(c.id)} onChange={() => toggle(c.id)} />
                      <span className="truncate">{c.type === 'part' ? partLabel(c, partNo.get(c.id)) : c.title}</span>
                    </label>
                  ))}
                </div>
              )}
            </section>

            <button type="button" data-testid="export-run" onClick={() => void handleExport()} disabled={isExporting} className="ls-btn ls-btn-primary h-10 w-full">
              {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              <span>{isExporting ? `Generating ${format.toUpperCase()}…` : 'Export'}</span>
            </button>
            <button type="button" onClick={close} className="ls-btn ls-btn-ghost h-9 w-full">Cancel</button>

            {exportError && (
              <div data-testid="export-error" className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-danger select-text">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{exportError}</span>
              </div>
            )}
            {exportSuccess && (
              <div data-testid="export-success" className="flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-xs text-success select-text">
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">Saved and verified: {exportSuccess}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
