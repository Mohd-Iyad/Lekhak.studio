// Diagnostic: does Enter inside a list add a list item in the packaged editor? (isolated data)
import { resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const app = new App(resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe'), 9336);
const key = async (withText) => {
  await app.send('Input.dispatchKeyEvent', { type: withText ? 'keyDown' : 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(withText ? { text: '\r' } : {}) });
  if (!withText) await app.send('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
};
const shape = () => app.eval(`[...document.querySelector('.ProseMirror').children].map((n) => n.tagName + (n.children.length && /UL|OL/.test(n.tagName) ? ':' + n.children.length : '')).join(' ')`);
isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('Maybe later')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'Probe');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  for (const withText of [true, false]) {
    await app.typeInEditor('x');
    await app.click('Bullet List');
    await sleep(100);
    await app.typeInEditor('one');
    await app.eval(`document.querySelector('.ProseMirror').focus()`);
    await key(withText);
    await sleep(100);
    await app.typeInEditor('two');
    await sleep(200);
    console.log(withText ? 'keyDown+text:' : 'rawKeyDown+char:', await shape());
    await key(withText); await key(withText);
    await sleep(100);
  }
} catch (e) {
  console.error(e);
} finally {
  app.kill();
  await sleep(1500);
  restoreAppData();
}
