import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';

export interface TextMatch {
  from: number;
  to: number;
}

// Non-text inline content (a line break) maps to this so a match cannot span it.
const OBJECT_PLACEHOLDER = '￼';

/** Finds matches in the document's text only; markup and attributes are never searched. */
export function findTextMatches(doc: PMNode, query: string, matchCase: boolean): TextMatch[] {
  if (!query) return [];
  const needle = matchCase ? query : query.toLowerCase();
  const matches: TextMatch[] = [];

  doc.descendants((block, blockPos) => {
    if (!block.isTextblock) return true;

    const positions: number[] = [];
    let text = '';
    block.forEach((child, offset) => {
      const start = blockPos + 1 + offset;
      if (child.isText) {
        const value = child.text ?? '';
        for (let i = 0; i < value.length; i++) positions.push(start + i);
        text += value;
      } else {
        positions.push(start);
        text += OBJECT_PLACEHOLDER;
      }
    });

    const haystack = matchCase ? text : text.toLowerCase();
    let index = haystack.indexOf(needle);
    while (index !== -1) {
      const last = index + needle.length - 1;
      matches.push({ from: positions[index], to: positions[last] + 1 });
      index = haystack.indexOf(needle, index + needle.length);
    }
    return false;
  });

  return matches;
}

/**
 * Builds one undoable transaction replacing every match. Replacement text takes
 * the formatting of the first matched character.
 */
export function buildReplaceAll(
  state: EditorState,
  query: string,
  replacement: string,
  matchCase: boolean
): { tr: Transaction; count: number } {
  const tr = state.tr;
  const matches = findTextMatches(state.doc, query, matchCase);

  // Applied last to first so earlier positions stay valid.
  for (let i = matches.length - 1; i >= 0; i--) {
    const { from, to } = matches[i];
    if (replacement) {
      const marks = state.doc.resolve(from + 1).marks();
      tr.replaceWith(from, to, state.schema.text(replacement, marks));
    } else {
      tr.delete(from, to);
    }
  }
  return { tr, count: matches.length };
}
