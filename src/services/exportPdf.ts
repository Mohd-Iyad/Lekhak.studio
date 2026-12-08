import pdfMake from 'pdfmake/build/pdfmake';
import vfsFonts from 'pdfmake/build/vfs_fonts';
import devanagariRegularUrl from '../assets/fonts/NotoSansDevanagari-Regular.ttf?inline';
import devanagariBoldUrl from '../assets/fonts/NotoSansDevanagari-Bold.ttf?inline';
import loraRegular from '@fontsource/lora/files/lora-latin-400-normal.woff?inline';
import loraBold from '@fontsource/lora/files/lora-latin-700-normal.woff?inline';
import loraItalic from '@fontsource/lora/files/lora-latin-400-italic.woff?inline';
import loraBoldItalic from '@fontsource/lora/files/lora-latin-700-italic.woff?inline';
import merriRegular from '@fontsource/merriweather/files/merriweather-latin-400-normal.woff?inline';
import merriBold from '@fontsource/merriweather/files/merriweather-latin-700-normal.woff?inline';
import merriItalic from '@fontsource/merriweather/files/merriweather-latin-400-italic.woff?inline';
import merriBoldItalic from '@fontsource/merriweather/files/merriweather-latin-700-italic.woff?inline';
import interRegular from '@fontsource/inter/files/inter-latin-400-normal.woff?inline';
import interBold from '@fontsource/inter/files/inter-latin-700-normal.woff?inline';
import interItalic from '@fontsource/inter/files/inter-latin-400-italic.woff?inline';
import interBoldItalic from '@fontsource/inter/files/inter-latin-700-italic.woff?inline';
import { Book, BookFont, BookFormat, Section, ExportConfig } from '../types';
import { sectionsForExport } from './manuscriptOrder';
import { TRIM_SIZES, chapterHeading, chapterNumbers, formatNumber, matterTemplate, partNumbers } from './bookFormat';

interface TiptapNode {
  type?: string;
  text?: string;
  marks?: Array<{ type: string }>;
  content?: TiptapNode[];
  attrs?: Record<string, unknown>;
}

type PdfNode = Record<string, unknown>;

interface PdfEngine {
  addVirtualFileSystem: (vfs: unknown) => void;
  addFonts: (fonts: Record<string, Record<string, string>>) => void;
  setUrlAccessPolicy: (allow: (url: string) => boolean) => void;
  createPdf: (definition: PdfNode) => { getBlob: () => Promise<Blob> };
}

const engine = pdfMake as unknown as PdfEngine;

const DEVANAGARI_RE = /[ऀ-ॿ᳐-᳿꣠-ꣿᆰ0-ᆰ9]/u;
const DEVANAGARI_FONT = 'NotoSansDevanagari';
const PDF_FONT: Record<BookFont, string> = { lora: 'Lora', merriweather: 'Merriweather', inter: 'Inter' };

function fontForText(text: string): string | undefined {
  return DEVANAGARI_RE.test(text) ? DEVANAGARI_FONT : undefined;
}

function fontBase64(dataUrl: string): string {
  const separator = dataUrl.indexOf(',');
  if (separator < 0) throw new Error('Embedded font data is invalid.');
  return dataUrl.slice(separator + 1);
}

// Fonts ship inside the app, and the document may never fetch from a URL.
engine.addVirtualFileSystem({
  ...(vfsFonts as Record<string, string>),
  'NotoSansDevanagari-Regular.ttf': fontBase64(devanagariRegularUrl),
  'NotoSansDevanagari-Bold.ttf': fontBase64(devanagariBoldUrl),
  'Lora-Regular.woff': fontBase64(loraRegular),
  'Lora-Bold.woff': fontBase64(loraBold),
  'Lora-Italic.woff': fontBase64(loraItalic),
  'Lora-BoldItalic.woff': fontBase64(loraBoldItalic),
  'Merriweather-Regular.woff': fontBase64(merriRegular),
  'Merriweather-Bold.woff': fontBase64(merriBold),
  'Merriweather-Italic.woff': fontBase64(merriItalic),
  'Merriweather-BoldItalic.woff': fontBase64(merriBoldItalic),
  'Inter-Regular.woff': fontBase64(interRegular),
  'Inter-Bold.woff': fontBase64(interBold),
  'Inter-Italic.woff': fontBase64(interItalic),
  'Inter-BoldItalic.woff': fontBase64(interBoldItalic),
});
engine.addFonts({
  Roboto: {
    normal: 'Roboto-Regular.ttf',
    bold: 'Roboto-Medium.ttf',
    italics: 'Roboto-Italic.ttf',
    bolditalics: 'Roboto-MediumItalic.ttf',
  },
  [DEVANAGARI_FONT]: {
    normal: 'NotoSansDevanagari-Regular.ttf',
    bold: 'NotoSansDevanagari-Bold.ttf',
    italics: 'NotoSansDevanagari-Regular.ttf',
    bolditalics: 'NotoSansDevanagari-Bold.ttf',
  },
  Lora: { normal: 'Lora-Regular.woff', bold: 'Lora-Bold.woff', italics: 'Lora-Italic.woff', bolditalics: 'Lora-BoldItalic.woff' },
  Merriweather: { normal: 'Merriweather-Regular.woff', bold: 'Merriweather-Bold.woff', italics: 'Merriweather-Italic.woff', bolditalics: 'Merriweather-BoldItalic.woff' },
  Inter: { normal: 'Inter-Regular.woff', bold: 'Inter-Bold.woff', italics: 'Inter-Italic.woff', bolditalics: 'Inter-BoldItalic.woff' },
});
engine.setUrlAccessPolicy(() => false);

function inline(nodes: TiptapNode[] | undefined): PdfNode[] {
  const parts: PdfNode[] = [];
  for (const child of nodes ?? []) {
    if (child.type === 'hardBreak') {
      parts.push({ text: '\n' });
    } else if (child.type === 'text' && child.text) {
      const has = (mark: string) => child.marks?.some((m) => m.type === mark) ?? false;
      parts.push({
        text: child.text,
        font: fontForText(child.text),
        bold: has('bold'),
        italics: has('italic'),
        decoration: has('underline') ? 'underline' : has('strike') ? 'lineThrough' : undefined,
      });
    }
  }
  return parts;
}

function parseDoc(contentJson: string): TiptapNode[] | null {
  if (!contentJson) return [];
  try {
    return (JSON.parse(contentJson) as TiptapNode).content ?? [];
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------
// Manuscript (unformatted) PDF — the original export, used when no book format is given.
// ------------------------------------------------------------------

function block(node: TiptapNode): PdfNode[] {
  const align = typeof node.attrs?.textAlign === 'string' ? { alignment: node.attrs.textAlign } : {};
  switch (node.type) {
    case 'paragraph': {
      const parts = inline(node.content);
      return [{ text: parts.length > 0 ? parts : ' ', style: 'body', lineHeight: 1.4, margin: [0, 0, 0, 8], ...align }];
    }
    case 'heading': {
      const level = Number(node.attrs?.level ?? 1);
      return [{ text: inline(node.content), style: level === 1 ? 'bodyHeadingLarge' : 'bodyHeading', margin: [0, 14, 0, 8], ...align }];
    }
    case 'blockquote':
      return [{ stack: blocks(node.content), italics: true, color: '#444444', margin: [24, 4, 24, 8] }];
    case 'bulletList':
      return [{ ul: listItems(node), margin: [0, 0, 0, 8] }];
    case 'orderedList':
      return [{ ol: listItems(node), margin: [0, 0, 0, 8] }];
    case 'horizontalRule':
      return [{ text: '* * *', style: 'sceneBreak', alignment: 'center', margin: [0, 12, 0, 12] }];
    case 'codeBlock': {
      const text = (node.content ?? []).map((c) => c.text ?? '').join('');
      return [{ text, font: fontForText(text), style: 'body', margin: [12, 4, 12, 8] }];
    }
    default:
      return blocks(node.content);
  }
}

function blocks(nodes: TiptapNode[] | undefined): PdfNode[] {
  return (nodes ?? []).flatMap(block);
}

function listItems(list: TiptapNode): PdfNode[] {
  return (list.content ?? []).map((item) => ({ stack: blocks(item.content) }));
}

function documentBlocks(contentJson: string): PdfNode[] {
  const nodes = parseDoc(contentJson);
  if (nodes === null) return [{ text: contentJson, font: fontForText(contentJson), style: 'body' }];
  return blocks(nodes);
}

function manuscriptPdf(book: Book, sections: Section[], config: ExportConfig): PdfNode {
  const content: PdfNode[] = [];

  if (config.includeTitlePage) {
    content.push({ text: book.title, font: fontForText(book.title), style: 'bookTitle', alignment: 'center', margin: [0, 160, 0, 0] });
    if (book.subtitle) content.push({ text: book.subtitle, font: fontForText(book.subtitle), style: 'bookSubtitle', alignment: 'center', margin: [0, 8, 0, 0] });
    if (config.includeAuthor && book.author) {
      const author = `by ${book.author}`;
      content.push({ text: author, font: fontForText(author), style: 'bookAuthor', alignment: 'center', margin: [0, 16, 0, 0] });
    }
  }

  for (const section of sectionsForExport(sections, config.selectedSectionIds)) {
    const pageBreak = content.length > 0 ? { pageBreak: 'before' } : {};
    if (section.type === 'part') {
      content.push({ text: section.title, font: fontForText(section.title), style: 'partTitle', alignment: 'center', margin: [0, 160, 0, 30], ...pageBreak });
    } else if (section.type === 'scene') {
      content.push({ text: '* * *', style: 'sceneBreak', alignment: 'center', margin: [0, 12, 0, 12] });
      content.push(...documentBlocks(section.content));
    } else if (matterTemplate(section.matter_kind)?.untitled) {
      // Title page, copyright, dedication and epigraph print without a heading.
      content.push({ stack: documentBlocks(section.content), ...pageBreak });
    } else {
      content.push({
        text: section.title,
        font: fontForText(section.title),
        style: 'chapterHeading',
        alignment: section.type === 'chapter' ? 'left' : 'center',
        margin: [0, 20, 0, 16],
        ...pageBreak,
      });
      content.push(...documentBlocks(section.content));
    }
  }

  return {
    info: { title: book.title, author: book.author || undefined },
    content,
    pageSize: config.pageSize === 'Letter' ? 'LETTER' : config.pageSize,
    pageMargins: [config.margins.left, config.margins.top, config.margins.right, config.margins.bottom],
    header: (currentPage: number) =>
      currentPage === 1 && config.includeTitlePage
        ? null
        : { text: book.title, font: fontForText(book.title), alignment: 'center', fontSize: 9, color: '#888888', margin: [0, 20, 0, 0] },
    footer: (currentPage: number, pageCount: number) =>
      currentPage === 1 && config.includeTitlePage
        ? null
        : { text: `${currentPage} of ${pageCount}`, alignment: 'center', fontSize: 9, color: '#888888', margin: [0, 0, 0, 20] },
    styles: {
      bookTitle: { fontSize: 28, bold: true },
      bookSubtitle: { fontSize: 16, color: '#555555' },
      bookAuthor: { fontSize: 14, italics: true },
      partTitle: { fontSize: 22, bold: true },
      chapterHeading: { fontSize: 18, bold: true },
      bodyHeadingLarge: { fontSize: 15, bold: true },
      bodyHeading: { fontSize: 13, bold: true },
      body: { fontSize: 11 },
      sceneBreak: { fontSize: 14, color: '#666666' },
    },
    defaultStyle: { font: 'Roboto' },
  };
}

// ------------------------------------------------------------------
// Formatted book PDF — theme, trim size and typography from BookFormat.
// ------------------------------------------------------------------

const LEAD_IN_WORDS = 4;

/** Upper-cases the first words at a reduced size: small caps, which pdfmake has no native support for. */
function leadInSmallCaps(parts: PdfNode[], fontSize: number): PdfNode[] {
  const out: PdfNode[] = [];
  let words = 0;
  for (const part of parts) {
    const text = typeof part.text === 'string' ? part.text : '';
    if (words >= LEAD_IN_WORDS || !text || fontForText(text)) {
      out.push(part);
      continue;
    }
    let lead = '';
    let rest = '';
    for (const token of text.split(/(\s+)/)) {
      if (words < LEAD_IN_WORDS) {
        lead += token;
        if (token.trim()) words += 1;
      } else {
        rest += token;
      }
    }
    if (lead) out.push({ ...part, text: lead.toUpperCase(), fontSize: Math.round(fontSize * 0.82 * 10) / 10, characterSpacing: 0.4 });
    if (rest) out.push({ ...part, text: rest });
  }
  return out;
}

/** Sets the first letter large: a raised initial, the print form of the theme's drop cap. */
function raisedInitial(parts: PdfNode[], fontSize: number, headingFont: string): PdfNode[] {
  const [first, ...others] = parts;
  const text = typeof first?.text === 'string' ? first.text : '';
  const match = /^(["“‘'(]*\p{L})/u.exec(text);
  if (!first || !match || fontForText(text)) return parts;
  return [
    { ...first, text: match[1], fontSize: Math.round(fontSize * 2.6), font: headingFont, bold: false, italics: false },
    { ...first, text: text.slice(match[1].length) },
    ...others,
  ];
}

class FormattedBody {
  private opening = true;
  private chapterOpening = false;

  constructor(private readonly format: BookFormat) {}

  startChapter(): void {
    this.opening = true;
    this.chapterOpening = true;
  }

  startText(): void {
    this.opening = true;
    this.chapterOpening = false;
  }

  blocks(nodes: TiptapNode[] | undefined, inQuote = false): PdfNode[] {
    return (nodes ?? []).flatMap((node) => this.block(node, inQuote));
  }

  private gap(): number {
    return this.format.paragraphStyle === 'spaced' ? this.format.fontSize * 0.8 : 0;
  }

  private block(node: TiptapNode, inQuote: boolean): PdfNode[] {
    const f = this.format;
    const align = typeof node.attrs?.textAlign === 'string' && node.attrs.textAlign !== 'left' ? node.attrs.textAlign : 'justify';
    switch (node.type) {
      case 'paragraph': {
        let parts = inline(node.content);
        if (parts.length === 0) return [{ text: ' ', margin: [0, 0, 0, this.gap()] }];
        const opening = this.opening;
        const chapterOpening = this.chapterOpening;
        this.opening = false;
        this.chapterOpening = false;
        if (chapterOpening && f.leadInSmallCaps) parts = leadInSmallCaps(parts, f.fontSize);
        if (chapterOpening && f.dropCap) parts = raisedInitial(parts, f.fontSize, PDF_FONT[f.headingFont]);
        const indent = f.paragraphStyle === 'indent' && !opening && !inQuote && align === 'justify' ? f.fontSize * 1.5 : 0;
        return [{ text: parts, alignment: align, leadingIndent: indent, margin: [0, 0, 0, this.gap()] }];
      }
      case 'heading': {
        const level = Number(node.attrs?.level ?? 1);
        this.opening = true;
        return [{
          text: inline(node.content), bold: true, font: PDF_FONT[f.headingFont],
          fontSize: f.fontSize * (level === 1 ? 1.3 : level === 2 ? 1.15 : 1.05),
          alignment: typeof node.attrs?.textAlign === 'string' ? node.attrs.textAlign : 'left',
          margin: [0, f.fontSize, 0, f.fontSize * 0.5],
        }];
      }
      case 'blockquote':
        return [{ stack: this.blocks(node.content, true), italics: true, margin: [f.fontSize * 1.6, f.fontSize * 0.5, f.fontSize * 1.6, f.fontSize * 0.5] }];
      case 'bulletList':
        return [{ ul: (node.content ?? []).map((item) => ({ stack: this.blocks(item.content, true) })), margin: [0, 4, 0, 8] }];
      case 'orderedList':
        return [{ ol: (node.content ?? []).map((item) => ({ stack: this.blocks(item.content, true) })), margin: [0, 4, 0, 8] }];
      case 'horizontalRule':
        this.opening = true;
        return [sceneBreak(f)];
      case 'codeBlock': {
        const text = (node.content ?? []).map((c) => c.text ?? '').join('');
        return [{ text, font: fontForText(text), margin: [12, 4, 12, 8] }];
      }
      default:
        return this.blocks(node.content, inQuote);
    }
  }
}

function sceneBreak(f: BookFormat): PdfNode {
  return { text: f.sceneBreak, alignment: 'center', characterSpacing: 2, margin: [0, f.fontSize * 0.9, 0, f.fontSize * 0.9] };
}

function formattedPdf(book: Book, sections: Section[], config: ExportConfig, f: BookFormat): PdfNode {
  const trim = TRIM_SIZES[f.trimSize];
  // pdfmake cannot mirror margins per page, so the gutter is split evenly on both sides.
  const side = (trim.margins.inside + trim.margins.outside) / 2;
  const contentWidth = trim.width - side * 2;
  const headingFont = PDF_FONT[f.headingFont];
  const body = new FormattedBody(f);
  const chapterNo = chapterNumbers(sections);
  const partNo = partNumbers(sections);
  const content: PdfNode[] = [];
  const newPage = () => (content.length > 0 ? { pageBreak: 'before' } : {});
  const textFont = (text: string, fallback: string) => fontForText(text) ?? fallback;

  // The contents page is filled in after the loop; pdfmake resolves each pageReference to the
  // page its heading lands on. (Its built-in toc prints a node's whole styled text, which is unsuitable here.)
  const tocEntries: Array<{ text: string; id: string }> = [];
  let tocIndex = f.includeToc ? -1 : -2;
  const placeToc = () => {
    if (tocIndex !== -1) return;
    tocIndex = content.length;
    content.push({ text: '' });
  };
  let anchorCount = 0;
  const anchor = (tocText: string) => {
    const id = `heading-${++anchorCount}`;
    tocEntries.push({ text: tocText, id });
    return { id, outline: true, outlineText: tocText };
  };

  if (config.includeTitlePage) {
    content.push({ text: book.title, font: textFont(book.title, headingFont), fontSize: f.fontSize * 2.4, bold: true, alignment: 'center', margin: [0, trim.height * 0.22, 0, 0] });
    if (book.subtitle) content.push({ text: book.subtitle, font: textFont(book.subtitle, PDF_FONT[f.bodyFont]), italics: true, fontSize: f.fontSize * 1.3, alignment: 'center', margin: [0, f.fontSize, 0, 0] });
    if (config.includeAuthor && book.author) content.push({ text: book.author, font: textFont(book.author, headingFont), fontSize: f.fontSize * 1.2, characterSpacing: 1, alignment: 'center', margin: [0, trim.height * 0.18, 0, 0] });
  }

  for (const section of sectionsForExport(sections, config.selectedSectionIds)) {
    const matter = matterTemplate(section.matter_kind);
    // The contents page follows the untitled opening pages (title, copyright, dedication, epigraph).
    if (!matter?.untitled && section.type !== 'scene') placeToc();
    const nodes = parseDoc(section.content) ?? [{ type: 'paragraph', content: [{ type: 'text', text: section.content }] }];

    if (section.type === 'part') {
      const number = partNo.get(section.id);
      const label = number !== undefined && f.numberStyle !== 'none' ? `Part ${formatNumber(number, f.numberStyle === 'word' ? 'word' : 'roman')}` : '';
      const named = !/^part\s+\S+$/i.test(section.title.trim());
      const ref = anchor([label, named || !label ? section.title : ''].filter(Boolean).join(': '));
      const lines: PdfNode[] = [
        ...(label ? [{ text: label.toUpperCase(), fontSize: f.fontSize * 0.95, characterSpacing: 2.5, alignment: 'center' }] : []),
        ...(named || !label ? [{ text: section.title, font: textFont(section.title, headingFont), fontSize: f.fontSize * 2, bold: true, alignment: 'center', margin: [0, f.fontSize * 0.6, 0, 0] }] : []),
      ];
      Object.assign(lines[0], ref);
      content.push({ stack: lines, font: headingFont, margin: [0, trim.height * 0.3, 0, 0], ...newPage() });
      continue;
    }

    if (section.type === 'scene') {
      body.startText();
      content.push(sceneBreak(f));
      content.push(...body.blocks(nodes));
      continue;
    }

    if (matter?.untitled) {
      body.startText();
      content.push({
        stack: body.blocks(nodes),
        margin: [0, matter.centered ? trim.height * 0.25 : 0, 0, 0],
        ...(matter.kind === 'copyright' ? { fontSize: f.fontSize * 0.85 } : {}),
        ...newPage(),
      });
      continue;
    }

    const { label, title } = section.type === 'chapter'
      ? chapterHeading(section, chapterNo.get(section.id), f)
      : { label: '', title: section.title };
    const shownTitle = f.headingUppercase ? title.toUpperCase() : title;
    const heading: PdfNode[] = [];
    if (label) heading.push({ text: label.toUpperCase(), fontSize: f.fontSize * 0.85, characterSpacing: 2, alignment: f.headingAlign, margin: [0, 0, 0, f.fontSize * 0.5] });
    if (shownTitle) heading.push({ text: shownTitle, font: textFont(shownTitle, headingFont), fontSize: f.fontSize * (f.headingUppercase ? 1.5 : 1.85), bold: true, characterSpacing: f.headingUppercase ? 1.2 : 0, alignment: f.headingAlign });
    if (heading.length === 0) heading.push({ text: section.title, font: textFont(section.title, headingFont), fontSize: f.fontSize * 1.85, bold: true, alignment: f.headingAlign });
    Object.assign(heading[0], anchor([label, title].filter(Boolean).join(': ') || section.title));
    if (f.headingRule) {
      const ruleWidth = 36;
      const x = f.headingAlign === 'center' ? (contentWidth - ruleWidth) / 2 : 0;
      heading.push({ canvas: [{ type: 'line', x1: x, y1: 0, x2: x + ruleWidth, y2: 0, lineWidth: 0.6, lineColor: '#777777' }], margin: [0, f.fontSize, 0, 0] });
    }
    content.push({
      stack: heading,
      font: headingFont,
      margin: [0, trim.height * 0.12, 0, f.fontSize * 2.4],
      ...(f.chapterBreaks ? newPage() : {}),
    });
    body.startChapter();
    content.push(...body.blocks(nodes));
  }
  placeToc();
  if (tocIndex >= 0) {
    content[tocIndex] = {
      stack: [
        { text: 'Contents', font: headingFont, fontSize: f.fontSize * 1.5, bold: true, alignment: 'center', margin: [0, trim.height * 0.08, 0, f.fontSize * 2] },
        ...tocEntries.map((entry) => ({
          columns: [
            { text: entry.text, font: textFont(entry.text, PDF_FONT[f.bodyFont]), width: '*' },
            { pageReference: entry.id, width: 'auto', alignment: 'right' },
          ],
          columnGap: 12,
          margin: [0, 0, 0, f.fontSize * 0.45],
        })),
      ],
      ...(tocIndex > 0 ? { pageBreak: 'before' } : {}),
    };
    // Without chapter page breaks the text would otherwise run on beneath the contents.
    if (!f.chapterBreaks && tocIndex + 1 < content.length) content.splice(tocIndex + 1, 0, { text: '', pageBreak: 'after' });
  }

  const isTitlePage = (page: number) => page === 1 && config.includeTitlePage;
  const headText = (page: number): string => {
    if (f.runningHeads === 'none') return '';
    if (f.runningHeads === 'author-title' && page % 2 === 0 && book.author && config.includeAuthor) return book.author;
    return book.title;
  };

  return {
    info: { title: book.title, author: book.author || undefined, creator: 'lekhak.studio' },
    content,
    pageSize: { width: trim.width, height: trim.height },
    pageMargins: [side, trim.margins.top + f.fontSize, side, trim.margins.bottom + f.fontSize],
    header: (currentPage: number) => {
      const text = headText(currentPage);
      if (isTitlePage(currentPage) || !text) return null;
      return { text: text.toUpperCase(), font: textFont(text, headingFont), alignment: 'center', fontSize: f.fontSize * 0.72, characterSpacing: 1.2, color: '#666666', margin: [side, trim.margins.top * 0.55, side, 0] };
    },
    footer: (currentPage: number) =>
      isTitlePage(currentPage) || !f.pageNumbers
        ? null
        : { text: String(currentPage), alignment: 'center', fontSize: f.fontSize * 0.8, color: '#555555', margin: [0, trim.margins.bottom * 0.35, 0, 0] },
    defaultStyle: { font: PDF_FONT[f.bodyFont], fontSize: f.fontSize, lineHeight: f.lineSpacing },
  };
}

export async function generatePdfBlob(book: Book, sections: Section[], config: ExportConfig): Promise<Blob> {
  const definition = config.bookFormat
    ? formattedPdf(book, sections, config, config.bookFormat)
    : manuscriptPdf(book, sections, config);
  return engine.createPdf(definition).getBlob();
}
