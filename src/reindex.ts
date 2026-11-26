const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Mirrors how Obsidian 1.15.1 compiles a userIgnoreFilters entry. */
export function compileFilter(filter: string): RegExp | null {
  const f = filter.trim();
  if (f === "") return null;
  try {
    if (f.length > 2 && f.startsWith("/") && f.endsWith("/")) return new RegExp(f.slice(1, -1), "i");
    return new RegExp("^" + escape(f), "i");
  } catch {
    return null;
  }
}

/** Paths matching a released filter that are no longer ignored (input order). */
export function filesToReindex(
  paths: readonly string[],
  released: readonly string[],
  isIgnored: (path: string) => boolean,
): string[] {
  const res = released.map(compileFilter).filter((r): r is RegExp => r !== null);
  if (res.length === 0) return [];
  return paths.filter((p) => res.some((r) => r.test(p)) && !isIgnored(p));
}
