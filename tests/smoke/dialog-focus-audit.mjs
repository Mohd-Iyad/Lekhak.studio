// Packaged keyboard focus checks for application dialogs.
// Usage: node tests/smoke/dialog-focus-audit.mjs <path-to-exe> <evidence-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const evidenceDir = resolve(process.argv[3] ?? 'dialog-focus-evidence');
mkdirSync(evidenceDir, { recursive: true });
const app = new App(exe, 9375);
const checks = [];
const focusTrace = [];
const check = (name, pass, detail = '') => {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

async function press(key, code, windowsVirtualKeyCode, modifiers = 0) {
  const text = key === 'Enter' ? '\r' : undefined;
  await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, modifiers, ...(text ? { text } : {}) });
  await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, modifiers });
}

async function recordFocus(label) {
  const current = await app.eval(`(() => {
    const el = document.activeElement;
    const dialog = el?.closest('[aria-modal="true"]');
    return { tag: el?.tagName?.toLowerCase() ?? '', label: el?.getAttribute('aria-label') ?? '', text: el?.innerText?.trim().slice(0, 60) ?? '', dialog: dialog?.getAttribute('aria-label') ?? dialog?.getAttribute('aria-labelledby') ?? dialog?.getAttribute('role') ?? '' };
  })()`);
  focusTrace.push({ label, ...current });
  return current;
}

async function expectFocusInside(name, expectedLabel) {
  const focused = await recordFocus(name);
  check(name, Boolean(focused.dialog) && (!expectedLabel || focused.label === expectedLabel), JSON.stringify(focused));
}

isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.querySelector('[role="dialog"][aria-label="welcome-title"], [role="dialog"][aria-labelledby="welcome-title"]')`);
  await expectFocusInside('Onboarding receives focus on open', null);
  await press('Tab', 'Tab', 9, 8);
  await expectFocusInside('Onboarding Shift+Tab wraps within dialog', null);
  await press('Tab', 'Tab', 9);
  await expectFocusInside('Onboarding Tab wraps within dialog', null);
  await press('Escape', 'Escape', 27);
  await app.waitFor(`!document.querySelector('[aria-labelledby="welcome-title"]')`);
  check('Escape closes onboarding', await app.eval(`!document.querySelector('[aria-labelledby="welcome-title"]')`));

  const newNovelButton = ` [...document.querySelectorAll('button')].find((button) => button.innerText.trim() === 'New Novel')`;
  await app.eval(`(() => { const button = ${newNovelButton}; button?.focus(); button?.click(); })()`);
  await app.waitFor(`document.querySelector('[aria-labelledby="book-details-title"]')`);
  check('Book details focuses its title field', await app.eval(`document.activeElement?.id === 'bd-title'`));
  await press('Tab', 'Tab', 9, 8);
  await expectFocusInside('Book details Shift+Tab wraps within dialog', null);
  await press('Tab', 'Tab', 9);
  check('Book details Tab wraps to title field', await app.eval(`document.activeElement?.id === 'bd-title'`));
  await press('Escape', 'Escape', 27);
  await app.waitFor(`!document.querySelector('[aria-labelledby="book-details-title"]')`);
  check('Book details Escape closes and restores New Novel focus', await app.eval(`!document.querySelector('[aria-labelledby="book-details-title"]') && document.activeElement?.innerText?.trim() === 'New Novel'`));

  await app.click('New Novel');
  await app.waitFor(`document.querySelector('#bd-title')`);
  await app.typeInto('#bd-title', 'QA Dialog Focus');
  await app.typeInto('#bd-author', 'QA Writer');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);

  await app.focus('nav[aria-label="Main"] button[aria-label="Journal"]');
  await press('k', 'KeyK', 75, 2);
  await app.waitFor(`document.querySelector('[role="dialog"][aria-label="Command palette"]')`);
  check('Command palette focuses its search input', await app.eval(`document.activeElement?.getAttribute('aria-label') === 'Search commands'`));
  await press('Tab', 'Tab', 9, 8);
  await expectFocusInside('Command palette Shift+Tab stays inside', null);
  await press('Tab', 'Tab', 9);
  check('Command palette Tab wraps to search input', await app.eval(`document.activeElement?.getAttribute('aria-label') === 'Search commands'`));
  await press('Escape', 'Escape', 27);
  await app.waitFor(`!document.querySelector('[role="dialog"][aria-label="Command palette"]')`);
  check('Command palette Escape restores its invoking control', await app.eval(`document.activeElement?.getAttribute('aria-label') === 'Journal'`));

  await press('f', 'KeyF', 70, 10);
  await app.waitFor(`document.querySelector('[role="dialog"][aria-label="Search all content"]')`);
  check('Global search focuses its input', await app.eval(`document.activeElement?.getAttribute('aria-label') === 'Search all content'`));
  await press('Tab', 'Tab', 9);
  check('Global search Tab reaches close control', await app.eval(`document.activeElement?.getAttribute('aria-label') === 'Close search'`));
  await press('Tab', 'Tab', 9);
  check('Global search Tab wraps to search input', await app.eval(`document.activeElement?.getAttribute('aria-label') === 'Search all content'`));
  await press('Escape', 'Escape', 27);
  await app.waitFor(`!document.querySelector('[role="dialog"][aria-label="Search all content"]')`);
  check('Global search Escape restores its invoking control', await app.eval(`document.activeElement?.getAttribute('aria-label') === 'Journal'`));

  await app.click('Journal', 'nav[aria-label="Main"] button');
  await app.waitFor(`document.querySelector('button[aria-label="New journal entry"]')`);
  await app.click('New journal entry');
  await app.waitFor(`document.querySelector('button[aria-label="Delete journal entry"]')`);
  await app.focus('button[aria-label="Delete journal entry"]');
  await app.click('Delete journal entry');
  await app.waitFor(`document.querySelector('[role="alertdialog"]')`);
  check('Confirmation starts on safe Cancel control', await app.eval(`document.activeElement?.innerText?.trim() === 'Cancel'`));
  await press('Tab', 'Tab', 9, 8);
  check('Confirmation Shift+Tab wraps to confirm control', await app.eval(`document.activeElement?.innerText?.trim() === 'Delete entry'`));
  await press('Tab', 'Tab', 9);
  check('Confirmation Tab wraps to Cancel control', await app.eval(`document.activeElement?.innerText?.trim() === 'Cancel'`));
  await press('Escape', 'Escape', 27);
  await app.waitFor(`!document.querySelector('[role="alertdialog"]')`);
  check('Confirmation Escape cancels and restores delete trigger', await app.eval(`!document.querySelector('[role="alertdialog"]') && document.activeElement?.getAttribute('aria-label') === 'Delete journal entry'`));

  await app.click('Library', 'nav[aria-label="Main"] button');
  await app.waitFor(`document.querySelector('button[aria-label="Options for QA Dialog Focus"]')`);
  await app.click('Options for QA Dialog Focus');
  await app.click('Move to Trash', '[role="menuitem"]');
  await app.waitFor(`document.querySelector('[role="alertdialog"][aria-label="Move to Trash?"]')`);
  await app.click('Move to Trash', '[role="alertdialog"] button');
  await app.waitFor(`document.querySelector('button[title="Delete QA Dialog Focus forever"]')`);
  await app.focus('button[title="Delete QA Dialog Focus forever"]');
  await app.click('Delete Forever');
  await app.waitFor(`document.querySelector('[role="alertdialog"][aria-label="Delete this book forever?"]')`);
  check('Typed confirmation focuses its required title input', await app.eval(`document.activeElement?.getAttribute('data-testid') === 'confirm-typing'`));
  await press('Tab', 'Tab', 9, 8);
  check('Typed confirmation Shift+Tab skips disabled confirm and wraps to Cancel', await app.eval(`document.activeElement?.innerText?.trim() === 'Cancel'`));
  await press('Tab', 'Tab', 9);
  check('Typed confirmation Tab wraps to title input', await app.eval(`document.activeElement?.getAttribute('data-testid') === 'confirm-typing'`));
  await app.typeInto('[data-testid="confirm-typing"]', 'QA Dialog Focus');
  await press('Tab', 'Tab', 9);
  await press('Tab', 'Tab', 9);
  check('Typing the required title adds the confirm button to keyboard order', await app.eval(`document.activeElement?.innerText?.trim() === 'Delete Forever' && !document.activeElement.disabled`));
  await press('Escape', 'Escape', 27);
  await app.waitFor(`!document.querySelector('[role="alertdialog"][aria-label="Delete this book forever?"]')`);
  check('Typed confirmation Escape cancels and restores Delete Forever trigger', await app.eval(`!document.querySelector('[role="alertdialog"][aria-label="Delete this book forever?"]') && document.activeElement?.getAttribute('title') === 'Delete QA Dialog Focus forever'`));
} catch (error) {
  checks.push({ name: 'script completed without an unexpected error', pass: false, detail: String(error) });
  console.error(error);
  process.exitCode = 1;
} finally {
  app.kill();
  await sleep(1500);
  restoreAppData();
}

writeFileSync(resolve(evidenceDir, 'results.json'), JSON.stringify({ exe, checks, focusTrace }, null, 2));
const failed = checks.filter((item) => !item.pass).length;
console.log(`Dialog focus audit: ${checks.length - failed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
