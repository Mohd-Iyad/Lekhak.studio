import React, { useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { BookFont, BookFormat, ChapterNumberStyle, TrimSize } from '../../types';
import { FONT_LABEL, FONT_STACK, SCENE_BREAKS, THEMES, TRIM_SIZES, applyTheme, formatNumber } from '../../services/bookFormat';
import { manuscriptOrder } from '../../services/manuscriptOrder';
import { BookPreview, Device } from './BookPreview';
import { Printer, Tablet, Smartphone, BookOpen, Upload, Check } from 'lucide-react';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border-b border-line px-5 py-4">
    <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{title}</h2>
    <div className="space-y-3">{children}</div>
  </section>
);

const Field: React.FC<{ label: string; htmlFor?: string; children: React.ReactNode }> = ({ label, htmlFor, children }) => (
  <div className="flex items-center justify-between gap-3">
    <label htmlFor={htmlFor} className="text-[12.5px] text-muted">{label}</label>
    <div className="flex min-w-0 justify-end">{children}</div>
  </div>
);

const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({ checked, onChange, label }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-line-strong'}`}>
    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] ${checked ? 'left-[18px]' : 'left-0.5'}`} />
  </button>
);

const selectClass = 'ls-input h-8 w-[170px] text-xs';

/** Book formatting and live preview: themes, typography and print layout for PDF and EPUB. */
export const FormatView: React.FC = () => {
  const { activeBook, sections, bookFormat, updateBookFormat, setCurrentView } = useAppStore();
  const [device, setDevice] = useState<Device>('print');
  const [jumpTo, setJumpTo] = useState<string | null>(null);

  const chapterChoices = useMemo(() => manuscriptOrder(sections).filter((s) => s.type !== 'scene'), [sections]);

  if (!activeBook || !bookFormat) {
    return <div className="flex h-full items-center justify-center text-sm text-muted">Loading book formatting…</div>;
  }
  const f = bookFormat;
  const set = (changes: Partial<BookFormat>) => void updateBookFormat(changes);

  const sample = (style: { numberStyle: ChapterNumberStyle; numberLabel: boolean }) =>
    style.numberStyle === 'none' ? 'Chapter' : style.numberLabel ? `Chapter ${formatNumber(1, style.numberStyle)}` : formatNumber(1, style.numberStyle);

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[340px] shrink-0 flex-col border-r border-line bg-panel">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-5">
          <h1 className="text-[13px] font-semibold">Format &amp; Preview</h1>
          <button type="button" onClick={() => void setCurrentView('export')} className="ls-btn ls-btn-primary ls-btn-sm">
            <Upload className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <Section title="Theme">
            <div className="grid grid-cols-2 gap-2.5">
              {THEMES.map((theme) => {
                const active = f.themeId === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => set(applyTheme(f, theme.id))}
                    aria-pressed={active}
                    title={theme.description}
                    className={`relative overflow-hidden rounded-lg border p-2.5 text-left transition-colors ${active ? 'border-accent bg-accent-soft/60' : 'border-line bg-surface hover:border-line-strong'}`}
                  >
                    <div className="flex h-[70px] flex-col justify-center rounded bg-[#fbfaf6] px-2 text-[#1d1a17]" style={{ textAlign: theme.headingAlign }}>
                      <span className="text-[7.5px] uppercase tracking-[0.18em] opacity-70" style={{ fontFamily: FONT_STACK[theme.headingFont] }}>{sample(theme)}</span>
                      <span className="mt-1 text-[12px] font-bold leading-none" style={{ fontFamily: FONT_STACK[theme.headingFont], textTransform: theme.headingUppercase ? 'uppercase' : 'none', letterSpacing: theme.headingUppercase ? '0.06em' : 0 }}>Aa</span>
                      <span className="mt-1.5 text-[8px] opacity-60" style={{ fontFamily: FONT_STACK[theme.bodyFont] }}>{theme.sceneBreak}</span>
                    </div>
                    <span className="mt-2 flex items-center justify-between text-[12px] font-medium">
                      {theme.name}
                      {active && <Check className="h-3.5 w-3.5 text-accent" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Chapter heading">
            <Field label="Numbering" htmlFor="fmt-number">
              <select id="fmt-number" value={f.numberStyle} onChange={(e) => set({ numberStyle: e.target.value as ChapterNumberStyle })} className={selectClass}>
                <option value="word">Words (One)</option>
                <option value="numeral">Numerals (1)</option>
                <option value="roman">Roman (I)</option>
                <option value="none">No number</option>
              </select>
            </Field>
            <Field label="“Chapter” label"><Switch label="Show the word Chapter" checked={f.numberLabel} onChange={(v) => set({ numberLabel: v })} /></Field>
            <Field label="Alignment">
              <div className="ls-segment">
                <button type="button" className="!min-w-0 !px-3 !text-xs" aria-pressed={f.headingAlign === 'left'} onClick={() => set({ headingAlign: 'left' })}>Left</button>
                <button type="button" className="!min-w-0 !px-3 !text-xs" aria-pressed={f.headingAlign === 'center'} onClick={() => set({ headingAlign: 'center' })}>Center</button>
              </div>
            </Field>
            <Field label="Heading font" htmlFor="fmt-hfont">
              <select id="fmt-hfont" value={f.headingFont} onChange={(e) => set({ headingFont: e.target.value as BookFont })} className={selectClass}>
                {(Object.keys(FONT_LABEL) as BookFont[]).map((font) => <option key={font} value={font}>{FONT_LABEL[font]}</option>)}
              </select>
            </Field>
            <Field label="Capitals"><Switch label="Uppercase chapter titles" checked={f.headingUppercase} onChange={(v) => set({ headingUppercase: v })} /></Field>
            <Field label="Rule under heading"><Switch label="Rule under heading" checked={f.headingRule} onChange={(v) => set({ headingRule: v })} /></Field>
          </Section>

          <Section title="Text">
            <Field label="Body font" htmlFor="fmt-bfont">
              <select id="fmt-bfont" value={f.bodyFont} onChange={(e) => set({ bodyFont: e.target.value as BookFont })} className={selectClass}>
                {(Object.keys(FONT_LABEL) as BookFont[]).map((font) => <option key={font} value={font}>{FONT_LABEL[font]}</option>)}
              </select>
            </Field>
            <Field label={`Size · ${f.fontSize} pt`} htmlFor="fmt-size">
              <input id="fmt-size" type="range" min={9} max={14} step={0.5} value={f.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} className="w-[170px]" />
            </Field>
            <Field label={`Line spacing · ${f.lineSpacing.toFixed(2)}`} htmlFor="fmt-line">
              <input id="fmt-line" type="range" min={1.1} max={2} step={0.05} value={f.lineSpacing} onChange={(e) => set({ lineSpacing: Number(e.target.value) })} className="w-[170px]" />
            </Field>
            <Field label="Paragraphs">
              <div className="ls-segment">
                <button type="button" className="!min-w-0 !px-3 !text-xs" aria-pressed={f.paragraphStyle === 'indent'} onClick={() => set({ paragraphStyle: 'indent' })}>Indented</button>
                <button type="button" className="!min-w-0 !px-3 !text-xs" aria-pressed={f.paragraphStyle === 'spaced'} onClick={() => set({ paragraphStyle: 'spaced' })}>Spaced</button>
              </div>
            </Field>
            <Field label="Drop cap"><Switch label="Drop cap on chapter openings" checked={f.dropCap} onChange={(v) => set({ dropCap: v })} /></Field>
            <Field label="Small-caps opening"><Switch label="Small capitals at chapter openings" checked={f.leadInSmallCaps} onChange={(v) => set({ leadInSmallCaps: v })} /></Field>
            <Field label="Scene break" htmlFor="fmt-break">
              <select id="fmt-break" value={f.sceneBreak} onChange={(e) => set({ sceneBreak: e.target.value })} className={selectClass}>
                {SCENE_BREAKS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </Field>
          </Section>

          <Section title="Print layout">
            <Field label="Trim size" htmlFor="fmt-trim">
              <select id="fmt-trim" value={f.trimSize} onChange={(e) => set({ trimSize: e.target.value as TrimSize })} className={selectClass}>
                {(Object.keys(TRIM_SIZES) as TrimSize[]).map((size) => <option key={size} value={size}>{TRIM_SIZES[size].label}</option>)}
              </select>
            </Field>
            <Field label="Running heads" htmlFor="fmt-heads">
              <select id="fmt-heads" value={f.runningHeads} onChange={(e) => set({ runningHeads: e.target.value as BookFormat['runningHeads'] })} className={selectClass}>
                <option value="author-title">Author · Title</option>
                <option value="title">Title only</option>
                <option value="none">None</option>
              </select>
            </Field>
            <Field label="Page numbers"><Switch label="Page numbers" checked={f.pageNumbers} onChange={(v) => set({ pageNumbers: v })} /></Field>
            <Field label="Chapters start a new page"><Switch label="Chapters start a new page" checked={f.chapterBreaks} onChange={(v) => set({ chapterBreaks: v })} /></Field>
            <Field label="Table of contents"><Switch label="Table of contents" checked={f.includeToc} onChange={(v) => set({ includeToc: v })} /></Field>
          </Section>
          <p className="px-5 py-4 text-[11px] leading-relaxed text-faint">
            Applies to formatted PDF and EPUB exports, and to chapter labels and scene breaks in DOCX. In PDF, a drop cap prints as a raised initial and margins are balanced on both sides.
          </p>
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-5">
          <div className="ls-segment" role="group" aria-label="Preview device">
            {([
              ['print', 'Print', Printer],
              ['kindle', 'Kindle', BookOpen],
              ['tablet', 'Tablet', Tablet],
              ['phone', 'Phone', Smartphone],
            ] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" aria-pressed={device === id} onClick={() => setDevice(id)} className="!min-w-0 !px-3 inline-flex items-center gap-1.5 !text-xs">
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <select aria-label="Jump to chapter" value={jumpTo ?? ''} onChange={(e) => setJumpTo(e.target.value || null)} className="ls-input h-8 w-[220px] text-xs">
            <option value="">Jump to…</option>
            {chapterChoices.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </div>
        <div className="min-h-0 flex-1 p-6">
          <BookPreview book={activeBook} sections={sections} format={f} device={device} jumpTo={jumpTo} />
        </div>
      </section>
    </div>
  );
};
