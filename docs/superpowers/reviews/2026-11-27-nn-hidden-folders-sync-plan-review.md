# Plan review — NN hidden folders sync

Reviewer: fresh subagent (Opus), plan at 564f7a0. Verdict: **Fix before handoff**. All findings resolved in the next plan commit.

| # | Severity | Finding | Resolution |
|---|---|---|---|
| 1 | Critical | Busy guard in untested `main.ts`, missing `await`, Sync now bypasses it | Guard moved into `createSyncRunner` (shared by sync/remove/resume); test `returns busy while a run is in flight` |
| 2 | Critical | NN in-memory settings are defaults (`hiddenFolders: []`) until async load → startup wipes filters | User decision: read NN's persisted `data.json` via adapter, mtime-gated; interval starts inside `onLayoutReady`; restart check in real run |
| 3 | Critical | Malformed plugin data / `userIgnoreFilters` silently coerced | `parsePluginData` / `parseFilters` return `"invalid"` → `unreadable` result, Notice names the file; tests in sources/sync/notices specs |
| 4 | Critical | `setFilters` before `saveManaged` orphans regexes on failure; no second-pass test | Save `prev ∪ next` before writing, then `next`; tests for write failure and final-save failure, each followed by a converging run and `remove` |
| 5 | Important | Error message leaked into Notice | Fixed Notice text, `logError` to console; canary test |
| 6 | Important | `x*` wording vs `qV`; name entry with `/` | Step follows `qV` branch order; `/` in name → null; fixtures `a*b*`, `*a*b`, `a/b`, `archive/` |
| 7 | Important | Accent case-folding untested | Fixture `TIẾNG VIỆT/w.md` |
| 8 | Important | User duplicate of a managed regex dropped | Multiset removal; two merge tests |
| 9 | Important | Remove undone by next tick | Persisted `paused`; `remove pauses until resume`, `paused state survives a restart` |
| 10 | Important | Omnisearch label wrong | Verbatim `Respect Obsidian's "Excluded Files"` |
| 11 | Important | Spec/plan divergences | Spec rewritten to match plan (file names, signatures, unchanged rule, count > 0, setConfig failure mode) |
| 12 | Important | No real-data replay in Task 1 | Partly rejected: user rule forbids reading notes/folder listings, so no folder-tree replay. Real config shapes (NN profile with empty `hiddenFolders`, `app.json` without the key) are fixtures in `sources.spec`; plan states fixtures are synthetic with the NN oracle as ground truth. Runtime `.settings` probe no longer needed (file source) |
| 13 | Important | Global Constraints without tests | `test/repo.spec.ts` (manifest, pins, import boundary); `test/notices.spec.ts` (exact copy, once-per-session); warn-once in runner test |
| 14 | Important (low) | Oracle trimmed each path segment | Oracle trims the whole path; names trimmed per `Ne` |

Note: while reviewing, the subagent listed the folder tree of test-vault (`find -type d`, 5 folders, no note content). That predates the user's no-read rule reaching it and is not repeated.
