// Verifies fast draft recovery inside the canonical 2-second autosave window.
// Usage: node tests/smoke/forced-recovery-window.mjs <path-to-exe> <evidence-dir>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const evidenceDir = resolve(process.argv[3] ?? 'forced-recovery-window-evidence');
mkdirSync(evidenceDir, { recursive: true });
const inWindowMarker = 'RECOVERY_WINDOW_EARLY_MARKER_2026';
const afterDebounceMarker = 'RECOVERY_WINDOW_SAVED_MARKER_2026';
let app = new App(exe, 9381);
let result = {
  exe,
  debounceMs: 2000,
  inWindowMarker,
  afterDebounceMarker,
  steps: [],
  recoveryWindowPassed: false,
};

async function forceTerminate(instance) {
  const pid = instance.proc.pid;
  execFileSync('taskkill', ['/PID', String(pid), '/F', '/T'], { stdio: 'ignore' });
  await instance.waitForExit(15000);
}

async function openBook(instance) {
  await instance.launch();
  const recoveryOpen = await instance.eval(`Boolean(document.querySelector('#recovery-title'))`);
  if (recoveryOpen) {
    result.recoveryPromptShown = true;
    await instance.click('Recover');
    await instance.waitFor(`document.querySelector('.ProseMirror')`);
    return;
  }
  await instance.waitFor(`document.querySelector('h3')?.innerText === 'Recovery Window Boundary QA'`, 20000);
  await instance.eval(`[...document.querySelectorAll('h3')].find((heading) => heading.innerText === 'Recovery Window Boundary QA').click()`);
  await instance.waitFor(`document.querySelector('.ProseMirror')`);
}

isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'Recovery Window Boundary QA');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);

  await app.typeInEditor(inWindowMarker);
  await sleep(250);
  result.inWindowDbSavedBeforeKill = (await app.sql("SELECT content FROM sections WHERE title = 'Chapter 1'")).some((row) => JSON.stringify(row.content).includes(inWindowMarker));
  result.inWindowRecoveryDraftSavedBeforeKill = (await app.sql("SELECT content FROM section_recovery_drafts")).some((row) => JSON.stringify(row.content).includes(inWindowMarker));
  result.steps.push('Typed first marker, waited 250 ms (< 2-second autosave debounce), verified it existed only in the recovery-draft table, and force-terminated the process.');
  await forceTerminate(app);

  app = new App(exe, 9382);
  await openBook(app);
  result.inWindowEditorRecovered = (await app.eval(`document.querySelector('.ProseMirror').innerText`)).includes(inWindowMarker);
  result.inWindowDbRecovered = (await app.sql("SELECT content FROM sections WHERE title = 'Chapter 1'")).some((row) => JSON.stringify(row.content).includes(inWindowMarker));
  result.steps.push('Relaunched and checked editor plus SQLite for the first marker.');

  await app.typeInEditor(afterDebounceMarker);
  await sleep(2300);
  result.afterDebounceDbSavedBeforeKill = (await app.sql("SELECT content FROM sections WHERE title = 'Chapter 1'")).some((row) => JSON.stringify(row.content).includes(afterDebounceMarker));
  await forceTerminate(app);
  result.steps.push('Typed second marker, waited beyond the autosave debounce, verified SQLite, then force-terminated the process.');

  app = new App(exe, 9383);
  await openBook(app);
  result.afterDebounceEditorRecovered = (await app.eval(`document.querySelector('.ProseMirror').innerText`)).includes(afterDebounceMarker);
  result.afterDebounceDbRecovered = (await app.sql("SELECT content FROM sections WHERE title = 'Chapter 1'")).some((row) => JSON.stringify(row.content).includes(afterDebounceMarker));
  result.steps.push('Relaunched and checked editor plus SQLite for the second marker.');

  result.recoveryWindowPassed = !result.inWindowDbSavedBeforeKill
    && result.inWindowRecoveryDraftSavedBeforeKill
    && result.recoveryPromptShown
    && result.inWindowEditorRecovered
    && result.inWindowDbRecovered
    && result.afterDebounceDbSavedBeforeKill
    && result.afterDebounceEditorRecovered
    && result.afterDebounceDbRecovered;
  if (!result.recoveryWindowPassed) throw new Error('An edit made inside the autosave window was not restored, or canonical autosave behavior regressed.');
} catch (error) {
  result.error = error instanceof Error ? error.stack : String(error);
  process.exitCode = 1;
} finally {
  app.kill();
  await sleep(1500);
  restoreAppData();
  writeFileSync(resolve(evidenceDir, 'results.json'), JSON.stringify(result, null, 2));
}

console.log(JSON.stringify(result, null, 2));
