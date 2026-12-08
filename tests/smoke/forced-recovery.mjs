// Verifies autosaved manuscript data survives forced process termination.
// Usage: node tests/smoke/forced-recovery.mjs <installed-exe>
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const here = dirname(fileURLToPath(import.meta.url));
const marker = 'FORCED_RECOVERY_MARKER_2026';
let app = new App(exe, 9336);
let reopened;
let result = { marker, steps: [], pass: false };

isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'Forced Recovery QA');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA');
  await app.typeInto('input[placeholder^="e.g. Fantasy"]', 'Test');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await app.typeInEditor(marker);
  await sleep(2600);
  const saved = await app.sql("SELECT content FROM sections WHERE title = 'Chapter 1'");
  if (!saved.some((row) => JSON.stringify(row.content).includes(marker))) throw new Error('Marker was not autosaved before termination.');
  result.steps.push('Typed marker and verified SQLite autosave after debounce.');

  const pid = app.proc.pid;
  execFileSync('taskkill', ['/PID', String(pid), '/F', '/T'], { stdio: 'ignore' });
  await app.waitForExit(15000);
  result.steps.push('Force-terminated the installed application process.');

  reopened = new App(exe, 9337);
  await reopened.launch();
  await reopened.waitFor(`document.querySelector('h3')?.innerText === 'Forced Recovery QA'`, 20000);
  await reopened.eval(`[...document.querySelectorAll('h3')].find((h) => h.innerText === 'Forced Recovery QA').click()`);
  await reopened.waitFor(`document.querySelector('.ProseMirror')`);
  const recovered = (await reopened.eval(`document.querySelector('.ProseMirror').innerText`)).includes(marker);
  const dbContent = await reopened.sql("SELECT content FROM sections WHERE title = 'Chapter 1'");
  const persisted = dbContent.some((row) => JSON.stringify(row.content).includes(marker));
  result.pass = recovered && persisted;
  result.steps.push(`Relaunch recovered editor marker=${recovered}; SQLite marker=${persisted}.`);
  if (!result.pass) throw new Error('Autosaved marker did not survive forced termination and relaunch.');
} catch (error) {
  result.error = error instanceof Error ? error.stack : String(error);
  process.exitCode = 1;
} finally {
  app.kill();
  reopened?.kill();
  await sleep(1500);
  restoreAppData();
  writeFileSync(join(here, 'last-run-cp016-forced-recovery.json'), JSON.stringify(result, null, 2));
}
console.log(JSON.stringify(result, null, 2));
