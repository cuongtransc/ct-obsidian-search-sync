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

test("manual entry warning once per session, without folder names", () => {
  const { shown, n } = make();
  n.manualEntry();
  n.manualEntry();
  expect(shown).toEqual([
    "CT Search Sync: some hidden notes stay out of search because of an entry you added to Excluded files. Remove it in Settings → Files and links, then restart Obsidian.",
  ]);
});
