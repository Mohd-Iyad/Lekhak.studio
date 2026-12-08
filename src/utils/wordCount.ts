interface ContentNode {
  type?: string;
  text?: string;
  content?: ContentNode[];
}

// Text runs inside a paragraph join with no separator, so a word that is partly
// bold is still one word. Every non-text node ends with a separator.
function collect(node: ContentNode, out: string[]): void {
  if (node.type === 'text') {
    out.push(node.text ?? '');
    return;
  }
  for (const child of node.content ?? []) collect(child, out);
  out.push(' ');
}

/** Counts words in stored Tiptap JSON, matching the editor's live counter. */
export function countWords(contentJson: string): number {
  if (!contentJson) return 0;
  const parts: string[] = [];
  try {
    collect(JSON.parse(contentJson) as ContentNode, parts);
  } catch {
    parts.push(contentJson);
  }
  const text = parts.join('').trim();
  return text ? text.split(/\s+/).length : 0;
}
