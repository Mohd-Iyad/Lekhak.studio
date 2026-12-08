import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, FileText, MapPin, Search, UserRound, StickyNote, X, BookHeart } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { searchEverything } from '../services/db';
import type { GlobalSearchKind, GlobalSearchResult, Section } from '../types';
import { useDialogFocus } from '../hooks/useDialogFocus';

const ICONS: Record<GlobalSearchKind, React.ElementType> = {
  book: BookOpen, section: FileText, note: StickyNote, character: UserRound, location: MapPin, journal: BookHeart,
};

function plainText(value: string): string {
  try {
    const parsed: unknown = JSON.parse(value);
    const collect = (node: unknown): string => {
      if (Array.isArray(node)) return node.map(collect).join(' ');
      if (!node || typeof node !== 'object') return '';
      const record = node as Record<string, unknown>;
      return `${typeof record.text === 'string' ? record.text : ''} ${collect(record.content)}`;
    };
    const result = collect(parsed).replace(/\s+/g, ' ').trim();
    if (result) return result;
  } catch { /* Notes can be plain text. */ }
  return value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function excerpt(result: GlobalSearchResult, query: string): string {
  const text = plainText(result.excerpt);
  if (!text) return result.context;
  const at = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (at < 0) return text.slice(0, 120);
  const start = Math.max(0, at - 48);
  const end = Math.min(text.length, at + query.length + 84);
  return `${start ? '... ' : ''}${text.slice(start, end)}${end < text.length ? ' ...' : ''}`;
}

function firstEditableDescendant(sections: Section[], parentId: string): Section | undefined {
  const children = sections.filter((section) => section.parent_id === parentId).sort((a, b) => a.sort_order - b.sort_order);
  for (const child of children) {
    if (child.type !== 'part') return child;
    const nested = firstEditableDescendant(sections, child.id);
    if (nested) return nested;
  }
  return undefined;
}

export const GlobalSearch: React.FC = () => {
  const open = useAppStore((state) => state.isGlobalSearchOpen);
  const setOpen = useAppStore((state) => state.setGlobalSearchOpen);
  const dialogRef = useDialogFocus(open, () => setOpen(false));
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(''); setResults([]); setError(null);
  }, [open]);

  useEffect(() => {
    if (!open || query.trim().length < 2) { setResults([]); setLoading(false); return; }
    let live = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchEverything(query, 80).then((items) => { if (live) { setResults(items); setError(null); } })
        .catch((cause: unknown) => { if (live) setError(cause instanceof Error ? cause.message : String(cause)); })
        .finally(() => { if (live) setLoading(false); });
    }, 140);
    return () => { live = false; window.clearTimeout(timer); };
  }, [open, query]);

  const grouped = useMemo(() => results, [results]);

  const activate = async (result: GlobalSearchResult) => {
    setOpen(false);
    if (result.kind === 'journal') {
      const state = useAppStore.getState();
      await state.setCurrentView('journal');
      if (useAppStore.getState().currentView === 'journal') state.setJournalEntryTarget(result.entity_id);
      return;
    }
    if (!result.book_id) return;
    const book = useAppStore.getState().books.find((item) => item.id === result.book_id);
    if (!book) { useAppStore.getState().notify('error', 'That search result no longer exists.'); return; }
    const state = useAppStore.getState();
    if (state.activeBook?.id !== book.id) await state.selectBook(book);
    else if (state.currentView !== 'editor') await state.setCurrentView('editor');

    const current = useAppStore.getState();
    if (result.kind === 'section') {
      const section = current.sections.find((item) => item.id === result.section_id);
      const target = section?.type === 'part' ? firstEditableDescendant(current.sections, section.id) : section;
      if (target) await current.selectSection(target);
    } else if (result.kind === 'note') {
      const linked = result.section_id && current.sections.find((item) => item.id === result.section_id);
      if (linked) await current.selectSection(linked);
      current.setRightSidebarTab('notes');
    } else if (result.kind === 'character') current.setRightSidebarTab('characters');
    else if (result.kind === 'location') current.setRightSidebarTab('locations');
  };

  if (!open) return null;
  return <div className="fixed inset-0 z-[75] flex items-start justify-center bg-black/55 p-4 pt-[12vh]" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-label="Search all content" tabIndex={-1} className="w-full max-w-2xl overflow-hidden rounded-xl border border-[#2b2d3a] bg-white text-[#272532] shadow-2xl dark:bg-[#191b27] dark:text-[#f1eff7]">
      <div className="flex items-center gap-3 border-b border-[#e4e1eb] px-4 dark:border-[#2b2d3a]">
        <Search className="h-4 w-4 text-[#8c8798]" />
        <input data-dialog-initial-focus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search books, chapters, notes, journal..." className="h-12 flex-1 bg-transparent text-sm outline-none" aria-label="Search all content" />
        {loading && <span role="status" className="text-xs text-[#797586]">Searching...</span>}
        <button onClick={() => setOpen(false)} title="Close search" aria-label="Close search" className="rounded p-1 text-[#797586] hover:bg-[#f0eef5] dark:hover:bg-[#222431]"><X className="h-4 w-4" /></button>
      </div>
      <div className="max-h-[60vh] overflow-y-auto p-2">
        {query.trim().length < 2 ? <p className="px-3 py-8 text-center text-sm text-[#797586]">Enter at least two characters to search your local library.</p>
          : error ? <p role="alert" className="px-3 py-8 text-center text-sm text-red-600">Search failed: {error}</p>
            : !loading && grouped.length === 0 ? <p className="px-3 py-8 text-center text-sm text-[#797586]">No matching content.</p>
              : grouped.map((result) => {
                const Icon = ICONS[result.kind];
                return <button key={`${result.kind}:${result.entity_id}`} onClick={() => void activate(result)} className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[#f0eef5] focus-visible:outline dark:hover:bg-[#222431]">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#8f75df]" />
                  <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-3"><span className="truncate text-sm font-medium">{result.title}</span><span className="shrink-0 text-[10px] uppercase tracking-wide text-[#8c8798]">{result.kind}</span></span><span className="mt-0.5 block truncate text-xs text-[#797586]">{result.book_title} · {result.context}</span><span className="mt-1 block line-clamp-2 text-xs text-[#666273] dark:text-[#aaa6b4]">{excerpt(result, query)}</span></span>
                </button>;
              })}
      </div>
      <footer className="border-t border-[#e4e1eb] px-4 py-2 text-[11px] text-[#797586] dark:border-[#2b2d3a]">Search stays on this device · Esc to close · Ctrl+Shift+F</footer>
    </section>
  </div>;
};
