// Diagnostic: opens the export Save As dialog in the packaged app (isolated data) and dumps its controls.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const app = new App(resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe'), 9335);
isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('Maybe later')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'Probe');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await app.click('Export');
  await app.waitFor(`document.querySelector('[data-testid=export-run]')`);
  const probe = run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'dialog-probe.ps1'), '-AppProcessId', String(app.proc.pid)]);
  await app.eval(`document.querySelector('[data-testid=export-run]').click()`);
  const { stdout } = await probe.catch((e) => e);
  console.log(stdout);
} catch (e) {
  console.error(e);
} finally {
  app.kill();
  await sleep(1500);
  restoreAppData();
}
