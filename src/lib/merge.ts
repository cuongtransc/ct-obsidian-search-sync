/**
 * Merge synced filters into the user's Excluded files list.
 * Entries previously written by the plugin (prevManaged, a multiset) are
 * removed from current once each; the rest belong to the user and keep their
 * order. Regexes the user already wrote are never taken over as managed.
 */
export function mergeFilters(
  current: readonly string[],
  prevManaged: readonly string[],
  next: readonly string[],
): { filters: string[]; managed: string[] } {
  const pending = new Map<string, number>();
  for (const m of prevManaged) pending.set(m, (pending.get(m) ?? 0) + 1);

  const user: string[] = [];
  for (const entry of current) {
    const n = pending.get(entry) ?? 0;
    if (n > 0) {
      pending.set(entry, n - 1);
    } else {
      user.push(entry);
    }
  }

  const managed = [...new Set(next)].filter((r) => !user.includes(r));
  return { filters: [...user, ...managed], managed };
}
