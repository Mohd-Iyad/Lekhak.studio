import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Book, ExportConfig, Section } from '../../src/types';
import { generatePdfBlob } from '../../src/services/exportPdf';

const book: Book = {
  id: 'hindi-book',
  title: 'नमस्ते दुनिया',
  author: 'लेखक',
  target_word_count: 1000,
  daily_word_goal: 100,
  status: 'active',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  sort_order: 0,
};

const section: Section = {
  id: 'hindi-chapter',
  book_id: book.id,
  parent_id: null,
  type: 'chapter',
  title: 'अध्याय एक',
  content: JSON.stringify({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'नमस्ते दुनिया। मेरा नाम आरव है।' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'यह हिंदी पीडीएफ़ परीक्षण है।' }] },
    ],
  }),
  word_count: 10,
  sort_order: 0,
  is_collapsed: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const config: ExportConfig = {
  format: 'pdf',
  includeTitlePage: true,
  includeAuthor: true,
  pageSize: 'A4',
  margins: { top: 54, bottom: 54, left: 54, right: 54 },
  fontFamily: 'Times New Roman',
  fontSize: 12,
  lineHeight: 1.5,
};

describe('PDF Unicode export', () => {
  it('embeds the font and preserves Devanagari glyph code points in a real PDF', async () => {
    const blob = await generatePdfBlob(book, [section], config);
    expect(blob.size).toBeGreaterThan(1000);

    const document = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const text = await page.getTextContent();
      pages.push(text.items.map((item) => 'str' in item ? item.str : '').join(' '));
    }

    const extracted = pages.join('\n');
    const compact = extracted.replace(/\s+/gu, '');
    expect(extracted).not.toContain('\u0000');
    for (const phrase of ['नमस्ते दुनिया', 'अध्याय एक', 'मेरा नाम आरव है']) {
      for (const codePoint of phrase.replace(/\s+/gu, '')) expect(compact).toContain(codePoint);
    }
  }, 30000);

  it('extracts Devanagari dependent vowel signs in logical text order across wrapped lines', async () => {
    const blob = await generatePdfBlob(book, [section], config);
    const pdfBytes = new Uint8Array(await blob.arrayBuffer());
    const document = await getDocument({ data: pdfBytes }).promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const text = await page.getTextContent();
      pages.push(text.items.map((item) => 'str' in item ? item.str : '').join(''));
    }
    const sentence = '\u0928\u092e\u0938\u094d\u0924\u0947\u0020\u0926\u0941\u0928\u093f\u092f\u093e\u0964\u0020\u092e\u0947\u0930\u093e\u0020\u0928\u093e\u092e\u0020\u0906\u0930\u0935\u0020\u0939\u0948\u0964';
    const extracted = pages.join('').replace(/\s+/gu, '');
    expect(extracted).toContain(sentence.replace(/\s+/gu, ''));
    const wrappedSection: Section = {
      ...section,
      content: JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: Array.from({ length: 24 }, () => sentence).join(' ') }] }],
      }),
    };
    const wrappedBlob = await generatePdfBlob(book, [wrappedSection], config);
    const wrappedDocument = await getDocument({ data: new Uint8Array(await wrappedBlob.arrayBuffer()) }).promise;
    const wrappedPages: string[] = [];
    for (let pageNumber = 1; pageNumber <= wrappedDocument.numPages; pageNumber++) {
      const page = await wrappedDocument.getPage(pageNumber);
      const text = await page.getTextContent();
      wrappedPages.push(text.items.map((item) => 'str' in item ? item.str : '').join(''));
    }
    const compactSentence = sentence.replace(/\s+/gu, '');
    const wrappedSentenceCount = wrappedPages.reduce((total, page) => total + page.replace(/\s+/gu, '').split(compactSentence).length - 1, 0);
    expect(wrappedSentenceCount).toBe(24);
  }, 30000);
});
