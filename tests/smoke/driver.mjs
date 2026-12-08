// Drives the real packaged application over the WebView2 DevTools protocol.
// The app data directory is moved aside, never deleted, so a smoke run cannot
// harm a writer's manuscripts.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const IDENTIFIER = 'com.lekhakstudio.app';
export const DB_URL = 'sqlite:lekhakstudio.db';
export const APP_DATA_DIR = join(process.env.APPDATA, IDENTIFIER);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { sleep };

let savedDataDir = null;

/** Gives the run an empty data directory, setting any existing data aside. */
export function isolateAppData() {
  if (existsSync(APP_DATA_DIR)) {
    savedDataDir = `${APP_DATA_DIR}.smoke-saved-${Date.now()}`;
    renameSync(APP_DATA_DIR, savedDataDir);
  }
}

/** Removes only what the smoke run created and puts the original data back. */
export function restoreAppData() {
  if (!savedDataDir) return;
  // A just-killed app can hold its database for a few seconds; retry instead of leaving the
  // writer's real data parked under the .smoke-saved name (this happened once in CP-013).
  try {
    rmSync(APP_DATA_DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  } catch (error) {
    const leftover = `${APP_DATA_DIR}.smoke-leftover-${Date.now()}`;
    try {
      renameSync(APP_DATA_DIR, leftover);
      console.error(`Smoke data could not be removed (${error.code}); moved to ${leftover}.`);
    } catch {
      throw new Error(`Smoke data at ${APP_DATA_DIR} is still in use. The real data is safe at ${savedDataDir}; rename it back once the app has exited.`);
    }
  }
  renameSync(savedDataDir, APP_DATA_DIR);
  savedDataDir = null;
}

export class App {
  constructor(exe, port = 9333) {
    this.exe = exe;
    this.port = port;
    this.nextId = 1;
    this.pending = new Map();
  }

  async launch() {
    this.proc = spawn(this.exe, [], {
      env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${this.port}` },
      stdio: 'ignore',
      detached: false,
    });
    let page;
    for (let i = 0; i < 60 && !page; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${this.port}/json`)).json();
        page = list.find((t) => t.type === 'page');
      } catch {
        // debug port not ready yet
      }
      if (!page) await sleep(500);
    }
    if (!page) throw new Error('App did not expose a debuggable page');
    this.ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && this.pending.has(d.id)) {
        this.pending.get(d.id)(d);
        this.pending.delete(d.id);
      }
    };
    await this.waitFor(`document.readyState === 'complete' && document.body.innerText.length > 20 && !document.body.innerText.includes('Starting') && !document.body.innerText.includes('Opening your studio')`);
    return this;
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const { result } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result?.exceptionDetails) {
      throw new Error(`eval failed: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
    }
    return result?.result?.value;
  }

  async waitFor(expression, timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        if (await this.eval(`Boolean(${expression})`)) return true;
      } catch {
        // page may be navigating
      }
      await sleep(100);
    }
    throw new Error(`Timed out waiting for: ${expression}`);
  }

  /** Clicks the first visible button or element whose text or title matches exactly. */
  async click(label, selector = 'button') {
    const ok = await this.eval(`(() => {
      const want = ${JSON.stringify(label)};
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(
        (e) => e.innerText.trim() === want || e.title === want || e.getAttribute('aria-label') === want
      );
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`Nothing to click for "${label}"`);
  }

  async focus(selector) {
    const ok = await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.focus(); return true; })()`);
    if (!ok) throw new Error(`Cannot focus ${selector}`);
  }

  async typeInto(selector, text) {
    await this.focus(selector);
    await this.send('Input.insertText', { text });
  }

  /**
   * Types into the manuscript editor: at the caret when the editor already has focus (as after a
   * toolbar action), otherwise at the end. Tiptap keeps an empty trailing paragraph after a list,
   * so always jumping to the end would type outside the list the writer is in.
   */
  async typeInEditor(text) {
    await this.eval(`(() => {
      const el = document.querySelector('.ProseMirror');
      if (document.activeElement === el) return;
      el.focus();
      const s = getSelection(); s.selectAllChildren(el); s.collapseToEnd();
    })()`);
    await this.send('Input.insertText', { text });
  }

  async pressEnterInEditor() {
    await this.eval(`(() => {
      const el = document.querySelector('.ProseMirror');
      if (document.activeElement === el) return;
      el.focus();
      const s = getSelection(); s.selectAllChildren(el); s.collapseToEnd();
    })()`);
    await sleep(60);
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  }

  sql(query, values = []) {
    return this.eval(`window.__TAURI_INTERNALS__.invoke('plugin:sql|select', { db: ${JSON.stringify(DB_URL)}, query: ${JSON.stringify(query)}, values: ${JSON.stringify(values)} })`);
  }

  text() {
    return this.eval('document.body.innerText');
  }

  /** Asks the window to close the way the title-bar X does. */
  requestClose() {
    execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${this.proc.pid}).CloseMainWindow() | Out-Null`]);
  }

  async waitForExit(timeoutMs = 15000) {
    const start = Date.now();
    while (this.proc.exitCode === null && Date.now() - start < timeoutMs) await sleep(100);
    return this.proc.exitCode !== null;
  }

  kill() {
    try {
      this.ws?.close();
    } catch {
      // already closed
    }
    if (this.proc && this.proc.exitCode === null) this.proc.kill();
  }
}

export function chapterText(row) {
  const walk = (n) => (n.text ?? '') + (n.content ?? []).map(walk).join('');
  return row?.content ? walk(JSON.parse(row.content)) : '';
}

export class Results {
  constructor(name) {
    this.name = name;
    this.rows = [];
  }
  record(id, pass, detail = '') {
    this.rows.push({ id, pass, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail ? ` — ${detail}` : ''}`);
  }
  summary() {
    const failed = this.rows.filter((r) => !r.pass).length;
    console.log(`\n${this.name}: ${this.rows.length - failed} passed, ${failed} failed`);
    return failed;
  }
}
