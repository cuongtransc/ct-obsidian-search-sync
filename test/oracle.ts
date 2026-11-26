const fd = (s: string): string => s.normalize("NFC").toLowerCase();
const norm = (s: string): string => fd(s.trim());

function nameMatches(name: string, pattern: string): boolean {
  const n = norm(pattern);
  const r = norm(name);
  if (!n || !r) return false;
  if (!n.includes("*")) return r === n;
  if (n.endsWith("*") && !n.startsWith("*")) return r.startsWith(n.slice(0, -1));
  if (n.startsWith("*") && !n.endsWith("*")) return r.endsWith(n.slice(1));
  return r === n;
}

type Seg = { type: "literal" | "prefix"; value: string } | { type: "wildcard" };

function parsePath(entry: string): { segs: Seg[]; lit: number } | null {
  const t = norm(entry);
  if (!t.startsWith("/")) return null;
  const parts = t.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  const segs: Seg[] = [];
  for (const p of parts) {
    const stars = (p.match(/\*/g) || []).length;
    if (stars === 0) segs.push({ type: "literal", value: p });
    else if (stars > 1) return null;
    else if (p === "*") segs.push({ type: "wildcard" });
    else if (p.endsWith("*")) segs.push({ type: "prefix", value: p.slice(0, -1) });
    else return null;
  }
  let lit = 0;
  for (const s of segs) { if (s.type !== "literal") break; lit++; }
  return { segs, lit };
}

function pathMatches(p: { segs: Seg[]; lit: number }, folder: string[]): boolean {
  const n = p.segs.length;
  if (folder.length === 0) return false;
  for (let i = 0; i < Math.min(n, folder.length); i++) {
    const s = p.segs[i];
    if (s.type === "wildcard") continue;
    if (s.type === "prefix" ? !folder[i].startsWith(s.value) : folder[i] !== s.value) return false;
  }
  if (folder.length >= n) return true;
  return p.segs.slice(folder.length).every((s) => s.type === "wildcard") && folder.length > p.lit;
}

/** True if NN hides the folder `folderPath` ("" = vault root) given `entries`. */
export function nnHidesFolder(folderPath: string, entries: string[]): boolean {
  const raw = folderPath.trim().split("/").filter(Boolean);
  const lower = raw.map(fd);
  const nameRules = entries.map((e) => e.trim()).filter((e) => !e.startsWith("/"));
  const pathRules = entries.map(parsePath).filter((p): p is NonNullable<typeof p> => p !== null);
  for (let len = 1; len <= raw.length; len++) {
    if (nameRules.some((r) => nameMatches(raw[len - 1], r))) return true;
    if (pathRules.some((p) => pathMatches(p, lower.slice(0, len)))) return true;
  }
  return false;
}

/** Obsidian's test of one Excluded files entry against a vault-relative path. */
export function obsidianIgnores(filter: string, path: string): boolean {
  const a = filter.trim();
  if (a.length === 0) return false;
  const re = a.length > 2 && a.startsWith("/") && a.endsWith("/")
    ? new RegExp(a.substring(1, a.length - 1), "i")
    : new RegExp("^" + a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  return re.test(path);
}
