# Search Sync (ct-search-sync)

Keeps Omnisearch in step with Notebook Navigator's hidden folders. Hide a folder in Notebook Navigator and its notes disappear from Omnisearch results; unhide it and they come back.

## How it works

Notebook Navigator hides folders only in its own tree. This plugin copies the active profile's `hiddenFolders` into Obsidian's `Excluded files` (`userIgnoreFilters`), and Omnisearch honours that list.

## Requirements

- Notebook Navigator
- Omnisearch, with the setting `Respect Obsidian's "Excluded Files"` turned on

## Install with BRAT

Works on desktop and mobile (iPhone, iPad, Android).

1. Install and enable the community plugin **BRAT** (Obsidian42 - BRAT).
2. Run the command `BRAT: Add a beta plugin for testing`.
3. Paste `https://github.com/cuongtransc/ct-obsidian-search-sync` and pick the latest version.
4. Enable **CT Search Sync** in Settings → Community plugins.

## What is synced

- Only the active Notebook Navigator profile's `hiddenFolders`.
- Read from Notebook Navigator's saved `data.json`, polled about every 2 s.
- Patterns: name rules, path rules and wildcards, matched case-insensitively.
- Filters the plugin added are tracked, so your own Excluded files entries are left alone.

## Unhide

Omnisearch ignores Excluded-files changes after startup, so on unhide the plugin asks Omnisearch to re-index the released files. This uses Omnisearch internals. If they are unavailable, the plugin shows a notice to restart Obsidian.

## Show hidden items

When Notebook Navigator's "show hidden items" toggle is on, the plugin treats the hidden-folder list as empty: all managed filters are released and the results are re-indexed, so they reappear after a few seconds. The toggle is per device. Turning it off hides them again immediately.

## Side effects

Excluded files also apply to core Search, Graph view, Quick Switcher and link suggestions. Hidden folders vanish from those too.

## Commands

- `Sync now`: sync immediately and resume syncing.
- `Remove synced filters`: remove the filters this plugin added and pause syncing until `Sync now`.

Disabling the plugin leaves the filters in place.

## Development

```
mise run test
mise run ci
mise run ext:install   # installs into this machine's vault list; add `-- --vault <path>` for one vault
```

## Publish

`mise run publish` pushes `main` and the current branch to every remote. It first checks the whole history: commit emails, home-directory paths, the local deny list in `.git/publish-deny` (one regex per line) and a `betterleaks` secret scan. Any hit stops the push. `-- -n` prints the plan only; `-- -f` allows replacing a remote branch whose history differs.

## Release

Set the same version in `manifest.json`, `package.json` and `versions.json`, merge, then push a tag equal to that version (no `v` prefix). The `release` workflow builds and attaches `main.js` and `manifest.json` to a GitHub release, which is what BRAT downloads.

```
git tag 0.1.0 && git push origin 0.1.0
```

## Tested with

Obsidian 1.15.1, Notebook Navigator 3.5.3, Omnisearch 1.32.0.
