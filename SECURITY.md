# Security

Only the latest release is supported.

Report a vulnerability privately through GitHub: **Security → Report a vulnerability** on this repository
(https://github.com/cuongtransc/ct-obsidian-search-sync/security/advisories/new). Please do not open a public issue.

What the plugin touches: it reads Notebook Navigator's `data.json` and writes Obsidian's `Excluded files` setting.
It never reads note content and makes no network requests.
