// Packaged UI check for tracker session count and duration from real saved sprint rows.
// The writer's app data is set aside and restored around this disposable test.
// Usage: node tests/smoke/tracker-session-stats.mjs <path-to-exe> <evidence-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const evidenceDir = resolve(process.argv[3] ?? 'tracker-session-evidence');
mkdirSync(evidenceDir, { recursive: true });
const app = new App(exe, 9370);
const checks = [];
const check = (name, pass, detail = '') => {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'QA Session Stats');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA Writer');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);
  await app.click('Tracker');
  await app.waitFor(`document.querySelector('[data-testid="completed-session-count"]')`);
  await app.waitFor(`document.querySelector('[data-testid="completed-session-count"]').innerText.trim() !== '—'`);
  check('tracker shows zero sessions for an empty profile', await app.eval(`document.querySelector('[data-testid="completed-session-count"]').innerText.trim() === '0'`));

  await app.click('Start Sprint');
  await app.waitFor(`document.querySelector('button[title="End sprint"]')`);
  await sleep(1300);
  await app.click('End sprint');
  await app.waitFor(`document.querySelector('[data-testid="completed-session-count"]').innerText.trim() === '1'`);
  const summary = await app.eval(`({ count: document.querySelector('[data-testid="completed-session-count"]').innerText.trim(), time: document.querySelector('[data-testid="completed-session-time"]').innerText.trim() })`);
  const rows = await app.sql('SELECT COUNT(*) AS sessions, COALESCE(SUM(duration_seconds), 0) AS durationSeconds FROM writing_sessions WHERE is_sprint = 1 AND ended_at IS NOT NULL AND duration_seconds > 0');
  check('saved sprint increments the visible session count', Number(summary.count) === rows[0]?.sessions, JSON.stringify({ summary, row: rows[0] }));
  const expectedTime = rows[0]?.durationSeconds < 60
    ? `${rows[0]?.durationSeconds} sec total`
    : `${Math.floor(rows[0]?.durationSeconds / 60)} min total`;
  check('tracker reports duration from saved sprint rows', Number(rows[0]?.durationSeconds) > 0 && summary.time === expectedTime, JSON.stringify({ summary, row: rows[0], expectedTime }));

  const { result } = await app.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(resolve(evidenceDir, 'tracker-session-stats.png'), Buffer.from(result.data, 'base64'));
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
console.log(`Tracker session stats: ${checks.length - failed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
