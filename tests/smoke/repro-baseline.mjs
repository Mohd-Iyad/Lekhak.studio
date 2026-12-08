// Reproduces reported defects against a build that has only the permission fix.
// In this script a "FAIL" line means the defect is present.
// Historical: requires the pre-rename build, kept as the record of how each defect was reproduced.
import { App, Results, isolateAppData, restoreAppData, chapterText, sleep } from './driver.mjs';

const exe = process.argv[2] ?? 'src-tauri/target/release/app.exe';
const results = new Results('Baseline reproduction');
isolateAppData();
const app = new App(exe);
try {
  await app.launch();

  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'Repro Novel');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  const books = await app.sql('SELECT title FROM books');
  results.record('D-001 database write (with permission fix)', books.length === 1, JSON.stringify(books));

  await app.click('Add Chapter');
  await sleep(800);
  await app.click('Chapter 1', 'span');
  await sleep(500);

  await app.typeInEditor('Committed text.');
  await sleep(3200);
  await app.typeInEditor(' PENDINGWORDS');
  await app.click('Chapter 2', 'span');
  await sleep(4000);
  const ch1 = (await app.sql(`SELECT content FROM sections WHERE title = 'Chapter 1'`))[0];
  results.record('D-004 pending text survives chapter switch', chapterText(ch1).includes('PENDINGWORDS'), JSON.stringify(chapterText(ch1)));

  await app.click('Chapter 1', 'span');
  await sleep(600);
  await app.typeInEditor(' pepper');
  await app.pressEnterInEditor();
  await app.typeInEditor('Second paragraph.');
  await sleep(3200);
  const before = JSON.parse((await app.sql(`SELECT content FROM sections WHERE title = 'Chapter 1'`))[0].content);
  await app.click('Find and Replace');
  await sleep(200);
  await app.typeInto('input[placeholder="Find text..."]', 'p');
  await app.typeInto('input[placeholder="Replace with..."]', 'Q');
  await sleep(200);
  await app.click('Replace All');
  await sleep(1500);
  const after = JSON.parse((await app.sql(`SELECT content FROM sections WHERE title = 'Chapter 1'`))[0].content);
  const count = (d) => d.content.filter((n) => n.type === 'paragraph').length;
  results.record('D-006 Replace All "p" keeps paragraphs', count(before) === count(after), `paragraphs ${count(before)} -> ${count(after)}; ${JSON.stringify(after).slice(0, 200)}`);

  const n = (await app.sql('SELECT COUNT(*) AS n FROM sections'))[0].n;
  await app.click('Delete Part');
  await sleep(1200);
  const m = (await app.sql('SELECT COUNT(*) AS n FROM sections'))[0].n;
  const dialog = /are you sure|delete part\?/i.test(await app.text());
  results.record('D-007 part delete asks for confirmation', dialog && m === n, `sections ${n} -> ${m}, dialog shown: ${dialog}`);
} catch (e) {
  results.record('script', false, String(e));
} finally {
  app.kill();
  await sleep(1000);
  restoreAppData();
}
results.summary();
process.exit(0);
