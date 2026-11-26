# Sync Notebook Navigator hidden folders to Obsidian Excluded files

Date: 2026-11-27 · Status: implemented, real run passed

## Goal

Notes in folders hidden by Notebook Navigator (NN) must not appear in Omnisearch
results. Omnisearch hides a note when `app.metadataCache.isUserIgnored(path)` is
true and its setting `hideExcluded` is on; `isUserIgnored` reads Obsidian's
*Excluded files* (`userIgnoreFilters` in `.obsidian/app.json`). This plugin keeps
`userIgnoreFilters` in sync with NN's hidden folders, so neither Omnisearch nor NN
is forked or patched.

Success: hide a folder in NN → within ~2 s of NN saving its settings, its notes
disappear from Omnisearch results; unhide → they come back. User-written
Excluded files entries are never changed.

## Scope

- In: `hiddenFolders` of NN's active vault profile.
- Out: NN hidden file names, tags, properties; changing Omnisearch settings;
  a full Omnisearch reindex.
- In (amended 2026-11-27 after the real run, user decision): when a folder is
  unhidden, ask Omnisearch to index the files it releases (see "Unhide reindex").
- Side effect, accepted: Excluded files also hides these notes from Obsidian's
  core Search, Graph, Quick Switcher and link suggestions.
- Privacy (user rule): the plugin and every check read configuration only, never
  note content. Real runs happen only in `~/vaults/test-vault`.

## Observed dependencies (probed, not from docs)

Read from installed bundles in `~/vaults/test-vault/.obsidian/plugins/`.

- **Omnisearch 1.32.0** (`omnisearch/main.js`): at search time, if
  `settings.hideExcluded`, results are filtered by
  `app.metadataCache.isUserIgnored(id)`; otherwise excluded results are only
  downranked. `isFileIndexable` applies the same check at index time.
  Default `hideExcluded: false`; test-vault has it `false`. Setting label:
  `Respect Obsidian's "Excluded Files"`.
- **Notebook Navigator 3.5.3** (`notebook-navigator/data.json`, `main.js`):
  keys `vaultProfile` (active id) and `vaultProfiles[]`, each with
  `hiddenFolders: string[]`. The constructor installs defaults
  (`hiddenFolders: []`) and `onload` replaces them only after
  `await loadSettingsAtStartup()` (with retries); no public "loaded" flag.
  Reading in-memory settings at startup would therefore see `[]` and delete
  every managed filter. **Decision: read NN's persisted `data.json`** through
  `app.vault.adapter` (path `${app.vault.configDir}/plugins/notebook-navigator/data.json`),
  re-parsed only when its `mtime` changes. NN persists via `saveSettings` →
  `saveData` on every settings change.
- In test-vault today: one profile `default`, `hiddenFolders: []`; `app.json`
  has no `userIgnoreFilters` key. The real corpus of hidden-folder entries is
  empty, so pattern fixtures are synthetic and NN's own matcher (ported) is the
  ground truth.
- NN matching rules (functions `qV`, `Sse`, `Bv`, `u$e`, `fk`, `Ma`, `Fd`):
  - Entry **not** starting with `/` = folder **name** rule, any depth, per `qV`:
    no `*` → equality; ends with `*` and does not start with `*` → name starts
    with the entry minus its last char; starts with `*` and does not end with
    `*` → name ends with the entry minus its first char; otherwise equality.
    A name never contains `/`, so a name entry containing `/` never matches.
  - Entry starting with `/` = **path** rule, split into segments. A segment is
    `literal` (no `*`), `wildcard` (`*`) or `prefix` (`ab*`); any other `*`
    use (`*x`, two `*`) makes the whole entry invalid. A folder path of L
    segments matches a pattern of n segments when every compared segment
    matches and either L ≥ n, or L < n with all remaining pattern segments
    wildcard and L > literalPrefixLength.
  - A folder is hidden if it or any ancestor matches.
  - Case-insensitive: entries, names and paths pass through
    `Fd` = `normalize("NFC").toLowerCase()`; names and whole paths are trimmed.
- **Obsidian 1.15.1** (`obsidian-1.15.1.asar`, `updateUserIgnoreFilters`):
  each entry is trimmed; `/body/` (length > 2) becomes `new RegExp(body, "i")`,
  anything else `new RegExp("^" + escape(entry), "i")`. `onConfigChanged`
  re-reads `userIgnoreFilters` on every `setConfig`, so no restart is needed.
  `setConfig` updates memory and schedules a debounced save; a disk failure
  does not throw to the caller.

## Architecture

| Unit | Kind | Responsibility |
|---|---|---|
| `src/lib/pattern.ts` | pure | `toIgnoreRegex(entry)` — NN entry → Excluded files regex `/…/` |
| `src/lib/merge.ts` | pure | `mergeFilters(current, prevManaged, next)` → `{ filters, managed }` |
| `src/sources.ts` | pure | parse NN `data.json` text, Omnisearch flag, `userIgnoreFilters`, own plugin data |
| `src/sync.ts` | pure (injected deps) | `createSyncRunner(deps)`: sync, remove, resume, busy guard, warn-once |
| `src/notices.ts` | pure | `noticeFor(result)` — exact user-visible text |
| `src/main.ts` | Obsidian | lifecycle, mtime-gated file read, 2 s interval, commands |

### Pattern → regex

All regexes end in `\/` so they match files *inside* the folder, never a file
whose name shares the prefix (`archive*` must not hide `archive-note.md` at root).
Literal text is regex-escaped (including `*`).

| NN entry | Regex |
|---|---|
| `archive` | `/(^\|\/)archive\//` |
| `tmp*` | `/(^\|\/)tmp[^/]*\//` |
| `*-old` | `/(^\|\/)[^/]*-old\//` |
| `a*b*` | `/(^\|\/)a\*b[^/]*\//` |
| `/Projects/2024` | `/^Projects\/2024\//` |
| `/Projects/b*` | `/^Projects\/b[^/]*\//` |
| `/Projects/*` | `/^Projects\/[^/]+\//` |
| `/A/*/*` | `/^A\/[^/]+\//` |

Path rule: emit the first `m = min(n, max(literalPrefixLength + 1, lastNonWildcardIndex + 1))`
segments. Empty, `/`, invalid path entries and name entries containing `/` →
`null` (skipped, `console.warn` once per entry per session).

### Merge

`managed` = regexes this plugin wrote, stored in its own data. `mergeFilters`
removes one occurrence of each `prevManaged` entry from `current` (a user copy of
the same string survives), keeps the rest in order, and appends each `next`
regex not already among the user entries; those appended form the new
`managed`. A regex the user already has is user-owned and never recorded.

### Plugin data

`{ managed: string[], paused: boolean }`. `loadData()` returning `null` (first
run) → `{ managed: [], paused: false }`. Anything else that does not match the
shape → refuse to write (see Error handling).

### Data flow

1. On layout ready: first sync, then `registerInterval` every 2000 ms.
2. Each tick: `adapter.stat` NN's `data.json`; re-read and parse only when
   `mtime` changed (cache the parsed list).
3. `runSync`: paused → stop. Hidden list `null` → `no-source`. Map through
   `toIgnoreRegex`; merge with current `userIgnoreFilters`. Unchanged when both
   the merged `filters` equal current and the new `managed` equals stored.
4. Changed → save `managed = prev ∪ next` (pending), `setConfig`, save
   `managed = next`. A crash or failure between steps leaves every regex the
   plugin may have written recorded as managed, so the next run converges.
5. A run already in flight → the new call returns `busy` without side effects.
6. After a sync with ≥ 1 managed filter, if Omnisearch `hideExcluded === false`
   → one Notice per session.

### Commands

- *Sync now* — clears `paused`, runs a sync, shows the count.
- *Remove synced filters* — removes `managed` from `userIgnoreFilters`, clears
  it, sets `paused = true` so the next tick does not re-add them. *Sync now*
  resumes. Disabling the plugin leaves filters in place (README).

### Unhide reindex (amended 2026-11-27)

Observed in the real run (test-vault, Omnisearch 1.32.0): hide → restart →
unhide leaves the folder's notes out of Omnisearch results. `isFileIndexable`
drops ignored files at startup indexing, and Omnisearch does not react to
`userIgnoreFilters` changes; only a file change, a restart or a manual reindex
brings them back. Hiding works immediately (search-time filter).

Probed API (`omnisearch/main.js`): the plugin instance has
`notesIndexer.flagNoteForReindex(file: TFile)` and
`notesIndexer.refreshIndex()`, which re-adds every flagged file that still
exists. The public `api.refreshIndex` calls the same method.

Rule: after a run that drops regexes from `managed` (sync with a shrunk set, or
*Remove synced filters*) has flushed `app.json` and saved plugin data, the
runner reports the released regexes. `main.ts` takes every vault file whose
path matches a released regex (Obsidian's parsing: `/body/` → `RegExp(body, "i")`)
and that `metadataCache.isUserIgnored` no longer ignores, flags each one and
calls `refreshIndex()` once. If Omnisearch or either method is missing, it does
nothing (one `console.warn` per session). Errors go to `console.error`. No
Notice. File paths are processed in memory and never logged.

### Show hidden items (amended 2026-11-27, user decision)

NN's "show hidden items" toggle (`showHiddenItems`) is a per-device UX
preference persisted through `app.saveLocalStorage("notebook-navigator-ux-preferences", {...})`
(probed in NN 3.5.3: `updateUXPreference` → `persistUXPreferences` → `ge.set` →
`app.saveLocalStorage`). Rule: each tick, if
`app.loadLocalStorage("notebook-navigator-ux-preferences")?.showHiddenItems === true`,
the hidden list is treated as `[]`, so every managed filter is released (and
re-indexed per "Unhide reindex"); when it turns off, the filters return.
Any other value (missing, malformed) means "not showing".

## Error handling

- NN `data.json` missing, unparseable, or without the expected shape →
  `no-source`, no write, one Notice per session.
- `userIgnoreFilters` present but not an array of strings → refuse, Notice
  naming `.obsidian/app.json`. Own plugin data malformed → refuse, Notice naming
  `.obsidian/plugins/ct-search-sync/data.json`.
- `setConfig` throws → fixed Notice text (no error message in UI), details to
  `console.error`; managed stays at the pending union, next tick retries.
- Invalid NN entry → skipped, `console.warn` once per entry per session.

## Testing

- Unit (vitest): `pattern.ts` — for each entry and a set of synthetic file
  paths, the generated regex (evaluated with Obsidian's parsing) agrees with a
  port of NN's matcher. `merge.ts`, `sources.ts`, `sync.ts` (busy, pending
  state, retry after failure, pause), `notices.ts` (exact copy, no error text
  leaked), `repo.spec.ts` (manifest, exact pins, only `main.ts` imports
  `obsidian`).
- Real run before merge, in `~/vaults/test-vault` only: the user
  enables Omnisearch `hideExcluded`, hides one folder in NN (plus one with a
  Vietnamese accented name), checks Omnisearch results and reports; the agent
  reads only `.obsidian/app.json` and this plugin's `data.json`.

## Real-run results (2026-11-27)

Vault test-vault; Obsidian 1.15.1, Notebook Navigator 3.5.3, Omnisearch 1.32.0.

- Hiding `/02-Dev` in NN wrote `userIgnoreFilters` `["/^02-Dev\\//"]`; plugin data `{managed: [same], paused: false}`.
- Without the unhide reindex, unhide after a restart left notes unsearchable (Omnisearch drops ignored files at startup and ignores Excluded-files changes). This led to the "Unhide reindex" section.
- With the reindex (build 7a837ac): a folder and one with a Vietnamese accented name both vanished from Omnisearch; after Cmd+Q and reopen, unhiding `02-Dev` restored its notes within about 5 s, no restart.
- NFC: no mismatch for a folder created in Obsidian on macOS (one accented folder checked).
- Sync latency: within one 2 s tick in practice; not measured precisely.
- Not observed: whether the Omnisearch reminder notice appeared (the user had already turned the setting on).
- Final config clean (all lists empty).
