import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { MatterKind, Section } from '../../types';
import * as db from '../../services/db';
import { manuscriptOrder } from '../../services/manuscriptOrder';
import { MATTER_TEMPLATES, chapterNumbers, isDefaultTitle, matterContent, partLabel, partNumbers } from '../../services/bookFormat';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Plus, Ellipsis, ChevronRight, ChevronDown, Pencil, Trash2, RotateCcw, FilePlus, FolderPlus, FileText, BookMarked } from 'lucide-react';

const KIND_LABEL: Record<Section['type'], string> = {
  part: 'Part',
  chapter: 'Chapter',
  scene: 'Scene',
  front_matter: 'Front Matter',
  back_matter: 'Back Matter',
};

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const collapsed = (s: Section): boolean => Boolean(s.is_collapsed) && String(s.is_collapsed) !== '0';

export const ManuscriptTree: React.FC = () => {
  const { activeBook, sections, activeSection, selectSection, loadSections, flushPendingSave, notify } = useAppStore();

  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [toDelete, setToDelete] = useState<Section | null>(null);
  const [deleted, setDeleted] = useState<Section[]>([]);
  const [showDeleted, setShowDeleted] = useState(false);
  const [toPurge, setToPurge] = useState<Section | null>(null);
  const [draggedSectionId, setDraggedSectionId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const bookId = activeBook?.id;
  const chapterNo = useMemo(() => chapterNumbers(sections), [sections]);
  const partNo = useMemo(() => partNumbers(sections), [sections]);

  const refreshDeleted = useCallback(async () => {
    if (!bookId) return;
    try {
      setDeleted(await db.getDeletedSections(bookId));
    } catch (error) {
      notify('error', `Recently deleted items could not be loaded. ${errorText(error)}`);
    }
  }, [bookId, notify]);

  useEffect(() => {
    void refreshDeleted();
  }, [refreshDeleted]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpen]);

  if (!activeBook) return null;
  const currentBookId = activeBook.id;

  const ordered = manuscriptOrder(sections);
  const childrenOf = (id: string, type?: Section['type']) => ordered.filter((s) => s.parent_id === id && (!type || s.type === type));

  const descendantCount = (id: string): number =>
    sections.filter((s) => s.parent_id === id).reduce((sum, child) => sum + 1 + descendantCount(child.id), 0);

  const descendantWords = (section: Section): number =>
    (section.word_count || 0) + sections.filter((s) => s.parent_id === section.id).reduce((sum, child) => sum + descendantWords(child), 0);

  const parts = ordered.filter((s) => s.type === 'part');
  const looseChapters = ordered.filter((s) => s.type === 'chapter' && !s.parent_id);
  const frontMatter = ordered.filter((s) => s.type === 'front_matter');
  const backMatter = ordered.filter((s) => s.type === 'back_matter');
  const nextSortOrder = sections.reduce((max, s) => Math.max(max, s.sort_order), -1) + 1;

  const addSection = async (type: Section['type'], title: string, parentId: string | null = null, matter?: MatterKind) => {
    try {
      const created = await db.createSection({
        book_id: currentBookId,
        parent_id: parentId,
        type,
        title,
        sort_order: nextSortOrder,
        ...(matter ? { matter_kind: matter, content: matterContent(matter, activeBook) } : {}),
      });
      await loadSections(currentBookId);
      await selectSection(created);
    } catch (error) {
      notify('error', `The new ${KIND_LABEL[type].toLowerCase()} could not be created. ${errorText(error)}`);
    }
  };

  const handleAddPart = async () => {
    try {
      await db.createSection({ book_id: currentBookId, type: 'part', title: `Part ${parts.length + 1}`, content: '', sort_order: nextSortOrder });
      await loadSections(currentBookId);
    } catch (error) {
      notify('error', `The new part could not be created. ${errorText(error)}`);
    }
  };

  const handleAddChapter = (parentId: string | null) => {
    const number = sections.filter((s) => s.type === 'chapter').length + 1;
    return addSection('chapter', `Chapter ${number}`, parentId);
  };

  /** Header "+": a new chapter in the part being worked in, otherwise the last part. */
  const handleQuickChapter = () => {
    let partId: string | null | undefined = activeSection?.type === 'chapter' ? activeSection.parent_id : undefined;
    if (activeSection?.type === 'scene') partId = sections.find((s) => s.id === activeSection.parent_id)?.parent_id;
    const part = parts.find((p) => p.id === partId) ?? parts[parts.length - 1];
    return handleAddChapter(part?.id ?? null);
  };

  const handleAddScene = (chapterId: string) =>
    addSection('scene', `Scene ${childrenOf(chapterId, 'scene').length + 1}`, chapterId);

  const toggleCollapse = async (part: Section) => {
    try {
      await db.updateSection(part.id, { is_collapsed: !collapsed(part) });
      await loadSections(currentBookId);
    } catch (error) {
      notify('error', `The outline could not be updated. ${errorText(error)}`);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    if (!(await flushPendingSave())) {
      notify('error', 'Nothing was deleted because your latest changes could not be saved first.');
      setToDelete(null);
      return;
    }
    try {
      await db.softDeleteSection(toDelete.id);
      notify('info', `"${toDelete.title}" moved to Recently Deleted.`);
      setToDelete(null);
      await loadSections(currentBookId);
      await refreshDeleted();
    } catch (error) {
      notify('error', `"${toDelete.title}" could not be deleted. ${errorText(error)}`);
    }
  };

  const restoreDeleted = async (section: Section) => {
    try {
      await db.restoreSectionBatch(section.deletion_batch as string);
      notify('info', `"${section.title}" restored.`);
      await loadSections(currentBookId);
      await refreshDeleted();
    } catch (error) {
      notify('error', `"${section.title}" could not be restored. ${errorText(error)}`);
    }
  };

  const confirmPurge = async () => {
    if (!toPurge) return;
    try {
      await db.purgeSectionBatch(toPurge.deletion_batch as string);
      setToPurge(null);
      await refreshDeleted();
    } catch (error) {
      notify('error', `"${toPurge.title}" could not be permanently deleted. ${errorText(error)}`);
    }
  };

  const handleRename = async (sectionId: string) => {
    const title = editingTitle.trim();
    setEditingSectionId(null);
    if (!title) return;
    try {
      await db.updateSection(sectionId, { title });
      await loadSections(currentBookId);
    } catch (error) {
      notify('error', `The name could not be changed. ${errorText(error)}`);
    }
  };

  const reorderBefore = async (target: Section) => {
    const dragged = sections.find((section) => section.id === draggedSectionId);
    setDropTargetId(null);
    if (!dragged || dragged.id === target.id) return;
    if (!['part', 'chapter', 'scene'].includes(dragged.type) || dragged.type !== target.type || dragged.parent_id !== target.parent_id) {
      notify('info', 'Move items within the same part or chapter to keep the outline hierarchy intact.');
      return;
    }
    const siblings = sections.filter((section) => section.type === target.type && section.parent_id === target.parent_id)
      .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
    const reordered = siblings.filter((section) => section.id !== dragged.id);
    const targetIndex = reordered.findIndex((section) => section.id === target.id);
    if (targetIndex < 0) return;
    reordered.splice(targetIndex, 0, dragged);
    try {
      await db.reorderSectionSiblings({ bookId: currentBookId, parentId: target.parent_id ?? null, type: target.type, orderedIds: reordered.map((section) => section.id) });
      await loadSections(currentBookId);
      notify('info', `${KIND_LABEL[target.type]} order updated.`);
    } catch (error) {
      notify('error', `The outline order could not be saved. ${errorText(error)}`);
    } finally {
      setDraggedSectionId(null);
    }
  };

  const rowActions = (section: Section, add?: { title: string; run: () => void; icon: React.ReactNode }) => (
    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
      {add && (
        <button type="button" onClick={(e) => { e.stopPropagation(); add.run(); }} title={add.title} aria-label={add.title} className="rounded p-1 text-faint hover:bg-hover hover:text-ink">
          {add.icon}
        </button>
      )}
      <button type="button" onClick={(e) => { e.stopPropagation(); setEditingSectionId(section.id); setEditingTitle(section.title); }} title={`Rename ${KIND_LABEL[section.type]}`} className="rounded p-1 text-faint hover:bg-hover hover:text-ink">
        <Pencil className="h-3 w-3" />
      </button>
      <button type="button" onClick={(e) => { e.stopPropagation(); setToDelete(section); }} title={`Delete ${KIND_LABEL[section.type]}`} className="rounded p-1 text-faint hover:bg-hover hover:text-danger">
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );

  const dragProps = (section: Section) => ({
    draggable: section.type === 'part' || section.type === 'chapter' || section.type === 'scene',
    onDragStart: (event: React.DragEvent) => {
      event.stopPropagation();
      setDraggedSectionId(section.id);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', section.id);
    },
    onDragOver: (event: React.DragEvent) => {
      const dragged = sections.find((item) => item.id === draggedSectionId);
      if (dragged && dragged.type === section.type && dragged.parent_id === section.parent_id && dragged.id !== section.id) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropTargetId(section.id);
      }
    },
    onDrop: (event: React.DragEvent) => { event.preventDefault(); event.stopPropagation(); void reorderBefore(section); },
    onDragEnd: () => { setDraggedSectionId(null); setDropTargetId(null); },
  });

  const renameInput = (section: Section) => (
    <input
      type="text"
      aria-label={`New name for ${section.title}`}
      value={editingTitle}
      onChange={(e) => setEditingTitle(e.target.value)}
      onBlur={() => void handleRename(section.id)}
      onKeyDown={(e) => { if (e.key === 'Enter') void handleRename(section.id); if (e.key === 'Escape') setEditingSectionId(null); }}
      className="ls-input h-7 px-2 text-xs"
      autoFocus
      onClick={(e) => e.stopPropagation()}
    />
  );

  const rowState = (section: Section) => {
    const active = activeSection?.id === section.id;
    return `${dropTargetId === section.id ? 'shadow-[inset_0_2px_0_var(--ls-accent)]' : ''} ${draggedSectionId === section.id ? 'opacity-50' : ''} ${
      active ? 'bg-accent-soft text-ink shadow-[inset_2px_0_0_var(--ls-accent)]' : 'text-muted hover:bg-hover hover:text-ink'
    }`;
  };

  /** Chapters, matter pages and scenes: the places a writer opens to write. */
  const renderLeaf = (section: Section, add?: { title: string; run: () => void; icon: React.ReactNode }) => {
    const number = chapterNo.get(section.id);
    const named = section.type === 'chapter' && number !== undefined && !isDefaultTitle(section.title);
    return (
      <div
        {...dragProps(section)}
        data-section-id={section.id}
        data-section-title={section.title}
        aria-current={activeSection?.id === section.id ? 'page' : undefined}
        title={section.type === 'chapter' || section.type === 'scene' ? 'Drag within the same outline level to reorder' : undefined}
        onClick={() => void selectSection(section)}
        className={`group flex cursor-pointer items-center gap-1 rounded-md px-2.5 ${section.type === 'scene' ? 'py-1' : 'py-1.5'} ${rowState(section)}`}
      >
        <div className="min-w-0 flex-1">
          {editingSectionId === section.id ? renameInput(section) : named ? (
            <>
              <p className="truncate text-[12.5px] leading-5">Chapter {number}</p>
              <p className="truncate text-[11.5px] leading-4 text-faint"><span>{section.title}</span></p>
            </>
          ) : (
            <p className={`truncate leading-5 ${section.type === 'scene' ? 'text-[12px]' : 'text-[12.5px]'}`}><span>{section.title}</span></p>
          )}
        </div>
        <span className="shrink-0 text-[10px] tabular-nums text-faint group-hover:hidden">{section.word_count ? section.word_count.toLocaleString() : ''}</span>
        {rowActions(section, add)}
      </div>
    );
  };

  const renderChapter = (chapter: Section) => {
    const scenes = childrenOf(chapter.id, 'scene');
    return (
      <div key={chapter.id}>
        {renderLeaf(chapter, { title: 'Add Scene', run: () => void handleAddScene(chapter.id), icon: <Plus className="h-3 w-3" /> })}
        {scenes.length > 0 && (
          <div className="ml-3 space-y-0.5 border-l border-line pl-2">
            {scenes.map((scene) => <div key={scene.id}>{renderLeaf(scene)}</div>)}
          </div>
        )}
      </div>
    );
  };

  const renderPart = (part: Section) => {
    const isCollapsed = collapsed(part);
    const chapters = childrenOf(part.id, 'chapter');
    return (
      <div key={part.id} className="mb-1">
        <div {...dragProps(part)} onClick={() => void toggleCollapse(part)} className={`group flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1.5 ${rowState(part)}`}>
          <span className="flex h-4 w-4 shrink-0 items-center justify-center text-faint" aria-hidden="true">
            {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            {editingSectionId === part.id ? renameInput(part) : <p className="truncate text-[12.5px] font-medium text-ink" title={part.title}>{partLabel(part, partNo.get(part.id))}</p>}
          </div>
          {rowActions(part, { title: 'Add Chapter to Part', run: () => void handleAddChapter(part.id), icon: <FilePlus className="h-3.5 w-3.5" /> })}
        </div>
        {!isCollapsed && chapters.length > 0 && <div className="ml-[13px] mt-0.5 space-y-0.5 border-l border-line pl-2">{chapters.map(renderChapter)}</div>}
      </div>
    );
  };

  const toDeleteChildren = toDelete ? descendantCount(toDelete.id) : 0;

  const menuButton = (label: string, run: () => void, icon?: React.ReactNode, ariaLabel?: string) => (
    <button type="button" role="menuitem" aria-label={ariaLabel} onClick={() => { setMenuOpen(false); run(); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-ink hover:bg-hover">
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="flex h-full flex-col border-r border-line bg-panel select-none">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line pl-4 pr-2">
        <h2 className="truncate text-[13px] font-semibold" title={activeBook.title}>{activeBook.title}</h2>
        <div className="relative flex items-center">
          <button type="button" onClick={() => void handleQuickChapter()} className="ls-icon-btn h-7 w-7" title="Add Chapter" aria-label="Add Chapter">
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" onClick={(e) => { e.stopPropagation(); setMenuOpen((open) => !open); }} className="ls-icon-btn h-7 w-7" title="More outline actions" aria-label="More outline actions" aria-haspopup="menu" aria-expanded={menuOpen}>
            <Ellipsis className="h-4 w-4" />
          </button>
          {menuOpen && (
            <div role="menu" onClick={(e) => e.stopPropagation()} className="ls-modal absolute right-0 top-9 z-30 max-h-[70vh] w-60 overflow-y-auto p-1.5">
              {menuButton('New part', () => void handleAddPart(), <FolderPlus className="h-3.5 w-3.5 text-faint" />, 'Add Part')}
              {menuButton('New chapter outside parts', () => void handleAddChapter(null), <FilePlus className="h-3.5 w-3.5 text-faint" />)}
              <p className="px-2.5 pb-1 pt-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">Front matter</p>
              {menuButton('Blank page', () => void addSection('front_matter', 'Front Matter'), <FileText className="h-3.5 w-3.5 text-faint" />, 'Add Front Matter')}
              {MATTER_TEMPLATES.filter((t) => t.placement === 'front_matter').map((t) => (
                <React.Fragment key={t.kind}>{menuButton(t.label, () => void addSection('front_matter', t.label, null, t.kind), <BookMarked className="h-3.5 w-3.5 text-faint" />)}</React.Fragment>
              ))}
              <p className="px-2.5 pb-1 pt-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">Back matter</p>
              {menuButton('Blank page', () => void addSection('back_matter', 'Back Matter'), <FileText className="h-3.5 w-3.5 text-faint" />, 'Add Back Matter')}
              {MATTER_TEMPLATES.filter((t) => t.placement === 'back_matter').map((t) => (
                <React.Fragment key={t.kind}>{menuButton(t.label, () => void addSection('back_matter', t.label, null, t.kind), <BookMarked className="h-3.5 w-3.5 text-faint" />)}</React.Fragment>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2.5">
        {frontMatter.length > 0 && <div className="mb-2 space-y-0.5">{frontMatter.map((s) => <div key={s.id}>{renderLeaf(s)}</div>)}</div>}
        {parts.map(renderPart)}
        {looseChapters.map(renderChapter)}
        {backMatter.length > 0 && <div className="mt-2 space-y-0.5">{backMatter.map((s) => <div key={s.id}>{renderLeaf(s)}</div>)}</div>}
        {sections.length === 0 && <p className="px-3 py-6 text-center text-xs text-faint">Add a chapter to begin.</p>}
      </div>

      {deleted.length > 0 && (
        <div className="border-t border-line text-xs">
          <button type="button" onClick={() => setShowDeleted(!showDeleted)} className="flex w-full items-center gap-1 px-4 py-2 font-medium text-muted hover:text-ink">
            {showDeleted ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span>Recently Deleted ({deleted.length})</span>
          </button>
          {showDeleted && (
            <div className="max-h-40 space-y-0.5 overflow-y-auto px-2 pb-2">
              {deleted.map((item) => (
                <div key={item.id} className="flex items-center justify-between rounded px-2 py-1 text-muted">
                  <span className="flex-1 truncate">{item.title}</span>
                  <button type="button" onClick={() => void restoreDeleted(item)} title={`Restore ${item.title}`} className="rounded p-1 hover:text-accent">
                    <RotateCcw className="h-3 w-3" />
                  </button>
                  <button type="button" onClick={() => setToPurge(item)} title={`Delete ${item.title} forever`} className="rounded p-1 hover:text-danger">
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={`Delete ${KIND_LABEL[toDelete.type]}?`}
          message={
            <>
              <strong>"{toDelete.title}"</strong>
              {toDeleteChildren > 0 && ` and the ${toDeleteChildren} ${toDeleteChildren === 1 ? 'item' : 'items'} inside it`} (
              {descendantWords(toDelete).toLocaleString()} words) will move to Recently Deleted. You can restore it from there.
            </>
          }
          confirmLabel="Move to Recently Deleted"
          onConfirm={confirmDelete}
          onCancel={() => setToDelete(null)}
        />
      )}

      {toPurge && (
        <ConfirmDialog
          title="Delete forever?"
          message={<><strong>"{toPurge.title}"</strong> and everything inside it will be permanently erased. This cannot be undone.</>}
          confirmLabel="Delete Forever"
          onConfirm={confirmPurge}
          onCancel={() => setToPurge(null)}
        />
      )}
    </div>
  );
};
