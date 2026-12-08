import React from 'react';
import { BookOpen, Check, CloudOff, Goal, PenLine, X } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { setSetting } from '../services/db';
import { PRODUCT_ATTRIBUTION } from '../brand';
import { BrandMark } from './BrandMark';
import { useDialogFocus } from '../hooks/useDialogFocus';

const steps = [
  { icon: BookOpen, title: 'Keep every manuscript in your Library', description: 'Create books, set a word target, and organize each one into parts, chapters, and scenes.' },
  { icon: PenLine, title: 'Write in the Studio', description: 'Choose a chapter, write with the editor tools you need, and let autosave keep your work in the local database.' },
  { icon: Goal, title: 'Build a steady writing habit', description: 'Set a daily word goal, track progress, and use a sprint when a focused session helps.' },
  { icon: CloudOff, title: 'Your work stays on this device', description: 'Manuscripts and exports are stored locally. Back up from Settings to create a separate recovery copy.' },
];

export const OnboardingDialog: React.FC = () => {
  const isOpen = useAppStore((state) => state.isOnboardingOpen);
  const setOnboardingOpen = useAppStore((state) => state.setOnboardingOpen);
  const setNewBookModalOpen = useAppStore((state) => state.setNewBookModalOpen);
  const setCurrentView = useAppStore((state) => state.setCurrentView);
  const notify = useAppStore((state) => state.notify);
  const dialogRef = useDialogFocus(isOpen, () => setOnboardingOpen(false));

  if (!isOpen) return null;

  const dismiss = async () => {
    setOnboardingOpen(false);
    try {
      await setSetting('onboarding_completed', true);
    } catch (error) {
      notify('error', `The introduction could not be saved as complete. It may appear again next time. ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const createBook = async () => {
    await dismiss();
    await setCurrentView('library');
    setNewBookModalOpen(true);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 text-ink backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) void dismiss(); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="welcome-title" tabIndex={-1} className="ls-modal w-full max-w-xl overflow-hidden">
        <header className="flex items-start justify-between border-b border-line px-6 py-5">
          <div>
            <BrandMark size="md" />
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">{PRODUCT_ATTRIBUTION}</p>
            <h1 id="welcome-title" className="mt-1.5 text-xl font-semibold tracking-tight">A focused place to write your book</h1>
            <p className="mt-1 text-sm text-muted">A quick introduction to your offline writing studio.</p>
          </div>
          <button type="button" aria-label="Close introduction" onClick={() => void dismiss()} className="ls-icon-btn"><X className="h-4 w-4" /></button>
        </header>

        <ol className="space-y-4 px-6 py-5">
          {steps.map(({ icon: Icon, title, description }, index) => (
            <li key={title} className="flex gap-3">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-medium">{index + 1}. {title}</h2>
                <p className="mt-0.5 text-xs leading-5 text-muted">{description}</p>
              </div>
            </li>
          ))}
        </ol>

        <footer className="flex flex-col-reverse gap-2 border-t border-line px-6 py-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => void dismiss()} className="ls-btn ls-btn-ghost">Maybe later</button>
          <button type="button" onClick={() => void createBook()} className="ls-btn ls-btn-primary">
            <Check className="h-4 w-4" /> Create your first book
          </button>
        </footer>
      </section>
    </div>
  );
};
