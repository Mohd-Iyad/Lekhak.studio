import { BookFormat, Section } from '../types';
import {
  FONT_STACK,
  chapterHeading,
  chapterNumbers,
  matterTemplate,
  partNumbers,
  formatNumber,
} from './bookFormat';
import { sectionsForExport } from './manuscriptOrder';

/**
 * Renders a manuscript as themed XHTML. The same markup drives the in-app
 * book previewer and EPUB export, so what the writer previews is what ships.
 * Every piece of text is escaped; only whitelisted tags and attributes are produced.
 */

interface TiptapNode {
  type?: string;
  text?: string;
  marks?: Array<{ type: string }>;
  content?: TiptapNode[];
  attrs?: Record<string, unknown>;
}

export interface RenderedSection {
  /** Stable id usable as a file name and anchor. */
  id: string;
  sectionId: string;
  kind: Section['type'];
  /** Text for a table of contents; empty for untitled matter such as a copyright page. */
  tocTitle: string;
  html: string;
}

const ALIGNMENTS = new Set(['left', 'center', 'right', 'justify']);

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inline(nodes: TiptapNode[] | undefined): string {
  let out = '';
  for (const node of nodes ?? []) {
    if (node.type === 'hardBreak') {
      out += '<br/>';
      continue;
    }
    if (node.type !== 'text' || !node.text) continue;
    let html = escapeHtml(node.text);
    for (const mark of node.marks ?? []) {
      if (mark.type === 'bold') html = `<strong>${html}</strong>`;
      else if (mark.type === 'italic') html = `<em>${html}</em>`;
      else if (mark.type === 'underline') html = `<span class="u">${html}</span>`;
      else if (mark.type === 'strike') html = `<s>${html}</s>`;
      else if (mark.type === 'code') html = `<code>${html}</code>`;
    }
    out += html;
  }
  return out;
}

function alignAttr(node: TiptapNode): string {
  const align = node.attrs?.textAlign;
  return typeof align === 'string' && ALIGNMENTS.has(align) && align !== 'left' ? ` style="text-align:${align}"` : '';
}

class BodyRenderer {
  /** The next paragraph opens the text (after a heading or scene break) and gets no indent. */
  private opening = true;
  private chapterOpening = false;

  constructor(private readonly format: BookFormat | undefined) {}

  startChapter(): void {
    this.opening = true;
    this.chapterOpening = true;
  }

  startText(): void {
    this.opening = true;
    this.chapterOpening = false;
  }

  blocks(nodes: TiptapNode[] | undefined): string {
    return (nodes ?? []).map((node) => this.block(node)).join('');
  }

  private block(node: TiptapNode): string {
    switch (node.type) {
      case 'paragraph': {
        const body = inline(node.content);
        if (!body) return '<p class="blank">&#160;</p>';
        const classes: string[] = [];
        if (this.opening) {
          classes.push('first');
          if (this.chapterOpening && this.format?.dropCap) classes.push('dropcap');
          if (this.chapterOpening && this.format?.leadInSmallCaps) classes.push('leadin');
        }
        this.opening = false;
        this.chapterOpening = false;
        return `<p${classes.length ? ` class="${classes.join(' ')}"` : ''}${alignAttr(node)}>${body}</p>`;
      }
      case 'heading': {
        const level = Math.min(4, Math.max(2, Number(node.attrs?.level ?? 1) + 1));
        this.opening = true;
        return `<h${level}${alignAttr(node)}>${inline(node.content)}</h${level}>`;
      }
      case 'blockquote':
        return `<blockquote>${this.blocks(node.content)}</blockquote>`;
      case 'bulletList':
        return `<ul>${(node.content ?? []).map((item) => `<li>${this.blocks(item.content)}</li>`).join('')}</ul>`;
      case 'orderedList':
        return `<ol>${(node.content ?? []).map((item) => `<li>${this.blocks(item.content)}</li>`).join('')}</ol>`;
      case 'horizontalRule':
        this.opening = true;
        return `<p class="scene-break">${escapeHtml(this.format?.sceneBreak ?? '* * *')}</p>`;
      case 'codeBlock':
        return `<pre>${escapeHtml((node.content ?? []).map((c) => c.text ?? '').join(''))}</pre>`;
      default:
        return this.blocks(node.content);
    }
  }
}

function parseDoc(json: string): TiptapNode[] {
  if (!json) return [];
  try {
    return (JSON.parse(json) as TiptapNode).content ?? [];
  } catch {
    return [{ type: 'paragraph', content: [{ type: 'text', text: json }] }];
  }
}

/** Renders every exported section in reading order. */
export function renderBook(sections: Section[], format: BookFormat | undefined, selectedIds?: string[]): RenderedSection[] {
  const chapterNo = chapterNumbers(sections);
  const partNo = partNumbers(sections);
  const renderer = new BodyRenderer(format);
  const out: RenderedSection[] = [];
  let counter = 0;

  for (const section of sectionsForExport(sections, selectedIds)) {
    const id = `s${String(++counter).padStart(3, '0')}`;
    const content = parseDoc(section.content);

    if (section.type === 'part') {
      const number = partNo.get(section.id);
      const label = number !== undefined && format && format.numberStyle !== 'none' ? `Part ${formatNumber(number, format.numberStyle === 'word' ? 'word' : 'roman')}` : '';
      const named = !/^part\s+\S+$/i.test(section.title.trim());
      const title = named || !label ? section.title : '';
      out.push({
        id, sectionId: section.id, kind: 'part', tocTitle: [label, title].filter(Boolean).join(': ') || section.title,
        html: `<section class="part" id="${id}"><div class="part-heading">${label ? `<p class="part-label">${escapeHtml(label)}</p>` : ''}${title ? `<h1 class="part-title">${escapeHtml(title)}</h1>` : ''}</div></section>`,
      });
      continue;
    }

    if (section.type === 'scene') {
      renderer.startText();
      out.push({
        id, sectionId: section.id, kind: 'scene', tocTitle: '',
        html: `<section class="scene" id="${id}"><p class="scene-break">${escapeHtml(format?.sceneBreak ?? '* * *')}</p>${renderer.blocks(content)}</section>`,
      });
      continue;
    }

    const matter = matterTemplate(section.matter_kind);
    if (matter?.untitled) {
      renderer.startText();
      out.push({
        id, sectionId: section.id, kind: section.type, tocTitle: '',
        html: `<section class="matter ${matter.kind.replace(/_/g, '-')}${matter.centered ? ' centered' : ''}" id="${id}">${renderer.blocks(content)}</section>`,
      });
      continue;
    }

    let headingHtml: string;
    let tocTitle: string;
    if (section.type === 'chapter' && format) {
      const { label, title } = chapterHeading(section, chapterNo.get(section.id), format);
      headingHtml = `<header class="chapter-heading">${label ? `<p class="chapter-label">${escapeHtml(label)}</p>` : ''}${title ? `<h1 class="chapter-title">${escapeHtml(title)}</h1>` : ''}${format.headingRule ? '<hr class="heading-rule"/>' : ''}</header>`;
      tocTitle = [label, title].filter(Boolean).join(': ') || section.title;
    } else {
      headingHtml = `<header class="chapter-heading"><h1 class="chapter-title">${escapeHtml(section.title)}</h1>${format?.headingRule ? '<hr class="heading-rule"/>' : ''}</header>`;
      tocTitle = section.title;
    }
    renderer.startChapter();
    out.push({
      id, sectionId: section.id, kind: section.type, tocTitle,
      html: `<section class="chapter${section.type === 'chapter' ? '' : ' matter'}" id="${id}">${headingHtml}${renderer.blocks(content)}</section>`,
    });
  }

  return out;
}

/** Stylesheet for a themed book. `scope` prefixes every rule so the previewer can sit inside the app. */
export function bookCss(format: BookFormat, scope = ''): string {
  const s = (selector: string) => selector.split(',').map((part) => `${scope} ${part.trim()}`.trim()).join(', ');
  const body = FONT_STACK[format.bodyFont];
  const heading = FONT_STACK[format.headingFont];
  const indent = format.paragraphStyle === 'indent';
  return [
    `${s('.book')} { font-family: ${body}; font-size: 1em; line-height: ${format.lineSpacing}; color: inherit; hyphens: auto; -webkit-hyphens: auto; }`,
    `${s('p')} { margin: 0 0 ${indent ? '0' : '0.8em'}; text-indent: ${indent ? '1.5em' : '0'}; text-align: justify; orphans: 2; widows: 2; }`,
    `${s('p.first, p.blank, p.scene-break, .matter p')} { text-indent: 0; }`,
    `${s('p.scene-break')} { text-align: center; margin: 1.1em 0; letter-spacing: 0.2em; }`,
    `${s('.chapter-heading')} { text-align: ${format.headingAlign}; margin: 3.2em 0 2.2em; font-family: ${heading}; }`,
    `${s('.chapter-label')} { margin: 0 0 0.5em; text-indent: 0; text-align: ${format.headingAlign}; font-size: 0.8em; letter-spacing: 0.16em; text-transform: uppercase; opacity: 0.75; }`,
    `${s('.chapter-title')} { margin: 0; font-size: 1.65em; font-weight: 700; line-height: 1.25; ${format.headingUppercase ? 'text-transform: uppercase; letter-spacing: 0.08em; font-size: 1.35em;' : ''} }`,
    `${s('.heading-rule')} { border: 0; border-top: 1px solid currentColor; opacity: 0.35; width: 3em; margin: 1.1em ${format.headingAlign === 'center' ? 'auto' : '0'} 0; }`,
    `${s('.part-heading')} { text-align: center; margin-top: 35%; font-family: ${heading}; }`,
    `${s('.part-label')} { text-indent: 0; text-align: center; font-size: 0.85em; letter-spacing: 0.2em; text-transform: uppercase; opacity: 0.75; }`,
    `${s('.part-title')} { font-size: 1.9em; margin: 0.3em 0 0; }`,
    `${s('h2, h3, h4')} { font-family: ${heading}; margin: 1.3em 0 0.5em; line-height: 1.3; }`,
    `${s('h2')} { font-size: 1.25em; } ${s('h3')} { font-size: 1.1em; } ${s('h4')} { font-size: 1em; }`,
    `${s('blockquote')} { margin: 1em 1.5em; font-style: italic; }`,
    `${s('ul, ol')} { margin: 0.6em 0 0.8em 1.6em; padding: 0; } ${s('li p')} { text-indent: 0; }`,
    `${s('.u')} { text-decoration: underline; }`,
    `${s('p.dropcap::first-letter')} { float: left; font-family: ${heading}; font-size: 3.3em; line-height: 0.82; padding: 0.06em 0.08em 0 0; font-weight: 700; }`,
    `${s('p.leadin::first-line')} { font-variant: small-caps; letter-spacing: 0.04em; }`,
    `${s('.matter.centered')} { text-align: center; padding-top: 30%; }`,
    `${s('.matter.copyright p')} { font-size: 0.78em; text-align: left; margin-bottom: 0.7em; }`,
    `${s('.title-page h2')} { font-family: ${heading}; font-size: 2em; margin: 0 0 0.4em; }`,
  ].join('\n');
}
