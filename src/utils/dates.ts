/** The writer's calendar day as YYYY-MM-DD, in the operating system's time zone. */
export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** The last `count` local calendar days, oldest first, ending on `now`'s day. */
export function lastLocalDays(count: number, now: Date = new Date()): string[] {
  const days: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    // Constructed from calendar fields so daylight-saving changes cannot skip or repeat a day.
    days.push(localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
  }
  return days;
}
