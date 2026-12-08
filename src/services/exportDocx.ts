import { AlignmentType, Document, HeadingLevel, LevelFormat, Packer, Paragraph, TextRun } from 'docx';
import { Book, BookFont, BookFormat, Section, ExportConfig } from '../types';
import { sectionsForExport } from './manuscriptOrder';
import { TRIM_SIZES, chapterHeading, chapterNumbers, matterTemplate } from './bookFormat';

interface TiptapNode {
  type?: string;
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: TiptapNode[];
  attrs?: Record<string, unknown>;
}

const FONT = 'Times New Roman';
const BODY_SIZE = 24; // half-points
const MAX_LIST_DEPTH = 6;
const BULLET_GLYPHS = ['•', '◦', '▪'];
const PAGE_TWIPS = {
  A4: { width: 11906, height: 16838 },
  A5: { width: 8391, height: 11906 },
  Letter: { width: 12240, height: 15840 },
} as const;
const BODY_HEADINGS = [
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
];
const BOOK_FONTS: Record<BookFont, string> = { lora: 'Lora', merriweather: 'Merriweather', inter: 'Inter' };

type Alignment = (typeof AlignmentType)[keyof typeof AlignmentType];

function alignment(node: TiptapNode): Alignment | undefined {
  switch (node.attrs?.textAlign) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
      return AlignmentType.JUSTIFIED;
    case 'left':
      return AlignmentType.LEFT;
    default:
      return undefined;
  }
}

function inlineRuns(nodes: TiptapNode[] | undefined, inherit: { italics?: boolean; size?: number; font?: string } = {}): TextRun[] {
  const runs: TextRun[] = [];
  for (const child of nodes ?? []) {
    if (child.type === 'hardBreak') {
      runs.push(new TextRun({ break: 1 }));
    } else if (child.type === 'text' && child.text) {
      const has = (mark: string) => child.marks?.some((m) => m.type === mark);
      runs.push(
        new TextRun({
          text: child.text,
          bold: has('bold'),
          italics: inherit.italics || has('italic'),
          underline: has('underline') ? {} : undefined,
          strike: has('strike'),
          font: has('code') ? 'Consolas' : inherit.font ?? FONT,
          size: inherit.size ?? BODY_SIZE,
        })
      );
    }
  }
  return runs;
}

interface ListContext {
  reference: 'bullets' | 'numbers';
  level: number;
  instance: number;
}

/** Converts Tiptap JSON to Word paragraphs, one numbering instance per ordered list. */
class BodyWriter {
  private nextInstance = 0;
  private opening = true;

  constructor(private readonly sceneBreak = '* * *', private readonly format?: BookFormat) {}

  startChapter(): void {
    this.opening = true;
  }

  startText(): void {
    this.opening = true;
  }

  private get font(): string {
    return this.format ? BOOK_FONTS[this.format.bodyFont] : FONT;
  }

  private get size(): number {
    return this.format ? Math.round(this.format.fontSize * 2) : BODY_SIZE;
  }

  private get lineSpacing(): number {
    return this.format ? Math.round(this.format.fontSize * this.format.lineSpacing * 20) : 360;
  }

  document(contentJson: string): Paragraph[] {
    if (!contentJson) return [];
    let root: TiptapNode;
    try {
      root = JSON.parse(contentJson) as TiptapNode;
    } catch {
      return [new Paragraph({ children: [new TextRun(contentJson)] })];
    }
    return this.blocks(root.content);
  }

  private blocks(nodes: TiptapNode[] | undefined, list?: ListContext, quote = false): Paragraph[] {
    return (nodes ?? []).flatMap((node) => this.block(node, list, quote));
  }

  private block(node: TiptapNode, list: ListContext | undefined, quote: boolean): Paragraph[] {
    switch (node.type) {
      case 'paragraph': {
        const opening = this.opening || Boolean(list) || quote;
        if (!list && !quote) this.opening = false;
        const runs = inlineRuns(node.content, {
          ...(quote ? { italics: true } : {}),
          font: this.font,
          size: quote ? Math.max(2, this.size - 2) : this.size,
        });
        const spacing = this.format
          ? {
              line: this.lineSpacing,
              before: 0,
              after: this.format.paragraphStyle === 'spaced' ? Math.round(this.format.fontSize * 16) : 0,
            }
          : { line: 360, before: 120, after: 120 };
        return [
          new Paragraph({
            children: runs.length > 0 ? runs : [new TextRun('')],
            alignment: alignment(node),
            spacing,
            indent: quote
              ? { left: 720 }
              : this.format?.paragraphStyle === 'indent' && !opening
                ? { firstLine: Math.round(this.format.fontSize * 30) }
                : undefined,
            numbering: list ? { reference: list.reference, level: list.level, instance: list.instance } : undefined,
          }),
        ];
      }
      case 'heading': {
        const level = Math.min(Number(node.attrs?.level ?? 1), BODY_HEADINGS.length);
        this.opening = true;
        return [
          new Paragraph({
            children: inlineRuns(node.content, {
              font: this.format ? BOOK_FONTS[this.format.headingFont] : this.font,
              size: this.format ? Math.round(this.size * (level === 1 ? 1.3 : level === 2 ? 1.15 : 1.05)) : this.size,
            }),
            heading: BODY_HEADINGS[level - 1],
            alignment: alignment(node),
            spacing: { before: 240, after: 180 },
          }),
        ];
      }
      case 'blockquote':
        return this.blocks(node.content, undefined, true);
      case 'bulletList':
        return this.list(node, 'bullets', list);
      case 'orderedList':
        return this.list(node, 'numbers', list);
      case 'horizontalRule':
        this.opening = true;
        return [new Paragraph({ text: this.sceneBreak, alignment: AlignmentType.CENTER, spacing: { before: 240, after: 240 } })];
      case 'codeBlock':
        return [new Paragraph({ children: [new TextRun({ text: (node.content ?? []).map((c) => c.text ?? '').join(''), font: 'Consolas', size: 20 })] })];
      default:
        return this.blocks(node.content, list, quote);
    }
  }

  private list(node: TiptapNode, reference: ListContext['reference'], parent?: ListContext): Paragraph[] {
    const level = parent ? Math.min(parent.level + 1, MAX_LIST_DEPTH - 1) : 0;
    const instance = this.nextInstance++;
    return (node.content ?? []).flatMap((item) => {
      const [first, ...rest] = item.content ?? [];
      const context = { reference, level, instance };
      return [
        ...(first ? this.block(first, context, false) : []),
        // Later blocks in an item continue it without a new bullet or number.
        ...rest.flatMap((block) =>
          block.type === 'bulletList' || block.type === 'orderedList'
            ? this.block(block, context, false)
            : this.block(block, undefined, false)
        ),
      ];
    });
  }
}

function numberingLevels(format: (typeof LevelFormat)[keyof typeof LevelFormat], text: (level: number) => string) {
  return Array.from({ length: MAX_LIST_DEPTH }, (_, level) => ({
    level,
    format,
    text: text(level),
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }));
}

export async function generateDocxBlob(book: Book, sections: Section[], config: ExportConfig): Promise<Blob> {
  const body: Paragraph[] = [];
  const format = config.bookFormat;
  const sceneBreak = format?.sceneBreak ?? '* * *';
  const writer = new BodyWriter(sceneBreak, format);
  const chapterNo = chapterNumbers(sections);

  if (config.includeTitlePage) {
    body.push(new Paragraph({ text: book.title, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, spacing: { before: 2400, after: 480 } }));
    if (book.subtitle) {
      body.push(new Paragraph({ text: book.subtitle, alignment: AlignmentType.CENTER, spacing: { before: 120, after: 480 } }));
    }
    if (config.includeAuthor && book.author) {
      body.push(new Paragraph({ text: `by ${book.author}`, alignment: AlignmentType.CENTER, spacing: { before: 240, after: 2400 } }));
    }
  }

  for (const section of sectionsForExport(sections, config.selectedSectionIds)) {
    const pageBreakBefore = body.length > 0 && (section.type !== 'chapter' || format?.chapterBreaks !== false);
    if (section.type === 'part') {
      body.push(new Paragraph({ text: section.title, heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, pageBreakBefore, spacing: { before: 1200, after: 600 } }));
    } else if (section.type === 'scene') {
      writer.startText();
      body.push(new Paragraph({ text: sceneBreak, alignment: AlignmentType.CENTER, spacing: { before: 360, after: 360 } }));
      body.push(...writer.document(section.content));
    } else if (matterTemplate(section.matter_kind)?.untitled) {
      // Title page, copyright, dedication and epigraph print without a heading, on their own page.
      if (pageBreakBefore) body.push(new Paragraph({ children: [], pageBreakBefore: true }));
      writer.startText();
      body.push(...writer.document(section.content));
    } else {
      const formatted = section.type === 'chapter' && format ? chapterHeading(section, chapterNo.get(section.id), format) : null;
      const align = format?.headingAlign === 'center' || section.type !== 'chapter' ? AlignmentType.CENTER : AlignmentType.LEFT;
      if (formatted?.label) {
        body.push(new Paragraph({
          children: [new TextRun({
            text: formatted.label.toUpperCase(),
            font: BOOK_FONTS[format!.headingFont],
            size: Math.round(format!.fontSize * 2 * 0.85),
            characterSpacing: 20,
          })],
          alignment: align,
          pageBreakBefore,
          spacing: { before: 1200, after: 120 },
        }));
      }
      const rawTitle = formatted ? formatted.title : section.title;
      const title = format?.headingUppercase ? rawTitle.toUpperCase() : rawTitle;
      if (title || !formatted?.label) {
        body.push(
          new Paragraph({
            children: [new TextRun({
              text: title || section.title,
              font: format ? BOOK_FONTS[format.headingFont] : FONT,
              size: format ? Math.round(format.fontSize * 3.2) : BODY_SIZE,
              bold: true,
            })],
            heading: HeadingLevel.HEADING_2,
            alignment: align,
            pageBreakBefore: formatted?.label ? false : pageBreakBefore,
            spacing: { before: formatted?.label ? 120 : 720, after: 360 },
          })
        );
      }
      writer.startChapter();
      body.push(...writer.document(section.content));
    }
  }

  const trim = format ? TRIM_SIZES[format.trimSize] : null;
  const pageSize = trim ? { width: Math.round(trim.width * 20), height: Math.round(trim.height * 20) } : PAGE_TWIPS[config.pageSize];
  const margin = trim
    ? {
        top: Math.round(trim.margins.top * 20),
        bottom: Math.round(trim.margins.bottom * 20),
        left: Math.round(trim.margins.inside * 20),
        right: Math.round(trim.margins.outside * 20),
      }
    : {
        top: config.margins.top * 20,
        bottom: config.margins.bottom * 20,
        left: config.margins.left * 20,
        right: config.margins.right * 20,
      };

  const doc = new Document({
    title: book.title,
    creator: book.author || undefined,
    numbering: {
      config: [
        { reference: 'bullets', levels: numberingLevels(LevelFormat.BULLET, (l) => BULLET_GLYPHS[l % BULLET_GLYPHS.length]) },
        { reference: 'numbers', levels: numberingLevels(LevelFormat.DECIMAL, (l) => `%${l + 1}.`) },
      ],
    },
    sections: [
      {
        properties: {
          page: { size: pageSize, margin },
        },
        children: body,
      },
    ],
  });

  return Packer.toBlob(doc);
}
