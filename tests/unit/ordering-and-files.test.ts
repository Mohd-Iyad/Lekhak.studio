import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { manuscriptOrder, sectionsForExport } from '../../src/services/manuscriptOrder';
import { writeAndVerify } from '../../src/services/exportFile';
import type { Section } from '../../src/types';

let tick = 0;
const s = (id: string, type: Section['type'], parent: string | null, sort: number): Section => ({
  id,
  book_id: 'b',
  parent_id: parent,
  type,
  title: id,
  content: '',
  word_count: 0,
  sort_order: sort,
  is_collapsed: false,
  created_at: `2026-01-01T00:00:${String(tick++).padStart(2, '0')}.000Z`,
  updated_at: '',
});

describe('manuscript order', () => {
  const rows = [
    s('back', 'back_matter', null, 0),
    s('p2', 'part', null, 5),
    s('c3', 'chapter', 'p2', 1),
    s('late', 'chapter', 'p1', 9),
    s('p1', 'part', null, 1),
    s('c1', 'chapter', 'p1', 2),
    s('scene2', 'scene', 'c1', 8),
    s('scene1', 'scene', 'c1', 3),
    s('front', 'front_matter', null, 99),
  ];

  it('reads front matter, parts with their children, then back matter', () => {
    expect(manuscriptOrder(rows).map((r) => r.id)).toEqual(['front', 'p1', 'c1', 'scene1', 'scene2', 'late', 'p2', 'c3', 'back']);
  });

  it('does not lose a section whose parent is missing', () => {
    expect(manuscriptOrder([s('orphan', 'chapter', 'gone', 0)]).map((r) => r.id)).toEqual(['orphan']);
  });

  it('breaks sort ties by creation time', () => {
    expect(manuscriptOrder([s('a', 'chapter', null, 1), s('b', 'chapter', null, 1)]).map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('includes everything inside a chosen part', () => {
    expect(sectionsForExport(rows, ['p1']).map((r) => r.id)).toEqual(['p1', 'c1', 'scene1', 'scene2', 'late']);
  });

  it('includes the scenes of a chosen chapter', () => {
    expect(sectionsForExport(rows, ['c1']).map((r) => r.id)).toEqual(['c1', 'scene1', 'scene2']);
  });

  it('exports everything when nothing is selected', () => {
    expect(sectionsForExport(rows)).toHaveLength(rows.length);
  });
});

describe('writing an export file', () => {
  const data = new Uint8Array([1, 2, 3]);

  it('resolves when the file on disk matches', async () => {
    await expect(writeAndVerify('x.pdf', data, { writeFile: async () => undefined, readFile: async () => data })).resolves.toBeUndefined();
  });

  it('reports a permission failure instead of claiming success', async () => {
    const fs = { writeFile: vi.fn().mockRejectedValue('forbidden path'), readFile: vi.fn() };
    await expect(writeAndVerify('C:/x.pdf', data, fs)).rejects.toThrow(/could not be written.*forbidden path/);
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it('reports a file that cannot be read back', async () => {
    await expect(writeAndVerify('x', data, { writeFile: async () => undefined, readFile: () => Promise.reject('gone') })).rejects.toThrow(/could not be checked/);
  });

  it('rejects a truncated file', async () => {
    await expect(writeAndVerify('x', data, { writeFile: async () => undefined, readFile: async () => data.slice(0, 2) })).rejects.toThrow(/does not match/);
  });

  it('rejects a file with different bytes', async () => {
    await expect(writeAndVerify('x', data, { writeFile: async () => undefined, readFile: async () => new Uint8Array([1, 2, 9]) })).rejects.toThrow(/does not match/);
  });

  it('refuses to write an empty document', async () => {
    await expect(writeAndVerify('x', new Uint8Array(), { writeFile: vi.fn(), readFile: vi.fn() })).rejects.toThrow(/empty/);
  });
});

describe('filesystem permissions and offline policy', () => {
  const capability = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8')) as { permissions: unknown[] };
  const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));

  it('grants the database write that the release build needs', () => {
    expect(capability.permissions).toContain('sql:allow-execute');
    expect(capability.permissions).toContain('sql:default');
  });

  it('allows file writes without granting any standing filesystem scope', () => {
    expect(capability.permissions).toContain('fs:allow-write-file');
    expect(capability.permissions.every((p) => typeof p === 'string')).toBe(true);
    const fsPermissions = (capability.permissions as string[]).filter((p) => p.startsWith('fs:'));
    expect(fsPermissions.sort()).toEqual(['fs:allow-read-file', 'fs:allow-write-file']);
  });

  it('grants nothing that reaches the network or launches programs', () => {
    expect((capability.permissions as string[]).some((p) => /^(http|shell|opener|websocket|upload|updater):/.test(p))).toBe(false);
  });

  it('has a restrictive content security policy with no remote origins', () => {
    const csp: string = config.app.security.csp;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    const origins = csp.match(/https?:\/\/[^\s;]+/g) ?? [];
    expect(origins).toEqual(['http://ipc.localhost']);
  });

  it('uses one database name in the frontend and the backend', () => {
    expect(readFileSync('src/brand.ts', 'utf8')).toContain("DB_URL = 'sqlite:lekhakstudio.db'");
    expect(readFileSync('src-tauri/src/lib.rs', 'utf8')).toContain('DB_URL: &str = "sqlite:lekhakstudio.db"');
  });

  it('names the product consistently', () => {
    expect(config.productName).toBe('lekhak.studio');
    expect(config.mainBinaryName).toBe('lekhakstudio');
    expect(config.identifier).toBe('com.lekhakstudio.app');
    expect(config.app.windows[0].title).toBe('lekhak.studio');
    expect(config.bundle.publisher).toBe('iyadlabs');
    expect(config.bundle.copyright).toContain('iyadlabs');
  });

  it('loads nothing from the internet at build time', () => {
    expect(readFileSync('index.html', 'utf8')).not.toMatch(/https?:\/\//);
    expect(readFileSync('src/index.css', 'utf8')).not.toMatch(/https?:\/\/|@import url/);
  });
});
