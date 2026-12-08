import React from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { AppSettings } from '../../types';
import { PAPER_THEMES } from '../../services/bookFormat';
import { BackupPanel } from './BackupPanel';
import { BrandMark } from '../../components/BrandMark';
import { APP_NAME, COMPANY_NAME } from '../../brand';

const Row: React.FC<{ label: string; htmlFor?: string; hint?: string; children: React.ReactNode }> = ({ label, htmlFor, hint, children }) => (
  <div className="grid grid-cols-1 items-center gap-2 py-3 sm:grid-cols-[180px_1fr] sm:gap-6">
    <div>
      <label htmlFor={htmlFor} className="text-[13px] text-ink">{label}</label>
      {hint && <p className="mt-0.5 text-[11.5px] text-faint">{hint}</p>}
    </div>
    <div>{children}</div>
  </div>
);

const Slider: React.FC<{ id: string; min: number; max: number; step: number; value: number; unit?: string; onChange: (v: number) => void }> = ({ id, min, max, step, value, unit = '', onChange }) => (
  <div className="flex items-center gap-4">
    <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-1.5 flex-1 cursor-pointer" />
    <span className="w-16 text-right text-[13px] tabular-nums text-muted">{value}{unit}</span>
  </div>
);

const Toggle: React.FC<{ id: string; checked: boolean; onChange: (v: boolean) => void; label: string }> = ({ id, checked, onChange, label }) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative h-6 w-11 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-line-strong'}`}
  >
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${checked ? 'left-[22px]' : 'left-0.5'}`} />
  </button>
);

/** Studio Preferences screen (reached from Settings in the navigation). */
export const SettingsModal: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setOnboardingOpen = useAppStore((s) => s.setOnboardingOpen);
  const set = (changes: Partial<AppSettings>) => void updateSettings(changes);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[760px] px-8 py-8">
        <h1 className="text-[22px] font-semibold tracking-tight">Studio Preferences</h1>
        <p className="mt-1 text-[13px] text-muted">Changes apply immediately and are stored on this device.</p>

        <section className="ls-card mt-6 divide-y divide-line px-5">
          <Row label="Appearance">
            <div className="ls-segment" role="group" aria-label="Appearance">
              {(['light', 'dark', 'system'] as const).map((theme) => (
                <button key={theme} type="button" aria-pressed={settings.theme === theme} onClick={() => set({ theme })}>
                  {theme === 'light' ? 'Light' : theme === 'dark' ? 'Dark' : 'System'}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Typography" htmlFor="pref-font">
            <select id="pref-font" value={settings.editorFont} onChange={(e) => set({ editorFont: e.target.value as AppSettings['editorFont'] })} className="ls-input max-w-[280px]">
              <option value="serif">Serif — Lora</option>
              <option value="merriweather">Serif — Merriweather</option>
              <option value="sans">Sans — Inter</option>
              <option value="mono">Typewriter</option>
            </select>
          </Row>
          <Row label="Font Size" htmlFor="pref-size">
            <Slider id="pref-size" min={14} max={28} step={1} value={settings.editorFontSize} unit=" px" onChange={(v) => set({ editorFontSize: v })} />
          </Row>
          <Row label="Line Height" htmlFor="pref-line">
            <Slider id="pref-line" min={1.3} max={2.4} step={0.1} value={Number(settings.editorLineHeight.toFixed(1))} onChange={(v) => set({ editorLineHeight: v })} />
          </Row>
          <Row label="Canvas Width" htmlFor="pref-width">
            <Slider id="pref-width" min={600} max={1100} step={20} value={settings.editorWidth} unit=" px" onChange={(v) => set({ editorWidth: v })} />
          </Row>
        </section>

        <h2 className="mb-2 mt-8 text-[13px] font-semibold text-muted">Writing</h2>
        <section className="ls-card divide-y divide-line px-5">
          <Row label="Smart typography" htmlFor="pref-smart" hint="Curly quotes, em dashes (--) and ellipses (...) as you type.">
            <Toggle id="pref-smart" label="Smart typography" checked={settings.smartTypography !== false} onChange={(v) => set({ smartTypography: v })} />
          </Row>
          <Row label="Default daily goal" htmlFor="pref-daily" hint="Used for new books.">
            <input id="pref-daily" type="number" min={1} step="any" value={settings.defaultDailyGoal} onChange={(e) => set({ defaultDailyGoal: Number(e.target.value) })} className="ls-input max-w-[160px]" />
          </Row>
          <Row label="Default book target" htmlFor="pref-target" hint="Words, used for new books.">
            <input id="pref-target" type="number" min={1} step="any" value={settings.defaultBookTarget} onChange={(e) => set({ defaultBookTarget: Number(e.target.value) })} className="ls-input max-w-[160px]" />
          </Row>
          <Row label="Default paper theme" htmlFor="pref-default-paper" hint="Used for new manuscripts.">
            <select id="pref-default-paper" value={settings.defaultPaperTheme} onChange={(e) => set({ defaultPaperTheme: e.target.value as AppSettings['defaultPaperTheme'] })} className="ls-input max-w-[220px]">
              {PAPER_THEMES.map((theme) => (
                <option key={theme.id} value={theme.id}>{theme.name}</option>
              ))}
            </select>
          </Row>
          <Row label="Autosave delay" htmlFor="pref-autosave" hint="Seconds after you stop typing.">
            <input id="pref-autosave" type="number" min={1} max={10} value={settings.autosaveIntervalSeconds} onChange={(e) => set({ autosaveIntervalSeconds: Math.min(10, Math.max(1, Number(e.target.value) || 2)) })} className="ls-input max-w-[160px]" />
          </Row>
        </section>

        <h2 className="mb-2 mt-8 text-[13px] font-semibold text-muted">Backups</h2>
        <BackupPanel />

        <h2 className="mb-2 mt-8 text-[13px] font-semibold text-muted">Keyboard shortcuts</h2>
        <section className="ls-card px-5 py-3">
          <dl className="divide-y divide-line text-[13px]">
            {[
              ['Command palette', 'Ctrl + K'],
              ['Create a book', 'Ctrl + N'],
              ['Search all content', 'Ctrl + Shift + F'],
              ['Find in chapter', 'Ctrl + F'],
              ['Replace in chapter', 'Ctrl + H'],
              ['Save current chapter', 'Ctrl + S'],
              ['Export manuscript', 'Ctrl + Shift + S'],
              ['Leave focus mode', 'Esc'],
            ].map(([label, keys]) => (
              <div key={label} className="flex items-center justify-between py-2">
                <dt className="text-muted">{label}</dt>
                <dd><kbd className="ls-kbd">{keys}</kbd></dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="ls-card mt-6 flex items-center justify-between gap-4 px-5 py-4">
          <div>
            <h2 className="text-[13px] font-semibold">Getting started</h2>
            <p className="mt-0.5 text-xs text-muted">Review the short guide to the Library, Studio, goals and local storage.</p>
          </div>
          <button type="button" onClick={() => setOnboardingOpen(true)} className="ls-btn ls-btn-sm">Show introduction</button>
        </section>

        <div className="mt-10 flex flex-col items-center gap-2 pb-4 text-[11px] text-faint">
          <BrandMark size="sm" />
          <span>{APP_NAME} by {COMPANY_NAME} · Everything stays on this device.</span>
        </div>
      </div>
    </div>
  );
};
