import JSZip from 'jszip';
import { Book, BookFormat, ExportConfig, Section } from '../types';
import { DEFAULT_BOOK_FORMAT } from './bookFormat';
import { RenderedSection, bookCss, escapeHtml, renderBook } from './bookHtml';
import { APP_NAME } from '../brand';

/**
 * Builds a reflowable EPUB 3 book (with an EPUB 2 NCX for older readers) entirely
 * in memory. Nothing is fetched; the cover comes from the book record itself.
 */

interface Chapter {
  file: string;
  title: string;
  html: string;
}

const DEVANAGARI = /[ऀ-ॿ]/u;

function xhtml(title: string, body: string, lang: string, bodyClass = 'book'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">
<head>
<meta charset="UTF-8"/>
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" type="text/css" href="../styles/book.css"/>
</head>
<body class="${bodyClass}">
${body}
</body>
</html>
`;
}

/** Splits a data: URL into its media type and bytes. Returns null for anything else. */
export function decodeDataUrl(dataUrl: string | undefined): { mediaType: string; bytes: Uint8Array } | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? '');
  if (!match) return null;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { mediaType: match[1], bytes };
}

/** Groups rendered sections into reading files: each part, chapter or matter page starts a file; scenes join the chapter before them. */
function chaptersFrom(rendered: RenderedSection[]): Chapter[] {
  const chapters: Chapter[] = [];
  for (const section of rendered) {
    const last = chapters[chapters.length - 1];
    if (section.kind === 'scene' && last) {
      last.html += section.html;
      continue;
    }
    chapters.push({ file: `${section.id}.xhtml`, title: section.tocTitle, html: section.html });
  }
  return chapters;
}

export async function generateEpubBlob(book: Book, sections: Section[], config: ExportConfig): Promise<Blob> {
  const format: BookFormat = config.bookFormat ?? DEFAULT_BOOK_FORMAT;
  const lang = DEVANAGARI.test(book.title) ? 'hi' : 'en';
  const author = config.includeAuthor ? book.author?.trim() ?? '' : '';
  const rendered = renderBook(sections, format, config.selectedSectionIds);
  const chapters = chaptersFrom(rendered);
  const cover = decodeDataUrl(book.cover_image_path);
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const zip = new JSZip();
  // The mimetype entry must come first and be stored uncompressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`
  );

  const css = `${bookCss(format)}
body { margin: 0 5%; }
.title-page-generated { text-align: center; padding-top: 25%; }
.title-page-generated h1 { font-size: 2.1em; margin: 0 0 0.4em; }
.title-page-generated .subtitle { font-style: italic; text-indent: 0; text-align: center; }
.title-page-generated .author { margin-top: 2.5em; text-indent: 0; text-align: center; letter-spacing: 0.08em; }
.cover { margin: 0; padding: 0; text-align: center; }
.cover img { max-width: 100%; max-height: 100%; }
nav ol { list-style: none; padding-left: 0; } nav li { margin: 0.35em 0; }
`;
  zip.file('OEBPS/styles/book.css', css);

  const manifest: string[] = [
    '<item id="nav" href="text/nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="styles/book.css" media-type="text/css"/>',
  ];
  const spine: string[] = [];
  const navEntries: Array<{ href: string; title: string }> = [];

  if (cover) {
    const ext = cover.mediaType === 'image/png' ? 'png' : cover.mediaType === 'image/webp' ? 'webp' : 'jpg';
    zip.file(`OEBPS/images/cover.${ext}`, cover.bytes);
    manifest.push(`<item id="cover-image" href="images/cover.${ext}" media-type="${cover.mediaType}" properties="cover-image"/>`);
    zip.file('OEBPS/text/cover.xhtml', xhtml('Cover', `<div class="cover"><img src="../images/cover.${ext}" alt="${escapeHtml(book.title)}"/></div>`, lang, 'cover'));
    manifest.push('<item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="cover" linear="yes"/>');
  }

  if (config.includeTitlePage) {
    const titleBody = `<section class="title-page-generated"><h1>${escapeHtml(book.title)}</h1>${book.subtitle ? `<p class="subtitle">${escapeHtml(book.subtitle)}</p>` : ''}${author ? `<p class="author">${escapeHtml(author)}</p>` : ''}</section>`;
    zip.file('OEBPS/text/title.xhtml', xhtml(book.title, titleBody, lang));
    manifest.push('<item id="title" href="text/title.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="title"/>');
    navEntries.push({ href: 'title.xhtml', title: 'Title Page' });
  }

  for (const chapter of chapters) {
    const id = chapter.file.replace('.xhtml', '');
    zip.file(`OEBPS/text/${chapter.file}`, xhtml(chapter.title || book.title, chapter.html, lang));
    manifest.push(`<item id="${id}" href="text/${chapter.file}" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="${id}"/>`);
    if (chapter.title) navEntries.push({ href: chapter.file, title: chapter.title });
  }

  // nav.xhtml is in the spine only when the writer wants a printed table of contents.
  if (format.includeToc) spine.splice(cover ? 1 : 0, 0, '<itemref idref="nav"/>');

  const navList = navEntries.map((e) => `<li><a href="${e.href}">${escapeHtml(e.title)}</a></li>`).join('\n');
  zip.file(
    'OEBPS/text/nav.xhtml',
    xhtml('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>\n${navList}\n</ol></nav>`, lang)
  );

  const navPoints = navEntries
    .map((e, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeHtml(e.title)}</text></navLabel><content src="text/${e.href}"/></navPoint>`)
    .join('\n');
  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="urn:uuid:${book.id}"/></head>
<docTitle><text>${escapeHtml(book.title)}</text></docTitle>
<navMap>
${navPoints}
</navMap>
</ncx>
`
  );

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book-id">urn:uuid:${book.id}</dc:identifier>
<dc:title>${escapeHtml(book.title)}</dc:title>
${author ? `<dc:creator>${escapeHtml(author)}</dc:creator>` : ''}
<dc:language>${lang}</dc:language>
${book.description ? `<dc:description>${escapeHtml(book.description)}</dc:description>` : ''}
<meta property="dcterms:modified">${modified}</meta>
<meta name="generator" content="${escapeHtml(APP_NAME)}"/>
${cover ? '<meta name="cover" content="cover-image"/>' : ''}
</metadata>
<manifest>
${manifest.join('\n')}
</manifest>
<spine toc="ncx">
${spine.join('\n')}
</spine>
</package>
`
  );

  return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
}
