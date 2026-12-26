import { toIgnoreRegex } from "./lib/pattern";
import { compileFilter } from "./reindex";

/** True when an Excluded files entry of the user's own still covers a file in a Notebook Navigator hidden folder. */
export function isBlockedByUser(
  paths: readonly string[],
  hidden: readonly string[],
  userFilters: readonly string[],
): boolean {
  const compile = (list: readonly (string | null)[]) =>
    list.map((f) => (f === null ? null : compileFilter(f))).filter((r): r is RegExp => r !== null);
  const folders = compile(hidden.map(toIgnoreRegex));
  const user = compile(userFilters);
  if (folders.length === 0 || user.length === 0) return false;
  return paths.some((p) => user.some((r) => r.test(p)) && folders.some((r) => r.test(p)));
}
