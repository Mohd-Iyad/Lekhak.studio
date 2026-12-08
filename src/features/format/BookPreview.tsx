import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Book, BookFormat, Section } from '../../types';
import { TRIM_SIZES, FONT_STACK } from '../../services/bookFormat';
import { bookCss, escapeHtml, renderBook } from '../../services/bookHtml';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export type Device = 'print' | 'kindle' | 'tablet' | 'phone';

/** Screen sizes in CSS pixels for the ebook previews; print uses the trim size. */
const SCREENS: Record<Exclude<Device, 'print'>, { width: number; height: number; padding: number; fontPx: number; bezel: number }> = {
  kindle: { width: 380, height: 520, padding: 26, fontPx: 15, bezel: 22 },
  tablet: { width: 440, height: 590, padding: 34, fontPx: 15, bezel: 18 },
  phone: { width: 300, height: 600, padding: 18, fontPx: 14, bezel: 12 },
};

const PX_PER_PT = 96 / 72;
const COLUMN_GAP = 48;
const SCOPE = '.ls-preview';

interface Props {
  book: Book;
  sections: Section[];
  format: BookFormat;
  device: Device;
  /** Section to jump to when it changes. */
  jumpTo?: string | null;
}

/**
 * Paginates the themed book with CSS columns: each column is one page, and the
 * viewport scrolls one page at a time. The markup is the same as EPUB export.
 */
export const BookPreview: React.FC<Props> = ({ book, sections, format, device, jumpTo }) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [tocPages, setTocPages] = useState<Record<string, number>>({});
  const [maxHeight, setMaxHeight] = useState(640);

  // Fit the page to the available height.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => setMaxHeight(Math.max(360, host.clientHeight - 90)));
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const geometry = useMemo(() => {
    if (device === 'print') {
      const trim = TRIM_SIZES[format.trimSize];
      const scale = Math.min(1.2, maxHeight / (trim.height * PX_PER_PT));
      const px = (pt: number) => pt * PX_PER_PT * scale;
      const side = (trim.margins.inside + trim.margins.outside) / 2;
      return {
        width: px(trim.width), height: px(trim.height),
        padX: px(side), padTop: px(trim.margins.top + format.fontSize), padBottom: px(trim.margins.bottom + format.fontSize),
        fontPx: px(format.fontSize), bezel: 0, print: true,
      };
    }
    const s = SCREENS[device];
    const scale = Math.min(1, maxHeight / (s.height + s.bezel * 2));
    return {
      width: s.width * scale, height: s.height * scale, padX: s.padding * scale, padTop: s.padding * scale, padBottom: s.padding * scale,
      fontPx: s.fontPx * scale, bezel: s.bezel * scale, print: false,
    };
  }, [device, format.trimSize, format.fontSize, maxHeight]);

  const innerWidth = Math.max(60, geometry.width - geometry.padX * 2);
  const innerHeight = Math.max(60, geometry.height - geometry.padTop - geometry.padBottom);
  const stride = innerWidth + COLUMN_GAP;

  const rendered = useMemo(() => renderBook(sections, format), [sections, format]);

  const html = useMemo(() => {
    const title = `<section class="generated-title" id="pv-title"><h1>${escapeHtml(book.title)}</h1>${book.subtitle ? `<p class="subtitle">${escapeHtml(book.subtitle)}</p>` : ''}${book.author ? `<p class="author">${escapeHtml(book.author)}</p>` : ''}</section>`;
    const firstTitled = rendered.findIndex((r) => r.tocTitle && r.kind !== 'scene');
    const toc = format.includeToc
      ? `<section class="generated-toc" id="pv-toc"><h2>Contents</h2>${rendered
          .filter((r) => r.tocTitle)
          .map((r) => `<p class="toc-row"><span>${escapeHtml(r.tocTitle)}</span><span class="toc-dots"></span><span class="toc-page">${tocPages[r.id] ?? ''}</span></p>`)
          .join('')}</section>`
      : '';
    const body = rendered.map((r, index) => (index === firstTitled ? toc : '') + r.html).join('');
    return title + (firstTitled < 0 ? toc : '') + body;
  }, [rendered, book, format.includeToc, tocPages]);

  const css = useMemo(() => {
    const heading = FONT_STACK[format.headingFont];
    return `${bookCss(format, SCOPE)}
${SCOPE} .book { font-size: ${geometry.fontPx}px; }
${SCOPE} section.chapter, ${SCOPE} section.part, ${SCOPE} section.matter, ${SCOPE} section.generated-toc { break-before: column; }
${SCOPE} .generated-title { text-align: center; padding-top: 30%; font-family: ${heading}; }
${SCOPE} .generated-title h1 { font-size: 2.1em; margin: 0 0 0.4em; line-height: 1.2; }
${SCOPE} .generated-title .subtitle { font-style: italic; text-indent: 0; text-align: center; }
${SCOPE} .generated-title .author { margin-top: 3em; text-indent: 0; text-align: center; letter-spacing: 0.12em; text-transform: uppercase; font-size: 0.85em; }
${SCOPE} .generated-toc h2 { text-align: center; font-family: ${heading}; font-size: 1.4em; margin: 2em 0 1.4em; }
${SCOPE} .toc-row { display: flex; align-items: baseline; gap: 0.4em; text-indent: 0; text-align: left; margin: 0 0 0.45em; }
${SCOPE} .toc-dots { flex: 1; border-bottom: 1px dotted currentColor; opacity: 0.35; transform: translateY(-0.25em); }
${SCOPE} .part-heading { margin-top: 0; padding-top: 35%; }`;
  }, [format, geometry.fontPx]);

  /** Page index of an element inside the paginated viewport. */
  const pageOf = useCallback((el: HTMLElement): number => {
    const viewport = viewportRef.current;
    if (!viewport) return 0;
    const origin = viewport.getBoundingClientRect().left - viewport.scrollLeft;
    return Math.max(0, Math.floor((el.getBoundingClientRect().left - origin + 1) / stride));
  }, [stride]);

  const measure = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const count = Math.max(1, Math.round((viewport.scrollWidth + COLUMN_GAP) / stride));
    setPageCount(count);
    setPage((p) => Math.min(p, count - 1));
    if (!format.includeToc) return;
    const next: Record<string, number> = {};
    for (const r of rendered) {
      if (!r.tocTitle) continue;
      const el = viewport.querySelector<HTMLElement>(`#${r.id}`);
      if (el) next[r.id] = pageOf(el) + 1;
    }
    setTocPages((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [stride, rendered, format.includeToc, pageOf]);

  useLayoutEffect(() => {
    measure();
    let cancelled = false;
    void document.fonts.ready.then(() => { if (!cancelled) measure(); });
    return () => { cancelled = true; };
  }, [html, css, measure]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollLeft = page * stride;
  }, [page, stride, html]);

  useEffect(() => {
    if (!jumpTo) return;
    const target = rendered.find((r) => r.sectionId === jumpTo);
    const el = target ? viewportRef.current?.querySelector<HTMLElement>(`#${target.id}`) : null;
    if (el) setPage(pageOf(el));
  }, [jumpTo, rendered, pageOf]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown') setPage((p) => Math.min(pageCount - 1, p + 1));
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') setPage((p) => Math.max(0, p - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pageCount]);

  const pageNumber = page + 1;
  const head = format.runningHeads === 'none' || page === 0
    ? ''
    : format.runningHeads === 'author-title' && pageNumber % 2 === 0 && book.author ? book.author : book.title;
  const paper = geometry.print ? '#fbfaf6' : device === 'kindle' ? '#f4f1e8' : '#ffffff';
  const showFooter = geometry.print ? format.pageNumbers && page > 0 : true;

  return (
    <div ref={hostRef} className="flex h-full min-h-0 flex-col items-center justify-center gap-4">
      <div
        className={`relative shrink-0 ${geometry.print ? 'rounded-[2px] shadow-[0_18px_50px_rgba(0,0,0,0.45)]' : 'rounded-[26px] bg-[#16151c] shadow-[0_18px_50px_rgba(0,0,0,0.5)] ring-1 ring-white/10'}`}
        style={{ padding: geometry.bezel }}
      >
        <div className={`relative overflow-hidden ${geometry.print ? '' : 'rounded-[10px]'}`} style={{ width: geometry.width, height: geometry.height, background: paper, color: '#1d1a17' }}>
          {geometry.print && head && (
            <div className="absolute inset-x-0 text-center uppercase" style={{ top: geometry.padTop * 0.45, fontSize: geometry.fontPx * 0.7, letterSpacing: '0.12em', color: '#6b665e', fontFamily: FONT_STACK[format.headingFont] }}>
              {head}
            </div>
          )}
          <div ref={viewportRef} className="ls-preview absolute overflow-hidden select-text" style={{ left: geometry.padX, top: geometry.padTop, width: innerWidth, height: innerHeight }}>
            <style>{css}</style>
            <div
              className="book"
              style={{ height: innerHeight, columnWidth: innerWidth, columnGap: COLUMN_GAP, columnFill: 'auto' }}
              // Safe: renderBook escapes all manuscript text and emits only whitelisted markup.
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
          {showFooter && (
            <div className="absolute inset-x-0 text-center" style={{ bottom: geometry.padBottom * 0.35, fontSize: geometry.fontPx * 0.75, color: '#6b665e' }}>
              {geometry.print ? pageNumber : `${Math.round((pageNumber / pageCount) * 100)}%`}
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3 text-xs text-muted">
        <button type="button" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} className="ls-icon-btn" aria-label="Previous page" title="Previous page (←)">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="min-w-[110px] text-center tabular-nums">Page {pageNumber} of {pageCount}</span>
        <button type="button" onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))} disabled={page >= pageCount - 1} className="ls-icon-btn" aria-label="Next page" title="Next page (→)">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
