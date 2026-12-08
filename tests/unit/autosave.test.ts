import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Autosave, JournalAutosave, PendingEdit, PendingJournalEdit } from '../../src/services/autosave';

const edit = (sectionId: string, content: string): PendingEdit => ({ bookId: 'b', sectionId, content });

function setup(persist: (e: PendingEdit) => Promise<void>) {
  const onFailed = vi.fn();
  const onSaved = vi.fn();
  return { autosave: new Autosave({ persist, delayMs: () => 2000, onSaved, onFailed }), onFailed, onSaved };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Autosave', () => {
  it('flush writes immediately without waiting for the debounce', async () => {
    const written: string[] = [];
    const { autosave } = setup(async (e) => void written.push(e.content));
    autosave.edit(edit('a', 'text'));
    expect(await autosave.flush()).toBe(true);
    expect(written).toEqual(['text']);
    expect(autosave.hasPending).toBe(false);
  });

  it('still saves after the debounce when idle', async () => {
    const written: string[] = [];
    const { autosave } = setup(async (e) => void written.push(e.content));
    autosave.edit(edit('a', 'one'));
    autosave.edit(edit('a', 'two'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(written).toEqual(['two']);
  });

  it('persists the latest recovery snapshot during uninterrupted typing', async () => {
    const written: string[] = [];
    const autosave = new Autosave({
      persist: async (e) => void written.push(e.content),
      delayMs: () => 150,
      maxWaitMs: () => 750,
      onSaved: vi.fn(),
      onFailed: vi.fn(),
    });
    for (let i = 0; i < 7; i++) {
      autosave.edit(edit('a', `version-${i}`));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(written).toEqual([]);
    await vi.advanceTimersByTimeAsync(50);
    expect(written).toEqual(['version-6']);
  });

  it('keeps the edit and reports false when the write fails', async () => {
    let healthy = false;
    const written: string[] = [];
    const { autosave, onFailed } = setup(async (e) => {
      if (!healthy) throw new Error('disk full');
      written.push(e.content);
    });
    autosave.edit(edit('a', 'precious'));
    expect(await autosave.flush()).toBe(false);
    expect(onFailed).toHaveBeenCalledOnce();
    expect(autosave.hasPending).toBe(true);

    healthy = true;
    expect(await autosave.flush()).toBe(true);
    expect(written).toEqual(['precious']);
  });

  it('retries a failed save on its own', async () => {
    let failures = 1;
    const written: string[] = [];
    const { autosave } = setup(async (e) => {
      if (failures-- > 0) throw new Error('busy');
      written.push(e.content);
    });
    autosave.edit(edit('a', 'text'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(written).toEqual([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(written).toEqual(['text']);
  });

  it('does not let an old failed write replace newer typing', async () => {
    let release: (v?: unknown) => void = () => undefined;
    let first = true;
    const written: string[] = [];
    const { autosave } = setup(async (e) => {
      if (first) {
        first = false;
        await new Promise((r) => (release = r));
        throw new Error('failed');
      }
      written.push(e.content);
    });
    autosave.edit(edit('a', 'old'));
    const flushing = autosave.flush();
    await vi.advanceTimersByTimeAsync(0);
    autosave.edit(edit('a', 'new'));
    release();
    expect(await flushing).toBe(false);
    expect(await autosave.flush()).toBe(true);
    expect(written).toEqual(['new']);
  });

  it('runs one write at a time and includes text typed during a write', async () => {
    let active = 0;
    let maxActive = 0;
    const written: string[] = [];
    const { autosave } = setup(async (e) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      written.push(e.content);
      active--;
    });
    autosave.edit(edit('a', 'first'));
    const flushing = autosave.flush();
    autosave.edit(edit('a', 'second'));
    expect(await flushing).toBe(true);
    expect(maxActive).toBe(1);
    expect(written.at(-1)).toBe('second');
  });
});

describe('JournalAutosave', () => {
  const journalEdit = (content: string): PendingJournalEdit => ({ id: 'entry-1', entry_date: '2026-12-06', title: 'Today', content });

  it('coalesces rapid edits and flushes the latest entry', async () => {
    const written: string[] = [];
    const onSaved = vi.fn();
    const autosave = new JournalAutosave({ persist: async (entry) => { written.push(entry.content); }, onSaved, onFailed: vi.fn() });
    autosave.edit(journalEdit('first'));
    autosave.edit(journalEdit('latest'));
    expect(await autosave.flush()).toBe(true);
    expect(written).toEqual(['latest']);
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it('keeps failed entries queued until the next successful flush', async () => {
    let fail = true;
    const written: string[] = [];
    const onFailed = vi.fn();
    const autosave = new JournalAutosave({
      persist: async (entry) => { if (fail) throw new Error('disk busy'); written.push(entry.content); },
      onSaved: vi.fn(),
      onFailed,
    });
    autosave.edit(journalEdit('keep this'));
    expect(await autosave.flush()).toBe(false);
    expect(onFailed).toHaveBeenCalledOnce();
    fail = false;
    expect(await autosave.flush()).toBe(true);
    expect(written).toEqual(['keep this']);
  });
});
