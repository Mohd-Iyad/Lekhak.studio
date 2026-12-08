import { useLayoutEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

let returnFocusTarget: HTMLElement | null = null;

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((element) => {
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
  });
}

/** Keeps keyboard focus inside a modal and returns it to the invoking control when the modal closes. */
export function useDialogFocus<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const dialogRef = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const activeElement = document.activeElement;
    const activeDialog = activeElement instanceof HTMLElement ? activeElement.closest('[aria-modal="true"]') : null;
    if (!activeDialog && activeElement instanceof HTMLElement && activeElement !== document.body) {
      returnFocusTarget = activeElement;
    }

    const focusables = getFocusableElements(dialog);
    const initialTarget = dialog.querySelector<HTMLElement>('[data-dialog-initial-focus]') ?? focusables[0] ?? dialog;
    initialTarget.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      const dialogs = document.querySelectorAll<HTMLElement>('[aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== dialog) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const currentFocusables = getFocusableElements(dialog);
      if (!currentFocusables.length) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }

      const first = currentFocusables[0];
      const last = currentFocusables[currentFocusables.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || !dialog.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !dialog.contains(current))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      queueMicrotask(() => {
        if (document.querySelector('[aria-modal="true"]')) return;
        const target = returnFocusTarget;
        returnFocusTarget = null;
        if (target?.isConnected) target.focus({ preventScroll: true });
      });
    };
  }, [open]);

  return dialogRef;
}
