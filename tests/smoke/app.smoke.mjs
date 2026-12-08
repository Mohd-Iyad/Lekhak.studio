// End-to-end check of the packaged application against the release acceptance criteria.
// Usage: node tests/smoke/app.smoke.mjs <path-to-exe> [label]
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { APP_DATA_DIR, App, DB_URL, Results, chapterText, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const label = process.argv[3] ?? 'release-binary';
const results = new Results(`Packaged smoke (${label})`);
// Long path form: 8.3 short names (MOHAMM~1) are rewritten by the Save dialog and contain SendKeys characters.
const retainedOutput = process.env.LEKHAK_SMOKE_OUTPUT_DIR;
const outDir = realpathSync.native(retainedOutput
  ? (mkdirSync(retainedOutput, { recursive: true }), retainedOutput)
  : mkdtempSync(join(tmpdir(), 'lekhak-smoke-')));
const check = (id, pass, detail) => results.record(id, Boolean(pass), detail);

let app = new App(exe);
const launched = new Set();

const section = async (title) => (await app.sql('SELECT * FROM sections WHERE title = $1 AND deleted_at IS NULL', [title]))[0];
const waitForSection = async (title) => app.waitFor(`document.querySelector('[data-section-title="${title}"]')?.getAttribute('aria-current') === 'page'`);
const openSection = async (title) => {
  const row = await section(title);
  if (!row) throw new Error(`No section named "${title}" exists`);
  await app.eval(`document.querySelector('[data-section-id="${row.id}"]')?.click()`);
  await waitForSection(title);
  await sleep(150);
};
const clickContains = async (text) => {
  const ok = await app.eval(`(() => { const b = [...document.querySelectorAll('button')].find((e) => e.innerText.includes(${JSON.stringify(text)})); if (!b) return false; b.click(); return true; })()`);
  if (!ok) throw new Error(`No button containing "${text}"`);
};
const has = (text) => app.eval(`document.body.innerText.includes(${JSON.stringify(text)})`);

async function relaunch() {
  app = new App(exe);
  await app.launch();
  await app.send('Network.enable');
}

async function saveDialog(path, overwrite = false) {
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'save-dialog.ps1'), '-AppProcessId', String(app.proc.pid), '-Path', path];
  if (overwrite) args.push('-Overwrite');
  return run('powershell', args);
}

async function cancelSaveDialog(path) {
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'save-dialog.ps1'), '-AppProcessId', String(app.proc.pid), '-Path', path, '-Cancel'];
  return run('powershell', args);
}

const FORMAT_BLURB = { pdf: 'Print-ready', docx: 'Editable document', epub: 'Reflowable ebook' };
const squash = (text) => text.replace(/\s+/g, '');

async function exportBook(format, path, { overwrite = false, style = 'manuscript', chapters = null, allowRefusal = false } = {}) {
  await app.click('Export');
  await app.waitFor(`document.body.innerText.includes('Export Your Manuscript')`);
  await sleep(400);
  await clickContains(FORMAT_BLURB[format]);
  if (format !== 'epub') await app.click(style === 'book' ? 'Formatted book' : 'Standard manuscript');
  if (chapters) {
    await app.eval(`[...document.querySelectorAll('label')].find((l) => l.innerText.trim() === 'Selected Chapters').querySelector('input').click()`);
    await sleep(200);
    for (const title of chapters) {
      await app.eval(`[...document.querySelectorAll('label')].find((l) => l.innerText.trim() === ${JSON.stringify(title)}).querySelector('input').click()`);
    }
  }
  await sleep(150);
  const dialog = saveDialog(path, overwrite);
  await app.eval(`document.querySelector('[data-testid=export-run]').click()`);
  try {
    await dialog;
  } catch (error) {
    const text = (String(error.stdout ?? '').split(/\r?\n/).find((line) => line.startsWith('SAVE_REFUSED: ')) ?? '').trim();
    if (!allowRefusal || !text) throw error;
    // Windows kept the dialog open and the helper cancelled it; the app must not claim success.
    await sleep(1500);
    const after = await app.eval(`({
      success: document.querySelector('[data-testid=export-success]')?.innerText ?? null,
      error: document.querySelector('[data-testid=export-error]')?.innerText ?? null,
      stillExporting: document.body.innerText.includes('Generating '),
    })`);
    await app.click('Cancel');
    await sleep(200);
    return { refused: text.slice('SAVE_REFUSED: '.length), ...after };
  }
  await app.waitFor(`document.querySelector('[data-testid=export-success], [data-testid=export-error]')`, 60000);
  const outcome = await app.eval(`(() => {
    const ok = document.querySelector('[data-testid=export-success]');
    const bad = document.querySelector('[data-testid=export-error]');
    return { success: ok?.innerText ?? null, error: bad?.innerText ?? null };
  })()`);
  const verifiedPrefix = 'Saved and verified: ';
  const reportedPath = outcome.success?.startsWith(verifiedPrefix) ? outcome.success.slice(verifiedPrefix.length) : null;
  outcome.destinationMatches = Boolean(reportedPath && resolve(reportedPath).toLocaleLowerCase() === resolve(path).toLocaleLowerCase());
  await app.click('Cancel');
  await sleep(200);
  return outcome;
}

async function pdfText(path) {
  const pdf = await getDocument({ data: new Uint8Array(readFileSync(path)), useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    // pdf.js returns words and spaces as separate items; collapse the spacing before matching.
    pages.push(content.items.map((item) => item.str).join(' ').replace(/\s+/g, ' '));
  }
  const size = (await pdf.getPage(1)).view.slice(2).map(Math.round);
  return { pages: pdf.numPages, text: pages.join('\n'), size };
}

const inOrder = (haystack, needles) => {
  let at = -1;
  for (const n of needles) {
    const next = haystack.indexOf(n, at + 1);
    if (next === -1 || next <= at) return false;
    at = next;
  }
  return true;
};

isolateAppData();
const networkLog = [];

try {
  // --- Clean start -------------------------------------------------------
  check('precondition: no app data before first launch', !existsSync(APP_DATA_DIR));
  await app.launch();
  await app.send('Network.enable');
  const dbFile = join(APP_DATA_DIR, DB_URL.replace('sqlite:', ''));
  check('C1 clean launch creates data directory and database', existsSync(dbFile), dbFile);
  const tables = (await app.sql(`SELECT name FROM sqlite_master WHERE type='table'`)).map((t) => t.name);
  check('C1 versioned migration applied', tables.includes('_sqlx_migrations') && tables.includes('books') && tables.includes('journal_entries'), `${tables.length} tables`);
  check('foreign keys enforced', (await app.sql('PRAGMA foreign_keys'))[0].foreign_keys === 1);
  check('WAL journal mode', (await app.sql('PRAGMA journal_mode'))[0].journal_mode === 'wal');
  check('window title is the new name', (await app.eval('document.title')) === 'lekhak.studio');
  check('new name shown in the interface', await has('lekhak.studio'));

  // --- First-run onboarding and creation command --------------------------
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  check('first launch shows the getting-started guide', await has('Your work stays on this device'));
  await app.click('Maybe later');
  await app.waitFor(`!document.body.innerText.includes('A focused place to write your book')`);
  const onboardingSetting = (await app.sql("SELECT value FROM settings WHERE key = 'onboarding_completed'"))[0];
  check('dismissing the guide is persisted locally', onboardingSetting && JSON.parse(onboardingSetting.value) === true);
  await app.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))");
  await app.waitFor(`document.querySelector('[aria-label="Command palette"]')`);
  await clickContains('Create Book');
  await app.waitFor(`document.body.innerText.includes('Create New Novel')`);
  check('Create Book command opens the existing Library form', await has('Create New Novel'));
  await app.click('Cancel');

  // --- Standalone journal -------------------------------------------------
  await app.click('Journal');
  await app.waitFor(`document.body.innerText.includes('A private space for thoughts outside the manuscript')`);
  await app.click('New entry');
  await app.waitFor(`document.querySelector('textarea[aria-label="Journal entry"]')`);
  await app.typeInto('input[aria-label="Entry title"]', 'Quiet morning');
  await app.typeInto('textarea[aria-label="Journal entry"]', 'A still harbor before the first boats left.');
  await sleep(2400);
  const journalRow = (await app.sql("SELECT id, entry_date, title, content FROM journal_entries WHERE title = 'Quiet morning'"))[0];
  check('Journal entry autosaves locally without a manuscript', journalRow?.content === 'A still harbor before the first boats left.', JSON.stringify(journalRow ?? null));
  await app.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, shiftKey: true, bubbles: true }))");
  await app.waitFor(`document.querySelector('[aria-label="Search all content"]')`);
  await app.typeInto('input[aria-label="Search all content"]', 'still harbor');
  await app.waitFor(`document.body.innerText.includes('Quiet morning')`);
  check('Global search finds private journal entries', await has('Journal'));
  await app.eval(`[...document.querySelectorAll('button')].find((b) => b.innerText.includes('Quiet morning')).click()`);
  await app.waitFor(`document.querySelector('textarea[aria-label="Journal entry"]')`);
  check('Global search opens the matching journal entry', await app.eval(`document.querySelector('input[aria-label="Entry title"]')?.value === 'Quiet morning'`));

  await app.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }))");
  await app.waitFor(`document.body.innerText.includes('Create New Novel')`);
  check('Ctrl+N opens the Library creation form', await has('Create New Novel'));
  await app.click('Cancel');

  // --- Create and write --------------------------------------------------
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'Smoke Novel');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'A Writer');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  check('C1 novel created and saved', (await app.sql('SELECT title FROM books')).length === 1);

  await app.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))");
  await app.waitFor(`document.activeElement?.getAttribute('placeholder') === 'Find text...'`);
  check('Ctrl+F opens find and focuses its field', await app.eval(`document.activeElement?.getAttribute('placeholder') === 'Find text...'`));
  await app.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true }))");
  await app.waitFor(`document.activeElement?.getAttribute('placeholder') === 'Replace with...'`);
  check('Ctrl+H opens replace and focuses its field', await app.eval(`document.activeElement?.getAttribute('placeholder') === 'Replace with...'`));
  await app.click('Find and Replace');

  await app.typeInEditor('Committed text.');
  await sleep(2600);
  check('autosave writes after idle', chapterText(await section('Chapter 1')) === 'Committed text.');
  check('word count stored', (await section('Chapter 1')).word_count === 2);

  // --- Structure ---------------------------------------------------------
  await app.click('Add Chapter to Part');
  await waitForSection('Chapter 2');
  await app.click('More outline actions');
  await sleep(150);
  await app.click('Add Part');
  await sleep(500);
  await app.eval(`[...document.querySelectorAll('button')].filter((b) => b.title === 'Add Chapter to Part')[1].click()`);
  await waitForSection('Chapter 3');
  await app.typeInEditor('Text in part two.');
  await sleep(200);
  // Added to Part 1 after Part 2 exists: the ordering defect scenario.
  await app.eval(`[...document.querySelectorAll('button')].filter((b) => b.title === 'Add Chapter to Part')[0].click()`);
  await waitForSection('Chapter 4');
  await app.typeInEditor('Late chapter in part one.');
  await sleep(200);
  await app.click('More outline actions');
  await sleep(150);
  await app.click('Add Front Matter');
  await waitForSection('Front Matter');
  await app.typeInEditor('Dedicated to the reader.');
  await sleep(200);
  await app.click('More outline actions');
  await sleep(150);
  await app.click('Add Back Matter');
  await waitForSection('Back Matter');
  await app.typeInEditor('About the author.');
  await sleep(200);
  check('front and back matter are created', (await section('Front Matter')) && (await section('Back Matter')));

  // --- Rapid navigation --------------------------------------------------
  let lost = [];
  await openSection('Chapter 1');
  for (let i = 0; i < 6; i++) {
    const from = i % 2 === 0 ? 'Chapter 1' : 'Chapter 2';
    const to = i % 2 === 0 ? 'Chapter 2' : 'Chapter 1';
    await app.typeInEditor(` RAPID${i}`);
    const target = await section(to);
    await app.eval(`document.querySelector('[data-section-id="${target.id}"]')?.click()`);
    await waitForSection(to);
    await sleep(120);
    if (!chapterText(await section(from)).includes(`RAPID${i}`)) lost.push(i);
  }
  check('C3 typing then immediate chapter switch loses nothing (6 cycles)', lost.length === 0, `lost: ${lost}`);
  check('C3 chapter text not swapped between chapters', !chapterText(await section('Chapter 2')).includes('Committed'));

  // --- Formatting and editor appearance -----------------------------------
  await openSection('Chapter 2');
  await app.pressEnterInEditor();
  await app.click('Text style');
  await sleep(150);
  await app.click('Heading 2');
  await app.typeInEditor('A Heading');
  await app.pressEnterInEditor();
  await app.typeInEditor('After heading paragraph.');
  await app.pressEnterInEditor();
  await app.click('Bullet List');
  await sleep(100);
  await app.typeInEditor('bullet one');
  await app.pressEnterInEditor();
  await app.typeInEditor('bullet two');
  await app.pressEnterInEditor();
  await app.pressEnterInEditor();
  await app.click('Numbered List');
  await sleep(100);
  await app.typeInEditor('number one');
  await app.pressEnterInEditor();
  await app.typeInEditor('number two');
  await sleep(200);
  const look = await app.eval(`(() => {
    const pm = document.querySelector('.ProseMirror');
    const size = (s) => parseFloat(getComputedStyle(pm.querySelector(s)).fontSize);
    return { h2: size('h2'), p: size('p'), ul: getComputedStyle(pm.querySelector('ul')).listStyleType, ol: getComputedStyle(pm.querySelector('ol')).listStyleType };
  })()`);
  check('D-024 headings and lists are visible in the editor', look.h2 > look.p && look.ul === 'disc' && look.ol === 'decimal', JSON.stringify(look));
  check(
    'D-016 bundled fonts load from the app',
    await app.eval(`(async () => { await document.fonts.ready; const u = await document.fonts.load('16px Inter'); const l = await document.fonts.load('16px Lora'); const m = await document.fonts.load('16px Merriweather'); return u.length > 0 && l.length > 0 && m.length > 0; })()`)
  );

  // --- Replace All -------------------------------------------------------
  await openSection('Chapter 1');
  await app.pressEnterInEditor();
  await app.typeInEditor('pepper paragraph');
  await sleep(200);
  const before = JSON.parse((await section('Chapter 1')).content);
  await app.click('Find and Replace');
  await sleep(150);
  await app.typeInto('input[placeholder="Find text..."]', 'p');
  await app.typeInto('input[placeholder="Replace with..."]', 'Q');
  await sleep(150);
  await app.click('Replace All');
  await app.waitFor(`document.querySelector('[data-testid=replace-result]')`);
  await sleep(300);
  const afterRow = await section('Chapter 1');
  const after = JSON.parse(afterRow.content);
  check('C4 Replace All "p" keeps document structure', after.content.length >= 2 && after.content.every((n) => n.type === 'paragraph'), `${before.content?.length} -> ${after.content.length} blocks`);
  check('C4 Replace All changes the text only', chapterText(afterRow).includes('QeQQer QaragraQh'));
  check('C4 count reported', (await app.eval(`document.querySelector('[data-testid=replace-result]').innerText`)).startsWith('Replaced'));
  await app.click('Find and Replace');

  // --- Deletion ----------------------------------------------------------
  const total = async () => (await app.sql('SELECT COUNT(*) AS n FROM sections WHERE deleted_at IS NULL'))[0].n;
  const count = await total();
  await app.eval(`[...document.querySelectorAll('button')].filter((b) => b.title === 'Delete Part')[1].click()`);
  await sleep(300);
  check('C5 part deletion asks first', (await has('Move to Recently Deleted')) && (await total()) === count);
  await app.click('Cancel');
  check('C5 cancelling deletes nothing', (await total()) === count);
  await app.eval(`[...document.querySelectorAll('button')].filter((b) => b.title === 'Delete Part')[1].click()`);
  await sleep(200);
  await app.click('Move to Recently Deleted');
  await app.waitFor(`document.body.innerText.includes('Recently Deleted (1)')`);
  check('C5 confirmed deletion removes part and its chapter', (await total()) === count - 2);
  await clickContains('Recently Deleted (1)');
  await sleep(150);
  await app.click('Restore Part 2');
  await app.waitFor(`!document.body.innerText.includes('Recently Deleted (')`);
  check('C5 deleted part restored with its content', chapterText(await section('Chapter 3')).includes('Text in part two'));

  // --- Export ------------------------------------------------------------
  const docxPath = join(outDir, 'manuscript.docx');
  await openSection('Chapter 2');
  await app.typeInEditor(' LASTSECOND');
  const docxOutcome = await exportBook('docx', docxPath);
  check('C9 DOCX success reported only after write to the requested destination', docxOutcome.success?.includes('Saved and verified') && docxOutcome.destinationMatches && existsSync(docxPath), JSON.stringify(docxOutcome));
  if (!existsSync(docxPath)) throw new Error(`DOCX was not created at requested destination: ${docxPath}`);
  const zip = await JSZip.loadAsync(readFileSync(docxPath));
  const xml = await zip.file('word/document.xml').async('string');
  const words = [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ');
  check('C6 DOCX is a valid Word package', Boolean(zip.file('[Content_Types].xml') && zip.file('word/numbering.xml')));
  const listJson = JSON.stringify(JSON.parse((await section('Chapter 2')).content).content.map((n) => [n.type, (n.content ?? []).length]));
  check('C8 DOCX keeps lists as real lists', (xml.match(/<w:numPr>/g) ?? []).length === 4, `${(xml.match(/<w:numPr>/g) ?? []).length} list items; saved blocks ${listJson}`);
  check('C8 DOCX keeps heading', /<w:pStyle w:val="Heading\d"\/>/.test(xml));
  check(
    'C8 DOCX order: front, part 1 with all its chapters, part 2, back',
    inOrder(words, ['Dedicated to the reader', 'Part 1', 'Committed', 'bullet one', 'number two', 'LASTSECOND', 'Late chapter in part one', 'Part 2', 'Text in part two', 'About the author'])
  );

  const pdfPath = join(outDir, 'manuscript.pdf');
  const pdfOutcome = await exportBook('pdf', pdfPath);
  check('C9 PDF success reported only after write to the requested destination', pdfOutcome.success?.includes('Saved and verified') && pdfOutcome.destinationMatches && existsSync(pdfPath), JSON.stringify(pdfOutcome));
  if (!existsSync(pdfPath)) throw new Error(`PDF was not created at requested destination: ${pdfPath}`);
  check('C7 file is a real PDF', readFileSync(pdfPath).subarray(0, 5).toString() === '%PDF-');
  const pdf = await pdfText(pdfPath);
  check('C7 PDF text is selectable', pdf.text.includes('Committed'), `${pdf.pages} pages`);
  check('C8 PDF keeps list items', ['bullet one', 'bullet two', 'number one', 'number two'].every((s) => pdf.text.includes(s)));
  check('C8 PDF order', inOrder(pdf.text, ['Dedicated to the reader', 'Part 1', 'Committed', 'bullet one', 'Late chapter in part one', 'Part 2', 'Text in part two', 'About the author']));

  // --- Devanagari searchable text order (D-026) ----------------------------
  const devanagariSample = '\u0928\u092e\u0938\u094d\u0924\u0947 \u0926\u0941\u0928\u093f\u092f\u093e\u0964 \u092e\u0947\u0930\u093e \u0928\u093e\u092e \u0906\u0930\u0935 \u0939\u0948\u0964';
  await openSection('Chapter 2');
  await app.typeInEditor(` ${devanagariSample}`);
  await sleep(2400);
  check('D-026 sample autosaved before packaged PDF export', (await chapterText(await section('Chapter 2'))).includes(devanagariSample));
  const devanagariPdfPath = join(outDir, 'devanagari.pdf');
  const devanagariOutcome = await exportBook('pdf', devanagariPdfPath);
  check('D-026 packaged PDF written to the requested destination', devanagariOutcome.success?.includes('Saved and verified') && existsSync(devanagariPdfPath), JSON.stringify(devanagariOutcome));
  if (!existsSync(devanagariPdfPath)) throw new Error(`Devanagari PDF was not created: ${devanagariPdfPath}`);
  const devanagariPdf = await pdfText(devanagariPdfPath);
  const devanagariCompact = devanagariPdf.text.replace(/\s+/gu, '');
  const logicalDevanagari = devanagariSample.replace(/\s+/gu, '');
  check('D-026 packaged PDF extracts Devanagari dependent vowels in logical order', devanagariCompact.includes(logicalDevanagari), devanagariCompact.slice(-160));

  // --- Selected chapters (CP-006) -------------------------------------------
  const selDocxPath = join(outDir, 'selected.docx');
  const selDocx = await exportBook('docx', selDocxPath, { chapters: ['Chapter 2', 'Chapter 3'] });
  check('C9 selected-chapter DOCX written to the requested destination', selDocx.success?.includes('Saved and verified') && selDocx.destinationMatches && existsSync(selDocxPath), JSON.stringify(selDocx));
  if (existsSync(selDocxPath)) {
    const selXml = await (await JSZip.loadAsync(readFileSync(selDocxPath))).file('word/document.xml').async('string');
    const selWords = [...selXml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ');
    check('C8 selected-chapter DOCX holds only the chosen chapters, in order', inOrder(selWords, ['bullet one', 'LASTSECOND', 'Text in part two']) && !selWords.includes('Committed') && !selWords.includes('Late chapter') && !selWords.includes('Dedicated'), selWords.slice(0, 120));
  }
  const singleDocxPath = join(outDir, 'single.docx');
  const singleDocx = await exportBook('docx', singleDocxPath, { chapters: ['Chapter 4'] });
  check('C9 single-chapter DOCX written to the requested destination', singleDocx.success?.includes('Saved and verified') && singleDocx.destinationMatches && existsSync(singleDocxPath), JSON.stringify(singleDocx));
  if (existsSync(singleDocxPath)) {
    const singleXml = await (await JSZip.loadAsync(readFileSync(singleDocxPath))).file('word/document.xml').async('string');
    const singleWords = [...singleXml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ');
    check('C8 single-chapter DOCX excludes other chapter content', singleWords.includes('Late chapter in part one') && !singleWords.includes('Committed') && !singleWords.includes('Text in part two'), singleWords.slice(0, 120));
  }
  const selPdfPath = join(outDir, 'selected.pdf');
  const selPdf = await exportBook('pdf', selPdfPath, { chapters: ['Chapter 4'] });
  check('C9 selected-chapter PDF written to the requested destination', selPdf.success?.includes('Saved and verified') && selPdf.destinationMatches && existsSync(selPdfPath), JSON.stringify(selPdf));
  if (existsSync(selPdfPath)) {
    const sel = await pdfText(selPdfPath);
    check('C8 selected-chapter PDF holds only the chosen chapter', sel.text.includes('Late chapter in part one') && !sel.text.includes('Committed') && !sel.text.includes('Text in part two'), `${sel.pages} pages`);
  }
  const multiplePdfPath = join(outDir, 'multiple.pdf');
  const multiplePdf = await exportBook('pdf', multiplePdfPath, { chapters: ['Chapter 2', 'Chapter 3'] });
  check('C9 multiple-chapter PDF written to the requested destination', multiplePdf.success?.includes('Saved and verified') && multiplePdf.destinationMatches && existsSync(multiplePdfPath), JSON.stringify(multiplePdf));
  if (existsSync(multiplePdfPath)) {
    const multiple = await pdfText(multiplePdfPath);
    check('C8 multiple-chapter PDF contains only chosen chapters in order', inOrder(multiple.text, ['RAPID1', 'Text in part two']) && !multiple.text.includes('Late chapter in part one') && !multiple.text.includes('Dedicated to the reader'), `${multiple.pages} pages`);
  }

  // --- Book formatting, previewer and EPUB (Atticus-style features) ------------
  await app.click('Format & Preview');
  await app.waitFor(`/Page \\d+ of \\d+/.test(document.body.innerText)`, 15000);
  await sleep(1200);
  const previewPages = await app.eval(`Number(/Page \\d+ of (\\d+)/.exec(document.body.innerText)[1])`);
  check('F1 previewer paginates the formatted book', previewPages >= 4, `${previewPages} pages`);
  await clickContains('Fantasy');
  await sleep(600);
  const fmtRow = (await app.sql(`SELECT value FROM settings WHERE key LIKE 'book_format:%'`))[0];
  check('F2 theme choice is saved with the book', fmtRow && JSON.parse(fmtRow.value).themeId === 'fantasy', fmtRow?.value?.slice(0, 80));
  await app.click('Kindle');
  await sleep(500);
  check('F1 ebook device preview renders', /Page \d+ of \d+/.test(await app.text()));
  await app.click('Writing Studio');
  await app.waitFor(`document.querySelector('.ProseMirror')`);

  const epubPath = join(outDir, 'book.epub');
  const epubOutcome = await exportBook('epub', epubPath);
  check('F3 EPUB success reported only after write to the requested destination', epubOutcome.success?.includes('Saved and verified') && epubOutcome.destinationMatches && existsSync(epubPath), JSON.stringify(epubOutcome));
  if (existsSync(epubPath)) {
    const epubBytes = readFileSync(epubPath);
    const ez = await JSZip.loadAsync(epubBytes);
    const opf = (await ez.file('OEBPS/content.opf')?.async('string')) ?? '';
    const nav = (await ez.file('OEBPS/text/nav.xhtml')?.async('string')) ?? '';
    const pages = await Promise.all(Object.keys(ez.files).filter((f) => f.startsWith('OEBPS/text/s')).sort().map((f) => ez.file(f).async('string')));
    check('F3 EPUB package is valid (stored mimetype first, metadata)', epubBytes.subarray(30, 38).toString() === 'mimetype' && opf.includes('<dc:title>Smoke Novel</dc:title>') && opf.includes('<dc:creator>A Writer</dc:creator>'));
    check('F3 EPUB holds the manuscript in reading order', inOrder(pages.join(' '), ['Dedicated to the reader', 'Committed', 'bullet one', 'Late chapter in part one', 'Text in part two', 'About the author']));
    check('F3 EPUB contents use the theme numbering', nav.includes('Chapter I') && nav.includes('Part I'), nav.match(/<a [^>]+>[^<]+/g)?.slice(0, 4).join(' | '));
  }

  const bookPdfPath = join(outDir, 'book.pdf');
  const bookPdfOutcome = await exportBook('pdf', bookPdfPath, { style: 'book' });
  check('F4 formatted PDF written to the requested destination', bookPdfOutcome.success?.includes('Saved and verified') && existsSync(bookPdfPath), JSON.stringify(bookPdfOutcome));
  if (existsSync(bookPdfPath)) {
    const bp = await pdfText(bookPdfPath);
    check('F4 formatted PDF uses the 5.5 × 8.5 in trim size', bp.size[0] === 396 && bp.size[1] === 612, bp.size.join(' × '));
    check('F4 formatted PDF prints theme headings and a contents page', squash(bp.text).includes('CHAPTERI') && bp.text.includes('Contents') && bp.text.includes('Committed'), `${bp.pages} pages`);
  }

  // Exercise the native dialog's cancel path without writing to the destination.
  const cancelledPath = join(outDir, 'cancelled.docx');
  await app.click('Export');
  await app.waitFor(`document.body.innerText.includes('Export Your Manuscript')`);
  await clickContains(FORMAT_BLURB.docx);
  await app.click('Standard manuscript');
  const cancellation = cancelSaveDialog(cancelledPath);
  await app.eval(`document.querySelector('[data-testid=export-run]').click()`);
  const cancellationResult = await cancellation;
  const afterCancel = await app.eval(`({
    success: document.querySelector('[data-testid=export-success]')?.innerText ?? null,
    error: document.querySelector('[data-testid=export-error]')?.innerText ?? null,
    stillGenerating: document.body.innerText.includes('Generating '),
  })`);
  await app.click('Cancel');
  check('C9 cancelling native Save As creates no file or false success', cancellationResult.stdout.includes('SAVE_CANCELLED') && !existsSync(cancelledPath) && !afterCancel.success && !afterCancel.stillGenerating, JSON.stringify({ stdout: cancellationResult.stdout.trim(), ...afterCancel }));

  // --- Tracker -----------------------------------------------------------
  const localToday = await app.eval(`(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })()`);
  const statDates = (await app.sql('SELECT date FROM daily_stats')).map((r) => r.date);
  check('C10 statistics use the local date', statDates.length === 1 && statDates[0] === localToday, `${statDates} vs local ${localToday}`);

  // --- Sprint ------------------------------------------------------------
  await app.click('Tracker');
  await app.waitFor(`document.querySelector('[data-testid=sprint-clock]')`);
  await app.click('15 mins');
  await app.waitFor(`/^14:5/.test(document.querySelector('[data-testid=sprint-clock]').innerText)`, 8000);
  const sprintRow = (await app.sql('SELECT id, started_at, ended_at FROM writing_sessions'))[0];
  check('C11 sprint persisted when started', sprintRow?.started_at && !sprintRow.ended_at);
  await app.click('Back to Writing');
  await app.waitFor(`document.querySelector('[data-testid=sprint-status]')`);
  check('C11 sprint shows while writing', /^1[34]:/.test(await app.eval(`document.querySelector('[data-testid=sprint-status]').innerText`)));
  await app.click('Library');
  await sleep(1500);
  await app.click('Tracker');
  await app.waitFor(`document.querySelector('[data-testid=sprint-clock]')`);
  const clock = await app.eval(`document.querySelector('[data-testid=sprint-clock]').innerText`);
  check('C11 sprint survives navigation without resetting', /^14:[0-5]\d$/.test(clock) && clock !== '15:00', clock);

  // --- Flush on window close, then persistence ----------------------------
  await app.click('Library');
  await sleep(200);
  await app.eval(`[...document.querySelectorAll('h3')].find((h) => h.innerText === 'Smoke Novel').click()`);
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await sleep(300);
  await openSection('Chapter 4');
  await app.typeInEditor(' TYPEDBEFORECLOSE');
  await app.click('Journal');
  await app.waitFor(`document.querySelector('textarea[aria-label="Journal entry"]')`);
  await app.eval(`(() => { const field = document.querySelector('textarea[aria-label="Journal entry"]'); field.focus(); field.setSelectionRange(field.value.length, field.value.length); })()`);
  await app.send('Input.insertText', { text: ' Closing flush.' });
  app.requestClose();
  const exited = await app.waitForExit(15000);
  check('window closes normally', exited);
  await sleep(800);
  await relaunch();
  check('C2 manuscript listed after restart', await has('Smoke Novel'));
  check('C2 text typed right before closing was saved', chapterText(await section('Chapter 4')).includes('TYPEDBEFORECLOSE'));
  check('Journal entry typed just before close is saved and persists after relaunch', (await app.sql("SELECT content FROM journal_entries WHERE title = 'Quiet morning'"))[0]?.content === 'A still harbor before the first boats left. Closing flush.');
  const sprintAfter = (await app.sql('SELECT id, ended_at FROM writing_sessions'))[0];
  check('C11 sprint still open after restart', sprintAfter.id === sprintRow.id && !sprintAfter.ended_at);

  // --- Open a book after restart ------------------------------------------
  await app.eval(`[...document.querySelectorAll('h3')].find((h) => h.innerText === 'Smoke Novel').click()`);
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await openSection('Chapter 1');
  check('C2 reopened chapter shows saved text', (await app.eval(`document.querySelector('.ProseMirror').innerText`)).includes('Committed'));

  // --- Version history ---------------------------------------------------
  await openSection('Chapter 3');
  await app.typeInEditor(' REVISED');
  await sleep(2600);
  await app.eval(`document.querySelector('[aria-label="Show Notes & Context"]')?.click()`);
  await sleep(150);
  await app.click('History');
  await app.waitFor(`document.querySelector('[data-testid=history-version]')`);
  await app.click('Restore');
  await sleep(200);
  await app.click('Restore Version');
  await app.waitFor(`!document.querySelector('.ProseMirror').innerText.includes('REVISED')`);
  await sleep(300);
  check('version restored in the open editor and the database', !chapterText(await section('Chapter 3')).includes('REVISED'));
  const versions = await app.sql(`SELECT content FROM content_versions`);
  check('text replaced by a restore is kept in history', versions.some((v) => v.content.includes('REVISED')));

  // --- Backup and restore -------------------------------------------------
  await app.click('Settings');
  await app.waitFor(`document.body.innerText.includes('Back Up Now')`);
  await sleep(200);
  await clickContains('Back Up Now');
  await app.waitFor(`document.body.innerText.includes('Backup created and verified')`, 20000);
  check('C12 manual backup created and verified', true, await app.eval(`[...document.querySelectorAll('[data-testid=notice-info]')].map((e) => e.innerText).join(' | ')`));
  check('automatic daily backup exists', existsSync(join(APP_DATA_DIR, 'backups', 'auto')) && readdirSync(join(APP_DATA_DIR, 'backups', 'auto')).length === 1);
  await app.click('Writing Studio');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await sleep(150);
  await openSection('Chapter 1');
  await app.typeInEditor(' AFTERBACKUP');
  await sleep(2600);
  check('edit made after the backup is saved', chapterText(await section('Chapter 1')).includes('AFTERBACKUP'));
  await app.click('Settings');
  await app.waitFor(`document.querySelector('[data-testid=backup-row]')`);
  await sleep(200);
  await app.eval(`[...document.querySelectorAll('[data-testid=backup-row]')].find((r) => r.innerText.includes('Manual')).querySelector('button').click()`);
  await sleep(200);
  await app.click('Restore Backup');
  await app.waitFor(`!document.body.innerText.includes('Restore this backup?') && document.body.innerText.includes('Smoke Novel') && !document.querySelector('.ProseMirror')`, 30000);
  await sleep(800);
  const restored = chapterText(await section('Chapter 1'));
  check('C12 restore returns the database to the backup', restored.includes('Committed') !== false && !restored.includes('AFTERBACKUP'), restored.slice(0, 60));
  check('C12 backup and restore preserve journal entries', (await app.sql("SELECT content FROM journal_entries WHERE title = 'Quiet morning'"))[0]?.content.includes('Closing flush.'));
  check('C12 safety backup was made before restoring', readdirSync(join(APP_DATA_DIR, 'backups', 'safety')).length === 1);
  await app.eval(`[...document.querySelectorAll('h3')].find((h) => h.innerText === 'Smoke Novel').click()`);
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await openSection('Chapter 2');
  const visible = await app.eval(`document.querySelector('.ProseMirror').innerText`);
  check('C12 restored manuscript opens and shows its text', visible.includes('bullet one') && visible.includes('LASTSECOND'));
  await app.typeInEditor(' WRITTENAFTERRESTORE');
  await sleep(2600);
  check('C12 restored database accepts new writing', chapterText(await section('Chapter 2')).includes('WRITTENAFTERRESTORE'));

  // --- Book trash ---------------------------------------------------------
  await app.click('Library');
  await sleep(200);
  await app.click('Options for Smoke Novel');
  await sleep(150);
  await app.click('Move to Trash');
  await sleep(200);
  check('C5 book deletion asks first', await has('Move to Trash?'));
  await app.click('Move to Trash');
  await app.waitFor(`document.body.innerText.includes('Trash (1)')`);
  check('C5 trashed book keeps its chapters', (await app.sql('SELECT COUNT(*) AS n FROM sections'))[0].n > 0);
  await app.click('Delete Smoke Novel forever');
  await sleep(200);
  check(
    'C5 permanent delete is blocked until the title is typed',
    await app.eval(`[...document.querySelectorAll('button')].find((b) => b.innerText === 'Delete Forever' && b.closest('[role=alertdialog]')).disabled`)
  );
  await app.click('Cancel');
  await sleep(100);
  await app.click('Restore Smoke Novel');
  await app.waitFor(`document.querySelectorAll('h3')[0] && [...document.querySelectorAll('h3')].some((h) => h.innerText === 'Smoke Novel') && !document.body.innerText.includes('Trash (')`);
  check('C5 book restored from Trash', true);

  // --- Offline policy -----------------------------------------------------
  const blocked = await app.eval(`fetch('https://example.com/').then(() => false, () => true)`);
  check('C13 content security policy blocks outbound requests', blocked);
  await app.send('Runtime.enable');
  const resources = await app.eval(`performance.getEntriesByType('resource').map((e) => e.name)`);
  networkLog.push(...resources);
  const external = resources.filter((u) => !/^https?:\/\/(tauri|ipc)\.localhost/.test(u) && !u.startsWith('data:') && !u.startsWith('blob:'));
  check('C13 every loaded resource is local', external.length === 0, `${resources.length} resources, external: ${external.join(', ') || 'none'}`);

  // --- Large manuscript -----------------------------------------------------
  const body = JSON.stringify({ type: 'doc', content: Array.from({ length: 50 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'word '.repeat(50).trim() }] })) });
  const bookId = (await app.sql('SELECT id FROM books'))[0].id;
  const insert = `window.__TAURI_INTERNALS__.invoke('plugin:sql|execute', { db: ${JSON.stringify(DB_URL)}, query: "INSERT INTO sections (id, book_id, parent_id, type, title, content, word_count, sort_order, created_at, updated_at) VALUES ($1,$2,NULL,'chapter',$3,$4,2500,$5,'2026-01-01','2026-01-01')", values: [crypto.randomUUID(), ${JSON.stringify(bookId)}, %TITLE%, ${JSON.stringify(body)}, %SORT%] })`;
  for (let i = 0; i < 44; i++) await app.eval(insert.replace('%TITLE%', JSON.stringify(`Big ${i}`)).replace('%SORT%', String(1000 + i)));
  await app.eval(`[...document.querySelectorAll('h3')].find((h) => h.innerText === 'Smoke Novel').click()`);
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  const totalWords = (await app.sql('SELECT SUM(word_count) AS n FROM sections WHERE deleted_at IS NULL'))[0].n;
  let start = Date.now();
  await openSection('Big 20');
  const switchMs = Date.now() - start;
  check('large manuscript: chapter switch', switchMs < 2000, `${totalWords} words, ${switchMs} ms`);
  const bigPdf = join(outDir, 'big.pdf');
  start = Date.now();
  const bigOutcome = await exportBook('pdf', bigPdf);
  check('large manuscript: PDF export', Boolean(bigOutcome.success), `${Date.now() - start} ms, ${(await pdfText(bigPdf)).pages} pages`);
  const bigDocx = join(outDir, 'big.docx');
  start = Date.now();
  const bigDocxOutcome = await exportBook('docx', bigDocx);
  check('large manuscript: DOCX export', Boolean(bigDocxOutcome.success), `${Date.now() - start} ms`);

  // Not a pass/fail check: any end-of-run errors shown to the writer are reported.
  const errors = await app.eval(`[...document.querySelectorAll('[data-testid=notice-error]')].map((e) => e.innerText)`);
  check('no error notices left on screen', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('script aborted', false, e instanceof Error ? e.stack : String(e));
  try {
    console.log('--- screen at failure ---\n' + (await app.text()).slice(0, 800));
  } catch {
    // app already gone
  }
} finally {
  app.kill();
  await app.waitForExit?.(15000);
  await sleep(1500);
  restoreAppData();
}

const failed = results.summary();
writeFileSync(join(here, `last-run-${label}.json`), JSON.stringify({ label, exe, at: new Date().toISOString(), rows: results.rows, outDir }, null, 2));
if (!retainedOutput) {
  try {
    rmSync(outDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  } catch (error) {
    console.error(`Temporary export folder left at ${outDir} (${error.code}).`);
  }
}
process.exit(failed === 0 ? 0 : 1);
