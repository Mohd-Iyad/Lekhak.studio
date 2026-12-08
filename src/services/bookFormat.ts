import { Book, BookFont, BookFormat, BookStyle, ChapterNumberStyle, MatterKind, PaperThemeId, Section, ThemeId, TrimSize } from '../types';
import { manuscriptOrder } from './manuscriptOrder';

// ------------------------------------------------------------------
// Themes: presets of BookStyle. Ornaments are limited to glyphs that the
// bundled Lora, Merriweather and Roboto fonts all contain (checked with fontkit).
// ------------------------------------------------------------------

export interface BookTheme extends BookStyle {
  id: ThemeId;
  name: string;
  description: string;
}

export const THEMES: readonly BookTheme[] = [
  {
    id: 'classic', name: 'Classic', description: 'Centered headings, spelled-out numbers and small-caps openings.',
    headingFont: 'lora', bodyFont: 'lora', numberStyle: 'word', numberLabel: true, headingAlign: 'center',
    headingUppercase: false, headingRule: false, sceneBreak: '* * *', dropCap: false, leadInSmallCaps: true, paragraphStyle: 'indent',
  },
  {
    id: 'modern', name: 'Modern', description: 'Left-aligned numerals with a clean rule and open spacing.',
    headingFont: 'inter', bodyFont: 'merriweather', numberStyle: 'numeral', numberLabel: false, headingAlign: 'left',
    headingUppercase: true, headingRule: true, sceneBreak: '•', dropCap: false, leadInSmallCaps: false, paragraphStyle: 'indent',
  },
  {
    id: 'romance', name: 'Romance', description: 'Soft serif headings with a drop cap on every chapter.',
    headingFont: 'lora', bodyFont: 'lora', numberStyle: 'word', numberLabel: false, headingAlign: 'center',
    headingUppercase: false, headingRule: false, sceneBreak: '~', dropCap: true, leadInSmallCaps: false, paragraphStyle: 'indent',
  },
  {
    id: 'fantasy', name: 'Fantasy', description: 'Roman numerals, drop caps and an old-style section mark.',
    headingFont: 'merriweather', bodyFont: 'lora', numberStyle: 'roman', numberLabel: true, headingAlign: 'center',
    headingUppercase: true, headingRule: false, sceneBreak: '§', dropCap: true, leadInSmallCaps: true, paragraphStyle: 'indent',
  },
  {
    id: 'minimal', name: 'Minimal', description: 'Numbers only, generous white space, no ornament.',
    headingFont: 'inter', bodyFont: 'lora', numberStyle: 'numeral', numberLabel: false, headingAlign: 'left',
    headingUppercase: false, headingRule: false, sceneBreak: '· · ·', dropCap: false, leadInSmallCaps: false, paragraphStyle: 'spaced',
  },
  {
    id: 'literary', name: 'Literary', description: 'Understated capitals and a quiet ruled heading.',
    headingFont: 'merriweather', bodyFont: 'merriweather', numberStyle: 'word', numberLabel: false, headingAlign: 'center',
    headingUppercase: true, headingRule: true, sceneBreak: '* * *', dropCap: false, leadInSmallCaps: true, paragraphStyle: 'indent',
  },
];

export const SCENE_BREAKS = ['* * *', '· · ·', '•', '§', '~', '#'] as const;

export function themeById(id: ThemeId): BookTheme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

export function styleOf(theme: BookTheme): BookStyle {
  const { headingFont, bodyFont, numberStyle, numberLabel, headingAlign, headingUppercase, headingRule, sceneBreak, dropCap, leadInSmallCaps, paragraphStyle } = theme;
  return { headingFont, bodyFont, numberStyle, numberLabel, headingAlign, headingUppercase, headingRule, sceneBreak, dropCap, leadInSmallCaps, paragraphStyle };
}

export interface PaperTheme {
  id: PaperThemeId;
  name: string;
  description: string;
  paper: string;
  text: string;
  secondaryText: string;
  pageEdge: string;
  texture: 'none' | 'subtle';
}

export const PAPER_THEMES: readonly PaperTheme[] = [
  { id: 'classic-white', name: 'Classic White', description: 'Traditional white manuscript paper', paper: '#FFFFFF', text: '#222222', secondaryText: '#777777', pageEdge: '#E7E7E7', texture: 'none' },
  { id: 'warm-ivory', name: 'Warm Ivory', description: 'Soft, warm reading surface', paper: '#F6F0E5', text: '#352F29', secondaryText: '#857A6D', pageEdge: '#E4DACC', texture: 'subtle' },
  { id: 'coffee-paper', name: 'Coffee Paper', description: 'Warm coffee-toned literary paper', paper: '#E9DCC5', text: '#403326', secondaryText: '#786550', pageEdge: '#D2C0A3', texture: 'subtle' },
  { id: 'vintage-parchment', name: 'Vintage Parchment', description: 'Classic printed manuscript warmth', paper: '#E7D5B3', text: '#493725', secondaryText: '#796348', pageEdge: '#CDB995', texture: 'subtle' },
  { id: 'soft-cream', name: 'Soft Cream', description: 'Easy-on-the-eyes reading surface', paper: '#FAF4E8', text: '#332D27', secondaryText: '#81776A', pageEdge: '#E8DECE', texture: 'subtle' },
  { id: 'cool-mist', name: 'Cool Mist', description: 'Cool neutral manuscript surface', paper: '#EDF1F5', text: '#28313D', secondaryText: '#6B7683', pageEdge: '#D7DEE7', texture: 'none' },
  { id: 'midnight-ink', name: 'Midnight Ink', description: 'Dark manuscript theme for night writing', paper: '#20232C', text: '#EAE6DC', secondaryText: '#AAA69C', pageEdge: '#383D48', texture: 'none' },
] as const;

export function paperThemeById(id: PaperThemeId): PaperTheme {
  return PAPER_THEMES.find((theme) => theme.id === id) ?? PAPER_THEMES[0];
}

export const DEFAULT_BOOK_FORMAT: BookFormat = {
  themeId: 'classic',
  paperThemeId: 'classic-white',
  ...styleOf(THEMES[0]),
  trimSize: '5.5x8.5',
  fontSize: 11,
  lineSpacing: 1.4,
  includeToc: true,
  runningHeads: 'author-title',
  pageNumbers: true,
  chapterBreaks: true,
};

/** Applies a theme while keeping page and layout choices. */
export function applyTheme(format: BookFormat, themeId: ThemeId): BookFormat {
  return { ...format, ...styleOf(themeById(themeId)), themeId };
}

// ------------------------------------------------------------------
// Page geometry
// ------------------------------------------------------------------

export interface TrimSpec {
  label: string;
  /** Width and height in PostScript points (1/72 in). */
  width: number;
  height: number;
  /** Inside/outside/top/bottom margins in points. */
  margins: { inside: number; outside: number; top: number; bottom: number };
}

const inch = (n: number) => Math.round(n * 72 * 100) / 100;
const mm = (n: number) => Math.round((n / 25.4) * 72 * 100) / 100;

export const TRIM_SIZES: Record<TrimSize, TrimSpec> = {
  '5x8': { label: '5 × 8 in', width: inch(5), height: inch(8), margins: { inside: inch(0.75), outside: inch(0.5), top: inch(0.65), bottom: inch(0.65) } },
  '5.25x8': { label: '5.25 × 8 in', width: inch(5.25), height: inch(8), margins: { inside: inch(0.75), outside: inch(0.5), top: inch(0.65), bottom: inch(0.65) } },
  '5.5x8.5': { label: '5.5 × 8.5 in', width: inch(5.5), height: inch(8.5), margins: { inside: inch(0.8), outside: inch(0.55), top: inch(0.7), bottom: inch(0.7) } },
  '6x9': { label: '6 × 9 in', width: inch(6), height: inch(9), margins: { inside: inch(0.85), outside: inch(0.6), top: inch(0.75), bottom: inch(0.75) } },
  A5: { label: 'A5 · 148 × 210 mm', width: mm(148), height: mm(210), margins: { inside: mm(20), outside: mm(15), top: mm(18), bottom: mm(18) } },
  A4: { label: 'A4 · 210 × 297 mm', width: mm(210), height: mm(297), margins: { inside: mm(25), outside: mm(25), top: mm(25), bottom: mm(25) } },
  Letter: { label: 'US Letter · 8.5 × 11 in', width: inch(8.5), height: inch(11), margins: { inside: inch(1), outside: inch(1), top: inch(1), bottom: inch(1) } },
};

/** Fills gaps in a stored format (older saves, unknown values) with defaults. */
export function normalizeBookFormat(stored: Partial<BookFormat> | null | undefined): BookFormat {
  const merged: BookFormat = { ...DEFAULT_BOOK_FORMAT, ...(stored ?? {}) };
  if (!THEMES.some((t) => t.id === merged.themeId)) merged.themeId = DEFAULT_BOOK_FORMAT.themeId;
  if (!PAPER_THEMES.some((t) => t.id === merged.paperThemeId)) merged.paperThemeId = DEFAULT_BOOK_FORMAT.paperThemeId;
  if (!(merged.trimSize in TRIM_SIZES)) merged.trimSize = DEFAULT_BOOK_FORMAT.trimSize;
  if (!(merged.headingFont in FONT_LABEL)) merged.headingFont = DEFAULT_BOOK_FORMAT.headingFont;
  if (!(merged.bodyFont in FONT_LABEL)) merged.bodyFont = DEFAULT_BOOK_FORMAT.bodyFont;
  merged.fontSize = clamp(Number(merged.fontSize) || DEFAULT_BOOK_FORMAT.fontSize, 9, 14);
  merged.lineSpacing = clamp(Number(merged.lineSpacing) || DEFAULT_BOOK_FORMAT.lineSpacing, 1.1, 2);
  return merged;
}

export const bookFormatKey = (bookId: string): string => `book_format:${bookId}`;

export const FONT_LABEL: Record<BookFont, string> = { lora: 'Lora', merriweather: 'Merriweather', inter: 'Inter' };
export const FONT_STACK: Record<BookFont, string> = {
  lora: '"Lora", "Noto Sans Devanagari", Georgia, serif',
  merriweather: '"Merriweather", "Noto Sans Devanagari", Georgia, serif',
  inter: '"Inter", "Noto Sans Devanagari", "Segoe UI", sans-serif',
};

// ------------------------------------------------------------------
// Numbering
// ------------------------------------------------------------------

const ONES = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

/** 1 → "One", 21 → "Twenty-One", 105 → "One Hundred Five". Falls back to digits above 999. */
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  const rest = n % 100;
  return `${ONES[Math.floor(n / 100)]} Hundred${rest ? ` ${numberToWords(rest)}` : ''}`;
}

/** 4 → "IV". Falls back to digits outside 1–3999. */
export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
  const table: Array<[number, string]> = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  let left = n;
  for (const [value, glyph] of table) {
    while (left >= value) { out += glyph; left -= value; }
  }
  return out;
}

export function formatNumber(n: number, style: ChapterNumberStyle): string {
  switch (style) {
    case 'word': return numberToWords(n);
    case 'roman': return toRoman(n);
    case 'numeral': return String(n);
    default: return '';
  }
}

/** Chapter number for every chapter, counted through the whole manuscript in reading order. */
export function chapterNumbers(sections: Section[]): Map<string, number> {
  const numbers = new Map<string, number>();
  let next = 1;
  for (const section of manuscriptOrder(sections)) {
    if (section.type === 'chapter') numbers.set(section.id, next++);
  }
  return numbers;
}

/** Part number for every part, in reading order. */
export function partNumbers(sections: Section[]): Map<string, number> {
  const numbers = new Map<string, number>();
  let next = 1;
  for (const section of manuscriptOrder(sections)) {
    if (section.type === 'part') numbers.set(section.id, next++);
  }
  return numbers;
}

const DEFAULT_TITLE = /^(chapter|part)\s+(\d+|[ivxlcdm]+)$/i;

/** True when a writer kept the automatic "Chapter 3" / "Part 2" title rather than naming it. */
export function isDefaultTitle(title: string): boolean {
  return DEFAULT_TITLE.test(title.trim());
}

/** The label and title printed at the top of a chapter, e.g. { label: "Chapter One", title: "The Silent City" }. */
export function chapterHeading(section: Section, number: number | undefined, style: BookStyle): { label: string; title: string } {
  if (number === undefined || style.numberStyle === 'none') return { label: '', title: section.title };
  const numeral = formatNumber(number, style.numberStyle);
  const label = style.numberLabel ? `Chapter ${numeral}` : numeral;
  return { label, title: isDefaultTitle(section.title) ? '' : section.title };
}

/** "Part I · The Exile" for the outline; parts use roman numerals as in the reference design. */
export function partLabel(section: Section, number: number | undefined): string {
  if (number === undefined) return section.title;
  return isDefaultTitle(section.title) ? `Part ${toRoman(number)}` : `Part ${toRoman(number)} · ${section.title}`;
}

// ------------------------------------------------------------------
// Front and back matter elements
// ------------------------------------------------------------------

export interface MatterTemplate {
  kind: MatterKind;
  label: string;
  placement: 'front_matter' | 'back_matter';
  /** Printed without a heading, the way these pages appear in published books. */
  untitled: boolean;
  /** Vertically centred on its own page in print. */
  centered: boolean;
}

export const MATTER_TEMPLATES: readonly MatterTemplate[] = [
  { kind: 'title_page', label: 'Title Page', placement: 'front_matter', untitled: true, centered: true },
  { kind: 'copyright', label: 'Copyright', placement: 'front_matter', untitled: true, centered: false },
  { kind: 'dedication', label: 'Dedication', placement: 'front_matter', untitled: true, centered: true },
  { kind: 'epigraph', label: 'Epigraph', placement: 'front_matter', untitled: true, centered: true },
  { kind: 'foreword', label: 'Foreword', placement: 'front_matter', untitled: false, centered: false },
  { kind: 'preface', label: 'Preface', placement: 'front_matter', untitled: false, centered: false },
  { kind: 'introduction', label: 'Introduction', placement: 'front_matter', untitled: false, centered: false },
  { kind: 'prologue', label: 'Prologue', placement: 'front_matter', untitled: false, centered: false },
  { kind: 'epilogue', label: 'Epilogue', placement: 'back_matter', untitled: false, centered: false },
  { kind: 'afterword', label: 'Afterword', placement: 'back_matter', untitled: false, centered: false },
  { kind: 'acknowledgments', label: 'Acknowledgments', placement: 'back_matter', untitled: false, centered: false },
  { kind: 'about_author', label: 'About the Author', placement: 'back_matter', untitled: false, centered: false },
  { kind: 'also_by', label: 'Also By', placement: 'back_matter', untitled: false, centered: false },
  { kind: 'glossary', label: 'Glossary', placement: 'back_matter', untitled: false, centered: false },
];

export function matterTemplate(kind: MatterKind | null | undefined): MatterTemplate | undefined {
  return kind ? MATTER_TEMPLATES.find((t) => t.kind === kind) : undefined;
}

type JsonNode = { type: string; attrs?: Record<string, unknown>; content?: JsonNode[]; text?: string; marks?: Array<{ type: string }> };

const para = (text: string, opts: { align?: 'center'; italic?: boolean } = {}): JsonNode => ({
  type: 'paragraph',
  ...(opts.align ? { attrs: { textAlign: opts.align } } : {}),
  ...(text ? { content: [{ type: 'text', text, ...(opts.italic ? { marks: [{ type: 'italic' }] } : {}) }] } : {}),
});

/**
 * Starting content for a matter element, filled from the book's own details.
 * Lines in [brackets] are prompts for the writer to replace, not invented data.
 */
export function matterContent(kind: MatterKind, book: Book, now: Date = new Date()): string {
  const author = book.author?.trim() || '[Author name]';
  const doc = (content: JsonNode[]) => JSON.stringify({ type: 'doc', content });
  switch (kind) {
    case 'title_page':
      return doc([
        { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: book.title }] },
        ...(book.subtitle ? [para(book.subtitle, { align: 'center', italic: true })] : []),
        para('', { align: 'center' }),
        para(author, { align: 'center' }),
      ]);
    case 'copyright':
      return doc([
        para(`Copyright © ${now.getFullYear()} ${author}`),
        para('All rights reserved.'),
        para('No part of this book may be reproduced in any form or by any electronic or mechanical means without written permission from the author, except for brief quotations in a book review.'),
        para('This is a work of fiction. Names, characters, places and incidents are the product of the author’s imagination. Any resemblance to actual persons, living or dead, or actual events is purely coincidental.'),
        para('[ISBN]'),
        para('[Edition]'),
      ]);
    case 'dedication':
      return doc([para('[For …]', { align: 'center', italic: true })]);
    case 'epigraph':
      return doc([para('[Quotation]', { align: 'center', italic: true }), para('— [Source]', { align: 'center' })]);
    case 'about_author':
      return doc([para(`${author} [writes …]`)]);
    case 'also_by':
      return doc([para(`[Other titles by ${author}]`)]);
    default:
      return doc([{ type: 'paragraph' }]);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
