# Sync Notebook Navigator hidden folders to Obsidian Excluded files

Date: 2026-11-27 · Status: draft, awaiting review

## Goal

Notes in folders hidden by Notebook Navigator (NN) must not appear in Omnisearch
results. Omnisearch hides a note when `app.metadataCache.isUserIgnored(path)` is
true and its setting `hideExcluded` is on; `isUserIgnored` reads Obsidian's
*Excluded files* (`userIgnoreFilters` in `.obsidian/app.json`). This plugin keeps
`userIgnoreFilters` in sync with NN's hidden folders, so neither Omnisearch nor NN
is forked or patched.

Success: hide a folder in NN → within ~2 s its notes disappear from Omnisearch
results; unhide → they come back. User-written Excluded files entries are never
changed.

## Scope

- In: `hiddenFolders` of NN's active vault profile.
- Out: NN hidden file names, tags, properties; changing Omnisearch settings;
  reindexing Omnisearch.
- Side effect, accepted: Excluded files also hides these notes from Obsidian's
  core Search, Graph, Quick Switcher and link suggestions.

## Observed dependencies (probed, not from docs)

Read from installed bundles in `~/vaults/test-vault/.obsidian/plugins/`.

- **Omnisearch 1.32.0** (`omnisearch/main.js`): at search time, if
  `settings.hideExcluded`, results are filtered by
  `app.metadataCache.isUserIgnored(id)`; otherwise excluded results are only
  downranked. `isFileIndexable` applies the same check at index time.
  Default `hideExcluded: false`; test-vault has it `false`.
- **Notebook Navigator 3.5.3** (`notebook-navigator/data.json`, `main.js`):
  settings keys `vaultProfile` (active id) and `vaultProfiles[]`, each with
  `hiddenFolders: string[]`. No change event is exposed.
- NN matching rules (functions `qV`, `Sse`, `Bv`, `fk`, `Ma` in `main.js`):
  - Entry **not** starting with `/` = folder **name** rule, any depth:
    exact `x`; `x*` = name starts with `x`; `*x` = name ends with `x`;
    any other `*` placement = literal comparison.
  - Entry starting with `/` = **path** rule, split into segments. A segment is
    `literal`, `prefix` (`ab*`) or `wildcard` (`*`). A folder path of L segments
    matches a pattern of n segments when every compared segment matches and
    either L ≥ n, or L < n with all remaining pattern segments wildcard and
    L > literalPrefixLength.
  - A folder is hidden if it or any ancestor matches.
  - Comparison is case-insensitive: entries and names pass through
    `Fd` = `normalize("NFC").toLowerCase()`.
  - A path segment with more than one `*`, or a `*` anywhere but the end
    (e.g. `*x`), makes the whole path entry invalid (`u$e` returns null): NN
    ignores it.
- **Obsidian 1.15.1** (`obsidian-1.15.1.asar`, `updateUserIgnoreFilters`):
  each entry is trimmed; `/body/` (length > 2) becomes `new RegExp(body, "i")`,
  anything else `new RegExp("^" + escape(entry), "i")`. `onConfigChanged`
  re-reads `userIgnoreFilters` on every `setConfig`, so no restart is needed.
  The `i` flag matches NN's case-insensitivity.

## Architecture

| Unit | Kind | Responsibility |
|---|---|---|
| `src/lib/pattern.ts` | pure | `toIgnoreRegex(entry: string): string \| null` — NN entry → Excluded files regex `/…/` |
| `src/lib/merge.ts` | pure | `mergeFilters(current, prevManaged, nextManaged): string[]` |
| `src/nn-source.ts` | Obsidian | `readHiddenFolders(app): string[] \| null` from `app.plugins.plugins["notebook-navigator"].settings` |
| `src/main.ts` | Obsidian | lifecycle, 2 s poll, commands, notices |

### Pattern → regex

All regexes end in `\/` so they match files *inside* the folder, never a file
whose name shares the prefix (`archive*` must not hide `archive-note.md` at root).
Literal text is regex-escaped.

| NN entry | Regex |
|---|---|
| `archive` | `/(^\|\/)archive\//` |
| `tmp*` | `/(^\|\/)tmp[^/]*\//` |
| `*-old` | `/(^\|\/)[^/]*-old\//` |
| `/Projects/2024` | `/^Projects\/2024\//` |
| `/Projects/b*` | `/^Projects\/b[^/]*\//` |
| `/Projects/*` | `/^Projects\/[^/]+\//` |
| `/A/*/*` | `/^A\/[^/]+\//` (trailing wildcards beyond literalPrefixLength + 1 are optional per `fk`) |

Path rule: emit the first `m` segments, where
`m = max(literalPrefixLength + 1, index after last non-wildcard segment)`,
capped at n. Empty, `/` or unparsable entries → `null` (skipped, logged once).

### Merge

`managed` = regexes this plugin wrote last time, stored in the plugin's own
`data.json`. `mergeFilters` removes every `prevManaged` entry from `current`,
keeps the rest in order, appends `nextManaged` entries not already present.
A regex already in `current` that the plugin did not write is user-owned: it is
not recorded in `managed`, so the plugin never removes it.

### Data flow

1. `onload` → `sync()`; `registerInterval` every 2000 ms → `sync()`.
2. `sync()`: `readHiddenFolders` → if `null` (NN missing, or field shape
   changed) → one Notice per session, no write. Else map through
   `toIgnoreRegex`, dedupe, compare with stored `managed`; unchanged → return.
3. Changed → `app.vault.setConfig("userIgnoreFilters", mergeFilters(...))`,
   save `managed`.
4. If Omnisearch is installed and `settings.hideExcluded === false` → one Notice
   per session: enable "Respect Obsidian's excluded files".

### Commands

- *Sync now* — runs `sync()` and reports the count of managed filters.
- *Remove synced filters* — removes `managed` from `userIgnoreFilters`, clears it.
  Disabling the plugin leaves filters in place (documented in README).

## Error handling

- NN absent / disabled / settings shape unknown → no write, single Notice.
- `setConfig` throws → Notice with message, `managed` not updated (retry next tick).
- Invalid NN entry → skipped, `console.warn` once per entry.

## Testing

- Unit (vitest): `pattern.ts` table from the rules above — for each entry, a set
  of vault paths with expected hidden/visible computed by a direct port of NN's
  `qV`/`fk` semantics, asserting the regex agrees on every path.
  `merge.ts`: user entries preserved, order kept, idempotent, removal.
- Real run before merge, in `~/vaults/test-vault`:
  Omnisearch `hideExcluded=true`; hide one folder in NN; verify its notes leave
  Omnisearch results without reindex, and Settings → Files & links → Excluded
  files lists the regex; unhide → results return.

## Open items (verified in the real run, before merge)

- Runtime NN instance exposes settings as `.settings` with the same keys as
  `data.json` (not yet observed in a running app).
- NFC: NN normalizes to NFC, the regex does not; a folder name stored in NFD
  (possible for Vietnamese names created on macOS) could mismatch. The real run
  includes one folder with a Vietnamese accented name.
