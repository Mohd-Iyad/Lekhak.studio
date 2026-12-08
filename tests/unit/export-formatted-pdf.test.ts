import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Book, ExportConfig, Section } from '../../src/types';
import { generatePdfBlob } from '../../src/services/exportPdf';
import { DEFAULT_BOOK_FORMAT, applyTheme, matterContent } from '../../src/services/bookFormat';

// Real pdfmake with the bundled theme fonts (no mocks): checks the formatted book end to end.

const book: Book = {
  id: 'fmt', title: 'The Ashen Crown', author: 'R. Writer', target_word_count: 1000, daily_word_goal: 100,
  status: 'active', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', sort_order: 0,
};

let tick = 0;
function section(id: string, type: Section['type'], title: string, parent: string | null, sort: number, content = ''): Section {
  tick += 1;
  return {
    id, book_id: book.id, parent_id: parent, type, title, content, word_count: 0, sort_order: sort, is_collapsed: false,
    created_at: `2026-01-01T00:00:${String(tick).padStart(2, '0')}.000Z`, updated_at: '2026-01-01T00:00:00.000Z',
  };
}
const doc = (...content: unknown[]) => JSON.stringify({ type: 'doc', content });
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

const rows: Section[] = [
  { ...section('cr', 'front_matter', 'Copyright', null, 0, matterContent('copyright', book, new Date('2026-06-01'))), matter_kind: 'copyright' },
  section('c1', 'chapter', 'The Silent City', null, 1, doc(para('Once its streets had carried the noise of merchants.'), { type: 'horizontalRule' }, para('Aarav pulled his cloak tighter.'))),
  section('c2', 'chapter', 'Chapter 2', null, 2, doc(para('The road north was empty.'))),
];

const config = (themeId: Parameters<typeof applyTheme>[1], trimSize = '6x9' as const): ExportConfig => ({
  format: 'pdf', includeTitlePage: true, includeAuthor: true, pageSize: 'Letter',
  bookFormat: { ...applyTheme(DEFAULT_BOOK_FORMAT, themeId), trimSize },
  margins: { top: 54, bottom: 54, left: 54, right: 54 }, fontFamily: 'Times New Roman', fontSize: 12, lineHeight: 1.5,
});

async function read(blob: Blob) {
  const pdf = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false }).promise;
  const pages: string[] = [];
  const first = await pdf.getPage(1);
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    // pdf.js splits words and letter-spaced capitals into separate items; collapse that spacing.
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' ').replace(/\s+/g, ' '));
  }
  return { pages, view: first.view };
}

/** Text with all spacing removed, for letter-spaced headings such as "C H A P T E R". */
const squash = (text: string) => text.replace(/\s+/g, '');

describe('formatted book PDF', () => {
  it('uses the trim size, theme heading, contents and page numbers', async () => {
    const { pages, view } = await read(await generatePdfBlob(book, rows, config('classic')));
    expect(view.slice(2).map(Math.round)).toEqual([432, 648]);
    const text = pages.join('\n');
    expect(pages[0]).toContain('The Ashen Crown');
    expect(squash(text)).toContain('CHAPTERONE');
    expect(text).toContain('The Silent City');
    expect(squash(text)).toContain('CHAPTERTWO');
    expect(squash(text)).toContain('***');
    expect(text).toContain('Aarav pulled his cloak tighter.');
    // Each chapter starts a new page.
    const chapterOnePage = pages.findIndex((p) => p.includes('merchants'));
    const chapterTwoPage = pages.findIndex((p) => p.includes('road north'));
    expect(chapterOnePage).toBeGreaterThan(0);
    expect(chapterTwoPage).toBeGreaterThan(chapterOnePage);
    // The contents page lists each chapter with the page it actually starts on.
    const contents = pages.find((p) => p.startsWith('Contents') || p.includes(' Contents '))!;
    expect(contents).toContain(`Chapter One: The Silent City ${chapterOnePage + 1}`);
    expect(contents).toContain(`Chapter Two ${chapterTwoPage + 1}`);
  }, 15000);

  it('puts the copyright page before the contents with no heading of its own', async () => {
    const { pages } = await read(await generatePdfBlob(book, rows, config('modern', '5.5x8.5')));
    const copyrightPage = pages.findIndex((p) => p.includes('All rights reserved'));
    const contentsPage = pages.findIndex((p) => p.includes('Contents'));
    expect(copyrightPage).toBeGreaterThan(0);
    expect(contentsPage).toBeGreaterThan(copyrightPage);
    expect(squash(pages[copyrightPage])).not.toContain('COPYRIGHT');
    expect(pages[copyrightPage]).not.toContain('Contents');
  }, 15000);

  it('renders every theme with its embedded fonts', async () => {
    for (const theme of ['classic', 'modern', 'romance', 'fantasy', 'minimal', 'literary'] as const) {
      const blob = await generatePdfBlob(book, rows, config(theme));
      const head = new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()).subarray(0, 5));
      expect(head).toBe('%PDF-');
      const { pages } = await read(blob);
      expect(pages.join(' ')).toContain('road north');
    }
  }, 30000);
});
