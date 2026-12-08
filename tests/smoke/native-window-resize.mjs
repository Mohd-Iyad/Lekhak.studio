// Resizes the actual packaged Windows app window and checks the writing surface at minimum size.
// Usage: node tests/smoke/native-window-resize.mjs <path-to-exe> <evidence-dir>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App, isolateAppData, restoreAppData, sleep } from './driver.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/lekhakstudio.exe');
const evidenceDir = resolve(process.argv[3] ?? 'native-window-resize-evidence');
mkdirSync(evidenceDir, { recursive: true });
const app = new App(exe, 9372);
const checks = [];
const check = (name, pass, detail = '') => {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

function setWindowSize(pid, width, height) {
  const ps = `$p = Get-Process -Id ${pid}; $hwnd = $p.MainWindowHandle; if ($hwnd -eq 0) { throw 'Main window handle unavailable' }; Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WindowSizer {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll", SetLastError=true)] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
}
'@; if (-not [WindowSizer]::SetWindowPos($hwnd, [IntPtr]::Zero, 100, 100, ${width}, ${height}, 0x0040)) { throw "SetWindowPos failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }; $rect = New-Object WindowSizer+RECT; if (-not [WindowSizer]::GetWindowRect($hwnd, [ref]$rect)) { throw "GetWindowRect failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }; Write-Output "$($rect.Right - $rect.Left),$($rect.Bottom - $rect.Top)"`;
  const [outerWidth, outerHeight] = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' }).trim().split(',').map(Number);
  return { width: outerWidth, height: outerHeight };
}

isolateAppData();
try {
  await app.launch();
  await app.waitFor(`document.body.innerText.includes('A focused place to write your book')`);
  await app.click('Maybe later');
  await app.click('Create Your First Novel');
  await app.typeInto('input[placeholder^="e.g. The Shadow"]', 'QA Window Resize');
  await app.typeInto('input[placeholder="Your name or pseudonym"]', 'QA Writer');
  await app.click('Create & Start Writing');
  await app.waitFor(`document.querySelector('.ProseMirror')`);

  const regularWindow = setWindowSize(app.proc.pid, 1280, 800);
  await sleep(700);
  const regular = await app.eval(`({ width: innerWidth, height: innerHeight, editor: Boolean(document.querySelector('.ProseMirror')) })`);
  const regularShot = await app.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(resolve(evidenceDir, 'window-1280x800.png'), Buffer.from(regularShot.result.data, 'base64'));
  check('normal native window size exposes editor', regularWindow.width === 1280 && regularWindow.height === 800 && regular.editor, JSON.stringify({ outer: regularWindow, client: regular }));

  const minimumWindow = setWindowSize(app.proc.pid, 960, 620);
  await sleep(900);
  const compact = await app.eval(`(() => {
    const editor = document.querySelector('.ProseMirror');
    const rect = editor?.getBoundingClientRect();
    const toolbar = document.querySelector('button[title="Distraction-free writing"]')?.parentElement?.parentElement;
    const focusButton = document.querySelector('button[title="Distraction-free writing"]');
    const toolbarRect = toolbar?.getBoundingClientRect();
    const focusRect = focusButton?.getBoundingClientRect();
    return {
      width: innerWidth,
      height: innerHeight,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      editorVisible: Boolean(rect && rect.width > 100 && rect.height > 100),
      editorText: editor?.innerText ?? '',
      focusButtonVisible: Boolean(focusRect && toolbarRect && focusRect.left >= toolbarRect.left && focusRect.right <= toolbarRect.right && focusRect.width > 30),
      focusButtonBounds: focusRect && toolbarRect ? { left: focusRect.left, right: focusRect.right, toolbarLeft: toolbarRect.left, toolbarRight: toolbarRect.right } : null,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth,
    };
  })()`);
  const compactShot = await app.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(resolve(evidenceDir, 'window-minimum-960x620.png'), Buffer.from(compactShot.result.data, 'base64'));
  check('native window reaches configured minimum size', minimumWindow.width >= 960 && minimumWindow.height >= 620, JSON.stringify({ outer: minimumWindow, client: { width: compact.width, height: compact.height } }));
  check('editor remains visible at minimum native size', compact.editorVisible, JSON.stringify({ editorVisible: compact.editorVisible, textLength: compact.editorText.length }));
  check('Focus control remains fully visible at minimum native size', compact.focusButtonVisible, JSON.stringify(compact.focusButtonBounds));
  check('minimum native size has no document-wide horizontal overflow', !compact.horizontalOverflow, JSON.stringify({ viewport: compact.width, documentWidth: compact.documentWidth, bodyWidth: compact.bodyWidth }));

  await app.focus('button[aria-label="Find and Replace"]');
  await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await app.waitFor(`document.activeElement?.title === 'Distraction-free writing'`);
  const keyboardFocus = await app.eval(`(() => {
    const button = document.querySelector('button[title="Distraction-free writing"]');
    const style = button && getComputedStyle(button);
    return { focused: document.activeElement === button, outlineStyle: style?.outlineStyle, outlineWidth: style?.outlineWidth };
  })()`);
  const keyboardShot = await app.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(resolve(evidenceDir, 'window-minimum-960x620-keyboard-focus.png'), Buffer.from(keyboardShot.result.data, 'base64'));
  check('Tab reaches Focus and shows the keyboard focus indicator', keyboardFocus.focused && keyboardFocus.outlineStyle !== 'none' && keyboardFocus.outlineWidth !== '0px', JSON.stringify(keyboardFocus));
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
console.log(`Native window resize: ${checks.length - failed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
