// Inspect explicitly named packaged-app exports without modifying or scanning
// unrelated documents in the writer's folders.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const paths = (process.argv.length > 2 ? process.argv.slice(2) : ['release/verification-output/Smoke_Novel-full.pdf']).map((path) => resolve(path));
const results = [];
for (const path of paths) {
  const name = path.split(/[\\/]/).at(-1) ?? path;
  const bytes = readFileSync(path);
  const base = { name, path, bytes: statSync(path).size };
  if (/\.docx$/i.test(name)) {
    const zip = await JSZip.loadAsync(bytes);
    const xmlFile = zip.file('word/document.xml');
    if (!xmlFile) throw new Error(`${name} is missing word/document.xml`);
    const xml = await xmlFile.async('string');
    const text = [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ');
    const documentText = text.replace(/\s+/g, ' ');
    results.push({
      ...base,
      format: 'DOCX',
      validPackage: Boolean(zip.file('[Content_Types].xml')),
      paragraphs: (xml.match(/<w:p(?:\s|>)/g) ?? []).length,
      headings: (xml.match(/<w:pStyle w:val="Heading\d"\/>/g) ?? []).length,
      numberedOrBulletedParagraphs: (xml.match(/<w:numPr>/g) ?? []).length,
      hasSelectableText: text.trim().length > 0,
      frontMatter: documentText.includes('Front Matter'),
      backMatter: documentText.includes('Back Matter'),
      chapterAndPartOrder: ['Front Matter', 'Part 1', 'Chapter 1', 'Chapter 2', 'Chapter 4', 'Part 2', 'Chapter 3', 'Back Matter']
        .map((title) => documentText.indexOf(title))
        .every((position, index, positions) => position >= 0 && (index === 0 || position > positions[index - 1])),
      hasParagraphs: (xml.match(/<w:p(?:\s|>)/g) ?? []).length > 0,
    });
  } else {
    if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error(`${name} has no PDF signature`);
    const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      pages.push(content.items.map((item) => item.str).join(' '));
    }
    const documentText = pages.join(' ').replace(/\s+/g, ' ');
    results.push({
      ...base,
      format: 'PDF',
      validSignature: true,
      pages: pdf.numPages,
      hasSelectableText: documentText.trim().length > 0,
      titlePage: pages[0]?.includes('Smoke') ?? false,
      sectionAndChapterOrder: ['Front Matter', 'Part 1', 'Chapter 1', 'Chapter 2', 'Chapter 4', 'Part 2', 'Chapter 3', 'Back Matter']
        .map((title) => documentText.indexOf(title))
        .every((position, index, positions) => position >= 0 && (index === 0 || position > positions[index - 1])),
      listItemTextPresent: ['bullet one', 'bullet two', 'number one', 'number two'].every((item) => documentText.includes(item)),
      headerFooterPresent: pages.slice(1).some((page) => /\b\d+\s+of\s+\d+\b/.test(page)),
    });
  }
}
console.log(JSON.stringify({ artifactCount: results.length, artifacts: results }, null, 2));
