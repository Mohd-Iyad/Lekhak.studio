import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { buildReplaceAll, findTextMatches } from '../../src/features/editor/findReplace';

const schema = getSchema([StarterKit]);

const text = (value: string, ...marks: string[]) => ({ type: 'text', text: value, marks: marks.length ? marks.map((type) => ({ type })) : undefined });
const para = (...content: unknown[]) => ({ type: 'paragraph', content });
const stateOf = (...content: unknown[]) => EditorState.create({ schema, doc: PMNode.fromJSON(schema, { type: 'doc', content }) });

function replaced(state: EditorState, find: string, to: string, matchCase = false) {
  const { tr, count } = buildReplaceAll(state, find, to, matchCase);
  return { count, json: tr.doc.toJSON() as { content: Array<{ type: string; content?: Array<{ text?: string; marks?: unknown[] }> }> } };
}

describe('Replace All', () => {
  it('replaces the letter p without touching paragraph structure', () => {
    const { count, json } = replaced(stateOf(para(text('pepper')), para(text('Second paragraph.'))), 'p', 'Q');
    expect(count).toBe(5);
    expect(json.content.map((n) => n.type)).toEqual(['paragraph', 'paragraph']);
    expect(json.content[0].content![0].text).toBe('QeQQer');
    expect(json.content[1].content![0].text).toBe('Second QaragraQh.');
  });

  it('never matches words that appear only in markup', () => {
    const state = stateOf({ type: 'bulletList', content: [{ type: 'listItem', content: [para(text('hello'))] }] }, para(text('world', 'bold')));
    for (const term of ['strong', 'bulletList', 'listItem', 'class', 'paragraph', '<p>', 'ul', 'li']) {
      expect(findTextMatches(state.doc, term, false), term).toEqual([]);
    }
  });

  it('keeps bold and italic on replaced text', () => {
    const { json } = replaced(stateOf(para(text('plain '), text('target', 'bold'), text(' end'))), 'target', 'done');
    const runs = json.content[0].content!;
    expect(runs.map((r) => r.text)).toEqual(['plain ', 'done', ' end']);
    expect(runs[1].marks).toEqual([{ type: 'bold' }]);
  });

  it('finds a match that spans formatting changes', () => {
    const { count, json } = replaced(stateOf(para(text('un'), text('believ', 'bold'), text('able'))), 'unbelievable', 'fine');
    expect(count).toBe(1);
    expect(json.content[0].content!.map((r) => r.text).join('')).toBe('fine');
  });

  it('keeps headings and lists as they were', () => {
    const { json } = replaced(
      stateOf(
        { type: 'heading', attrs: { level: 2 }, content: [text('cat title')] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('a cat'))] }] }
      ),
      'cat',
      'dog'
    );
    expect(json.content.map((n) => n.type)).toEqual(['heading', 'bulletList']);
    expect(JSON.stringify(json)).toContain('dog title');
    expect(JSON.stringify(json)).toContain('a dog');
  });

  it('treats special characters literally', () => {
    const { count } = replaced(stateOf(para(text('a < b & <p> .* (x)'))), '<p>', 'tag');
    expect(count).toBe(1);
    expect(findTextMatches(stateOf(para(text('abc'))).doc, '.*', false)).toEqual([]);
  });

  it('honours match case', () => {
    const state = stateOf(para(text('Cat cat CAT')));
    expect(replaced(state, 'cat', 'x', true).count).toBe(1);
    expect(replaced(state, 'cat', 'x', false).count).toBe(3);
  });

  it('can delete matches', () => {
    const { json } = replaced(stateOf(para(text('remove this word'))), ' this', '');
    expect(json.content[0].content![0].text).toBe('remove word');
  });

  it('does not match across a line break', () => {
    const state = stateOf(para(text('foo'), { type: 'hardBreak' }, text('bar')));
    expect(findTextMatches(state.doc, 'foobar', false)).toEqual([]);
  });

  it('handles replacement text that contains the search term', () => {
    const { count, json } = replaced(stateOf(para(text('a a'))), 'a', 'aa');
    expect(count).toBe(2);
    expect(json.content[0].content![0].text).toBe('aa aa');
  });

  it('changes nothing when there is no match', () => {
    const state = stateOf(para(text('hello')));
    const { tr, count } = buildReplaceAll(state, 'zzz', 'y', false);
    expect(count).toBe(0);
    expect(tr.docChanged).toBe(false);
  });
});
