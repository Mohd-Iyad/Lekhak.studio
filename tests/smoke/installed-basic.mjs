// Focused installer check: launch the installed binary, write a manuscript,
// close normally, restart and verify the content survived. App data is isolated
// and restored so the test does not touch an existing manuscript database.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { App, APP_DATA_DIR, Results, chapterText, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? '');
const label = process.argv[3] ?? 'installed';
if (!process.argv[2]) throw new Error('Usage: node tests/smoke/installed-basic.mjs <installed-exe> [label]');

const results = new Results(`Installed app (${label})`);
const check = (id, ok, detail = '') => results.record(id, Boolean(ok), detail);
let app = new App(exe, 9341);
let movedData = false;

function processIsRunning(pid) {
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process -Id ${pid} -ErrorAction Stop | Out-Null`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

try {
  isolateAppData();
  movedData = true;
  await app.launch();
  await app.send('Network.enable');
  check('installed executable launches', (await app.eval('document.title')) === 'lekhak.studio', exe);
  check('clean test database is created', existsSync(`${APP_DATA_DIR}\\lekhakstudio.db`));

  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', `${label} Persistence Test`);
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA Writer');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await app.typeInEditor('Installed manuscript survives a restart.');
  await sleep(2500);
  const before = (await app.sql('SELECT * FROM sections WHERE title = $1', ['Chapter 1']))[0];
  check('installed app autosaves novel text', chapterText(before) === 'Installed manuscript survives a restart.');

  app.requestClose();
  check('installed app closes normally', await app.waitForExit(15000));
  app = new App(exe, 9341);
  await app.launch();
  await app.send('Network.enable');
  check('installed app relaunches with its library', await app.eval(`document.body.innerText.includes(${JSON.stringify(`${label} Persistence Test`)})`));
  await app.eval(`[...document.querySelectorAll('h3')].find((h) => h.innerText === ${JSON.stringify(`${label} Persistence Test`)}).click()`);
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  check('saved text reopens after restart', (await app.eval(`document.querySelector('.ProseMirror').innerText`)).includes('survives a restart'));
} catch (error) {
  check('script completed without an unexpected error', false, error instanceof Error ? error.stack : String(error));
} finally {
  const pid = app.proc?.pid;
  app.kill();
  for (let i = 0; i < 50 && pid && processIsRunning(pid); i++) await sleep(200);
  const stopped = !pid || !processIsRunning(pid);
  if (movedData && stopped) {
    restoreAppData();
  } else if (movedData) {
    console.error(`App data remains isolated because ${exe} is still running: ${APP_DATA_DIR}`);
  }
}

process.exit(results.summary() === 0 ? 0 : 1);
