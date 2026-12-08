export interface PendingEdit {
  bookId: string;
  sectionId: string;
  content: string;
  baseUpdatedAt?: string;
}

export interface AutosaveHooks {
  persist: (edit: PendingEdit) => Promise<void>;
  delayMs: () => number;
  maxWaitMs?: () => number | null;
  onSaved: () => void;
  onFailed: (error: unknown) => void;
}

const RETRY_AFTER_FAILURE_MS = 5000;

/**
 * Holds unsaved edits until they are confirmed written. Writes run one at a
 * time, and an edit stays queued until its write succeeds, so a failed save
 * never loses text. The debounce is only the idle path: `flush` writes now.
 */
export class Autosave {
  private readonly pending = new Map<string, PendingEdit>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;
  private draining: Promise<boolean> | null = null;

  constructor(private readonly hooks: AutosaveHooks) {}

  get hasPending(): boolean {
    return this.pending.size > 0;
  }

  edit(edit: PendingEdit): void {
    this.pending.set(edit.sectionId, edit);
    const maxWait = this.hooks.maxWaitMs?.();
    if (!this.maxTimer && maxWait && maxWait > 0) {
      this.maxTimer = setTimeout(() => {
        this.maxTimer = null;
        void this.flush();
      }, maxWait);
    }
    this.schedule(this.hooks.delayMs());
  }

  /** Resolves true only once every queued edit has been written. */
  async flush(): Promise<boolean> {
    this.clearTimer();
    this.clearMaxTimer();
    for (;;) {
      if (!this.draining) {
        if (this.pending.size === 0) {
          this.clearTimer();
          this.clearMaxTimer();
          return true;
        }
        this.draining = this.drain().finally(() => {
          this.draining = null;
        });
      }
      if (!(await this.draining)) return false;
    }
  }

  private schedule(delay: number): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private clearMaxTimer(): void {
    if (this.maxTimer) clearTimeout(this.maxTimer);
    this.maxTimer = null;
  }

  private async drain(): Promise<boolean> {
    for (const [sectionId, edit] of this.pending) {
      this.pending.delete(sectionId);
      try {
        await this.hooks.persist(edit);
      } catch (error) {
        // A newer edit typed during the failed write takes priority over this one.
        if (!this.pending.has(sectionId)) this.pending.set(sectionId, edit);
        this.hooks.onFailed(error);
        this.clearMaxTimer();
        this.schedule(RETRY_AFTER_FAILURE_MS);
        return false;
      }
    }
    if (this.pending.size === 0) this.hooks.onSaved();
    return true;
  }
}

export interface PendingJournalEdit {
  id: string;
  entry_date: string;
  title: string;
  content: string;
}

export interface JournalAutosaveHooks {
  persist: (edit: PendingJournalEdit) => Promise<void>;
  onSaved: () => void;
  onFailed: (error: unknown) => void;
}

/** Debounced journal writes, kept queued until SQLite confirms each save. */
export class JournalAutosave {
  private readonly pending = new Map<string, PendingJournalEdit>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private draining: Promise<boolean> | null = null;

  constructor(private readonly hooks: JournalAutosaveHooks, private readonly delayMs = 2000) {}

  edit(edit: PendingJournalEdit): void {
    this.pending.set(edit.id, edit);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, this.delayMs);
  }

  async flush(): Promise<boolean> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (;;) {
      if (!this.draining) {
        if (this.pending.size === 0) return true;
        this.draining = this.drain().finally(() => { this.draining = null; });
      }
      if (!(await this.draining)) return false;
    }
  }

  private async drain(): Promise<boolean> {
    for (const [id, edit] of this.pending) {
      this.pending.delete(id);
      try {
        await this.hooks.persist(edit);
      } catch (error) {
        if (!this.pending.has(id)) this.pending.set(id, edit);
        this.hooks.onFailed(error);
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, 5000);
        return false;
      }
    }
    if (this.pending.size === 0) this.hooks.onSaved();
    return true;
  }
}
