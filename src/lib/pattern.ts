export const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");

type Seg = { type: "literal" | "prefix"; value: string } | { type: "wildcard" };

function parsePathRule(entry: string): Seg[] | null {
  const parts = entry.split("/").filter(Boolean);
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
  return segs;
}

/** Convert one Notebook Navigator hidden-folder entry to an Obsidian Excluded files filter, or null if unsupported. */
export function toIgnoreRegex(entry: string): string | null {
  const e = entry.trim();
  if (e === "") return null;

  if (!e.startsWith("/")) {
    if (e.includes("/")) return null;
    const star = e.includes("*");
    let body: string;
    if (star && e.endsWith("*") && !e.startsWith("*")) body = escapeRegex(e.slice(0, -1)) + "[^/]*";
    else if (star && e.startsWith("*") && !e.endsWith("*")) body = "[^/]*" + escapeRegex(e.slice(1));
    else body = escapeRegex(e);
    return "/(^|\\/)" + body + "\\//";
  }

  const segs = parsePathRule(e);
  if (!segs) return null;
  let lit = 0;
  for (const s of segs) {
    if (s.type !== "literal") break;
    lit++;
  }
  let lastNonWild = -1;
  segs.forEach((s, i) => {
    if (s.type !== "wildcard") lastNonWild = i;
  });
  const m = Math.min(segs.length, Math.max(lit + 1, lastNonWild + 1));
  const body = segs
    .slice(0, m)
    .map((s) => (s.type === "literal" ? escapeRegex(s.value) : s.type === "prefix" ? escapeRegex(s.value) + "[^/]*" : "[^/]+"))
    .join("\\/");
  return "/^" + body + "\\//";
}
