import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { Book } from '../../types';
import * as db from '../../services/db';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { APP_NAME, COMPANY_NAME } from '../../brand';
import { DEFAULT_BOOK_FORMAT, bookFormatKey } from '../../services/bookFormat';
import { BookCover } from './BookCover';
import { chooseCoverImage } from './coverImage';
import { Plus, BookOpen, Trash2, RotateCcw, Search, EllipsisVertical, ImagePlus, ImageMinus, PenLine, SquarePen, ArrowDownUp } from 'lucide-react';

type SortKey = 'recent' | 'title' | 'words';

export const LibraryView: React.FC = () => {
  const { books, loadBooks, selectBook, notify, isNewBookModalOpen, setNewBookModalOpen, refreshBook } = useAppStore();
  const [bookToDelete, setBookToDelete] = useState<Book | null>(null);
  const [bookToEdit, setBookToEdit] = useState<Book | null>(null);
  const [trash, setTrash] = useState<Book[]>([]);
  const [bookToPurge, setBookToPurge] = useState<Book | null>(null);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('recent');
  const [wordCounts, setWordCounts] = useState<Record<string, number>>({});
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all(books.map(async (book) => [book.id, await db.getBookWordCount(book.id)] as const))
      .then((entries) => { if (!cancelled) setWordCounts(Object.fromEntries(entries)); })
      .catch((err) => { if (!cancelled) notify('error', `Manuscript word counts could not be loaded. ${String(err)}`); });
    return () => { cancelled = true; };
  }, [books, notify]);

  // "/" jumps to the library search, as the field's hint shows.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && target?.tagName !== 'INPUT' && target?.tagName !== 'TEXTAREA') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!menuFor) return;
    const close = () => setMenuFor(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuFor]);

  const visibleBooks = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return books
      .filter((book) => !needle || [book.title, book.subtitle, book.author, book.genre].some((value) => value?.toLocaleLowerCase().includes(needle)))
      .sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'words') return (wordCounts[b.id] ?? 0) - (wordCounts[a.id] ?? 0);
        return (b.last_opened_at ?? b.updated_at).localeCompare(a.last_opened_at ?? a.updated_at);
      });
  }, [books, query, sortBy, wordCounts]);

  const totalWords = Object.values(wordCounts).reduce((sum, count) => sum + count, 0);

  const refreshTrash = useCallback(async () => {
    try {
      setTrash(await db.getDeletedBooks());
    } catch (err) {
      notify('error', `Trash could not be loaded. ${String(err)}`);
    }
  }, [notify]);

  useEffect(() => {
    void refreshTrash();
  }, [refreshTrash]);

  const handleDeleteBook = async () => {
    if (!bookToDelete) return;
    try {
      await db.softDeleteBook(bookToDelete.id);
      notify('info', `"${bookToDelete.title}" moved to Trash.`);
      setBookToDelete(null);
      await loadBooks();
      await refreshTrash();
    } catch (err) {
      notify('error', `"${bookToDelete.title}" could not be deleted. ${String(err)}`);
    }
  };

  const handleRestoreBook = async (book: Book) => {
    try {
      await db.restoreBook(book.id);
      notify('info', `"${book.title}" restored.`);
      await loadBooks();
      await refreshTrash();
    } catch (err) {
      notify('error', `"${book.title}" could not be restored. ${String(err)}`);
    }
  };

  const handlePurgeBook = async () => {
    if (!bookToPurge) return;
    try {
      await db.purgeBook(bookToPurge.id);
      setBookToPurge(null);
      await refreshTrash();
    } catch (err) {
      notify('error', `"${bookToPurge.title}" could not be permanently deleted. ${String(err)}`);
    }
  };

  const setCover = async (book: Book, remove = false) => {
    try {
      const cover = remove ? '' : await chooseCoverImage();
      if (cover === null) return;
      await db.updateBook(book.id, { cover_image_path: cover });
      await loadBooks();
      await refreshBook(book.id);
      notify('info', remove ? `Cover removed from "${book.title}".` : `Cover updated for "${book.title}".`);
    } catch (err) {
      notify('error', `The cover could not be changed. ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-[1180px] flex-1 px-8 pb-10 pt-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">Your Library</h1>
            <p className="mt-1 text-[13px] text-muted">
              {books.length} {books.length === 1 ? 'novel' : 'novels'} · {totalWords.toLocaleString()} words
            </p>
          </div>
          <div className="flex items-center gap-3">
            {books.length > 0 && (
              <>
                <label className="flex h-10 w-[230px] items-center gap-2.5 rounded-lg border border-line-strong bg-surface/70 px-3 focus-within:border-accent">
                  <Search className="h-4 w-4 text-faint" />
                  <input ref={searchRef} aria-label="Search novels" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search novels..." className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint" />
                  <kbd className="ls-kbd" title="Press / to search">/</kbd>
                </label>
                <label className="relative flex h-10 items-center" title="Sort novels">
                  <ArrowDownUp className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-faint" />
                  <select aria-label="Sort novels" value={sortBy} onChange={(event) => setSortBy(event.target.value as SortKey)} className="h-10 appearance-none rounded-lg border border-line-strong bg-surface/70 pl-8 pr-3 text-[13px] text-muted outline-none focus:border-accent">
                    <option value="recent">Recent</option>
                    <option value="title">Title</option>
                    <option value="words">Word count</option>
                  </select>
                </label>
              </>
            )}
            <button type="button" onClick={() => setNewBookModalOpen(true)} className="ls-btn ls-btn-primary h-10 px-4">
              <Plus className="h-4 w-4" />
              <span>New Novel</span>
            </button>
          </div>
        </div>

        {books.length === 0 ? (
          <div className="ls-card flex flex-col items-center justify-center px-8 py-20 text-center">
            <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
              <BookOpen className="h-7 w-7" strokeWidth={1.6} />
            </div>
            <h2 className="text-lg font-semibold">No manuscripts yet</h2>
            <p className="mb-6 mt-1.5 max-w-sm text-[13px] text-muted">Your offline studio is ready. Create your first book and begin writing today.</p>
            <button type="button" onClick={() => setNewBookModalOpen(true)} className="ls-btn ls-btn-primary">
              <Plus className="h-4 w-4" />
              <span>Create Your First Novel</span>
            </button>
          </div>
        ) : visibleBooks.length === 0 ? (
          <div className="py-16 text-center text-sm text-muted">No novels match “{query}”.</div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-5">
            {visibleBooks.map((book) => {
              const words = wordCounts[book.id] ?? 0;
              const pct = Math.min(100, Math.round((words / Math.max(1, book.target_word_count)) * 100));
              return (
                <article
                  key={book.id}
                  className="ls-card group relative flex cursor-pointer flex-col overflow-hidden transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-line-strong"
                  onClick={() => void selectBook(book)}
                >
                  <div className="h-[150px] overflow-hidden bg-raised">
                    <BookCover book={book} className="transition-transform duration-300 group-hover:scale-[1.03]" />
                  </div>
                  <div className="flex flex-1 flex-col px-4 pb-4 pt-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-1 text-[15px] font-semibold">{book.title}</h3>
                      <div className="relative -mr-1.5 -mt-0.5">
                        <button
                          type="button"
                          aria-label={`Options for ${book.title}`}
                          aria-haspopup="menu"
                          aria-expanded={menuFor === book.id}
                          onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === book.id ? null : book.id); }}
                          className="ls-icon-btn h-7 w-7"
                        >
                          <EllipsisVertical className="h-4 w-4" />
                        </button>
                        {menuFor === book.id && (
                          <div role="menu" onClick={(e) => e.stopPropagation()} className="ls-modal absolute right-0 top-8 z-20 w-48 overflow-hidden p-1 text-[13px]">
                            <MenuItem icon={PenLine} label="Open in Studio" onClick={() => { setMenuFor(null); void selectBook(book); }} />
                            <MenuItem icon={SquarePen} label="Edit details" onClick={() => { setMenuFor(null); setBookToEdit(book); }} />
                            <MenuItem icon={ImagePlus} label="Change cover…" onClick={() => { setMenuFor(null); void setCover(book); }} />
                            {book.cover_image_path && <MenuItem icon={ImageMinus} label="Remove cover" onClick={() => { setMenuFor(null); void setCover(book, true); }} />}
                            <div className="my-1 h-px bg-line" />
                            <MenuItem icon={Trash2} label="Move to Trash" danger onClick={() => { setMenuFor(null); setBookToDelete(book); }} />
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {[book.genre || 'Novel', `${words.toLocaleString()} words`].join(' · ')}
                    </p>
                    <div className="mt-4 ls-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${pct}% of ${book.target_word_count.toLocaleString()} word goal`}>
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {trash.length > 0 && (
          <section className="mt-12">
            <h2 className="text-[13px] font-medium text-muted">Trash ({trash.length})</h2>
            <div className="ls-card mt-3 divide-y divide-line">
              {trash.map((book) => (
                <div key={book.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-[13px]">
                  <span className="flex-1 truncate">{book.title}</span>
                  <button type="button" onClick={() => void handleRestoreBook(book)} title={`Restore ${book.title}`} className="ls-btn ls-btn-ghost ls-btn-sm text-accent">
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                  <button type="button" onClick={() => setBookToPurge(book)} title={`Delete ${book.title} forever`} className="ls-btn ls-btn-ghost ls-btn-sm text-danger">
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete Forever</span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <footer className="pb-4 text-center text-[11px] text-faint">{APP_NAME} by {COMPANY_NAME}</footer>

      {isNewBookModalOpen && <BookDetailsDialog mode="create" onClose={() => setNewBookModalOpen(false)} />}
      {bookToEdit && <BookDetailsDialog mode="edit" book={bookToEdit} onClose={() => setBookToEdit(null)} />}

      {bookToDelete && (
        <ConfirmDialog
          title="Move to Trash?"
          message={<><strong>"{bookToDelete.title}"</strong> and all its chapters will move to Trash. You can restore the book from there.</>}
          confirmLabel="Move to Trash"
          onConfirm={handleDeleteBook}
          onCancel={() => setBookToDelete(null)}
        />
      )}

      {bookToPurge && (
        <ConfirmDialog
          title="Delete this book forever?"
          message={<><strong>"{bookToPurge.title}"</strong> and every chapter, note, character and statistic in it will be permanently erased. This cannot be undone.</>}
          confirmLabel="Delete Forever"
          requireTyping={bookToPurge.title}
          onConfirm={handlePurgeBook}
          onCancel={() => setBookToPurge(null)}
        />
      )}
    </div>
  );
};

const MenuItem: React.FC<{ icon: React.ElementType; label: string; onClick: () => void; danger?: boolean }> = ({ icon: Icon, label, onClick, danger }) => (
  <button type="button" role="menuitem" onClick={onClick} className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-hover ${danger ? 'text-danger' : 'text-ink'}`}>
    <Icon className="h-4 w-4 opacity-80" />
    <span>{label}</span>
  </button>
);

/** Create a novel, or edit an existing one's details (title, author, genre, goals, blurb). */
export const BookDetailsDialog: React.FC<{ mode: 'create' | 'edit'; book?: Book; onClose: () => void }> = ({ mode, book, onClose }) => {
  const { loadBooks, selectBook, notify, refreshBook, settings } = useAppStore();
  const [title, setTitle] = useState(book?.title ?? '');
  const [subtitle, setSubtitle] = useState(book?.subtitle ?? '');
  const [author, setAuthor] = useState(book?.author ?? '');
  const [genre, setGenre] = useState(book?.genre ?? '');
  const [description, setDescription] = useState(book?.description ?? '');
  const [target, setTarget] = useState(book?.target_word_count ?? settings.defaultBookTarget ?? 80000);
  const [daily, setDaily] = useState(book?.daily_word_goal ?? settings.defaultDailyGoal ?? 1000);
  const [saving, setSaving] = useState(false);
  const dialogRef = useDialogFocus<HTMLDivElement>(true, onClose);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    const details = {
      title: title.trim(),
      subtitle: subtitle.trim(),
      author: author.trim(),
      genre: genre.trim(),
      description: description.trim(),
      target_word_count: Number(target) || 80000,
      daily_word_goal: Number(daily) || 1000,
    };
    try {
      if (mode === 'create') {
        const created = await db.createBook(details);
        await db.setSetting(bookFormatKey(created.id), {
          ...DEFAULT_BOOK_FORMAT,
          paperThemeId: settings.defaultPaperTheme ?? DEFAULT_BOOK_FORMAT.paperThemeId,
        });
        await loadBooks();
        onClose();
        await selectBook(created);
      } else if (book) {
        await db.updateBook(book.id, details);
        await loadBooks();
        await refreshBook(book.id);
        notify('info', `Details saved for "${details.title}".`);
        onClose();
      }
    } catch (err) {
      notify('error', mode === 'create' ? `The novel could not be created. ${String(err)}` : `The details could not be saved. ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ls-modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="book-details-title" tabIndex={-1} className="ls-modal w-full max-w-lg p-6">
        <h2 id="book-details-title" className="text-lg font-semibold">{mode === 'create' ? 'Create New Novel' : 'Book Details'}</h2>
        <p className="mb-5 mt-1 text-xs text-muted">{mode === 'create' ? 'Fill in what you know now. You can adjust all details later.' : 'These details appear on title pages, running heads and exported metadata.'}</p>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="ls-label" htmlFor="bd-title">Novel Title *</label>
            <input id="bd-title" type="text" required placeholder="e.g. The Shadow of the Wind" value={title} onChange={(e) => setTitle(e.target.value)} className="ls-input" data-dialog-initial-focus />
          </div>
          <div>
            <label className="ls-label" htmlFor="bd-subtitle">Subtitle (Optional)</label>
            <input id="bd-subtitle" type="text" placeholder="e.g. Book One of the Chronicles" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className="ls-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="ls-label" htmlFor="bd-author">Author</label>
              <input id="bd-author" type="text" placeholder="Your name or pseudonym" value={author} onChange={(e) => setAuthor(e.target.value)} className="ls-input" />
            </div>
            <div>
              <label className="ls-label" htmlFor="bd-genre">Genre</label>
              <input id="bd-genre" type="text" placeholder="e.g. Fantasy, Thriller, Sci-Fi" value={genre} onChange={(e) => setGenre(e.target.value)} className="ls-input" />
            </div>
          </div>
          {mode === 'edit' && (
            <div>
              <label className="ls-label" htmlFor="bd-desc">Description</label>
              <textarea id="bd-desc" rows={3} placeholder="A short blurb, used in EPUB metadata" value={description} onChange={(e) => setDescription(e.target.value)} className="ls-input" />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="ls-label" htmlFor="bd-target">Target Word Count</label>
              <input id="bd-target" type="number" min={1} step="any" value={target} onChange={(e) => setTarget(Number(e.target.value))} className="ls-input" />
            </div>
            <div>
              <label className="ls-label" htmlFor="bd-daily">Daily Writing Goal (words)</label>
              <input id="bd-daily" type="number" min={1} step="any" value={daily} onChange={(e) => setDaily(Number(e.target.value))} className="ls-input" />
            </div>
          </div>
          <div className="mt-6 flex items-center justify-end gap-2 border-t border-line pt-4">
            <button type="button" onClick={onClose} className="ls-btn ls-btn-ghost">Cancel</button>
            <button type="submit" disabled={saving} className="ls-btn ls-btn-primary">{mode === 'create' ? 'Create & Start Writing' : 'Save Details'}</button>
          </div>
        </form>
      </div>
    </div>
  );
};
