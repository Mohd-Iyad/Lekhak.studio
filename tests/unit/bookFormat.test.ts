import { describe, expect, it } from 'vitest';
import type { Book, Section } from '../../src/types';
import {
  DEFAULT_BOOK_FORMAT,
  MATTER_TEMPLATES,
  PAPER_THEMES,
  THEMES,
  TRIM_SIZES,
  applyTheme,
  paperThemeById,
  chapterHeading,
  chapterNumbers,
  isDefaultTitle,
  matterContent,
  normalizeBookFormat,
  numberToWords,
  partLabel,
  partNumbers,
  toRoman,
} from '../../src/services/bookFormat';
import { renderBook, escapeHtml } from '../../src/services/bookHtml';

let tick = 0;
function section(id: string, type: Section['type'], title: string, parent: string | null, sort: number, content = ''): Section {
  tick += 1;
  return {
    id, book_id: 'b1', parent_id: parent, type, title, content, word_count: 0, sort_order: sort, is_collapsed: false,
    created_at: `2026-01-01T00:00:${String(tick).padStart(2, '0')}.000Z`, updated_at: '2026-01-01T00:00:00.000Z',
  };
}
const doc = (...content: unknown[]) => JSON.stringify({ type: 'doc', content });
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

const book: Book = {
  id: 'b1', title: 'The Ashen Crown', subtitle: 'Book One', author: 'R. Writer', target_word_count: 1000, daily_word_goal: 100,
  status: 'active', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', sort_order: 0,
};

const themeStyle = (id: (typeof THEMES)[number]['id']) => applyTheme(DEFAULT_BOOK_FORMAT, id);

describe('chapter numbering', () => {
  it('spells numbers the way books print them', () => {
    expect(numberToWords(1)).toBe('One');
    expect(numberToWords(13)).toBe('Thirteen');
    expect(numberToWords(21)).toBe('Twenty-One');
    expect(numberToWords(40)).toBe('Forty');
    expect(numberToWords(105)).toBe('One Hundred Five');
    expect(numberToWords(1200)).toBe('1200');
  });

  it('writes roman numerals', () => {
    expect([1, 4, 9, 14, 40, 90, 400, 1994].map(toRoman)).toEqual(['I', 'IV', 'IX', 'XIV', 'XL', 'XC', 'CD', 'MCMXCIV']);
    expect(toRoman(0)).toBe('0');
  });

  it('numbers chapters in reading order across parts, not by stored sort order', () => {
    const rows = [
      section('p1', 'part', 'Part 1', null, 0),
      section('c1', 'chapter', 'Chapter 1', 'p1', 1),
      section('p2', 'part', 'Part 2', null, 2),
      section('c2', 'chapter', 'Chapter 2', 'p2', 3),
      section('c3', 'chapter', 'Late', 'p1', 4),
    ];
    const numbers = chapterNumbers(rows);
    expect([numbers.get('c1'), numbers.get('c3'), numbers.get('c2')]).toEqual([1, 2, 3]);
    expect(partNumbers(rows).get('p2')).toBe(2);
  });

  it('separates the automatic label from a chapter the writer has named', () => {
    const named = section('n', 'chapter', 'The Silent City', null, 0);
    const unnamed = section('u', 'chapter', 'Chapter 7', null, 1);
    expect(isDefaultTitle('Chapter 7')).toBe(true);
    expect(isDefaultTitle('Part IV')).toBe(true);
    expect(isDefaultTitle('Chapter of Ash')).toBe(false);
    const classic = themeStyle('classic');
    expect(chapterHeading(named, 1, classic)).toEqual({ label: 'Chapter One', title: 'The Silent City' });
    expect(chapterHeading(unnamed, 3, classic)).toEqual({ label: 'Chapter Three', title: '' });
    expect(chapterHeading(named, 4, themeStyle('fantasy'))).toEqual({ label: 'Chapter IV', title: 'The Silent City' });
    expect(chapterHeading(named, 4, themeStyle('modern'))).toEqual({ label: '4', title: 'The Silent City' });
    expect(chapterHeading(named, 4, { ...classic, numberStyle: 'none' })).toEqual({ label: '', title: 'The Silent City' });
  });

  it('labels parts with roman numerals as the outline shows them', () => {
    expect(partLabel(section('p', 'part', 'The Exile', null, 0), 1)).toBe('Part I · The Exile');
    expect(partLabel(section('p', 'part', 'Part 2', null, 0), 2)).toBe('Part II');
  });
});

describe('book format storage', () => {
  it('fills missing values and rejects unknown ones from older saves', () => {
    const restored = normalizeBookFormat({ themeId: 'nope' as never, trimSize: '9x12' as never, fontSize: 40, lineSpacing: 0 });
    expect(restored.themeId).toBe(DEFAULT_BOOK_FORMAT.themeId);
    expect(restored.trimSize).toBe(DEFAULT_BOOK_FORMAT.trimSize);
    expect(restored.fontSize).toBe(14);
    expect(restored.lineSpacing).toBe(DEFAULT_BOOK_FORMAT.lineSpacing);
    expect(normalizeBookFormat(null)).toEqual(DEFAULT_BOOK_FORMAT);
  });

  it('changing theme keeps page and layout choices', () => {
    const custom = { ...DEFAULT_BOOK_FORMAT, trimSize: '6x9' as const, fontSize: 12, includeToc: false };
    const romance = applyTheme(custom, 'romance');
    expect(romance.themeId).toBe('romance');
    expect(romance.dropCap).toBe(true);
    expect(romance.trimSize).toBe('6x9');
    expect(romance.fontSize).toBe(12);
    expect(romance.includeToc).toBe(false);
  });

  it('keeps the paper theme separate from the print-format theme and preserved in storage', () => {
    const restored = normalizeBookFormat({ paperThemeId: 'coffee-paper', trimSize: '6x9' as const, themeId: 'literary' });
    expect(restored.paperThemeId).toBe('coffee-paper');
    expect(restored.themeId).toBe('literary');
    expect(restored.trimSize).toBe('6x9');
    expect(PAPER_THEMES.map((theme) => theme.id)).toContain('coffee-paper');
    expect(paperThemeById('midnight-ink').paper).toBe('#20232C');
  });

  it('uses real trim sizes in points', () => {
    expect(TRIM_SIZES['6x9']).toMatchObject({ width: 432, height: 648 });
    expect(TRIM_SIZES['5.5x8.5']).toMatchObject({ width: 396, height: 612 });
    expect(Math.round(TRIM_SIZES.A5.width)).toBe(420);
  });

  it('only offers scene-break ornaments the bundled fonts can draw', () => {
    // Glyph coverage checked with fontkit against the Lora, Merriweather and Roboto latin fonts.
    const drawable = new Set(['*', ' ', '·', '•', '§', '~', '#']);
    for (const theme of THEMES) expect([...theme.sceneBreak].every((ch) => drawable.has(ch))).toBe(true);
  });
});

describe('front and back matter templates', () => {
  it('fills title and copyright pages from the book record only', () => {
    const text = matterContent('title_page', book);
    expect(text).toContain('The Ashen Crown');
    expect(text).toContain('Book One');
    expect(text).toContain('R. Writer');
    const copyright = matterContent('copyright', book, new Date('2026-11-11T12:00:00Z'));
    expect(copyright).toContain('Copyright © 2026 R. Writer');
    expect(copyright).toContain('[ISBN]');
  });

  it('marks a missing author as a prompt rather than inventing one', () => {
    expect(matterContent('copyright', { ...book, author: '' })).toContain('[Author name]');
  });

  it('has a template for every element kind, untitled where books print none', () => {
    const untitled = MATTER_TEMPLATES.filter((t) => t.untitled).map((t) => t.kind).sort();
    expect(untitled).toEqual(['copyright', 'dedication', 'epigraph', 'title_page']);
    for (const t of MATTER_TEMPLATES) expect(() => JSON.parse(matterContent(t.kind, book))).not.toThrow();
  });
});

describe('themed HTML (previewer and EPUB)', () => {
  const rows: Section[] = [
    { ...section('tp', 'front_matter', 'Title Page', null, 0, matterContent('title_page', book)), matter_kind: 'title_page' },
    section('p1', 'part', 'The Exile', null, 1),
    section('c1', 'chapter', 'The Silent City', 'p1', 2, doc(para('First <paragraph> & "quotes"'), { type: 'horizontalRule' }, para('After the break.'))),
    section('s1', 'scene', 'Scene 1', 'c1', 3, doc(para('A scene.'))),
  ];

  it('escapes manuscript text so it can never become markup', () => {
    const html = renderBook(rows, DEFAULT_BOOK_FORMAT).map((r) => r.html).join('');
    expect(html).toContain('First &lt;paragraph&gt; &amp; &quot;quotes&quot;');
    expect(html).not.toContain('<paragraph>');
    expect(escapeHtml(`<script>alert('x')</script>`)).toBe('&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;');
  });

  it('prints the theme label and ornament, and no heading on a title page', () => {
    const rendered = renderBook(rows, themeStyle('fantasy'));
    const titlePage = rendered.find((r) => r.sectionId === 'tp')!;
    expect(titlePage.tocTitle).toBe('');
    expect(titlePage.html).not.toContain('chapter-heading');
    const chapter = rendered.find((r) => r.sectionId === 'c1')!;
    expect(chapter.tocTitle).toBe('Chapter I: The Silent City');
    expect(chapter.html).toContain('<p class="scene-break">§</p>');
    expect(chapter.html).toContain('class="first dropcap leadin"');
    expect(rendered.find((r) => r.sectionId === 'p1')!.tocTitle).toBe('Part I: The Exile');
    expect(rendered.find((r) => r.sectionId === 's1')!.html).toContain('§');
  });

  it('exports only the chosen chapters with their scenes', () => {
    expect(renderBook(rows, DEFAULT_BOOK_FORMAT, ['c1']).map((r) => r.sectionId)).toEqual(['c1', 's1']);
  });
});
