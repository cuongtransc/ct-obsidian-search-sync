# NN Hidden Folders → Excluded Files Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Obsidian plugin that mirrors Notebook Navigator's active-profile `hiddenFolders` into Obsidian's `userIgnoreFilters`, so Omnisearch (with `hideExcluded`) stops showing notes from hidden folders.

**Architecture:** Two pure modules (`pattern.ts`: NN entry → `/regex/`; `merge.ts`: merge with user filters), one module reading other plugins' in-memory settings (`sources.ts`), one dependency-injected orchestrator (`sync.ts`), and a thin `main.ts` that polls every 2 s and registers two commands. Tests compare generated regexes against a port of NN 3.5.3's matcher and Obsidian 1.15.1's filter parsing.

**Tech Stack:** TypeScript 5.9.3, esbuild 0.27.2, vitest 4.1.11, obsidian typings 1.11.0, mise, Node 22.22.

**Spec:** `docs/superpowers/specs/2026-11-27-nn-hidden-folders-sync-design.md`

## Global Constraints

- Repo: `ct-obsidian-search-sync`, branch `feat/initial`. Conventional commits (`feat:`, `test:`, `chore:`, `docs:`).
- Plugin id `ct-search-sync`, name `CT Search Sync`, version `0.1.0`, `minAppVersion` `1.4.0`, `isDesktopOnly: false`, author `Cuong Tran`, license MIT.
- Dependencies pinned exactly (no `^`, no `latest`), `package-lock.json` committed (DEP-001): `obsidian 1.11.0`, `vitest 4.1.11`, `typescript 5.9.3`, `esbuild 0.27.2`, `builtin-modules 5.0.0`, `tslib 2.8.1`, `@types/node 24.10.4`. Run `osv-scanner --lockfile package-lock.json` after the first install (DEP-002); findings stop the task.
- Only `src/main.ts` imports `obsidian`. `pattern.ts`, `merge.ts`, `sources.ts`, `sync.ts` take plain values or an injected `SyncDeps`, so tests need no Obsidian mock.
- Every generated filter is a string `"/" + body + "/"`; `body` always ends in `\/`; literal text escaped with `escapeRegex(s) = s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&")`, exported from `src/lib/pattern.ts`.
- Internal Obsidian APIs used, all behind `any` casts in `main.ts` only: `app.vault.getConfig("userIgnoreFilters")`, `app.vault.setConfig("userIgnoreFilters", string[])`, `app.plugins.plugins[id].settings`.
- Plugin data (`this.saveData`) shape: `{ managed: string[] }`. Missing or malformed → `{ managed: [] }`.
- Notice copy (exact, English):
  - no source: `CT Search Sync: Notebook Navigator settings not found — nothing synced.`
  - Omnisearch off: `CT Search Sync: enable Omnisearch "Respect Obsidian's Excluded files" to hide synced folders.`
  - write error: `CT Search Sync: could not update Excluded files — <message>`
  - Sync now: `CT Search Sync: <n> folder filter(s) synced.`
  - Remove: `CT Search Sync: removed <n> synced filter(s).`
- Invalid NN entry: `console.warn("ct-search-sync: skipped NN hidden folder entry", entry)` once per distinct entry per session.
- Privacy (user rule): never read note content (`.md` files, folder listings of notes) in any vault. Real runs happen only in `~/vaults/test-vault`; the agent reads only `.obsidian/app.json` and `.obsidian/plugins/*` there; anything needing note content (search results, folder names) is done and reported by the user.
- Checks: `mise run test` while working, `mise run ci` (test + build) once at the end.

## Review Focus

1. Overlapping polls: a 2 s tick firing while the previous `runSync` awaits `saveManaged` must not write twice or lose `managed` — `main.ts` guards with an in-flight flag (Task 4).
2. User edits Excluded files by hand between ticks (adds or deletes an entry) — next sync keeps user entries and re-adds any managed regex the user deleted, without duplicates (Task 3 test `restores a managed filter the user deleted`).
3. NN switches active vault profile — managed set is replaced wholesale, old profile's regexes removed (Task 3 test `replaces managed set when hidden folders change`).
4. A user-written filter identical to a generated one — never recorded as managed, so *Remove synced filters* leaves it (Task 2 test `does not take ownership of user-written duplicates`).
5. Folder names with regex metacharacters (`a.b`, `a+b`) or Vietnamese accents — escaped and matched case-insensitively (Task 1 fixture paths).

---

### Task 1: Scaffold + `toIgnoreRegex` checked against NN's matcher

**Files:**
- Create: `package.json`, `package-lock.json` (generated), `tsconfig.json`, `tsconfig.vitest.json`, `vite.config.ts`, `scripts/esbuild.config.mjs`, `mise.toml`, `.gitignore`, `.npmrc`, `manifest.json`, `versions.json`, `LICENSE`
- Create: `src/lib/pattern.ts`
- Create: `test/oracle.ts`, `test/pattern.spec.ts`

**Interfaces:**
- Produces: `toIgnoreRegex(entry: string): string | null`, `escapeRegex(s: string): string` in `src/lib/pattern.ts`.

- [ ] **Step 1: Scaffold.** Copy from `../obsidian-plugin-template` and adapt: `tsconfig.json`, `tsconfig.vitest.json`, `scripts/esbuild.config.mjs` (unchanged), `.gitignore`, `.npmrc`. `vite.config.ts`: same `test` block, no `resolve.alias`. `package.json` scripts: `build` = `tsc -noEmit -skipLibCheck && node scripts/esbuild.config.mjs production && mkdir -p dist && cp main.js manifest.json dist/`, `test` = `vitest run`, `dev` as source; devDependencies pinned per Global Constraints (no semantic-release). `manifest.json` per Global Constraints, description `Sync Notebook Navigator hidden folders to Obsidian Excluded files so Omnisearch hides them.`. `versions.json` = `{"0.1.0": "1.4.0"}`. `mise.toml`: `[tools] node = "22.22"`; tasks `install`, `test`, `build` copied from the source repo; `ci` = `depends = ["test", "build"]`; `deploy` copied from the source repo with `plugin=".obsidian/plugins/ct-search-sync"`, `cp dist/main.js dist/manifest.json "$dir/"` and the vault list containing only `$HOME/vaults/test-vault`. Run `npm install`, then `osv-scanner --lockfile package-lock.json`.

- [ ] **Step 2: Write the oracle** `test/oracle.ts` — a port of NN 3.5.3 (`qV`, `u$e`, `Bv`, `fk`, `Fd`) and Obsidian 1.15.1 `updateUserIgnoreFilters`:

```ts
const norm = (s: string): string => s.trim().normalize("NFC").toLowerCase();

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
  const segs = folderPath.split("/").filter(Boolean).map(norm);
  const nameRules = entries.filter((e) => !e.trim().startsWith("/"));
  const pathRules = entries.map(parsePath).filter((p): p is NonNullable<typeof p> => p !== null);
  for (let len = 1; len <= segs.length; len++) {
    const chain = segs.slice(0, len);
    if (nameRules.some((r) => nameMatches(chain[len - 1], r))) return true;
    if (pathRules.some((p) => pathMatches(p, chain))) return true;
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

- [ ] **Step 3: Write the failing test** `test/pattern.spec.ts`:

```ts
import { toIgnoreRegex } from "../src/lib/pattern";
import { nnHidesFolder, obsidianIgnores } from "./oracle";

const FILES = [
  "root.md", "archive-note.md", "Archive/a.md", "archive/sub/b.md", "x/archive/c.md",
  "archived/d.md", "tmp/e.md", "tmpfiles/f.md", "x/tmpy/g.md", "proj-old/h.md",
  "a/b-old/i.md", "old/j.md", "Projects/2024/k.md", "Projects/2024x/l.md",
  "Projects/beta/m.md", "Projects/n.md", "projects/alpha/deep/o.md", "A/x/p.md",
  "A/q.md", "B/A/r.md", "Tiếng Việt/s.md", "tiếng việt/sub/s2.md", "a.b/t.md",
  "axb/t2.md", "a+b/u.md", "*/v.md",
];

const ENTRIES = [
  "archive", "tmp*", "*-old", "/Projects/2024", "/Projects/b*", "/Projects/*",
  "/A/*/*", "/A/*", "/*", "Tiếng Việt", "a.b", "a+b", "/a.b", "*", "a*b",
  "  archive  ", "", "/", "/x/*y", "/x/a*b*",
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
    ["/Projects/2024", "/^Projects\\/2024\\//"],
    ["/Projects/b*", "/^Projects\\/b[^/]*\\//"],
    ["/Projects/*", "/^Projects\\/[^/]+\\//"],
    ["/A/*/*", "/^A\\/[^/]+\\//"],
    ["a.b", "/(^|\\/)a\\.b\\//"],
  ])("%s → %s", (entry, regex) => {
    expect(toIgnoreRegex(entry)).toBe(regex);
  });

  test.each(["", "   ", "/", "/x/*y", "/x/a*b*"])("invalid %j → null", (entry) => {
    expect(toIgnoreRegex(entry)).toBeNull();
  });
});
```

- [ ] **Step 4: Run** `npx vitest run test/pattern.spec.ts` — Expected: FAIL, cannot resolve `../src/lib/pattern`.

- [ ] **Step 5: Implement `toIgnoreRegex(entry: string): string | null` and `escapeRegex` in `src/lib/pattern.ts`.** Trim first; empty → null. Name rule (no leading `/`): exact → `(^|\/)` + esc + `\/`; `x*` (single trailing `*`, not leading) → `(^|\/)` + esc(x) + `[^/]*\/`; `*x` (leading, not trailing) → `(^|\/)[^/]*` + esc(x) + `\/`; anything else literal (escape the `*`). Path rule: segments via the same parse as the oracle's `parsePath` (literal / prefix / wildcard; else null); emit the first `m = min(n, max(lit + 1, lastNonWildcardIndex + 1))` segments joined by `\/` — literal → esc, prefix → esc(v) + `[^/]*`, wildcard → `[^/]+` — as `^` + joined + `\/`. Do not lowercase or NFC-normalize: Obsidian's `i` flag handles case (open NFC item in the spec stays for Task 5).

- [ ] **Step 6: Run** `npx vitest run test/pattern.spec.ts` — Expected: PASS, all cases.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json tsconfig.json tsconfig.vitest.json vite.config.ts scripts mise.toml .gitignore .npmrc manifest.json versions.json LICENSE src/lib/pattern.ts test/oracle.ts test/pattern.spec.ts
git commit -m "feat: convert NN hidden-folder entries to Excluded files regexes"
```

### Task 2: `mergeFilters`

**Files:**
- Create: `src/lib/merge.ts`, `test/merge.spec.ts`

**Interfaces:**
- Produces: `mergeFilters(current: readonly string[] | null | undefined, prevManaged: readonly string[], next: readonly string[]): { filters: string[]; managed: string[] }` in `src/lib/merge.ts`.

- [ ] **Step 1: Write the failing test** `test/merge.spec.ts`:

```ts
import { mergeFilters } from "../src/lib/merge";

describe("mergeFilters", () => {
  test("keeps user filters in order, swaps managed set", () => {
    const r = mergeFilters(["Templates/", "/^old\\//", "x.md"], ["/^old\\//"], ["/^new\\//"]);
    expect(r).toEqual({ filters: ["Templates/", "x.md", "/^new\\//"], managed: ["/^new\\//"] });
  });

  test("treats missing current as empty", () => {
    expect(mergeFilters(undefined, [], ["/^a\\//"])).toEqual({ filters: ["/^a\\//"], managed: ["/^a\\//"] });
    expect(mergeFilters(null, [], [])).toEqual({ filters: [], managed: [] });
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

  test("dedupes next", () => {
    expect(mergeFilters([], [], ["/^a\\//", "/^a\\//"])).toEqual({ filters: ["/^a\\//"], managed: ["/^a\\//"] });
  });
});
```

- [ ] **Step 2: Run** `npx vitest run test/merge.spec.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `mergeFilters`.** `user = current.filter(f => !prevManaged.includes(f))`; `managed = unique(next).filter(r => !user.includes(r))`; `filters = [...user, ...managed]`.
- [ ] **Step 4: Run** `npx vitest run test/merge.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/lib/merge.ts test/merge.spec.ts && git commit -m "feat: merge synced filters with user Excluded files"`

### Task 3: Source readers and `runSync`

**Files:**
- Create: `src/sources.ts`, `src/sync.ts`, `test/sources.spec.ts`, `test/sync.spec.ts`

**Interfaces:**
- Consumes: `toIgnoreRegex` (Task 1), `mergeFilters` (Task 2).
- Produces:
  - `readHiddenFolders(plugins: unknown): string[] | null` — `plugins` is `app.plugins.plugins`. Reads `plugins["notebook-navigator"].settings`; finds `vaultProfiles[]` entry whose `id === settings.vaultProfile`; returns its `hiddenFolders` if it is an array of strings; any missing piece → `null`.
  - `readOmnisearchHideExcluded(plugins: unknown): boolean | null` — `plugins.omnisearch.settings.hideExcluded` if boolean, else `null`.
  - `interface SyncDeps { readHidden(): string[] | null; getFilters(): string[] | null | undefined; setFilters(filters: string[]): void; loadManaged(): string[]; saveManaged(managed: string[]): Promise<void>; skipped(entry: string): void }`
  - `type SyncResult = { kind: "no-source" } | { kind: "unchanged"; count: number } | { kind: "written"; count: number } | { kind: "error"; message: string }`
  - `runSync(deps: SyncDeps): Promise<SyncResult>`; `removeSynced(deps: SyncDeps): Promise<number>` in `src/sync.ts`.

- [ ] **Step 1: Write the failing tests** `test/sources.spec.ts`:

```ts
import { readHiddenFolders, readOmnisearchHideExcluded } from "../src/sources";

const nn = (settings: unknown) => ({ "notebook-navigator": { settings } });

describe("readHiddenFolders", () => {
  test("returns active profile's hiddenFolders", () => {
    const s = { vaultProfile: "work", vaultProfiles: [
      { id: "default", hiddenFolders: ["a"] }, { id: "work", hiddenFolders: ["/b", "c*"] }] };
    expect(readHiddenFolders(nn(s))).toEqual(["/b", "c*"]);
  });
  test.each([
    ["no plugin", {}],
    ["no settings", { "notebook-navigator": {} }],
    ["no profiles", nn({ vaultProfile: "default" })],
    ["active id missing", nn({ vaultProfile: "x", vaultProfiles: [{ id: "default", hiddenFolders: [] }] })],
    ["non-string entry", nn({ vaultProfile: "default", vaultProfiles: [{ id: "default", hiddenFolders: [1] }] })],
  ])("%s → null", (_, plugins) => {
    expect(readHiddenFolders(plugins)).toBeNull();
  });
  test("null plugins → null", () => expect(readHiddenFolders(undefined)).toBeNull());
});

describe("readOmnisearchHideExcluded", () => {
  test("reads boolean", () => {
    expect(readOmnisearchHideExcluded({ omnisearch: { settings: { hideExcluded: false } } })).toBe(false);
    expect(readOmnisearchHideExcluded({ omnisearch: { settings: { hideExcluded: true } } })).toBe(true);
  });
  test("absent → null", () => expect(readOmnisearchHideExcluded({})).toBeNull());
});
```

`test/sync.spec.ts`:

```ts
import { runSync, removeSynced, type SyncDeps } from "../src/sync";

function fake(hidden: string[] | null, filters: string[] | undefined, managed: string[] = []) {
  const state = { hidden, filters, managed, writes: 0, skipped: [] as string[], failWrite: false };
  const deps: SyncDeps = {
    readHidden: () => state.hidden,
    getFilters: () => state.filters,
    setFilters: (f) => { if (state.failWrite) throw new Error("boom"); state.filters = f; state.writes++; },
    loadManaged: () => state.managed,
    saveManaged: async (m) => { state.managed = m; },
    skipped: (e) => state.skipped.push(e),
  };
  return { state, deps };
}

describe("runSync", () => {
  test("writes converted filters next to user filters", async () => {
    const { state, deps } = fake(["archive", "/Projects/2024"], ["Templates/"]);
    expect(await runSync(deps)).toEqual({ kind: "written", count: 2 });
    expect(state.filters).toEqual(["Templates/", "/(^|\\/)archive\\//", "/^Projects\\/2024\\//"]);
    expect(state.managed).toEqual(["/(^|\\/)archive\\//", "/^Projects\\/2024\\//"]);
  });

  test("second run is unchanged and does not write", async () => {
    const { state, deps } = fake(["archive"], []);
    await runSync(deps);
    expect(await runSync(deps)).toEqual({ kind: "unchanged", count: 1 });
    expect(state.writes).toBe(1);
  });

  test("replaces managed set when hidden folders change", async () => {
    const { state, deps } = fake(["archive"], ["u/"]);
    await runSync(deps);
    state.hidden = ["tmp*"];
    await runSync(deps);
    expect(state.filters).toEqual(["u/", "/(^|\\/)tmp[^/]*\\//"]);
  });

  test("restores a managed filter the user deleted", async () => {
    const { state, deps } = fake(["archive"], []);
    await runSync(deps);
    state.filters = ["mine/"];
    expect(await runSync(deps)).toEqual({ kind: "written", count: 1 });
    expect(state.filters).toEqual(["mine/", "/(^|\\/)archive\\//"]);
  });

  test("reports skipped entries and still syncs the rest", async () => {
    const { state, deps } = fake(["/x/*y", "archive"], []);
    expect(await runSync(deps)).toEqual({ kind: "written", count: 1 });
    expect(state.skipped).toEqual(["/x/*y"]);
  });

  test("no source → no write", async () => {
    const { state, deps } = fake(null, ["u/"]);
    expect(await runSync(deps)).toEqual({ kind: "no-source" });
    expect(state.writes).toBe(0);
  });

  test("write error keeps managed unchanged", async () => {
    const { state, deps } = fake(["archive"], []);
    state.failWrite = true;
    expect(await runSync(deps)).toEqual({ kind: "error", message: "boom" });
    expect(state.managed).toEqual([]);
  });
});

describe("removeSynced", () => {
  test("removes only managed filters", async () => {
    const { state, deps } = fake(["archive"], ["u/"]);
    await runSync(deps);
    expect(await removeSynced(deps)).toBe(1);
    expect(state.filters).toEqual(["u/"]);
    expect(state.managed).toEqual([]);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run test/sources.spec.ts test/sync.spec.ts` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement `src/sources.ts`** per Interfaces (plain property access with `typeof` guards, no `obsidian` import).
- [ ] **Step 4: Implement `src/sync.ts`.** `runSync`: hidden null → `no-source`; map entries through `toIgnoreRegex`, call `deps.skipped(entry)` for each null; `mergeFilters(getFilters(), loadManaged(), regexes)`; if `filters` equals current (treat missing as `[]`) and `managed` equals stored, element-wise → `unchanged` with `count = managed.length`; else `setFilters` then `saveManaged`, return `written`; a thrown error → `error` with `err.message` and no `saveManaged`. `removeSynced`: `mergeFilters(current, managed, [])`, write, save `[]`, return the number of managed filters removed.
- [ ] **Step 5: Run** `npx vitest run` — Expected: PASS (all specs).
- [ ] **Step 6: Commit** `git add src/sources.ts src/sync.ts test/sources.spec.ts test/sync.spec.ts && git commit -m "feat: read NN hidden folders and sync them to Excluded files"`

### Task 4: Plugin shell

**Files:**
- Create: `src/main.ts`

**Interfaces:**
- Consumes: `readHiddenFolders`, `readOmnisearchHideExcluded`, `runSync`, `removeSynced`, `SyncDeps`.

- [ ] **Step 1: Implement `export default class SearchSyncPlugin extends Plugin`.** Fields: `managed: string[]`, `inFlight = false`, `warnedNoSource = false`, `warnedOmnisearch = false`, `skippedSeen = new Set<string>()`. `onload`: `loadData()` → `managed` (shape per Global Constraints); `this.app.workspace.onLayoutReady(() => void this.tick())` (other plugins' settings are loaded by then); `this.registerInterval(window.setInterval(() => void this.tick(), 2000))`; commands `sync-now` ("Sync now": runs sync, shows the Sync-now Notice with `count`) and `remove-synced-filters` ("Remove synced filters": shows the Remove Notice). `tick()`: return if `inFlight`; set it, `try { runSync(deps) } finally { inFlight = false }`; on `no-source` show that Notice once per session; on `error` show the write-error Notice; after a `written`/`unchanged` result with `count > 0`, if `readOmnisearchHideExcluded(...) === false` show the Omnisearch Notice once per session. `deps` built from `(this.app as any).plugins.plugins`, `(this.app.vault as any).getConfig/setConfig`, `saveData({ managed })`, and `skipped` = warn-once per Global Constraints. Exact Notice copy from Global Constraints.
- [ ] **Step 2: Build** `mise run ci` — Expected: tests PASS, `dist/main.js` and `dist/manifest.json` exist, `tsc` reports no errors.
- [ ] **Step 3: Commit** `git add src/main.ts && git commit -m "feat: plugin shell with 2 s sync and commands"`

### Task 5: Real run in test-vault + README

**Files:**
- Create: `README.md`
- Modify: spec `Open items` section with what was observed

- [ ] **Step 1: Deploy** `mise run deploy` — Expected: `deployed -> ~/vaults/test-vault/.obsidian/plugins/ct-search-sync`.
- [ ] **Step 2: Ask the user (one AskUserQuestion)** to: reload Obsidian on test-vault, enable *CT Search Sync*, turn on Omnisearch "Respect Obsidian's Excluded files", and in NN hide one folder whose notes Omnisearch currently finds, plus one folder with a Vietnamese accented name (create one if none exists). Ask for the two folder names.
- [ ] **Step 3: Verify the write** (read-only): `jq '.userIgnoreFilters' ~/vaults/test-vault/.obsidian/app.json` and `jq '.managed' ~/vaults/test-vault/.obsidian/plugins/ct-search-sync/data.json` — Expected: one regex per hidden folder in both, user entries (if any) untouched.
- [ ] **Step 4: Ask the user** to search Omnisearch for a term inside each hidden folder without reindexing, then unhide one in NN and search again. Expected: absent while hidden, present after unhide. Record the result, including whether the accented folder (NFC item) was hidden; if it was not, stop and report (spec change needed), do not patch.
- [ ] **Step 5: Write `README.md`:** purpose, requirement (Omnisearch setting), what is synced (active profile `hiddenFolders` only), side effect on core Search/Graph/Quick Switcher, the two commands, that disabling leaves filters in place until *Remove synced filters*.
- [ ] **Step 6: Commit** `git add README.md docs/superpowers/specs && git commit -m "docs: README and real-run results"`
