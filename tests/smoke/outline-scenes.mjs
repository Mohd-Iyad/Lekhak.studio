// Packaged UI check for scene creation, rename, delete confirmation, restore and selection.
// All app data is isolated and restored after the run.
// Usage: node tests/smoke/outline-scenes.mjs <path-to-exe> <evidence-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const evidenceDir = resolve(process.argv[3] ?? 'scene-evidence');
mkdirSync(evidenceDir, { recursive: true });
const app = new App(exe, 9369);
const checks = [];
const check = (name, pass, detail = '') => {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};
async function key(key, code, vk, modifiers = {}) {
  await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, ...modifiers, ...(key === 'Enter' ? { text: '\r' } : {}) });
  await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, ...modifiers });
}

isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'QA Scene Outline');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA Writer');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);

  await app.click('Add Scene');
  await app.waitFor(`document.querySelector('[data-section-title="Scene 1"]')`);
  const sceneId = await app.eval(`document.querySelector('[data-section-title="Scene 1"]')?.getAttribute('data-section-id')`);
  check('new scene is created and selected', Boolean(sceneId) && await app.eval(`document.querySelector('[data-section-title="Scene 1"]')?.getAttribute('aria-current') === 'page'`), sceneId ?? 'missing scene row');

  await app.click('Rename Scene');
  await app.waitFor(`document.querySelector('input[aria-label="New name for Scene 1"]')`);
  await app.eval(`(() => { const input = document.querySelector('input[aria-label="New name for Scene 1"]'); input.focus(); input.setSelectionRange(0, input.value.length); })()`);
  await app.send('Input.insertText', { text: 'Opening Scene' });
  await key('Enter', 'Enter', 13);
  await app.waitFor(`document.querySelector('[data-section-title="Opening Scene"]')`);
  check('scene rename persists without losing selection', await app.eval(`(() => { const scene = document.querySelector('[data-section-title="Opening Scene"]'); return scene?.getAttribute('data-section-id') === ${JSON.stringify(sceneId)} && scene?.getAttribute('aria-current') === 'page'; })()`));

  await app.click('Delete Scene');
  await app.waitFor(`document.body.innerText.includes('Delete Scene?')`);
  check('scene deletion requires confirmation', await app.eval(`document.body.innerText.includes('Move to Recently Deleted')`));
  await app.click('Move to Recently Deleted');
  await app.waitFor(`!document.querySelector('[data-section-title="Opening Scene"]')`);
  check('confirmed scene deletion moves it to Recently Deleted', await app.eval(`document.body.innerText.includes('Recently Deleted (1)')`));

  await app.click('Recently Deleted (1)');
  await app.click('Restore Opening Scene');
  await app.waitFor(`document.querySelector('[data-section-title="Opening Scene"]')`);
  check('scene can be restored with its original identity', await app.eval(`document.querySelector('[data-section-title="Opening Scene"]')?.getAttribute('data-section-id') === ${JSON.stringify(sceneId)}`));

  const { result } = await app.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(resolve(evidenceDir, 'scene-outline.png'), Buffer.from(result.data, 'base64'));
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
console.log(`Scene outline check: ${checks.length - failed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
