import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { Book, ExportConfig, Section } from '../../src/types';
import { DEFAULT_BOOK_FORMAT, applyTheme } from '../../src/services/bookFormat';

const { captured } = vi.hoisted(() => ({
  captured: {
    definition: undefined as Record<string, unknown> | undefined,
    fonts: undefined as Record<string, Record<string, string>> | undefined,
    vfs: undefined as Record<string, string> | undefined,
  },
}));

// Matches the real pdfmake 0.3 contract: getBlob takes no callback and returns a promise.
vi.mock('pdfmake/build/pdfmake', () => ({
  default: {
    addVirtualFileSystem: (vfs: Record<string, string>) => { captured.vfs = vfs; },
    addFonts: (fonts: Record<string, Record<string, string>>) => { captured.fonts = fonts; },
    setUrlAccessPolicy: () => undefined,
    createPdf: (definition: Record<string, unknown>) => {
      captured.definition = definition;
      return { getBlob: () => Promise.resolve(new Blob(['%PDF-1.7'])) };
    },
  },
}));
vi.mock('pdfmake/build/vfs_fonts', () => ({ default: {} }));

import { generateDocxBlob } from '../../src/services/exportDocx';
import { generatePdfBlob } from '../../src/services/exportPdf';

const book: Book = {
  id: 'b1',
  title: 'The Book',
  author: 'A. Writer',
  target_word_count: 1000,
  daily_word_goal: 100,
  status: 'active',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  sort_order: 0,
};

const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const item = (...content: unknown[]) => ({ type: 'listItem', content });
const doc = (...content: unknown[]) => JSON.stringify({ type: 'doc', content });

let tick = 0;
function section(id: string, type: Section['type'], title: string, parent: string | null, sort: number, content = ''): Section {
  tick += 1;
  return {
    id,
    book_id: 'b1',
    parent_id: parent,
    type,
    title,
    content,
    word_count: 0,
    sort_order: sort,
    is_collapsed: false,
    created_at: `2026-01-01T00:00:${String(tick).padStart(2, '0')}.000Z`,
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

// As stored: flat rows sorted by sort_order, where "Late Chapter" was added to
// Part One after Part Two already existed.
const flatRows: Section[] = [
  section('p1', 'part', 'Part One', null, 0),
  section('c1', 'chapter', 'First Chapter', 'p1', 0, doc(para('alpha body'))),
  section('p2', 'part', 'Part Two', null, 2),
  section('c2', 'chapter', 'Second Chapter', 'p2', 3, doc(para('beta body'))),
  section('c3', 'chapter', 'Late Chapter', 'p1', 4, doc(para('gamma body'))),
];

const listRows: Section[] = [
  section(
    'c9',
    'chapter',
    'Lists',
    null,
    0,
    doc(
      { type: 'bulletList', content: [item(para('bullet one')), item(para('bullet two'))] },
      { type: 'orderedList', content: [item(para('number one')), item(para('number two'))] }
    )
  ),
];

const config: ExportConfig = {
  format: 'docx',
  includeTitlePage: false,
  includeAuthor: false,
  pageSize: 'A4',
  margins: { top: 54, bottom: 54, left: 54, right: 54 },
  fontFamily: 'Times New Roman',
  fontSize: 12,
  lineHeight: 1.5,
};

async function docxXml(rows: Section[]): Promise<string> {
  const blob = await generateDocxBlob(book, rows, config);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  return zip.file('word/document.xml')!.async('string');
}

const docxText = (xml: string) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]);

function pdfStrings(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string') out.push(node);
  else if (Array.isArray(node)) node.forEach((n) => pdfStrings(n, out));
  else if (node && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    for (const key of ['text', 'ul', 'ol', 'stack', 'columns']) if (key in o) pdfStrings(o[key], out);
  }
  return out;
}

async function pdfContent(rows: Section[]): Promise<string[]> {
  await generatePdfBlob(book, rows, { ...config, format: 'pdf' });
  return pdfStrings(captured.definition!.content).filter((s) => s.trim());
}

const orderIsHierarchical = (t: string[]) => {
  const pos = (s: string) => t.indexOf(s);
  expect(pos('Part One')).toBeGreaterThanOrEqual(0);
  expect(pos('Late Chapter')).toBeGreaterThan(pos('First Chapter'));
  expect(pos('Late Chapter')).toBeLessThan(pos('Part Two'));
  expect(pos('Second Chapter')).toBeGreaterThan(pos('Part Two'));
};

describe('DOCX export', () => {
  it('keeps a chapter under its own part', async () => {
    orderIsHierarchical(docxText(await docxXml(flatRows)));
  });

  it('keeps bullet and numbered lists as real Word lists', async () => {
    const xml = await docxXml(listRows);
    const text = docxText(xml);
    for (const s of ['bullet one', 'bullet two', 'number one', 'number two']) expect(text).toContain(s);
    expect((xml.match(/<w:numPr>/g) ?? []).length).toBe(4);
  });

  it('uses book typography and paragraph layout without exporting paper colors', async () => {
    const formattedRows = [
      section(
        'formatted',
        'chapter',
        'The Ashen Crown',
        null,
        0,
        doc(para('Opening paragraph.'), para('Indented paragraph.'))
      ),
    ];
    const format = {
      ...applyTheme(DEFAULT_BOOK_FORMAT, 'modern'),
      paperThemeId: 'coffee-paper' as const,
      trimSize: '6x9' as const,
      fontSize: 12,
      lineSpacing: 1.6,
      paragraphStyle: 'indent' as const,
      chapterBreaks: false,
    };
    const blob = await generateDocxBlob(book, formattedRows, { ...config, bookFormat: format });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const xml = await zip.file('word/document.xml')!.async('string');
    const paragraphs = [...xml.matchAll(/<w:p(?: [^>]*)?>([\s\S]*?)<\/w:p>/g)].map((match) => match[1]);
    const secondParagraph = paragraphs.find((paragraph) => paragraph.includes('Indented paragraph.'))!;

    expect(xml).toContain('w:ascii="Inter"');
    expect(xml).toContain('w:ascii="Merriweather"');
    expect(xml).toContain('w:w="8640"');
    expect(xml).toContain('w:h="12960"');
    expect(secondParagraph).toContain('w:firstLine="360"');
    expect(xml).not.toContain('E9DCC5');
    expect(xml).not.toContain('<w:pageBreakBefore');
  });
});

describe('PDF export', () => {
  it('resolves using the pdfmake 0.3 promise API', async () => {
    const blob = await generatePdfBlob(book, flatRows, { ...config, format: 'pdf' });
    expect(blob.size).toBeGreaterThan(0);
  }, 3000);

  it('keeps a chapter under its own part', async () => {
    orderIsHierarchical(await pdfContent(flatRows));
  }, 3000);

  it('keeps bullet and numbered lists', async () => {
    const t = await pdfContent(listRows);
    for (const s of ['bullet one', 'bullet two', 'number one', 'number two']) expect(t).toContain(s);
    const json = JSON.stringify(captured.definition!.content);
    expect(json).toContain('"ul"');
    expect(json).toContain('"ol"');
  }, 3000);

  it('registers local regular and bold Noto Devanagari fonts in the PDF virtual file system', () => {
    expect(captured.vfs?.['NotoSansDevanagari-Regular.ttf'].length).toBeGreaterThan(100_000);
    expect(captured.vfs?.['NotoSansDevanagari-Bold.ttf'].length).toBeGreaterThan(100_000);
    expect(captured.fonts?.NotoSansDevanagari).toEqual({
      normal: 'NotoSansDevanagari-Regular.ttf',
      bold: 'NotoSansDevanagari-Bold.ttf',
      italics: 'NotoSansDevanagari-Regular.ttf',
      bolditalics: 'NotoSansDevanagari-Bold.ttf',
    });
  });

  it('assigns the bundled Devanagari font to Hindi manuscript text', async () => {
    const hindiRows = [section('hi', 'chapter', 'अध्याय एक', null, 0, doc(para('नमस्ते दुनिया')) )];
    await generatePdfBlob(book, hindiRows, { ...config, format: 'pdf', includeTitlePage: false });
    const devanagariRuns: Array<Record<string, unknown>> = [];
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(visit);
      if (!value || typeof value !== 'object') return;
      const object = value as Record<string, unknown>;
      if (typeof object.text === 'string' && /[\u0900-\u097F]/u.test(object.text)) devanagariRuns.push(object);
      Object.values(object).forEach(visit);
    };
    visit(captured.definition?.content);
    expect(devanagariRuns.length).toBeGreaterThanOrEqual(2);
    expect(devanagariRuns.every((run) => run.font === 'NotoSansDevanagari')).toBe(true);
  }, 3000);

  it('assigns the bundled Devanagari font to the running PDF header', async () => {
    await generatePdfBlob({ ...book, title: 'à¤¨à¤®à¤¸à¥à¤¤à¥‡' }, [], { ...config, format: 'pdf', includeTitlePage: false });
    const header = captured.definition?.header as ((page: number) => Record<string, unknown> | null) | undefined;
    expect(header?.(2)?.font).toBe('NotoSansDevanagari');
  }, 3000);
});
