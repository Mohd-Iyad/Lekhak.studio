import React, { useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import * as db from '../../services/db';
import { localDateKey } from '../../utils/dates';
import { wordsByDate } from '../tracker/trackerStats';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { HistoryPanel } from './HistoryPanel';
import { PAPER_THEMES, paperThemeById } from '../../services/bookFormat';
import { Palette, Plus, Trash2, X } from 'lucide-react';

type Tab = 'notes' | 'characters' | 'locations' | 'history';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'notes', label: 'Notes' },
  { id: 'characters', label: 'Cast' },
  { id: 'locations', label: 'Locations' },
  { id: 'history', label: 'History' },
];

export const ContextSidebar: React.FC = () => {
  const {
    activeBook, activeSection, sections, characters, locations, notes, dailyStats,
    rightSidebarTab, setRightSidebarTab, loadSecondaryEntities, notify, bookFormat, updateBookFormat,
  } = useAppStore();

  const [draft, setDraft] = useState('');
  const [paperMenuOpen, setPaperMenuOpen] = useState(false);
  const [draftDetail, setDraftDetail] = useState('');
  const [adding, setAdding] = useState<null | 'chapter-note' | 'book-note' | 'character' | 'location'>(null);
  const [pendingDelete, setPendingDelete] = useState<{ title: string; name: string; run: () => Promise<void> } | null>(null);

  if (!activeBook) return null;
  const tab: Tab = rightSidebarTab === 'stats' ? 'notes' : rightSidebarTab;

  const reset = () => {
    setDraft('');
    setDraftDetail('');
    setAdding(null);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || !adding) return;
    try {
      if (adding === 'chapter-note' || adding === 'book-note') {
        await db.saveNote({ book_id: activeBook.id, section_id: adding === 'chapter-note' ? activeSection?.id ?? null : null, content: draft.trim() });
      } else if (adding === 'character') {
        await db.saveCharacter({ book_id: activeBook.id, name: draft.trim(), description: draftDetail.trim() });
      } else {
        await db.saveLocation({ book_id: activeBook.id, name: draft.trim(), description: draftDetail.trim() });
      }
      reset();
      await loadSecondaryEntities(activeBook.id);
    } catch (err) {
      notify('error', `That could not be saved. ${String(err)}`);
    }
  };

  const askDelete = (title: string, name: string, remove: () => Promise<void>) =>
    setPendingDelete({
      title,
      name,
      run: async () => {
        try {
          await remove();
          await loadSecondaryEntities(activeBook.id);
        } catch (err) {
          notify('error', `${name} could not be deleted. ${String(err)}`);
        }
        setPendingDelete(null);
      },
    });

  const activePaperTheme = paperThemeById(bookFormat?.paperThemeId ?? 'classic-white');
  const wordsToday = wordsByDate(dailyStats).get(localDateKey()) ?? 0;
  const bookWords = sections.reduce((sum, s) => sum + (s.word_count || 0), 0);
  const target = activeBook.target_word_count || 1;
  const bookPct = Math.min(100, Math.round((bookWords / target) * 100));
  const dailyGoal = activeBook.daily_word_goal || 1000;
  const dailyPct = Math.min(100, Math.round((wordsToday / dailyGoal) * 100));
  const chapterNotes = activeSection ? notes.filter((n) => n.section_id === activeSection.id) : [];
  const bookNotes = notes.filter((n) => !n.section_id);

  const form = (placeholder: string, detailPlaceholder?: string) => (
    <form onSubmit={save} className="space-y-2 rounded-lg border border-line bg-surface p-2.5">
      {detailPlaceholder ? (
        <>
          <input aria-label={placeholder} required autoFocus placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)} className="ls-input h-8 text-xs" />
          <textarea aria-label={detailPlaceholder} rows={2} placeholder={detailPlaceholder} value={draftDetail} onChange={(e) => setDraftDetail(e.target.value)} className="ls-input text-xs" />
        </>
      ) : (
        <textarea aria-label={placeholder} rows={3} required autoFocus placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)} className="ls-input text-xs" />
      )}
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={reset} className="ls-btn ls-btn-ghost ls-btn-sm">Cancel</button>
        <button type="submit" className="ls-btn ls-btn-primary ls-btn-sm">Save</button>
      </div>
    </form>
  );

  const noteCard = (title: string, list: typeof notes, kind: 'chapter-note' | 'book-note', addLabel: string, empty: string) => (
    <section className="ls-card-raised p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[12.5px] font-semibold text-ink">{title}</h3>
        <button type="button" onClick={() => { reset(); setAdding(kind); }} className="ls-icon-btn h-6 w-6" title={addLabel} aria-label={addLabel}>
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      {adding === kind && form(kind === 'chapter-note' ? 'A thought for this chapter…' : 'Plot thread, research, reminder…')}
      {list.length === 0 && adding !== kind && <p className="text-xs leading-relaxed text-faint">{empty}</p>}
      <div className="space-y-2">
        {list.map((note) => (
          <div key={note.id} className="group relative">
            <p className="whitespace-pre-wrap pr-5 text-[12.5px] leading-relaxed text-muted select-text">{note.content}</p>
            <button type="button" onClick={() => askDelete('Delete note?', 'This note', () => db.deleteNote(note.id))} className="absolute right-0 top-0 rounded p-0.5 text-faint opacity-0 hover:text-danger group-hover:opacity-100" title="Delete note">
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );

  const entityList = (items: Array<{ id: string; name: string; description?: string }>, kind: 'character' | 'location') => (
    <div className="space-y-2.5">
      <button type="button" onClick={() => { reset(); setAdding(kind); }} className="ls-btn ls-btn-sm w-full">
        <Plus className="h-3.5 w-3.5" />
        <span>{kind === 'character' ? 'New Character' : 'New Location'}</span>
      </button>
      {adding === kind && form(kind === 'character' ? 'Character name' : 'Location name', kind === 'character' ? 'Role, traits, appearance…' : 'Atmosphere, details, significance…')}
      {items.length === 0 && adding !== kind && (
        <p className="py-6 text-center text-xs text-faint">{kind === 'character' ? 'No characters yet. Build your cast here.' : 'No locations yet. Record the places of your story here.'}</p>
      )}
      {items.map((item) => (
        <div key={item.id} className="group ls-card-raised relative p-3">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-ink">{item.name}</span>
            <button
              type="button"
              onClick={() => askDelete(kind === 'character' ? 'Delete character?' : 'Delete place?', item.name, () => (kind === 'character' ? db.deleteCharacter(item.id) : db.deleteLocation(item.id)))}
              className="rounded p-0.5 text-faint opacity-0 hover:text-danger group-hover:opacity-100"
              title={kind === 'character' ? 'Delete character' : 'Delete location'}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
          {item.description && <p className="mt-1 text-xs leading-relaxed text-muted select-text">{item.description}</p>}
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex h-full flex-col border-l border-line bg-panel text-xs select-none">
      <div className="flex h-12 shrink-0 items-end justify-between border-b border-line px-4">
        <div role="tablist" aria-label="Context" className="flex gap-5">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => { reset(); setRightSidebarTab(t.id); }} className="ls-tab">
              {t.label}
            </button>
          ))}
        </div>
        <div className="mb-2 flex items-center gap-1">
          <button type="button" onClick={() => setPaperMenuOpen((open) => !open)} className="flex items-center gap-1.5 rounded-md border border-line-strong px-2 py-1 text-[11px] text-ink hover:bg-hover" title="Paper theme" aria-label="Paper theme">
            <Palette className="h-3.5 w-3.5" />
            <span>{activePaperTheme.name}</span>
          </button>
          <button type="button" onClick={() => useAppStore.getState().toggleRightSidebar()} className="ls-icon-btn h-7 w-7" title="Close panel" aria-label="Close panel">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {paperMenuOpen && (
        <div className="border-b border-line p-3">
          <div className="grid grid-cols-2 gap-2">
            {PAPER_THEMES.map((theme) => {
              const active = (bookFormat?.paperThemeId ?? 'classic-white') === theme.id;
              return (
                <button key={theme.id} type="button" onClick={() => { setPaperMenuOpen(false); void updateBookFormat({ paperThemeId: theme.id }); }} className={`rounded-md border p-1.5 text-left ${active ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover'}`}>
                  <div className="mb-1 h-12 rounded-sm border" style={{ background: theme.paper, borderColor: theme.pageEdge, color: theme.text }}>
                    <div className="flex h-full items-center justify-center text-[8px] font-semibold uppercase tracking-[0.12em]">A</div>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10.5px] text-ink">
                    <span className="truncate">{theme.name}</span>
                    {active && <span className="h-2 w-2 rounded-full bg-accent" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {tab === 'history' && <HistoryPanel />}

        {tab === 'notes' && (
          <>
            {activeSection && noteCard('Chapter Notes', chapterNotes, 'chapter-note', 'Add chapter note', 'Nothing noted for this chapter yet. Capture intentions, beats or reminders here.')}
            {noteCard('Book Notes', bookNotes, 'book-note', 'Add book note', 'Notes for the whole manuscript appear here.')}
            <section className="ls-card-raised p-3.5">
              <h3 className="text-[12.5px] font-semibold text-ink">Book Goal</h3>
              <div className="mt-2.5 flex items-baseline justify-between text-muted">
                <span className="tabular-nums">{bookWords.toLocaleString()} / {target.toLocaleString()} words</span>
                <span className="font-semibold tabular-nums text-ink">{bookPct}%</span>
              </div>
              <div className="mt-2 ls-progress"><span style={{ width: `${bookPct}%` }} /></div>
            </section>
            <section className="ls-card-raised p-3.5">
              <h3 className="text-[12.5px] font-semibold text-ink">Today</h3>
              <div className="mt-2.5 flex items-baseline justify-between text-muted">
                <span className="tabular-nums">{wordsToday.toLocaleString()} / {dailyGoal.toLocaleString()} words</span>
                <span className="font-semibold tabular-nums text-ink">{dailyPct}%</span>
              </div>
              <div className="mt-2 ls-progress"><span style={{ width: `${dailyPct}%` }} /></div>
            </section>
          </>
        )}

        {tab === 'characters' && entityList(characters, 'character')}
        {tab === 'locations' && entityList(locations, 'location')}
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title={pendingDelete.title}
          message={`${pendingDelete.name} will be permanently removed.`}
          confirmLabel="Delete"
          onConfirm={pendingDelete.run}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
};
