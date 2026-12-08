import React, { useEffect, useMemo, useState } from 'react';
import { BookHeart, CalendarDays, Plus, Search, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useAppStore } from '../../stores/useAppStore';
import type { JournalEntry } from '../../types';
import { localDateKey } from '../../utils/dates';
import * as db from '../../services/db';

function formatDate(value: string): string {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function dateLabel(value: string, today: string): string {
  if (value === today) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (value === localDateKey(yesterday)) return 'Yesterday';
  return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const JournalView: React.FC = () => {
  const { notify, journalSaveStatus, recordJournalEdit, flushJournalPending, journalEntryTarget, setJournalEntryTarget } = useAppStore();
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [toDelete, setToDelete] = useState<JournalEntry | null>(null);
  const today = localDateKey();
  const selected = entries.find((entry) => entry.id === selectedId) ?? null;

  useEffect(() => {
    let live = true;
    db.getJournalEntries().then((items) => {
      if (!live) return;
      setEntries(items);
      setSelectedId(items[0]?.id ?? null);
    }).catch((error: unknown) => {
      if (live) notify('error', `Journal entries could not be loaded. ${String(error)}`);
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [notify]);

  useEffect(() => {
    if (!journalEntryTarget || loading) return;
    const found = entries.find((entry) => entry.id === journalEntryTarget);
    if (found) {
      setQuery('');
      setSelectedId(found.id);
    } else notify('error', 'That journal entry no longer exists.');
    setJournalEntryTarget(null);
  }, [entries, journalEntryTarget, loading, notify, setJournalEntryTarget]);

  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) => `${entry.title} ${entry.content} ${entry.entry_date}`.toLocaleLowerCase().includes(needle));
  }, [entries, query]);

  const createEntry = async () => {
    if (!(await flushJournalPending())) return;
    try {
      const entry = await db.saveJournalEntry({ entry_date: today });
      setEntries((current) => [entry, ...current]);
      setSelectedId(entry.id);
      setQuery('');
    } catch (error) {
      notify('error', `A journal entry could not be created. ${String(error)}`);
    }
  };

  const selectEntry = async (entry: JournalEntry) => {
    if (entry.id === selectedId) return;
    if (!(await flushJournalPending())) return;
    setSelectedId(entry.id);
  };

  const updateSelected = (changes: Partial<Pick<JournalEntry, 'title' | 'content' | 'entry_date'>>) => {
    if (!selected) return;
    const updated = { ...selected, ...changes, updated_at: new Date().toISOString() };
    setEntries((current) => current.map((entry) => entry.id === selected.id ? updated : entry)
      .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.updated_at.localeCompare(a.updated_at)));
    recordJournalEdit(updated);
  };

  const deleteEntry = async () => {
    if (!toDelete) return;
    if (!(await flushJournalPending())) return;
    try {
      await db.deleteJournalEntry(toDelete.id);
      const remaining = entries.filter((entry) => entry.id !== toDelete.id);
      setEntries(remaining);
      setSelectedId(toDelete.id === selectedId ? remaining[0]?.id ?? null : selectedId);
      setToDelete(null);
    } catch (error) {
      notify('error', `That journal entry could not be deleted. ${String(error)}`);
    }
  };

  const saveLabel = journalSaveStatus === 'saving' ? 'Saving' : journalSaveStatus === 'error' ? 'Save failed' : journalSaveStatus === 'saved' ? 'Saved' : '';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex min-h-[68px] flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-3 sm:px-8">
        <div className="flex items-center gap-3">
          <BookHeart className="h-5 w-5 text-accent" strokeWidth={1.7} />
          <div>
            <h1 className="text-[17px] font-semibold tracking-tight">Journal</h1>
            <p className="text-[11px] text-muted">A private space for thoughts outside the manuscript</p>
          </div>
        </div>
        <button type="button" onClick={() => void createEntry()} className="ls-btn ls-btn-primary h-9" aria-label="New journal entry">
          <Plus className="h-4 w-4" /> New entry
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[260px] shrink-0 flex-col border-r border-line bg-panel/45 max-sm:w-[42%]">
          <label className="mx-3 mt-3 flex h-9 items-center gap-2 rounded-lg border border-line bg-surface/60 px-3 focus-within:border-accent">
            <Search className="h-3.5 w-3.5 shrink-0 text-faint" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search entries" aria-label="Search journal entries" className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-faint" />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3" aria-label="Journal entries">
            {loading ? <p className="px-3 py-6 text-center text-xs text-muted">Opening journal…</p>
              : visibleEntries.length === 0 ? <p className="px-3 py-8 text-center text-xs leading-relaxed text-muted">{entries.length ? 'No entries match your search.' : 'Your entries will appear here.'}</p>
                : visibleEntries.map((entry) => (
                  <button key={entry.id} type="button" onClick={() => void selectEntry(entry)} aria-current={selectedId === entry.id ? 'page' : undefined}
                    className={`mb-1 block w-full rounded-lg px-3 py-2.5 text-left transition-colors ${selectedId === entry.id ? 'bg-accent-soft text-ink' : 'text-muted hover:bg-hover hover:text-ink'}`}>
                    <span className="block text-[11px] font-medium text-accent-ink">{dateLabel(entry.entry_date, today)}</span>
                    <span className="mt-0.5 block truncate text-[13px] font-medium">{entry.title || 'Untitled entry'}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-faint">{entry.content || 'No writing yet'}</span>
                  </button>
                ))}
          </div>
          <p className="border-t border-line px-4 py-2.5 text-[10px] text-faint">{entries.length} {entries.length === 1 ? 'entry' : 'entries'} · Stored on this device</p>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {selected ? (
            <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col px-7 py-7 sm:px-12 sm:py-10">
              <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-muted">
                  <CalendarDays className="h-4 w-4 text-accent" />
                  <span className="sr-only">Entry date</span>
                  <input type="date" aria-label="Entry date" value={selected.entry_date} onChange={(event) => event.target.value && updateSelected({ entry_date: event.target.value })} className="rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink" />
                  <span className="hidden sm:inline">{formatDate(selected.entry_date)}</span>
                </label>
                <div className="flex items-center gap-3">
                  {saveLabel && <span role="status" className={`text-[11px] ${journalSaveStatus === 'error' ? 'text-danger' : 'text-muted'}`}>{saveLabel}</span>}
                  <button type="button" onClick={() => setToDelete(selected)} title="Delete entry" aria-label="Delete journal entry" className="rounded-md p-2 text-faint hover:bg-hover hover:text-danger"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              <input value={selected.title} onChange={(event) => updateSelected({ title: event.target.value })} aria-label="Entry title" placeholder="A title, if you need one" className="mb-5 w-full bg-transparent font-serif text-[25px] font-medium tracking-tight text-ink outline-none placeholder:text-faint/75" />
              <textarea value={selected.content} onChange={(event) => updateSelected({ content: event.target.value })} aria-label="Journal entry" placeholder="Write freely. This space is yours." className="min-h-[360px] flex-1 resize-none bg-transparent font-serif text-[16px] leading-[1.85] text-ink outline-none placeholder:text-faint/75 select-text" />
              <div className="mt-5 border-t border-line pt-3 text-[11px] text-faint">{selected.content.trim() ? `${selected.content.trim().split(/\s+/).length.toLocaleString()} words` : 'Autosaves as you write'}</div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
              <CalendarDays className="mb-4 h-7 w-7 text-accent/80" strokeWidth={1.5} />
              <h2 className="text-[15px] font-medium">{loading ? 'Opening your journal' : 'Make room for a thought'}</h2>
              <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted">{entries.length ? 'Choose an entry from the list, or start a new one.' : 'Start an entry whenever you want to capture something away from your manuscript.'}</p>
              {!loading && <button type="button" onClick={() => void createEntry()} className="ls-btn ls-btn-secondary mt-5 h-9">Start an entry</button>}
            </div>
          )}
        </section>
      </div>

      {toDelete && <ConfirmDialog title="Delete journal entry?" message="This entry will be permanently removed from this device." confirmLabel="Delete entry" onConfirm={deleteEntry} onCancel={() => setToDelete(null)} />}
    </div>
  );
};
