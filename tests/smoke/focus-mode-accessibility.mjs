// Focus-mode and keyboard-exit check on the packaged app.
// Runs against an isolated app-data directory and restores the writer's data afterward.
// Usage: node tests/smoke/focus-mode-accessibility.mjs <path-to-exe> <evidence-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const evidenceDir = resolve(process.argv[3] ?? 'focus-evidence');
mkdirSync(evidenceDir, { recursive: true });
const app = new App(exe, 9368);
const checks = [];
const check = (name, pass, detail = '') => {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};
async function key(key, code, vk) {
  await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, ...(key === 'Enter' ? { text: '\r' } : {}) });
  await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
}
async function screenshot(name) {
  const { result } = await app.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(resolve(evidenceDir, `${name}.png`), Buffer.from(result.data, 'base64'));
}

isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'QA Focus Check');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA Writer');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await app.typeInEditor('A short passage to check focus mode and retained editor content.');
  await sleep(2300);

  check('main navigation visible before entering focus mode', await app.eval(`Boolean(document.querySelector('nav[aria-label="Main"]'))`));
  check('both writing sidebars visible before entering focus mode', await app.eval(`document.querySelectorAll('aside').length === 2`));
  check('focus control has a visible text name', await app.eval(`(() => { const b = document.querySelector('button[title="Distraction-free writing"]'); return Boolean(b && b.innerText.trim() === 'Focus'); })()`));

  await app.focus('button[title="Distraction-free writing"]');
  await key('Enter', 'Enter', 13);
  await sleep(100);
  check('keyboard activation enters focus mode and hides navigation', await app.eval(`!document.querySelector('nav[aria-label="Main"]')`));
  check('focus mode hides both sidebars', await app.eval(`document.querySelectorAll('aside').length === 0`));
  check('editor content remains present in focus mode', await app.eval(`document.querySelector('.ProseMirror')?.innerText.includes('retained editor content')`));
  check('focus mode exposes a named keyboard exit control', await app.eval(`([...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Exit Focus Mode'))`));
  await screenshot('focus-mode');

  await key('Escape', 'Escape', 27);
  check('Escape exits focus mode and restores navigation', await app.eval(`Boolean(document.querySelector('nav[aria-label="Main"]'))`));
  check('Escape restores both writing sidebars', await app.eval(`document.querySelectorAll('aside').length === 2`));
  check('editor content remains after exit', await app.eval(`document.querySelector('.ProseMirror')?.innerText.includes('retained editor content')`));
  await screenshot('focus-mode-exit');
} catch (error) {
  checks.push({ name: 'script completed without an unexpected error', pass: false, detail: String(error) });
  console.error(error);
  process.exitCode = 1;
} finally {
  app.kill();
  await sleep(1500);
  restoreAppData();
}
writeFileSync(resolve(evidenceDir, 'results.json'), JSON.stringify({ exe, checks }, null, 2));
const failed = checks.filter((item) => !item.pass).length;
console.log(`Focus and keyboard check: ${checks.length - failed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
