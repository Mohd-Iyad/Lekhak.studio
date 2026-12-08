import React, { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Minus, Square, Copy, X } from 'lucide-react';
import { BrandMark } from './BrandMark';

/**
 * Window title bar drawn by the app (the native frame is off, see tauri.conf.json).
 * Dragging and double-click maximise come from data-tauri-drag-region. Closing goes
 * through the normal close request, so the save-before-close guard in App still runs.
 */
export const TitleBar: React.FC<{ title?: string }> = ({ title }) => {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const win = safeWindow();
    if (!win) return;
    void win.isMaximized().then(setMaximized).catch(() => undefined);
    void win
      .onResized(() => {
        void win.isMaximized().then(setMaximized).catch(() => undefined);
      })
      .then((stop) => {
        unlisten = stop;
      })
      .catch(() => undefined);
    return () => unlisten?.();
  }, []);

  const run = (action: 'minimize' | 'toggleMaximize' | 'close') => {
    const win = safeWindow();
    if (!win) return;
    void win[action]().catch(() => undefined);
  };

  return (
    <header data-tauri-drag-region className="relative flex h-10 shrink-0 items-center justify-between border-b border-line bg-panel pl-4 select-none">
      <span data-tauri-drag-region className="pointer-events-none">
        <BrandMark size="sm" />
      </span>
      {title && (
        <span data-tauri-drag-region className="pointer-events-none absolute left-1/2 max-w-[45%] -translate-x-1/2 truncate text-xs text-muted">
          {title}
        </span>
      )}
      <div className="flex h-full items-stretch">
        <button type="button" aria-label="Minimize window" title="Minimize" onClick={() => run('minimize')} className="flex w-11 items-center justify-center text-muted hover:bg-hover hover:text-ink">
          <Minus className="h-4 w-4" strokeWidth={1.6} />
        </button>
        <button type="button" aria-label={maximized ? 'Restore window' : 'Maximize window'} title={maximized ? 'Restore' : 'Maximize'} onClick={() => run('toggleMaximize')} className="flex w-11 items-center justify-center text-muted hover:bg-hover hover:text-ink">
          {maximized ? <Copy className="h-3.5 w-3.5 -scale-x-100" strokeWidth={1.6} /> : <Square className="h-3.5 w-3.5" strokeWidth={1.6} />}
        </button>
        <button type="button" aria-label="Close window" title="Close" onClick={() => run('close')} className="flex w-11 items-center justify-center text-muted hover:bg-[#c42b1c] hover:text-white">
          <X className="h-4 w-4" strokeWidth={1.6} />
        </button>
      </div>
    </header>
  );
};

function safeWindow(): ReturnType<typeof getCurrentWindow> | null {
  try {
    return getCurrentWindow();
  } catch {
    return null;
  }
}
