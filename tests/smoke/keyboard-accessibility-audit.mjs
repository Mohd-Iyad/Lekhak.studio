// Packaged keyboard and accessible-name audit for primary screens and Journal editing.
// Usage: node tests/smoke/keyboard-accessibility-audit.mjs <path-to-exe> <evidence-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const evidenceDir = resolve(process.argv[3] ?? 'keyboard-accessibility-evidence');
mkdirSync(evidenceDir, { recursive: true });
const app = new App(exe, 9374);
const checks = [];
const viewAudits = [];
const keyboardTrace = [];
const check = (name, pass, detail = '') => {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

async function press(key, code, windowsVirtualKeyCode, modifiers = 0) {
  const text = key === 'Enter' ? '\r' : undefined;
  await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, modifiers, ...(text ? { text } : {}) });
  await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, modifiers });
}

async function auditView(label) {
  await app.click(label, 'nav[aria-label="Main"] button');
  await app.waitFor(`document.querySelector('nav[aria-label="Main"] button[aria-current="page"]')?.getAttribute('aria-label') === ${JSON.stringify(label)}`);
  await sleep(250);
  const audit = await app.eval(`(() => {
    const visible = (el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const controls = [...document.querySelectorAll('button,input,select,textarea,[role="button"],[role="switch"],[contenteditable="true"]')].filter(visible);
    const named = controls.map((el) => {
      const labelledBy = el.getAttribute('aria-labelledby')?.split(/\\s+/).map((id) => document.getElementById(id)?.innerText ?? '').join(' ').trim();
      const labels = el.labels ? [...el.labels].map((item) => item.innerText.trim()).filter(Boolean).join(' ') : '';
      const name = el.getAttribute('aria-label')?.trim() || labelledBy || labels || el.getAttribute('title')?.trim() || el.innerText?.trim() || el.getAttribute('role') || '';
      return { tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', name, type: el.getAttribute('type') || '' };
    });
    return { controls: named.length, unnamed: named.filter((item) => !item.name), names: named.map(({ name, tag, role }) => ({ name, tag, role })) };
  })()`);
  viewAudits.push({ view: label, ...audit });
  check(`${label} visible controls have accessible names`, audit.unnamed.length === 0, audit.unnamed.length ? JSON.stringify(audit.unnamed) : `${audit.controls} controls`);
}

isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'QA Keyboard Audit');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA Writer');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);

  await app.focus('nav[aria-label="Main"] button[aria-label="Journal"]');
  await press('Enter', 'Enter', 13);
  await app.waitFor(`document.querySelector('nav[aria-label="Main"] button[aria-current="page"]')?.getAttribute('aria-label') === 'Journal'`);
  check('main navigation opens Journal with Enter', await app.eval(`document.querySelector('nav[aria-label="Main"] button[aria-current="page"]')?.getAttribute('aria-label') === 'Journal'`));

  for (const view of ['Library', 'Writing Studio', 'Tracker', 'Notes', 'Journal', 'World-building', 'Format & Preview', 'Export', 'Settings']) {
    await auditView(view);
  }

  await press('k', 'KeyK', 75, 2);
  await app.waitFor(`document.querySelector('[role="dialog"][aria-label="Command palette"] input[aria-label="Search commands"]')`);
  check('Ctrl+K opens command palette and focuses its search', await app.eval(`document.activeElement?.getAttribute('aria-label') === 'Search commands'`));
  await app.typeInto('input[aria-label="Search commands"]', 'Open Tracker');
  await press('Enter', 'Enter', 13);
  await app.waitFor(`document.querySelector('nav[aria-label="Main"] button[aria-current="page"]')?.getAttribute('aria-label') === 'Tracker'`);
  check('command palette runs a filtered command with Enter', await app.eval(`!document.querySelector('[role="dialog"][aria-label="Command palette"]') && document.querySelector('nav[aria-label="Main"] button[aria-current="page"]')?.getAttribute('aria-label') === 'Tracker'`));

  await press('k', 'KeyK', 75, 2);
  await app.waitFor(`document.querySelector('[role="dialog"][aria-label="Command palette"]')`);
  await press('Escape', 'Escape', 27);
  await app.waitFor(`!document.querySelector('[role="dialog"][aria-label="Command palette"]')`);
  check('Escape closes command palette', await app.eval(`!document.querySelector('[role="dialog"][aria-label="Command palette"]')`));

  await app.click('Journal', 'nav[aria-label="Main"] button');
  await app.waitFor(`document.querySelector('button[aria-label="New journal entry"]')`);
  await app.focus('button[aria-label="New journal entry"]');
  await press('Enter', 'Enter', 13);
  await app.waitFor(`document.querySelector('textarea[aria-label="Journal entry"]')`);
  for (let index = 0; index < 10; index += 1) {
    await press('Tab', 'Tab', 9);
    keyboardTrace.push(await app.eval(`(() => {
      const el = document.activeElement;
      return { tag: el?.tagName?.toLowerCase(), ariaLabel: el?.getAttribute('aria-label') || '', title: el?.getAttribute('title') || '', text: el?.innerText?.trim().slice(0, 50) || '' };
    })()`));
  }
  const journalControls = ['Search journal entries', 'Entry date', 'Entry title', 'Journal entry'];
  const reachedJournalControls = journalControls.map((name) => ({ name, reached: keyboardTrace.some((item) => item.ariaLabel === name) }));
  check('Tab reaches Journal search, date, title, and writing controls', reachedJournalControls.every((item) => item.reached), JSON.stringify(reachedJournalControls));
  await app.focus('textarea[aria-label="Journal entry"]');
  await app.typeInto('textarea[aria-label="Journal entry"]', 'Keyboard navigation keeps the writing controls reachable.');
  await sleep(2200);
  const journalRows = await app.sql('SELECT content FROM journal_entries ORDER BY created_at DESC LIMIT 1');
  check('Journal text entered from the keyboard autosaves locally', Boolean(journalRows[0]?.content?.includes('Keyboard navigation')));

  const screenshot = await app.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(resolve(evidenceDir, 'journal-keyboard-controls.png'), Buffer.from(screenshot.result.data, 'base64'));
} catch (error) {
  checks.push({ name: 'script completed without an unexpected error', pass: false, detail: String(error) });
  console.error(error);
  process.exitCode = 1;
} finally {
  app.kill();
  await sleep(1500);
  restoreAppData();
}

writeFileSync(resolve(evidenceDir, 'results.json'), JSON.stringify({ exe, checks, viewAudits, keyboardTrace }, null, 2));
const failed = checks.filter((item) => !item.pass).length;
console.log(`Keyboard accessibility audit: ${checks.length - failed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
