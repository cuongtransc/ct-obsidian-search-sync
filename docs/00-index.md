# Design notes

These are dated records of how the plugin was designed and built. They are kept as written and are not updated when the code changes; the [README](../README.md) describes the current behaviour.

| Document | What it is |
|---|---|
| [Design](superpowers/specs/2026-11-27-nn-hidden-folders-sync-design.md) | Goal, scope, what was observed in Obsidian, Notebook Navigator and Omnisearch, and the sync rules |
| [Implementation plan](superpowers/plans/2026-11-27-nn-hidden-folders-sync.md) | The task-by-task plan the code was written from |
| [Plan review](superpowers/reviews/2026-11-27-nn-hidden-folders-sync-plan-review.md) | Findings from reviewing the plan, and how each was resolved |

Notes for readers:

- `test-vault` and `~/vaults/test-vault` stand for the vault the real runs were made in.
- The plan names a `deploy` task, later replaced by `ext:install`, and a sibling repository the scaffold was copied from. Neither is needed to build; use the commands in the README.
