const SNAPSHOT_INTERVAL_MS = 10 * 60 * 1000;
const LARGE_REMOVAL_WORDS = 100;

/**
 * Decides whether to keep the text about to be overwritten: the first save of a
 * session, every ten minutes while writing, and before any large removal.
 */
export function shouldSnapshot(lastSnapshotMs: number | undefined, nowMs: number, wordsBefore: number, wordsAfter: number): boolean {
  if (wordsBefore === 0) return false;
  if (lastSnapshotMs === undefined) return true;
  if (wordsBefore - wordsAfter >= LARGE_REMOVAL_WORDS) return true;
  return nowMs - lastSnapshotMs >= SNAPSHOT_INTERVAL_MS;
}
