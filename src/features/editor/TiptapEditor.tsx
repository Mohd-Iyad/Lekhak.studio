import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, EditorContent, Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import { useAppStore } from '../../stores/useAppStore';
import { Section } from '../../types';
import * as db from '../../services/db';
import { buildReplaceAll } from './findReplace';
import { SmartTypography } from './smartTypography';
import { SprintStatus } from '../tracker/SprintStatus';
import { chapterHeading, chapterNumbers, DEFAULT_BOOK_FORMAT, FONT_STACK, isDefaultTitle, matterTemplate, PAPER_THEMES, paperThemeById, TRIM_SIZES } from '../../services/bookFormat';
import {
  Bold, Italic, Underline as UnderlineIcon, Strikethrough, List, ListOrdered, Quote, SeparatorHorizontal,
  AlignLeft, AlignCenter, AlignRight, AlignJustify, Undo2, Redo2, Search, X, ChevronDown, Save,
  PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Feather,
} from 'lucide-react';

function tryParseJson(str: string) {
  try {
    return JSON.parse(str);
  } catch {
    return str;
  }
}

/**
 * Each section gets its own editor instance. An edit can therefore only ever be
 * attributed to the section it was typed in, and undo history cannot carry one
 * chapter's text into another.
 */
export const TiptapEditor: React.FC = () => {
  const activeSection = useAppStore((s) => s.activeSection);
  const reloadNonce = useAppStore((s) => s.editorReloadNonce);

  if (!activeSection) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[var(--ls-canvas)] text-muted">
        <div className="text-center">
          <Feather className="mx-auto mb-3 h-8 w-8 text-accent opacity-60" strokeWidth={1.5} />
          <p className="text-sm">Select a chapter from the outline to begin writing.</p>
        </div>
      </div>
    );
  }
  return <EditorPane key={`${activeSection.id}:${reloadNonce}`} activeSection={activeSection} />;
};

const BLOCK_STYLES = [
  { id: 'paragraph', label: 'Paragraph' },
  { id: 'h1', label: 'Heading 1' },
  { id: 'h2', label: 'Heading 2' },
  { id: 'h3', label: 'Heading 3' },
] as const;

function currentBlock(editor: Editor): (typeof BLOCK_STYLES)[number] {
  for (const level of [1, 2, 3] as const) if (editor.isActive('heading', { level })) return BLOCK_STYLES[level];
  return BLOCK_STYLES[0];
}

function relativeTime(iso: string | null, now: number): string {
  if (!iso) return '';
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const EditorPane: React.FC<{ activeSection: Section }> = ({ activeSection }) => {
  const {
    activeBook, sections, recordEdit, flushPendingSave, saveCurrentSection, isSaving, lastSavedAt, settings,
    focusMode, toggleFocusMode, leftSidebarOpen, rightSidebarOpen, toggleLeftSidebar, toggleRightSidebar, loadSections, notify,
    bookFormat, updateBookFormat,
  } = useAppStore();

  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [replaceResult, setReplaceResult] = useState<string | null>(null);
  const [isFindOpen, setIsFindOpen] = useState(false);
  const [styleMenu, setStyleMenu] = useState(false);
  const [paperMenuOpen, setPaperMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(activeSection.title);
  const [now, setNow] = useState(Date.now());
  const findInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [findShortcutFocus, setFindShortcutFocus] = useState<'find' | 'replace'>('find');
  const sectionId = activeSection.id;

  const chapterNo = useMemo(() => chapterNumbers(sections).get(activeSection.id), [sections, activeSection.id]);
  const matter = matterTemplate(activeSection.matter_kind);
  let label = '';
  if (activeSection.type === 'chapter' && chapterNo !== undefined && !isDefaultTitle(activeSection.title)) {
    label = chapterHeading(activeSection, chapterNo, bookFormat ?? DEFAULT_BOOK_FORMAT).label;
  }
  else if (matter) label = matter.untitled ? `${matter.label} · prints without a heading` : matter.label;
  else if (activeSection.type === 'scene') label = 'Scene';

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleFindShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key !== 'f' && key !== 'h') return;
      event.preventDefault();
      setFindShortcutFocus(key === 'h' ? 'replace' : 'find');
      setIsFindOpen(true);
    };
    window.addEventListener('keydown', handleFindShortcut);
    return () => window.removeEventListener('keydown', handleFindShortcut);
  }, []);

  useEffect(() => {
    if (!isFindOpen) return;
    const focusTarget = findShortcutFocus === 'replace' ? replaceInputRef.current : findInputRef.current;
    focusTarget?.focus();
  }, [isFindOpen, findShortcutFocus]);

  useEffect(() => {
    if (!styleMenu && !paperMenuOpen) return;
    const close = () => {
      setStyleMenu(false);
      setPaperMenuOpen(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [styleMenu, paperMenuOpen]);

  const editor = useEditor({
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, underline: false, link: false }),
      Underline,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder: 'Write your story here…' }),
      CharacterCount,
      ...(settings.smartTypography === false ? [] : [SmartTypography]),
    ],
    content: activeSection.content ? tryParseJson(activeSection.content) : '',
    editorProps: {
      attributes: {
        class: 'manuscript-text focus:outline-none min-h-[60vh] pb-24',
        spellcheck: 'true',
      },
    },
    onUpdate: ({ editor }) => {
      recordEdit(sectionId, JSON.stringify(editor.getJSON()));
    },
  });

  const handleFindReplace = async () => {
    if (!editor || !findText) return;
    const { tr, count } = buildReplaceAll(editor.state, findText, replaceText, matchCase);
    if (count === 0) {
      setReplaceResult('No matches in this chapter.');
      return;
    }
    editor.view.dispatch(tr);
    const saved = await flushPendingSave();
    setReplaceResult(saved ? `Replaced ${count} ${count === 1 ? 'match' : 'matches'}.` : 'Replaced, but not yet saved.');
  };

  const commitRename = async () => {
    setRenaming(false);
    const title = titleDraft.trim();
    if (!title || title === activeSection.title || !activeBook) return;
    try {
      await db.updateSection(activeSection.id, { title });
      await loadSections(activeBook.id);
    } catch (error) {
      notify('error', `The title could not be changed. ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  if (!editor) return null;

  const wordCount = editor.storage.characterCount.words();
  const charCount = editor.storage.characterCount.characters();
  const block = currentBlock(editor);
  const trim = bookFormat ? TRIM_SIZES[bookFormat.trimSize] : TRIM_SIZES['5.5x8.5'];
  const headingAlign = bookFormat?.headingAlign ?? 'center';
  const physicalPageWidth = trim.width * (96 / 72);
  const pageWidth = Math.min(settings.editorWidth || 780, 820, physicalPageWidth * 1.35);
  const bodyFontSize = bookFormat?.fontSize ?? settings.editorFontSize;
  const bodyFontRatio = bookFormat ? (bodyFontSize * (96 / 72)) / physicalPageWidth : bodyFontSize / pageWidth;
  const bodyFont = FONT_STACK[bookFormat?.bodyFont ?? 'lora'];
  const headingFont = FONT_STACK[bookFormat?.headingFont ?? 'merriweather'];
  const paperTheme = paperThemeById(bookFormat?.paperThemeId ?? 'classic-white');
  const isCoffeePaper = paperTheme.id === 'coffee-paper';
  const paperThemeStyle = {
    '--paper-bg': paperTheme.paper,
    '--paper-fg': paperTheme.text,
    '--paper-muted': paperTheme.secondaryText,
    '--paper-edge': paperTheme.pageEdge,
    '--paper-grain': paperTheme.texture === 'subtle'
      ? `radial-gradient(rgba(54, 42, 29, ${isCoffeePaper ? 0.07 : 0.035}) 0.45px, transparent 0.7px)`
      : 'none',
    '--paper-wash': isCoffeePaper
      ? 'linear-gradient(125deg, rgba(255, 250, 239, 0.28), transparent 52%), linear-gradient(305deg, rgba(92, 63, 35, 0.055), transparent 62%)'
      : 'linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0.04))',
    '--paper-shadow': paperTheme.texture === 'subtle' ? 'rgba(61, 34, 12, 0.12)' : 'rgba(40, 32, 20, 0.08)',
    '--page-margin-top': `${(trim.margins.top / trim.width) * 100}cqw`,
    '--page-margin-bottom': `${(trim.margins.bottom / trim.width) * 100}cqw`,
    '--page-margin-inside': `${(trim.margins.inside / trim.width) * 100}cqw`,
    '--page-margin-outside': `${(trim.margins.outside / trim.width) * 100}cqw`,
    '--page-body-font-size': `calc(100cqw * ${bodyFontRatio})`,
  } as React.CSSProperties;

  const tool = (title: string, active: boolean, run: () => void, Icon: React.ElementType, disabled = false) => (
    <button type="button" title={title} aria-label={title} aria-pressed={active} disabled={disabled} onClick={run} className="ls-icon-btn h-8 w-8 shrink-0">
      <Icon className="h-[17px] w-[17px]" strokeWidth={1.8} />
    </button>
  );
  const divider = <span className="mx-1.5 h-5 w-px shrink-0 bg-line" aria-hidden="true" />;

  const setBlock = (id: (typeof BLOCK_STYLES)[number]['id']) => {
    const chain = editor.chain().focus();
    if (id === 'paragraph') chain.setParagraph().run();
    else chain.toggleHeading({ level: Number(id.slice(1)) as 1 | 2 | 3 }).run();
    setStyleMenu(false);
  };

  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden bg-[var(--ls-canvas)]">
      {!focusMode && (
        <div className="flex h-auto min-h-12 shrink-0 flex-wrap items-center gap-1 border-b border-line px-3 py-1">
          <button type="button" onClick={toggleLeftSidebar} className="ls-icon-btn h-8 w-8 shrink-0" title={leftSidebarOpen ? 'Hide Navigation' : 'Show Navigation'} aria-label={leftSidebarOpen ? 'Hide Navigation' : 'Show Navigation'}>
            {leftSidebarOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
          </button>
          {divider}
          <div className="relative shrink-0">
            <button type="button" onClick={(e) => { e.stopPropagation(); setStyleMenu((open) => !open); }} aria-haspopup="menu" aria-expanded={styleMenu} title="Text style" aria-label="Text style" className="flex h-8 w-[118px] items-center justify-between rounded-md border border-line-strong px-2.5 text-[12.5px] text-ink hover:bg-hover">
              <span>{block.label}</span>
              <ChevronDown className="h-3.5 w-3.5 text-faint" />
            </button>
            {styleMenu && (
              <div role="menu" onClick={(e) => e.stopPropagation()} className="ls-modal absolute left-0 top-9 z-30 w-40 p-1">
                {BLOCK_STYLES.map((style) => (
                  <button key={style.id} type="button" role="menuitemradio" aria-checked={block.id === style.id} title={style.label} onClick={() => setBlock(style.id)} className={`flex w-full items-center rounded-md px-2.5 py-1.5 text-left hover:bg-hover ${block.id === style.id ? 'text-accent-ink' : 'text-ink'} ${style.id === 'h1' ? 'text-base font-semibold' : style.id === 'h2' ? 'text-[14px] font-semibold' : style.id === 'h3' ? 'text-[13px] font-semibold' : 'text-[12.5px]'}`}>
                    {style.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {divider}
          <div className="relative shrink-0">
            <button type="button" onClick={(e) => { e.stopPropagation(); setPaperMenuOpen((open) => !open); }} className="flex h-8 items-center gap-2 rounded-md border border-line-strong px-2.5 text-[12.5px] text-ink hover:bg-hover" title="Paper theme" aria-label="Paper theme">
              <span className="inline-block h-2.5 w-2.5 rounded-full border border-current/80" style={{ background: paperTheme.paper, color: paperTheme.text }} />
              <span>Paper</span>
            </button>
            {paperMenuOpen && (
              <div role="menu" onClick={(e) => e.stopPropagation()} className="ls-modal absolute left-0 top-9 z-30 w-[310px] p-2">
                <div className="grid grid-cols-2 gap-2">
                  {PAPER_THEMES.map((theme) => {
                    const active = (bookFormat?.paperThemeId ?? 'classic-white') === theme.id;
                    return (
                      <button key={theme.id} type="button" role="menuitemradio" aria-checked={active} onClick={() => { setPaperMenuOpen(false); void updateBookFormat({ paperThemeId: theme.id }); }} className={`rounded-lg border p-1.5 text-left transition ${active ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover'}`}>
                        <div className="mb-2 h-16 rounded-md border border-current/25" style={{ background: theme.paper, borderColor: theme.pageEdge, color: theme.text }}>
                          <div className="flex h-full flex-col justify-center px-2 text-[9px] leading-tight">
                            <span className="font-semibold uppercase tracking-[0.12em]">Chapter 1</span>
                            <span className="mt-1 text-[10px] opacity-80">Sample text</span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11.5px] font-medium text-ink">{theme.name}</span>
                          {active && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 flex justify-end">
                  <button type="button" onClick={() => { setPaperMenuOpen(false); void updateBookFormat({ paperThemeId: 'classic-white' }); }} className="ls-btn ls-btn-ghost ls-btn-sm">Reset</button>
                </div>
              </div>
            )}
          </div>
          {divider}
          <div className="ls-no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto">
            {tool('Bold (Ctrl+B)', editor.isActive('bold'), () => editor.chain().focus().toggleBold().run(), Bold)}
            {tool('Italic (Ctrl+I)', editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run(), Italic)}
            {tool('Underline (Ctrl+U)', editor.isActive('underline'), () => editor.chain().focus().toggleUnderline().run(), UnderlineIcon)}
            {tool('Strikethrough', editor.isActive('strike'), () => editor.chain().focus().toggleStrike().run(), Strikethrough)}
            {divider}
            {tool('Bullet List', editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run(), List)}
            {tool('Numbered List', editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run(), ListOrdered)}
            {divider}
            {tool('Blockquote', editor.isActive('blockquote'), () => editor.chain().focus().toggleBlockquote().run(), Quote)}
            {tool('Scene Break', false, () => editor.chain().focus().setHorizontalRule().run(), SeparatorHorizontal)}
            {divider}
            {tool('Align Left', editor.isActive({ textAlign: 'left' }), () => editor.chain().focus().setTextAlign('left').run(), AlignLeft)}
            {tool('Align Center', editor.isActive({ textAlign: 'center' }), () => editor.chain().focus().setTextAlign('center').run(), AlignCenter)}
            {tool('Align Right', editor.isActive({ textAlign: 'right' }), () => editor.chain().focus().setTextAlign('right').run(), AlignRight)}
            {tool('Justify', editor.isActive({ textAlign: 'justify' }), () => editor.chain().focus().setTextAlign('justify').run(), AlignJustify)}
            {divider}
            {tool('Undo (Ctrl+Z)', false, () => editor.chain().focus().undo().run(), Undo2, !editor.can().undo())}
            {tool('Redo (Ctrl+Y)', false, () => editor.chain().focus().redo().run(), Redo2, !editor.can().redo())}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 pl-2">
            {tool('Find and Replace', isFindOpen, () => setIsFindOpen(!isFindOpen), Search)}
            <button type="button" onClick={toggleFocusMode} className="ls-btn ls-btn-sm ml-1 h-8 px-3.5" title="Distraction-free writing">
              Focus
            </button>
            <button type="button" onClick={toggleRightSidebar} className="ls-icon-btn h-8 w-8" title={rightSidebarOpen ? 'Hide Notes & Context' : 'Show Notes & Context'} aria-label={rightSidebarOpen ? 'Hide Notes & Context' : 'Show Notes & Context'}>
              {rightSidebarOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}

      {isFindOpen && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-line bg-panel px-4 py-2 text-xs">
          <input ref={findInputRef} type="text" placeholder="Find text..." value={findText} onChange={(e) => setFindText(e.target.value)} className="ls-input h-8 w-48" />
          <input ref={replaceInputRef} type="text" placeholder="Replace with..." value={replaceText} onChange={(e) => setReplaceText(e.target.value)} className="ls-input h-8 w-48" />
          <label className="flex cursor-pointer items-center gap-1.5 text-muted">
            <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
            <span>Match case</span>
          </label>
          <button type="button" onClick={handleFindReplace} className="ls-btn ls-btn-primary ls-btn-sm">Replace All</button>
          {replaceResult && <span data-testid="replace-result" className="text-muted">{replaceResult}</span>}
          <button type="button" onClick={() => setIsFindOpen(false)} className="ls-icon-btn ml-auto h-7 w-7" aria-label="Close find and replace">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto bg-[radial-gradient(circle_at_top,_rgba(125,103,215,0.08),_transparent_38%)] px-3 py-6 md:px-6">
        <div className="manuscript-page-frame mx-auto flex justify-center" style={{ width: `min(100%, ${pageWidth}px)` }}>
          <div
            className="manuscript-sheet"
            style={{
              ...paperThemeStyle,
              width: '100%',
              aspectRatio: `${trim.width} / ${trim.height}`,
            }}
          >
            <div
              className="manuscript-page-header"
              data-heading-rule={bookFormat?.headingRule ?? false}
              style={{ textAlign: headingAlign, fontFamily: headingFont }}
            >
              {label && <p className="manuscript-page-label">{label}</p>}
              {renaming ? (
                <input
                  aria-label="Chapter title"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => void commitRename()}
                  onKeyDown={(e) => { if (e.key === 'Enter') void commitRename(); if (e.key === 'Escape') { setTitleDraft(activeSection.title); setRenaming(false); } }}
                  className="manuscript-page-title-input"
                  autoFocus
                />
              ) : (
                <h1
                  onDoubleClick={() => { setTitleDraft(activeSection.title); setRenaming(true); }}
                  title="Double-click to rename"
                  className="manuscript-page-title"
                  style={{
                    textTransform: bookFormat?.headingUppercase ? 'uppercase' : 'none',
                    letterSpacing: bookFormat?.headingUppercase ? '0.06em' : undefined,
                  }}
                >
                  {activeSection.type === 'chapter' && isDefaultTitle(activeSection.title) && bookFormat
                    ? chapterHeading(activeSection, chapterNo, bookFormat).label || activeSection.title
                    : activeSection.title}
                </h1>
              )}
            </div>
            <div
              className="manuscript-page-body"
              data-paragraph-style={bookFormat?.paragraphStyle ?? 'spaced'}
              style={{
                fontFamily: bodyFont,
                fontSize: 'var(--page-body-font-size)',
                lineHeight: bookFormat?.lineSpacing ?? settings.editorLineHeight,
                color: paperTheme.text,
              }}
            >
              <EditorContent editor={editor} />
            </div>
          </div>
        </div>
      </div>

      <footer className="flex h-10 shrink-0 items-center justify-between border-t border-line px-5 text-xs text-muted">
        <div className="flex items-center gap-4">
          {isSaving === 'error' ? (
            <span className="flex items-center gap-1.5 text-danger"><span className="h-2 w-2 rounded-full bg-danger" />Save failed — retrying</span>
          ) : isSaving === 'saving' ? (
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 animate-pulse rounded-full bg-accent" />Saving…</span>
          ) : isSaving === 'saved' ? (
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-success" />Autosaved {relativeTime(lastSavedAt, now)}</span>
          ) : (
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-faint" />All changes saved</span>
          )}
          <SprintStatus />
        </div>
        <div className="flex items-center gap-5">
          <span className="tabular-nums">{wordCount.toLocaleString()} words</span>
          <span className="tabular-nums">{charCount.toLocaleString()} characters</span>
          <button type="button" onClick={() => void saveCurrentSection()} className="ls-icon-btn h-7 w-7" title="Manual Save (Ctrl+S)" aria-label="Save">
            <Save className="h-3.5 w-3.5" />
          </button>
          {focusMode && (
            <button type="button" onClick={toggleFocusMode} className="ls-btn ls-btn-primary ls-btn-sm">Exit Focus Mode</button>
          )}
        </div>
      </footer>
    </div>
  );
};
