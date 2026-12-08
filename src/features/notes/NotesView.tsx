import React, { useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { Note } from '../../types';
import * as db from '../../services/db';
import { manuscriptOrder } from '../../services/manuscriptOrder';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Plus, Trash2, Search, NotebookText, FlaskConical } from 'lucide-react';

type Filter = 'all' | 'book' | 'chapters' | 'research';

interface Draft {
  id?: string;
  title: string;
  content: string;
  type: Note['type'];
  sectionId: string;
}

const EMPTY: Draft = { title: '', content: '', type: 'note', sectionId: '' };

/** Every note and research snippet in the open book, with chapter links. */
export const NotesView: React.FC = () => {
  const { activeBook, sections, notes, loadSecondaryEntities, notify, selectSection, setCurrentView } = useAppStore();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toDelete, setToDelete] = useState<Note | null>(null);

  const chapterOptions = useMemo(() => manuscriptOrder(sections).filter((s) => s.type !== 'part'), [sections]);
  const titleOf = (id: string | null | undefined) => sections.find((s) => s.id === id)?.title;

  if (!activeBook) return null;

  const needle = query.trim().toLocaleLowerCase();
  const visible = notes.filter((n) => {
    if (filter === 'book' && n.section_id) return false;
    if (filter === 'chapters' && !n.section_id) return false;
    if (filter === 'research' && n.type !== 'research') return false;
    return !needle || `${n.title ?? ''} ${n.content}`.toLocaleLowerCase().includes(needle);
  });

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || !draft.content.trim()) return;
    try {
      await db.saveNote({
        id: draft.id,
        book_id: activeBook.id,
        section_id: draft.sectionId || null,
        title: draft.title.trim(),
        content: draft.content.trim(),
        type: draft.type,
      });
      setDraft(null);
      await loadSecondaryEntities(activeBook.id);
    } catch (err) {
      notify('error', `The note could not be saved. ${String(err)}`);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    try {
      await db.deleteNote(toDelete.id);
      setToDelete(null);
      await loadSecondaryEntities(activeBook.id);
    } catch (err) {
      notify('error', `The note could not be deleted. ${String(err)}`);
    }
  };

  const openChapter = async (sectionId: string) => {
    const section = sections.find((s) => s.id === sectionId);
    if (!section) return;
    await setCurrentView('editor');
    await selectSection(section);
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">Notes</h1>
            <p className="mt-1 text-[13px] text-muted">{notes.length} {notes.length === 1 ? 'note' : 'notes'} for {activeBook.title}</p>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex h-9 w-56 items-center gap-2 rounded-lg border border-line-strong bg-surface/70 px-3 focus-within:border-accent">
              <Search className="h-4 w-4 text-faint" />
              <input aria-label="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes..." className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint" />
            </label>
            <button type="button" onClick={() => setDraft({ ...EMPTY })} className="ls-btn ls-btn-primary h-9">
              <Plus className="h-4 w-4" />
              <span>New Note</span>
            </button>
          </div>
        </div>

        <div className="ls-segment mb-5" role="group" aria-label="Filter notes">
          {([['all', 'All'], ['book', 'Book'], ['chapters', 'Chapters'], ['research', 'Research']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>

        {draft && (
          <form onSubmit={save} className="ls-card mb-5 space-y-3 p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_200px_140px]">
              <input aria-label="Note title" placeholder="Title (optional)" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="ls-input" autoFocus />
              <select aria-label="Linked chapter" value={draft.sectionId} onChange={(e) => setDraft({ ...draft, sectionId: e.target.value })} className="ls-input">
                <option value="">Whole book</option>
                {chapterOptions.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
              <select aria-label="Note type" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as Note['type'] })} className="ls-input">
                <option value="note">Note</option>
                <option value="research">Research</option>
              </select>
            </div>
            <textarea aria-label="Note" rows={5} required placeholder="Write the note…" value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} className="ls-input" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} className="ls-btn ls-btn-ghost">Cancel</button>
              <button type="submit" className="ls-btn ls-btn-primary">{draft.id ? 'Save Changes' : 'Add Note'}</button>
            </div>
          </form>
        )}

        {visible.length === 0 ? (
          <div className="ls-card flex flex-col items-center px-6 py-16 text-center">
            <NotebookText className="mb-3 h-8 w-8 text-accent opacity-70" strokeWidth={1.5} />
            <p className="text-sm font-medium">{notes.length === 0 ? 'No notes yet' : 'No notes match'}</p>
            <p className="mt-1 max-w-sm text-xs text-muted">Keep plot threads, research and reminders beside your manuscript. Link a note to a chapter to see it while you write.</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
            {visible.map((note) => (
              <article key={note.id} className="ls-card group flex flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <button type="button" onClick={() => setDraft({ id: note.id, title: note.title ?? '', content: note.content, type: note.type, sectionId: note.section_id ?? '' })} className="min-w-0 text-left">
                    <h3 className="truncate text-[13.5px] font-semibold">{note.title || (note.type === 'research' ? 'Research' : 'Note')}</h3>
                  </button>
                  <button type="button" onClick={() => setToDelete(note)} className="rounded p-1 text-faint opacity-0 hover:text-danger group-hover:opacity-100" title="Delete note" aria-label="Delete note">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-2 line-clamp-6 flex-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-muted select-text">{note.content}</p>
                <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-faint">
                  {note.section_id && titleOf(note.section_id) ? (
                    <button type="button" onClick={() => void openChapter(note.section_id as string)} className="truncate text-accent hover:underline">{titleOf(note.section_id)}</button>
                  ) : (
                    <span>Whole book</span>
                  )}
                  <span className="flex shrink-0 items-center gap-1">
                    {note.type === 'research' && <FlaskConical className="h-3 w-3" />}
                    {new Date(note.updated_at).toLocaleDateString()}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {toDelete && (
        <ConfirmDialog
          title="Delete note?"
          message="This note will be permanently removed."
          confirmLabel="Delete"
          onConfirm={remove}
          onCancel={() => setToDelete(null)}
        />
      )}
    </div>
  );
};
