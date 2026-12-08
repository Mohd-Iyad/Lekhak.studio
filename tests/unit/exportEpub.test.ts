import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { Book, ExportConfig, Section } from '../../src/types';
import { generateEpubBlob, decodeDataUrl } from '../../src/services/exportEpub';
import { DEFAULT_BOOK_FORMAT, applyTheme, matterContent } from '../../src/services/bookFormat';

// 1×1 white JPEG, generated locally for this test.
const TINY_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

const book: Book = {
  id: '6f2b1c4e-0000-4000-8000-000000000001',
  title: 'The Ashen Crown & Other Tales',
  author: 'R. Writer',
  description: 'A blurb with <angle> brackets.',
  target_word_count: 1000,
  daily_word_goal: 100,
  status: 'active',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  sort_order: 0,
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
const para = (text: string, marks: string[] = []) => ({ type: 'paragraph', content: [{ type: 'text', text, marks: marks.map((type) => ({ type })) }] });

const rows: Section[] = [
  { ...section('cr', 'front_matter', 'Copyright', null, 0, matterContent('copyright', book)), matter_kind: 'copyright' },
  section('p1', 'part', 'The Exile', null, 1),
  section('c1', 'chapter', 'The Silent City', 'p1', 2, doc(para('ALPHA opens the book.'), { type: 'horizontalRule' }, para('Bold & <odd>', ['bold']))),
  section('s1', 'scene', 'Scene 1', 'c1', 3, doc(para('BETA in a scene.'))),
  section('c2', 'chapter', 'Chapter 2', 'p1', 4, doc(para('GAMMA second chapter.'), { type: 'bulletList', content: [{ type: 'listItem', content: [para('item one')] }] })),
  section('bm', 'back_matter', 'Acknowledgments', null, 5, doc(para('DELTA thanks.'))),
];

const config: ExportConfig = {
  format: 'epub', includeTitlePage: true, includeAuthor: true, pageSize: 'A4',
  bookFormat: applyTheme(DEFAULT_BOOK_FORMAT, 'classic'),
  margins: { top: 54, bottom: 54, left: 54, right: 54 }, fontFamily: 'Times New Roman', fontSize: 12, lineHeight: 1.5,
};

async function build(overrides: Partial<ExportConfig> = {}, bookOverrides: Partial<Book> = {}) {
  const blob = await generateEpubBlob({ ...book, ...bookOverrides }, rows, { ...config, ...overrides });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, zip: await JSZip.loadAsync(bytes) };
}

/** Minimal XML well-formedness check: balanced tags and only XML's predefined or numeric entities. */
function assertWellFormed(xml: string, name: string) {
  const body = xml.replace(/<\?xml[^>]*\?>/, '').replace(/<!DOCTYPE[^>]*>/, '').replace(/<!--[\s\S]*?-->/g, '');
  const stack: string[] = [];
  for (const match of body.matchAll(/<(\/?)([A-Za-z][\w:.-]*)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, , selfClosing] = match;
    if (selfClosing) continue;
    if (closing) {
      const open = stack.pop();
      if (open !== tag) throw new Error(`${name}: </${tag}> closes <${open}>`);
    } else stack.push(tag);
  }
  if (stack.length) throw new Error(`${name}: unclosed ${stack.join(', ')}`);
  for (const entity of body.matchAll(/&([^;\s]*);/g)) {
    if (!/^(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+)$/.test(entity[1])) throw new Error(`${name}: undefined entity &${entity[1]};`);
  }
  expect(body.replace(/<[^>]*>/g, '')).not.toMatch(/[<>]/);
}

describe('EPUB export', () => {
  it('stores the mimetype first and uncompressed, as readers require', async () => {
    const { bytes, zip } = await build();
    expect(new TextDecoder().decode(bytes.subarray(30, 38))).toBe('mimetype');
    expect(bytes[8] | (bytes[9] << 8)).toBe(0); // compression method: stored
    expect(await zip.file('mimetype')!.async('string')).toBe('application/epub+zip');
    expect(await zip.file('META-INF/container.xml')!.async('string')).toContain('full-path="OEBPS/content.opf"');
  });

  it('writes package metadata from the book record', async () => {
    const { zip } = await build();
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain(`<dc:identifier id="book-id">urn:uuid:${book.id}</dc:identifier>`);
    expect(opf).toContain('<dc:title>The Ashen Crown &amp; Other Tales</dc:title>');
    expect(opf).toContain('<dc:creator>R. Writer</dc:creator>');
    expect(opf).toContain('A blurb with &lt;angle&gt; brackets.');
    expect(opf).toMatch(/<meta property="dcterms:modified">\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ<\/meta>/);
    assertWellFormed(opf, 'content.opf');
  });

  it('keeps reading order, joins scenes to their chapter and uses theme labels in the contents', async () => {
    const { zip } = await build();
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    const spine = [...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);
    expect(spine).toEqual(['nav', 'title', 's001', 's002', 's003', 's005', 's006']);
    const nav = await zip.file('OEBPS/text/nav.xhtml')!.async('string');
    const entries = [...nav.matchAll(/<a href="[^"]+">([^<]+)<\/a>/g)].map((m) => m[1]);
    expect(entries).toEqual(['Title Page', 'Part One: The Exile', 'Chapter One: The Silent City', 'Chapter Two', 'Acknowledgments']);
    const chapter = await zip.file('OEBPS/text/s003.xhtml')!.async('string');
    expect(chapter).toContain('ALPHA opens the book.');
    expect(chapter).toContain('BETA in a scene.');
    expect(chapter).toContain('<strong>Bold &amp; &lt;odd&gt;</strong>');
    expect(chapter).toContain('<p class="scene-break">* * *</p>');
    const ncx = await zip.file('OEBPS/toc.ncx')!.async('string');
    expect(ncx.match(/<navPoint /g)).toHaveLength(5);
  });

  it('produces well-formed XHTML for every file', async () => {
    const { zip } = await build();
    const files = Object.keys(zip.files).filter((f) => /\.(xhtml|ncx|opf)$/.test(f));
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const file of files) assertWellFormed(await zip.file(file)!.async('string'), file);
  });

  it('prints the copyright page without a heading and leaves it out of the contents', async () => {
    const { zip } = await build();
    const copyright = await zip.file('OEBPS/text/s001.xhtml')!.async('string');
    expect(copyright).toContain('Copyright ©');
    expect(copyright).not.toContain('chapter-heading');
  });

  it('exports only selected chapters', async () => {
    const { zip } = await build({ selectedSectionIds: ['c2'] });
    const all = (await Promise.all(Object.keys(zip.files).filter((f) => f.endsWith('.xhtml')).map((f) => zip.file(f)!.async('string')))).join('');
    expect(all).toContain('GAMMA');
    expect(all).not.toContain('ALPHA');
    expect(all).not.toContain('DELTA');
  });

  it('embeds the cover chosen for the book', async () => {
    const { zip } = await build({}, { cover_image_path: TINY_JPEG });
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('properties="cover-image"');
    const image = await zip.file('OEBPS/images/cover.jpg')!.async('uint8array');
    expect([image[0], image[1]]).toEqual([0xff, 0xd8]);
    expect(opf.indexOf('idref="cover"')).toBeLessThan(opf.indexOf('idref="title"'));
  });

  it('ignores anything that is not an inline image', () => {
    expect(decodeDataUrl('C:\\covers\\a.jpg')).toBeNull();
    expect(decodeDataUrl('data:text/html;base64,PGI+')).toBeNull();
    expect(decodeDataUrl(TINY_JPEG)?.mediaType).toBe('image/jpeg');
  });
});
