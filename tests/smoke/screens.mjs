// Captures each screen of the packaged app for visual review against
// design-proposals/references/lekhak-studio-ui-ux-reference.png.
// Runs on an empty, disposable data directory (the writer's data is set aside and restored).
// Usage: node tests/smoke/screens.mjs <path-to-exe> <output-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const outDir = resolve(process.argv[3] ?? 'screenshots');
mkdirSync(outDir, { recursive: true });

const app = new App(exe, 9334);
const shots = [];

async function shot(name) {
  await sleep(700);
  const { result } = await app.send('Page.captureScreenshot', { format: 'png' });
  const file = join(outDir, `${name}.png`);
  writeFileSync(file, Buffer.from(result.data, 'base64'));
  shots.push(file);
  console.log(`saved ${file}`);
}

isolateAppData();
try {
  await app.launch();
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  await shot('00-onboarding');
  await app.click('Maybe later');
  await shot('01-library-empty');

  // Disposable QA book, created through the interface like a writer would.
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'QA Visual Review');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA Author');
  await app.typeInto('input[placeholder^="e.g. Fantasy"]', 'Fantasy');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await app.typeInEditor('QA paragraph one for the visual review. It exists only in a temporary test database.');
  await app.pressEnterInEditor();
  await app.typeInEditor('QA paragraph two, typed to show line length, spacing and the autosave footer.');
  await sleep(2600);
  await app.eval(`document.querySelector('h1').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(150);
  await app.eval(`(() => { const i = document.querySelector('input[aria-label="Chapter title"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'The QA Chapter'); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); })()`);
  await sleep(600);
  const previousSectionId = await app.eval(`document.querySelector('[data-section-id][aria-current="page"]')?.getAttribute('data-section-id') ?? null`);
  await app.click('Add Chapter to Part');
  await app.waitFor(`(() => { const active = document.querySelector('[data-section-id][aria-current="page"]'); return Boolean(active && active.getAttribute('data-section-id') !== ${JSON.stringify(previousSectionId)}); })()`);
  await app.typeInEditor('QA second chapter text.');
  await sleep(2600);
  await app.click('The QA Chapter', 'span');
  await sleep(400);
  await app.click('Add chapter note');
  await app.typeInto('textarea[aria-label="A thought for this chapter…"]', 'QA chapter note shown in the context panel.');
  await app.eval(`document.querySelector('textarea[aria-label="A thought for this chapter…"]').closest('form').requestSubmit()`);
  await sleep(400);
  await shot('02-writing-studio');

  // Capture every editor paper theme on the same manuscript content.
  const paperThemes = [
    ['classic-white', 'Classic White'],
    ['warm-ivory', 'Warm Ivory'],
    ['coffee-paper', 'Coffee Paper'],
    ['vintage-parchment', 'Vintage Parchment'],
    ['soft-cream', 'Soft Cream'],
    ['cool-mist', 'Cool Mist'],
    ['midnight-ink', 'Midnight Ink'],
  ];
  for (const [id, name] of paperThemes) {
    await app.click('Paper');
    const selected = await app.eval(`(() => { const item = [...document.querySelectorAll('[role="menuitemradio"]')].find((element) => element.innerText.includes(${JSON.stringify(name)})); if (!item) return false; item.click(); return true; })()`);
    if (!selected) throw new Error(`Paper theme menu did not contain ${name}`);
    await app.waitFor(`getComputedStyle(document.querySelector('.manuscript-sheet')).getPropertyValue('--paper-bg').trim().length > 0`);
    await sleep(250);
    await shot(`paper-${id}`);
  }

  await app.click('Library');
  await shot('03-library');
  await app.click('Tracker');
  await app.waitFor(`document.querySelector('[data-testid=sprint-clock]')`);
  await shot('04-tracker');
  await app.click('Notes');
  await shot('05-notes');
  await app.click('World-building');
  await shot('06-world-building');
  await app.click('Format & Preview');
  await app.waitFor(`/Page \\d+ of \\d+/.test(document.body.innerText)`);
  await shot('07-format-print');
  await app.click('Kindle');
  await shot('08-format-kindle');
  await app.click('Export');
  await shot('09-export');
  await app.click('Settings');
  await shot('10-preferences');
  await app.click('Light');
  await app.click('Library');
  await shot('11-library-light');
  await app.click('Settings');
  await app.click('Dark');
  await app.click('Journal');
  await shot('12-journal');
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 720, deviceScaleFactor: 1, mobile: false });
  await app.click('Writing Studio');
  await shot('13-studio-1024x720');
  await app.click('Journal');
  await shot('14-journal-1024x720');
} catch (error) {
  console.error('screens aborted:', error);
  process.exitCode = 1;
  try {
    await shot('zz-failure');
    console.error((await app.text()).slice(0, 600));
  } catch {
    // app already gone
  }
} finally {
  app.kill();
  await sleep(1500);
  restoreAppData();
}
console.log(`${shots.length} screenshots`);
