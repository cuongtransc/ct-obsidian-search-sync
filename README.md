# CT Search Sync

An Obsidian plugin that keeps Omnisearch in step with Notebook Navigator's hidden folders. Hide a folder in Notebook Navigator and its notes disappear from Omnisearch results; unhide it and they come back.

## How it works

Notebook Navigator hides folders only in its own tree. This plugin copies the active profile's `hiddenFolders` into Obsidian's `Excluded files` (`userIgnoreFilters`), and Omnisearch honours that list. Neither plugin is patched.

## Requirements

- Obsidian 1.4.0 or later
- [Notebook Navigator](https://github.com/johansan/notebook-navigator)
- [Omnisearch](https://github.com/scambier/obsidian-omnisearch), with the setting `Respect Obsidian's "Excluded Files"` turned on

## Install

The plugin is not in the community plugin list. Install it with BRAT or by hand.

### With BRAT

The plugin is not desktop-only, so BRAT can install it on iPhone, iPad and Android too. So far it has been tested on desktop only (versions under [Tested with](#tested-with)).

1. Install and enable the community plugin **BRAT** (Obsidian42 - BRAT).
2. Run the command `BRAT: Add a beta plugin for testing`.
3. Paste `https://github.com/cuongtransc/ct-obsidian-search-sync` and pick the latest version.
4. Enable **CT Search Sync** in Settings → Community plugins.

BRAT also keeps the plugin up to date; see its settings for when it checks.

### By hand

1. Download `main.js` and `manifest.json` from the [latest release](https://github.com/cuongtransc/ct-obsidian-search-sync/releases/latest).
2. Put both files in `<vault>/.obsidian/plugins/ct-search-sync/`.
3. Reload Obsidian and enable **CT Search Sync** in Settings → Community plugins.

## What is synced

- Only the active Notebook Navigator profile's `hiddenFolders`.
- Read from Notebook Navigator's saved `data.json`, polled about every 2 s.
- Patterns: name rules, path rules and wildcards, matched case-insensitively. An entry the plugin cannot convert is skipped and logged once in the developer console.
- Filters the plugin added are tracked, so your own Excluded files entries are left alone.

## Unhide

Omnisearch ignores Excluded-files changes after startup, so on unhide the plugin asks Omnisearch to re-index the released files. This uses Omnisearch internals. If they are unavailable, restart Obsidian to bring the notes back into the results; the plugin logs this in the developer console.

## Show hidden items

When Notebook Navigator's "show hidden items" toggle is on, the plugin treats the hidden-folder list as empty: all managed filters are released and the results are re-indexed, so they reappear after a few seconds. The toggle is per device. Turning it off hides them again immediately.

## Troubleshooting

### Hidden notes stay out of search with "show hidden items" on

The folder is probably also in Obsidian's Excluded files because you added it there by hand. The plugin removes only the filters it added itself, so your own entry keeps the folder out of search whatever Notebook Navigator shows. While "show hidden items" is on, the plugin shows one notice per session if it finds such an entry.

1. Hide the folder in Notebook Navigator, if it is not hidden there yet. Do this first, or its notes show up in search in between.
2. Remove your entry in Settings → Files and links → Excluded files.
3. Restart Obsidian. Omnisearch does not index the folder again until then, because the plugin re-indexes only what its own filters released.

From then on, choose hidden folders in Notebook Navigator only.

## Side effects

Excluded files also apply to core Search, Graph view, Quick Switcher and link suggestions. Hidden folders vanish from those too.

## Commands

- `Sync now`: sync immediately and resume syncing.
- `Remove synced filters`: remove the filters this plugin added and pause syncing until `Sync now`.

Disabling the plugin leaves the filters in place. Run `Remove synced filters` first if you want them gone.

## Privacy and security

- The plugin makes no network requests.
- It never reads note content. It reads Notebook Navigator's settings, one Omnisearch setting and file paths, and writes Obsidian's `Excluded files` setting and its own `data.json`.
- Hiding a folder only removes it from search results. The files stay readable on disk and to other plugins, so do not rely on it to protect sensitive notes.
- To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Development

Tools are pinned in `mise.toml`. With [mise](https://mise.jdx.dev) installed:

```
mise install       # the pinned Node version
mise run test      # unit tests
mise run ci        # types, tests and a production build
mise run build     # main.js and manifest.json into dist/
mise run dev       # rebuild main.js on change
```

Without mise, use the Node version from `mise.toml`, then `npm ci`, `npm test` and `npm run build`.

To try a build, copy `dist/main.js` and `dist/manifest.json` into a test vault's `.obsidian/plugins/ct-search-sync/` and reload Obsidian. `mise run ext:install` does this with the maintainer's own installer, which is not part of this repository.

Pull requests run the `ci` workflow: `npm audit`, tests and a production build.

### Publish

`mise run publish` pushes `main` and the current branch to every remote. It first checks the whole history: commit emails, home-directory paths, the local deny list in `.git/publish-deny` (one regex per line) and a `betterleaks` secret scan. Any hit stops the push. `-- -n` prints the plan only; `-- -f` allows replacing a remote branch whose history differs.

### Release

Set the same version in `manifest.json`, `package.json` and `versions.json`, merge, then push a tag equal to that version (no `v` prefix). The `release` workflow builds and attaches `main.js` and `manifest.json` to a GitHub release, which is what BRAT downloads.

```
git tag 0.1.0 && git push origin 0.1.0
```

## Design notes

The design, the implementation plan and its review are in [docs/](docs/00-index.md).

## Tested with

Obsidian 1.15.1, Notebook Navigator 3.5.3 and 3.6.2, Omnisearch 1.32.0, on desktop.

## License

[MIT](LICENSE)
