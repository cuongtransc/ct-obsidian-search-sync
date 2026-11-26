# NN Hidden Folders → Excluded Files Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Obsidian plugin that mirrors Notebook Navigator's active-profile `hiddenFolders` (read from NN's persisted `data.json`) into Obsidian's `userIgnoreFilters`, so Omnisearch (with `hideExcluded`) stops showing notes from hidden folders.

**Architecture:** Pure modules for pattern conversion, merging, parsing and user-visible text; a dependency-injected sync runner holding all state rules (busy guard, pending state, pause, warn-once); a thin `main.ts` that polls NN's `data.json` mtime every 2 s and registers two commands. Tests compare generated regexes against a port of NN 3.5.3's matcher and Obsidian 1.15.1's filter parsing.

**Tech Stack:** TypeScript 5.9.3, esbuild 0.27.2, vitest 4.1.11, obsidian typings 1.11.0, mise, Node 24.22.3.

**Spec:** `docs/superpowers/specs/2026-11-27-nn-hidden-folders-sync-design.md`

## Global Constraints

- Repo: `ct-obsidian-search-sync`, branch `feat/initial`. Conventional commits (`feat:`, `test:`, `chore:`, `docs:`).
- Privacy (user rule): never read note content (`.md` files, folder listings of notes) in any vault. Real runs only in `~/vaults/test-vault`; the agent reads only `.obsidian/app.json` and `.obsidian/plugins/*` there; anything needing note content (search results, folder names) is done and reported by the user. Fixtures are synthetic: the real hidden-folder corpus is empty (NN `data.json` has `hiddenFolders: []`, `app.json` has no `userIgnoreFilters`).
- Plugin id `ct-search-sync`, name `CT Search Sync`, version `0.1.0`, `minAppVersion` `1.4.0`, `isDesktopOnly: false`, author `Cuong Tran`, license MIT — pinned by `test/repo.spec.ts`.
- Dependencies pinned exactly (no `^`, `~`, `latest`), `package-lock.json` committed (DEP-001): `obsidian 1.11.0`, `vitest 4.1.11`, `typescript 5.9.3`, `esbuild 0.27.2`, `builtin-modules 5.0.0`, `tslib 2.8.1`, `@types/node 24.10.4`. Run `osv-scanner --lockfile package-lock.json` after the first install (DEP-002); findings stop the task. Pins checked by `test/repo.spec.ts`.
- Only `src/main.ts` imports `obsidian` (checked by `test/repo.spec.ts`). Internal Obsidian APIs (`vault.getConfig`, `vault.setConfig`, `app.plugins.plugins`) are used only in `main.ts`, behind `any` casts.
- Generated filter = `"/" + body + "/"`, `body` ends in `\/`; literal text escaped with `escapeRegex(s) = s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&")` from `src/lib/pattern.ts`.
- NN source file: `${configDir}/plugins/notebook-navigator/data.json`, read via `app.vault.adapter`; never read NN's in-memory settings (startup defaults would wipe filters).
- Plugin data shape `{ managed: string[], paused: boolean }`; `null`/`undefined` → `{ managed: [], paused: false }`; anything else malformed → refuse all writes.
- All user-visible text comes from `src/notices.ts` (exact copy there, pinned by `test/notices.spec.ts`); no error message or NN entry text ever reaches a Notice. Errors go to `console.error("ct-search-sync:", err)`, skipped entries to `console.warn("ct-search-sync: skipped NN hidden folder entry", entry)` once per distinct entry per session.
- Omnisearch setting label, verbatim: `Respect Obsidian's "Excluded Files"`.
- Checks: `mise run test` while working, `mise run ci` (test + build) once at the end.

## Review Focus

1. Overlapping runs: a tick or *Sync now* while a run awaits `saveData` → `busy`, no second write (Task 4 `returns busy while a run is in flight`).
2. User edits Excluded files between ticks (adds, deletes, duplicates a managed regex) → user entries kept, managed regex restored once, user duplicate survives *Remove* (Task 2 duplicate tests, Task 4 `restores a managed filter the user deleted`).
3. Crash/failure between writing `app.json` and saving plugin data → next run with no new input converges, *Remove* still removes everything (Task 4 retry tests).
4. *Remove synced filters* followed by ticks → nothing re-added until *Sync now* (Task 4 `remove pauses until resume`).
5. Folder names with regex metacharacters, `*`, or accented uppercase (`TIẾNG VIỆT`) → escaped, case-insensitive (Task 1 fixtures).

---

### Task 1: Scaffold, repo checks, `toIgnoreRegex`

**Files:**
- Create: `package.json`, `package-lock.json` (generated), `tsconfig.json`, `tsconfig.vitest.json`, `vite.config.ts`, `scripts/esbuild.config.mjs`, `mise.toml`, `.gitignore`, `.npmrc`, `manifest.json`, `versions.json`, `LICENSE`
- Create: `src/lib/pattern.ts`, `test/oracle.ts`, `test/pattern.spec.ts`, `test/repo.spec.ts`

**Interfaces:**
- Produces: `toIgnoreRegex(entry: string): string | null`, `escapeRegex(s: string): string` in `src/lib/pattern.ts`.

- [ ] **Step 1: Scaffold.** Copy from `../obsidian-plugin-template` and adapt: `tsconfig.json`, `tsconfig.vitest.json`, `scripts/esbuild.config.mjs` (unchanged), `.gitignore`, `.npmrc`. `vite.config.ts`: same `test` block, no `resolve.alias`. `package.json`: `"name": "ct-search-sync"`, `"private": true`, scripts `build` = `tsc -noEmit -skipLibCheck && node scripts/esbuild.config.mjs production && mkdir -p dist && cp main.js manifest.json dist/`, `test` = `vitest run`, `dev` = `node scripts/esbuild.config.mjs`; devDependencies exactly the pins in Global Constraints. `manifest.json` per Global Constraints, description `Sync Notebook Navigator hidden folders to Obsidian Excluded files so Omnisearch hides them.`. `versions.json` = `{"0.1.0": "1.4.0"}`. `mise.toml`: `[tools] node = "22.22"`; tasks `install`, `test`, `build` as in the source repo; `ci` with `depends = ["test", "build"]`; `deploy` as in the source repo with `plugin=".obsidian/plugins/ct-search-sync"`, `cp dist/main.js dist/manifest.json "$dir/"`, vault list containing only `$HOME/vaults/test-vault`. Run `npm install`, then `osv-scanner --lockfile package-lock.json` (expected: no vulnerabilities).

- [ ] **Step 2: Write `test/repo.spec.ts`:**

```ts
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const read = (p: string) => JSON.parse(readFileSync(join(__dirname, "..", p), "utf8"));

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith(".ts") ? [p] : [];
  });
}

test("manifest values", () => {
  expect(read("manifest.json")).toMatchObject({
    id: "ct-search-sync", name: "CT Search Sync", version: "0.1.0",
    minAppVersion: "1.4.0", isDesktopOnly: false, author: "Cuong Tran",
  });
});

test("devDependencies pinned exactly", () => {
  expect(read("package.json").devDependencies).toEqual({
    "@types/node": "24.10.4", "builtin-modules": "5.0.0", esbuild: "0.27.2",
    obsidian: "1.11.0", tslib: "2.8.1", typescript: "5.9.3", vitest: "4.1.11",
  });
});

test("only src/main.ts imports obsidian", () => {
  const src = join(__dirname, "..", "src");
  const offenders = tsFiles(src)
    .filter((f) => !f.endsWith(join("src", "main.ts")))
    .filter((f) => /from\s+["']obsidian["']/.test(readFileSync(f, "utf8")));
  expect(offenders).toEqual([]);
});
```

- [ ] **Step 3: Write the oracle** `test/oracle.ts` — port of NN 3.5.3 (`qV`, `u$e`, `Bv`, `fk`, `Fd`) and Obsidian 1.15.1 `updateUserIgnoreFilters`:

```ts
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
```

- [ ] **Step 4: Write the failing test** `test/pattern.spec.ts`:

```ts
import { toIgnoreRegex } from "../src/lib/pattern";
import { nnHidesFolder, obsidianIgnores } from "./oracle";

const FILES = [
  "root.md", "archive-note.md", "Archive/a.md", "archive/sub/b.md", "x/archive/c.md",
  "archived/d.md", "tmp/e.md", "tmpfiles/f.md", "x/tmpy/g.md", "proj-old/h.md",
  "a/b-old/i.md", "old/j.md", "Projects/2024/k.md", "Projects/2024x/l.md",
  "Projects/beta/m.md", "Projects/n.md", "projects/alpha/deep/o.md", "A/x/p.md",
  "A/q.md", "B/A/r.md", "Tiếng Việt/s.md", "tiếng việt/sub/s2.md", "TIẾNG VIỆT/w.md",
  "a.b/t.md", "axb/t2.md", "a+b/u.md", "*/v.md", "a*bc/w.md", "xa*b/w.md", "a/b/w.md",
];

const ENTRIES = [
  "archive", "tmp*", "*-old", "/Projects/2024", "/Projects/b*", "/Projects/*",
  "/A/*/*", "/A/*", "/*", "Tiếng Việt", "a.b", "a+b", "/a.b", "*", "a*b",
  "a*b*", "*a*b", "a/b", "archive/", "  archive  ", "", "/", "/x/*y", "/x/a*b*",
];

const dirname = (f: string) => (f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "");

describe("toIgnoreRegex agrees with Notebook Navigator on every fixture path", () => {
  for (const entry of ENTRIES) {
    test(JSON.stringify(entry), () => {
      const filter = toIgnoreRegex(entry);
      for (const file of FILES) {
        const expected = nnHidesFolder(dirname(file), [entry]);
        const actual = filter !== null && obsidianIgnores(filter, file);
        expect({ file, hidden: actual }).toEqual({ file, hidden: expected });
      }
    });
  }
});

describe("toIgnoreRegex shape", () => {
  test.each([
    ["archive", "/(^|\\/)archive\\//"],
    ["tmp*", "/(^|\\/)tmp[^/]*\\//"],
    ["*-old", "/(^|\\/)[^/]*-old\\//"],
    ["a*b*", "/(^|\\/)a\\*b[^/]*\\//"],
    ["/Projects/2024", "/^Projects\\/2024\\//"],
    ["/Projects/b*", "/^Projects\\/b[^/]*\\//"],
    ["/Projects/*", "/^Projects\\/[^/]+\\//"],
    ["/A/*/*", "/^A\\/[^/]+\\//"],
    ["a.b", "/(^|\\/)a\\.b\\//"],
  ])("%s → %s", (entry, regex) => {
    expect(toIgnoreRegex(entry)).toBe(regex);
  });

  test.each(["", "   ", "/", "/x/*y", "/x/a*b*", "a/b", "archive/"])("invalid %j → null", (entry) => {
    expect(toIgnoreRegex(entry)).toBeNull();
  });
});
```

- [ ] **Step 5: Run** `npx vitest run test/pattern.spec.ts test/repo.spec.ts` — Expected: pattern FAIL (cannot resolve `../src/lib/pattern`); repo PASS except "only src/main.ts" which passes vacuously once `src/` exists.

- [ ] **Step 6: Implement `toIgnoreRegex` and `escapeRegex` in `src/lib/pattern.ts`.** Trim; empty → null. Name rule (no leading `/`): contains `/` → null; then exactly `qV`'s branch order — no `*` → `(^|\/)` + esc + `\/`; ends with `*` and not starts with `*` → `(^|\/)` + esc(entry minus last char) + `[^/]*\/`; starts with `*` and not ends with `*` → `(^|\/)[^/]*` + esc(entry minus first char) + `\/`; otherwise literal `(^|\/)` + esc + `\/`. Path rule: parse segments like the oracle's `parsePath` (without lowercasing; invalid → null); emit the first `m = min(n, max(lit + 1, lastNonWildcardIndex + 1))` segments — literal → esc, prefix → esc(v) + `[^/]*`, wildcard → `[^/]+` — joined by `\/`, as `^` + joined + `\/`. Never lowercase or normalize: Obsidian's `i` flag handles case.

- [ ] **Step 7: Run** `npx vitest run` — Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json tsconfig.json tsconfig.vitest.json vite.config.ts scripts mise.toml .gitignore .npmrc manifest.json versions.json LICENSE src/lib/pattern.ts test/oracle.ts test/pattern.spec.ts test/repo.spec.ts
git commit -m "feat: convert NN hidden-folder entries to Excluded files regexes"
```

### Task 2: `mergeFilters`

**Files:**
- Create: `src/lib/merge.ts`, `test/merge.spec.ts`

**Interfaces:**
- Produces: `mergeFilters(current: readonly string[], prevManaged: readonly string[], next: readonly string[]): { filters: string[]; managed: string[] }`.

- [ ] **Step 1: Write the failing test** `test/merge.spec.ts`:

```ts
import { mergeFilters } from "../src/lib/merge";

describe("mergeFilters", () => {
  test("keeps user filters in order, swaps managed set", () => {
    expect(mergeFilters(["Templates/", "/^old\\//", "x.md"], ["/^old\\//"], ["/^new\\//"]))
      .toEqual({ filters: ["Templates/", "x.md", "/^new\\//"], managed: ["/^new\\//"] });
  });

  test("is idempotent", () => {
    const first = mergeFilters(["u/"], [], ["/^a\\//", "/^b\\//"]);
    expect(mergeFilters(first.filters, first.managed, ["/^a\\//", "/^b\\//"])).toEqual(first);
  });

  test("does not take ownership of user-written duplicates", () => {
    const r = mergeFilters(["/^a\\//"], [], ["/^a\\//", "/^b\\//"]);
    expect(r).toEqual({ filters: ["/^a\\//", "/^b\\//"], managed: ["/^b\\//"] });
    expect(mergeFilters(r.filters, r.managed, [])).toEqual({ filters: ["/^a\\//"], managed: [] });
  });

  test("a user copy added after the plugin wrote the same regex survives removal", () => {
    expect(mergeFilters(["/^a\\//", "/^a\\//"], ["/^a\\//"], [])).toEqual({ filters: ["/^a\\//"], managed: [] });
    expect(mergeFilters(["/^a\\//", "/^a\\//"], ["/^a\\//"], ["/^a\\//"])).toEqual({ filters: ["/^a\\//"], managed: [] });
  });

  test("keeps an entry the user added between runs", () => {
    expect(mergeFilters(["/^a\\//", "mine/"], ["/^a\\//"], ["/^a\\//"]))
      .toEqual({ filters: ["mine/", "/^a\\//"], managed: ["/^a\\//"] });
  });

  test("dedupes next and tolerates prevManaged entries missing from current", () => {
    expect(mergeFilters([], ["/^gone\\//"], ["/^a\\//", "/^a\\//"])).toEqual({ filters: ["/^a\\//"], managed: ["/^a\\//"] });
  });
});
```

- [ ] **Step 2: Run** `npx vitest run test/merge.spec.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Walk `current`, removing one occurrence per `prevManaged` entry (a multiset); the rest are `user`. `managed = unique(next).filter(r => !user.includes(r))`; `filters = [...user, ...managed]`.
- [ ] **Step 4: Run** `npx vitest run test/merge.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/lib/merge.ts test/merge.spec.ts && git commit -m "feat: merge synced filters with user Excluded files"`

### Task 3: Parsers

**Files:**
- Create: `src/sources.ts`, `test/sources.spec.ts`

**Interfaces:**
- Produces in `src/sources.ts`:
  - `type PluginData = { managed: string[]; paused: boolean }`
  - `parseNnHiddenFolders(text: string | null): string[] | null` — JSON text of NN `data.json`; returns the `hiddenFolders` of the `vaultProfiles[]` entry whose `id === vaultProfile`; null text, bad JSON, or any missing/mistyped piece → `null`.
  - `parseOmnisearchHideExcluded(plugins: unknown): boolean | null` — `plugins.omnisearch.settings.hideExcluded` if boolean.
  - `parseFilters(value: unknown): string[] | "invalid"` — `undefined`/`null` → `[]`; array of strings → copy; else `"invalid"`.
  - `parsePluginData(value: unknown): PluginData | "invalid"` — `undefined`/`null` → `{ managed: [], paused: false }`; object with `managed: string[]` and `paused: boolean` → it; else `"invalid"`.

- [ ] **Step 1: Write the failing test** `test/sources.spec.ts`:

```ts
import { parseNnHiddenFolders, parseOmnisearchHideExcluded, parseFilters, parsePluginData } from "../src/sources";

const nn = (o: unknown) => JSON.stringify(o);

describe("parseNnHiddenFolders", () => {
  test("returns active profile's hiddenFolders", () => {
    expect(parseNnHiddenFolders(nn({ vaultProfile: "work", vaultProfiles: [
      { id: "default", hiddenFolders: ["a"] }, { id: "work", hiddenFolders: ["/b", "c*"] }] }))).toEqual(["/b", "c*"]);
  });
  test("real test-vault shape (empty list) → []", () => {
    expect(parseNnHiddenFolders(nn({ vaultProfile: "default", vaultProfiles: [
      { id: "default", name: "Default", hiddenFolders: [], hiddenTags: [], descendantExcludedFolders: [] }] }))).toEqual([]);
  });
  test.each([
    ["missing file", null],
    ["bad json", "{"],
    ["no profiles", nn({ vaultProfile: "default" })],
    ["active id missing", nn({ vaultProfile: "x", vaultProfiles: [{ id: "default", hiddenFolders: [] }] })],
    ["non-string entry", nn({ vaultProfile: "default", vaultProfiles: [{ id: "default", hiddenFolders: [1] }] })],
    ["not an object", nn([1, 2])],
  ])("%s → null", (_, text) => {
    expect(parseNnHiddenFolders(text as string | null)).toBeNull();
  });
});

describe("parseOmnisearchHideExcluded", () => {
  test("reads boolean", () => {
    expect(parseOmnisearchHideExcluded({ omnisearch: { settings: { hideExcluded: false } } })).toBe(false);
    expect(parseOmnisearchHideExcluded({ omnisearch: { settings: { hideExcluded: true } } })).toBe(true);
  });
  test("absent → null", () => {
    expect(parseOmnisearchHideExcluded({})).toBeNull();
    expect(parseOmnisearchHideExcluded(undefined)).toBeNull();
  });
});

describe("parseFilters", () => {
  test("missing key (real test-vault app.json) → []", () => expect(parseFilters(undefined)).toEqual([]));
  test("array of strings", () => expect(parseFilters(["a/", "/b/"])).toEqual(["a/", "/b/"]));
  test.each([["x"], [[1]], [{}]])("%j → invalid", (v) => expect(parseFilters(v)).toBe("invalid"));
});

describe("parsePluginData", () => {
  test("first run", () => expect(parsePluginData(null)).toEqual({ managed: [], paused: false }));
  test("valid", () => expect(parsePluginData({ managed: ["/^a\\//"], paused: true })).toEqual({ managed: ["/^a\\//"], paused: true }));
  test.each([[{}], [{ managed: "x", paused: false }], [{ managed: [1], paused: false }], [{ managed: [] }], ["x"]])(
    "%j → invalid", (v) => expect(parsePluginData(v)).toBe("invalid"));
});
```

- [ ] **Step 2: Run** `npx vitest run test/sources.spec.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `src/sources.ts`** per Interfaces (`typeof`/`Array.isArray` guards; `JSON.parse` in try/catch).
- [ ] **Step 4: Run** `npx vitest run test/sources.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/sources.ts test/sources.spec.ts && git commit -m "feat: parse NN, Omnisearch and Excluded files settings"`

### Task 4: Sync runner and notices

**Files:**
- Create: `src/sync.ts`, `src/notices.ts`, `test/sync.spec.ts`, `test/notices.spec.ts`

**Interfaces:**
- Consumes: `toIgnoreRegex` (Task 1), `mergeFilters` (Task 2), `parseFilters`, `parsePluginData`, `PluginData` (Task 3).
- Produces in `src/sync.ts`:
  - `interface SyncDeps { readHidden(): Promise<string[] | null>; getFilters(): unknown; setFilters(filters: string[]): void; loadData(): Promise<unknown>; saveData(data: PluginData): Promise<void>; warn(entry: string): void; logError(err: unknown): void }`
  - `type SyncResult = { kind: "no-source" } | { kind: "unreadable"; what: "app-config" | "plugin-data" } | { kind: "paused" } | { kind: "busy" } | { kind: "unchanged"; count: number } | { kind: "written"; count: number } | { kind: "removed"; count: number } | { kind: "error" }`
  - `createSyncRunner(deps: SyncDeps): { sync(): Promise<SyncResult>; remove(): Promise<SyncResult>; resume(): Promise<SyncResult> }`
- Produces in `src/notices.ts`:
  - `createNotifier(show: (msg: string) => void, configDir: string): { report(result: SyncResult, origin: "tick" | "command"): void; omnisearch(hideExcluded: boolean | null, count: number): void }`

- [ ] **Step 1: Write the failing test** `test/sync.spec.ts`:

```ts
import { createSyncRunner, type SyncDeps } from "../src/sync";
import type { PluginData } from "../src/sources";

function fake(hidden: string[] | null, filters: unknown, data: unknown = null) {
  const s = {
    hidden, filters, data: data as unknown, writes: 0, warned: [] as string[], errors: 0,
    failWrite: 0, failSaveAt: 0, saveCalls: 0, hangSave: false,
  };
  const deps: SyncDeps = {
    readHidden: async () => s.hidden,
    getFilters: () => s.filters,
    setFilters: (f) => { if (s.failWrite > 0) { s.failWrite--; throw new Error("CANARY-write"); } s.filters = f; s.writes++; },
    loadData: async () => s.data,
    saveData: (d: PluginData) => {
      if (s.hangSave) return new Promise<void>(() => {});
      s.saveCalls++;
      if (s.saveCalls === s.failSaveAt) return Promise.reject(new Error("CANARY-save"));
      s.data = structuredClone(d); return Promise.resolve();
    },
    warn: (e) => s.warned.push(e),
    logError: () => { s.errors++; },
  };
  return { s, run: createSyncRunner(deps) };
}

const A = "/(^|\\/)archive\\//";
const P = "/^Projects\\/2024\\//";
const T = "/(^|\\/)tmp[^/]*\\//";

describe("sync", () => {
  test("writes converted filters next to user filters", async () => {
    const { s, run } = fake(["archive", "/Projects/2024"], ["Templates/"]);
    expect(await run.sync()).toEqual({ kind: "written", count: 2 });
    expect(s.filters).toEqual(["Templates/", A, P]);
    expect(s.data).toEqual({ managed: [A, P], paused: false });
  });

  test("second run is unchanged and does not write", async () => {
    const { s, run } = fake(["archive"], undefined);
    await run.sync();
    expect(await run.sync()).toEqual({ kind: "unchanged", count: 1 });
    expect(s.writes).toBe(1);
  });

  test("replaces managed set when hidden folders change", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync();
    s.hidden = ["tmp*"];
    await run.sync();
    expect(s.filters).toEqual(["u/", T]);
  });

  test("restores a managed filter the user deleted", async () => {
    const { s, run } = fake(["archive"], []);
    await run.sync();
    s.filters = ["mine/"];
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    expect(s.filters).toEqual(["mine/", A]);
  });

  test("warns once per invalid entry and syncs the rest", async () => {
    const { s, run } = fake(["/x/*y", "archive"], []);
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    await run.sync();
    expect(s.warned).toEqual(["/x/*y"]);
  });

  test("no source → no write", async () => {
    const { s, run } = fake(null, ["u/"]);
    expect(await run.sync()).toEqual({ kind: "no-source" });
    expect(s.writes).toBe(0);
  });

  test.each([["x"], [[1]]])("unreadable userIgnoreFilters %j → refuse", async (bad) => {
    const { s, run } = fake(["archive"], bad);
    expect(await run.sync()).toEqual({ kind: "unreadable", what: "app-config" });
    expect(s.filters).toEqual(bad);
  });

  test("malformed plugin data → refuse", async () => {
    const { s, run } = fake(["archive"], [], { managed: "oops" });
    expect(await run.sync()).toEqual({ kind: "unreadable", what: "plugin-data" });
    expect(s.writes).toBe(0);
  });

  test("returns busy while a run is in flight", async () => {
    const { s, run } = fake(["archive"], []);
    s.hangSave = true;
    void run.sync();
    await Promise.resolve();
    expect(await run.sync()).toEqual({ kind: "busy" });
    expect(await run.remove()).toEqual({ kind: "busy" });
    expect(s.writes).toBe(0);
  });

  test("write failure: pending state saved, next run converges", async () => {
    const { s, run } = fake(["archive"], []);
    s.failWrite = 1;
    expect(await run.sync()).toEqual({ kind: "error" });
    expect(s.data).toEqual({ managed: [A], paused: false });
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    expect(s.filters).toEqual([A]);
    expect(s.data).toEqual({ managed: [A], paused: false });
  });

  test("final save failure (or crash after app.json write): next run converges, remove still works", async () => {
    const { s, run } = fake(["tmp*"], [A], { managed: [A], paused: false });
    s.failSaveAt = 2; // pending-union save succeeds, final save rejects
    expect(await run.sync()).toEqual({ kind: "error" });
    expect(s.filters).toEqual([T]);
    expect(s.data).toEqual({ managed: [A, T], paused: false });
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    expect(s.data).toEqual({ managed: [T], paused: false });
    expect(await run.remove()).toEqual({ kind: "removed", count: 1 });
    expect(s.filters).toEqual([]);
  });

  test("errors are logged, never returned as text", async () => {
    const { s, run } = fake(["archive"], []);
    s.failWrite = 1;
    const r = await run.sync();
    expect(JSON.stringify(r)).not.toContain("CANARY");
    expect(s.errors).toBe(1);
  });
});

describe("remove / resume", () => {
  test("remove pauses until resume", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync();
    expect(await run.remove()).toEqual({ kind: "removed", count: 1 });
    expect(s.filters).toEqual(["u/"]);
    expect(s.data).toEqual({ managed: [], paused: true });
    expect(await run.sync()).toEqual({ kind: "paused" });
    expect(s.filters).toEqual(["u/"]);
    expect(await run.resume()).toEqual({ kind: "written", count: 1 });
    expect(s.filters).toEqual(["u/", A]);
    expect(s.data).toEqual({ managed: [A], paused: false });
  });

  test("paused state survives a restart", async () => {
    const { run } = fake(["archive"], [], { managed: [], paused: true });
    expect(await run.sync()).toEqual({ kind: "paused" });
  });
});
```

`test/notices.spec.ts`:

```ts
import { createNotifier } from "../src/notices";

function make() {
  const shown: string[] = [];
  return { shown, n: createNotifier((m) => shown.push(m), ".obsidian") };
}

test("exact copy", () => {
  const { shown, n } = make();
  n.report({ kind: "no-source" }, "command");
  n.report({ kind: "unreadable", what: "app-config" }, "command");
  n.report({ kind: "unreadable", what: "plugin-data" }, "command");
  n.report({ kind: "error" }, "command");
  n.report({ kind: "written", count: 2 }, "command");
  n.report({ kind: "unchanged", count: 1 }, "command");
  n.report({ kind: "removed", count: 3 }, "command");
  n.report({ kind: "paused" }, "command");
  n.report({ kind: "busy" }, "command");
  expect(shown).toEqual([
    "CT Search Sync: Notebook Navigator settings not found — nothing synced.",
    "CT Search Sync: .obsidian/app.json has an unexpected userIgnoreFilters value — nothing changed.",
    "CT Search Sync: .obsidian/plugins/ct-search-sync/data.json is malformed — nothing changed.",
    "CT Search Sync: could not update Excluded files — see the developer console.",
    "CT Search Sync: 2 folder filter(s) synced.",
    "CT Search Sync: 1 folder filter(s) synced.",
    "CT Search Sync: removed 3 synced filter(s). Run \"Sync now\" to resume.",
    "CT Search Sync: paused — run \"Sync now\" to resume.",
    "CT Search Sync: a sync is already running.",
  ]);
});

test("tick: problems shown once per session, successes silent", () => {
  const { shown, n } = make();
  n.report({ kind: "no-source" }, "tick");
  n.report({ kind: "no-source" }, "tick");
  n.report({ kind: "error" }, "tick");
  n.report({ kind: "error" }, "tick");
  n.report({ kind: "written", count: 1 }, "tick");
  n.report({ kind: "unchanged", count: 1 }, "tick");
  n.report({ kind: "paused" }, "tick");
  n.report({ kind: "busy" }, "tick");
  expect(shown).toEqual([
    "CT Search Sync: Notebook Navigator settings not found — nothing synced.",
    "CT Search Sync: could not update Excluded files — see the developer console.",
  ]);
});

test("omnisearch reminder once, only when off and filters exist", () => {
  const { shown, n } = make();
  n.omnisearch(true, 2);
  n.omnisearch(null, 2);
  n.omnisearch(false, 0);
  n.omnisearch(false, 2);
  n.omnisearch(false, 2);
  expect(shown).toEqual([
    "CT Search Sync: turn on the Omnisearch setting Respect Obsidian's \"Excluded Files\" to hide synced folders.",
  ]);
});
```

- [ ] **Step 2: Run** `npx vitest run test/sync.spec.ts test/notices.spec.ts` — Expected: FAIL, modules not found.

- [ ] **Step 3: Implement `createSyncRunner` in `src/sync.ts`.** One `inFlight` flag shared by `sync`/`remove`/`resume` (set before the first `await`, cleared in `finally`; a call while set → `busy`). Plugin data loaded once via `parsePluginData(await loadData())` and cached; `"invalid"` → `unreadable plugin-data` (not cached, re-checked next call). `sync` order: paused → `paused`; `readHidden()` null → `no-source`; `parseFilters(getFilters())` invalid → `unreadable app-config`; convert with `toIgnoreRegex`, calling `warn` once per distinct invalid entry (Set in the runner); `mergeFilters(current, data.managed, regexes)`; unchanged when `filters` equals `current` and `managed` equals `data.managed` element-wise → `unchanged`. Otherwise: `pending = union(data.managed, managed)`; if it differs from `data.managed`, `saveData({ managed: pending, paused: false })` and cache it; `setFilters(filters)`; `saveData({ managed, paused: false })`; return `written`. Any thrown/rejected step → `logError(err)`, return `{ kind: "error" }` (cache keeps the last successfully saved data). `remove`: same data/filter checks; `mergeFilters(current, data.managed, [])`; `setFilters`; `saveData({ managed: [], paused: true })`; return `removed` with the number of managed entries that were present in `current`. `resume`: `saveData({ ...data, paused: false })`, then the `sync` body (still under the same flag).

- [ ] **Step 4: Implement `createNotifier` in `src/notices.ts`** with the exact strings from `test/notices.spec.ts` (`configDir` interpolated in the two `unreadable` messages). `tick` origin: show only `no-source`, `unreadable`, `error`, each kind at most once per notifier; `command` origin: always show. `omnisearch(hideExcluded, count)`: show once when `hideExcluded === false && count > 0`.

- [ ] **Step 5: Run** `npx vitest run` — Expected: PASS (all specs).
- [ ] **Step 6: Commit** `git add src/sync.ts src/notices.ts test/sync.spec.ts test/notices.spec.ts && git commit -m "feat: sync runner with pending state, pause and notices"`

### Task 5: Plugin shell

**Files:**
- Create: `src/main.ts`

**Interfaces:**
- Consumes: `createSyncRunner`, `SyncDeps` (Task 4), `createNotifier` (Task 4), `parseNnHiddenFolders`, `parseOmnisearchHideExcluded` (Task 3).

- [ ] **Step 1: Implement `export default class SearchSyncPlugin extends Plugin`.** `onload`: build the notifier (`new Notice(msg)`, `this.app.vault.configDir`) and the runner. `readHidden`: `const p = \`${configDir}/plugins/notebook-navigator/data.json\``; `adapter.stat(p)` — missing → `null`; if `mtime` equals the cached one return the cached list, else `adapter.read(p)` → `parseNnHiddenFolders` and cache (list and mtime). `getFilters`/`setFilters`: `(this.app.vault as any).getConfig("userIgnoreFilters")` / `setConfig("userIgnoreFilters", f)`. `loadData`/`saveData`: plugin's own. `warn`/`logError`: per Global Constraints. `this.app.workspace.onLayoutReady(...)`: run one tick, then `this.registerInterval(window.setInterval(() => void this.tick(), 2000))` inside the same callback. `tick()`: `r = await runner.sync()`; `notifier.report(r, "tick")`; for `written`/`unchanged`, `notifier.omnisearch(parseOmnisearchHideExcluded((this.app as any).plugins?.plugins), r.count)`. Commands: `sync-now` "Sync now" → `runner.resume()` then `report(r, "command")` and the Omnisearch check; `remove-synced-filters` "Remove synced filters" → `runner.remove()` then `report(r, "command")`.
- [ ] **Step 2: Build** `mise run ci` — Expected: all tests PASS, `tsc` no errors, `dist/main.js` and `dist/manifest.json` exist.
- [ ] **Step 3: Commit** `git add src/main.ts && git commit -m "feat: plugin shell with mtime-gated 2 s sync and commands"`

### Task 6: Real run in test-vault + README

**Files:**
- Create: `README.md`
- Modify: spec `Open items` section with what was observed

- [ ] **Step 1: Deploy** `mise run deploy` — Expected: `deployed -> ~/vaults/test-vault/.obsidian/plugins/ct-search-sync`.
- [ ] **Step 2: Ask the user (one AskUserQuestion)** to: reload Obsidian on test-vault, enable *CT Search Sync*, turn on Omnisearch `Respect Obsidian's "Excluded Files"`, then in NN hide one folder whose notes Omnisearch currently finds plus one folder with a Vietnamese accented name (created by the user if none exists). The agent does not list or open notes or folders itself.
- [ ] **Step 3: Verify the write (read-only, config only):** `jq '.vaultProfiles[] | {id, hiddenFolders}' ~/vaults/test-vault/.obsidian/plugins/notebook-navigator/data.json`, `jq '.userIgnoreFilters' ~/vaults/test-vault/.obsidian/app.json`, `jq . ~/vaults/test-vault/.obsidian/plugins/ct-search-sync/data.json` — Expected: one regex per hidden entry in `userIgnoreFilters` and `managed`, `paused: false`, other entries untouched.
- [ ] **Step 4: Ask the user** to search Omnisearch for a term inside each hidden folder without reindexing, then unhide one in NN and search again, then restart Obsidian and confirm the filters are still present (startup must not wipe them: re-run the Step 3 `jq` on `app.json`). Expected: absent while hidden, present after unhide, filters intact after restart. If the accented folder stays visible (NFC open item) or any step fails, stop and report; do not patch.
- [ ] **Step 5: Write `README.md`:** purpose; requirement (Omnisearch `Respect Obsidian's "Excluded Files"`); what is synced (active profile `hiddenFolders`, read from NN's saved settings); side effect on core Search/Graph/Quick Switcher; the two commands and pause behaviour; disabling leaves filters until *Remove synced filters*.
- [ ] **Step 6: Commit** `git add README.md docs/superpowers/specs && git commit -m "docs: README and real-run results"`

### Task 7: Reindex unhidden folders in Omnisearch (amendment 2026-11-27, runs before Task 6 resumes)

Spec section "Unhide reindex". Real run showed hide → restart → unhide leaves notes out of Omnisearch until restart/reindex.

**Files:**
- Create: `src/reindex.ts`, `test/reindex.spec.ts`
- Modify: `src/sync.ts` (new dep `onReleased`), `test/sync.spec.ts` (fake gains the dep + new tests only), `src/main.ts`

**Interfaces:**
- Produces in `src/reindex.ts` (no `obsidian` import):
  - `compileFilter(filter: string): RegExp | null` — Obsidian 1.15.1 parsing: trim; empty → null; `/body/` (length > 2) → `new RegExp(body, "i")`; else `new RegExp("^" + escape(entry), "i")` with escape `/[.*+?^${}()|[\]\\]/g`; a throwing RegExp → null.
  - `filesToReindex(paths: readonly string[], released: readonly string[], isIgnored: (path: string) => boolean): string[]` — paths (input order) matching at least one compiled released filter and for which `isIgnored(path)` is false.
- Adds to `SyncDeps`: `onReleased(regexes: string[]): void` — called at most once per run, only with a non-empty list, only after the final `saveData` resolved. Sync: `released = prevManaged.filter(r => !managed.includes(r) && !filters.includes(r))`. Remove: `released = prevManaged.filter(r => !filters.includes(r))`.

- [ ] **Step 1: Write the failing tests.** `test/reindex.spec.ts`:

```ts
import { compileFilter, filesToReindex } from "../src/reindex";

test("compileFilter follows Obsidian parsing", () => {
  expect(compileFilter("/^a\\//")!.test("A/x.md")).toBe(true);
  expect(compileFilter("Templates/")!.test("templates/x.md")).toBe(true);
  expect(compileFilter("Templates/")!.test("x/Templates/y.md")).toBe(false);
  expect(compileFilter("   ")).toBeNull();
  expect(compileFilter("/[/")).toBeNull();
});

test("files under a released regex that are no longer ignored", () => {
  const paths = ["02-Dev/a.md", "02-Dev/sub/b.md", "Other/c.md", "02-Dev/private/d.md"];
  const ignored = (p: string) => p.startsWith("02-Dev/private/");
  expect(filesToReindex(paths, ["/^02-Dev\\//"], ignored)).toEqual(["02-Dev/a.md", "02-Dev/sub/b.md"]);
});

test("nothing released → nothing", () => {
  expect(filesToReindex(["a/b.md"], [], () => false)).toEqual([]);
});

test("invalid released regex is skipped", () => {
  expect(filesToReindex(["a/b.md"], ["/[/", "/^a\\//"], () => false)).toEqual(["a/b.md"]);
});
```

In `test/sync.spec.ts`: add `released: [] as string[][]` to the fake state and `onReleased: (r) => s.released.push(r)` to its deps (no other change to existing code), then add:

```ts
describe("onReleased", () => {
  test("reports regexes dropped from a shrunk set, once, after saving", async () => {
    const { s, run } = fake(["archive", "tmp*"], []);
    await run.sync();
    expect(s.released).toEqual([]);
    s.hidden = ["tmp*"];
    await run.sync();
    expect(s.released).toEqual([[A]]);
    await run.sync();
    expect(s.released).toEqual([[A]]);
  });

  test("remove releases every managed regex", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync();
    await run.remove();
    expect(s.released).toEqual([[A]]);
  });

  test("not called when the final save fails; the converging run reports it", async () => {
    const { s, run } = fake(["tmp*"], [A], { managed: [A], paused: false });
    s.failSaveAt = 2;
    expect(await run.sync()).toEqual({ kind: "error" });
    expect(s.released).toEqual([]);
    await run.sync();
    expect(s.released).toEqual([[A]]);
  });

  test("a user-owned regex is never released", async () => {
    const { s, run } = fake(["archive"], [A]);
    await run.sync();
    s.hidden = [];
    await run.sync();
    expect(s.released).toEqual([]);
  });
});
```

(If `failSaveAt` indices in the existing fake count differently, keep the test's intent — pending-union save succeeds, final save rejects — and say so in the report.)

- [ ] **Step 2: Run** `npx vitest run test/reindex.spec.ts test/sync.spec.ts` — Expected: FAIL (module not found / `onReleased` never called).
- [ ] **Step 3: Implement** `src/reindex.ts` per Interfaces; add `onReleased` to `SyncDeps` and call it per the rule above in `sync` and `remove`.
- [ ] **Step 4: Wire `main.ts`.** `onReleased: (regexes) => void reindex(regexes)` where `reindex`: `idx = (this.app as any).plugins?.plugins?.omnisearch?.notesIndexer`; if `flagNoteForReindex` or `refreshIndex` is not a function → `console.warn("ct-search-sync: Omnisearch reindex API not found; restart Obsidian to re-index unhidden folders")` once per session and return. Else `files = vault.getFiles()`; `paths = new Set(filesToReindex(files.map(f => f.path), regexes, p => (this.app.metadataCache as any).isUserIgnored?.(p) ?? false))`; `flagNoteForReindex(f)` for each file in the set; if the set is non-empty `await idx.refreshIndex()`. Wrap in try/catch → `console.error("ct-search-sync:", err)`. Never log file paths.
- [ ] **Step 5: Run** `mise run ci` — Expected: all tests PASS, tsc clean, esbuild OK.
- [ ] **Step 6: Commit** `git add src/reindex.ts src/sync.ts src/main.ts test/reindex.spec.ts test/sync.spec.ts && git commit -m "feat: reindex unhidden folders in Omnisearch"`

Task 6 addition (real run): after Task 7 is deployed, unhide a folder that was hidden at Obsidian startup and search without restarting — notes must reappear within a few seconds.
