import { Notice, Plugin } from "obsidian";
import { createSyncRunner, type SyncResult } from "./sync";
import { createNotifier } from "./notices";
import { createNnReader, createHiddenSource } from "./nn-reader";
import { parseFilters, parseNnShowHiddenItems, parseOmnisearchHideExcluded } from "./sources";
import { filesToReindex } from "./reindex";
import { isBlockedByUser } from "./manual";

const TICK_MS = 2000;

export default class SearchSyncPlugin extends Plugin {
  private unloaded = false;

  async onload(): Promise<void> {
    const { vault } = this.app;
    const configDir = vault.configDir;
    const nnPath = `${configDir}/plugins/notebook-navigator/data.json`;

    let warnedNoApi = false;
    const reindex = async (regexes: string[]) => {
      try {
        const idx = (this.app as any).plugins?.plugins?.omnisearch?.notesIndexer;
        if (typeof idx?.flagNoteForReindex !== "function" || typeof idx?.refreshIndex !== "function") {
          if (!warnedNoApi) {
            warnedNoApi = true;
            console.warn("ct-search-sync: Omnisearch reindex API not found; restart Obsidian to re-index unhidden folders");
          }
          return;
        }
        const files = vault.getFiles();
        const wanted = new Set(
          filesToReindex(files.map((f) => f.path), regexes, (p) => (this.app.metadataCache as any).isUserIgnored?.(p) ?? false),
        );
        let flagged = 0;
        for (const f of files) {
          if (!wanted.has(f.path)) continue;
          idx.flagNoteForReindex(f);
          flagged++;
        }
        if (flagged > 0) await idx.refreshIndex();
      } catch (err) {
        console.error("ct-search-sync:", err);
      }
    };

    const notifier = createNotifier((msg) => new Notice(msg), configDir);
    const readNnList = createNnReader(vault.adapter, nnPath);
    // Internal Obsidian API: per-device NN UX preferences, read every tick.
    const loadUxPreferences = () => (this.app as any).loadLocalStorage("notebook-navigator-ux-preferences");
    // Internal Obsidian API: no typings.
    const getFilters = () => (vault as any).getConfig("userIgnoreFilters");
    const runner = createSyncRunner({
      readHidden: createHiddenSource(readNnList, loadUxPreferences),
      getFilters,
      setFilters: (filters) => (vault as any).setConfig("userIgnoreFilters", filters),
      // Obsidian 1.15.1: saveConfig() is async and writes app.json immediately.
      flushFilters: () => (vault as any).saveConfig(),
      loadData: () => this.loadData(),
      saveData: (data) => this.saveData(data),
      onReleased: (regexes) => void reindex(regexes),
      warn: (entry) => console.warn("ct-search-sync: skipped NN hidden folder entry", entry),
      logError: (err) => console.error("ct-search-sync:", err),
    });

    const checkOmnisearch = (r: SyncResult) => {
      if (r.kind !== "written" && r.kind !== "unchanged") return;
      const plugins = (this.app as any).plugins?.plugins;
      notifier.omnisearch(parseOmnisearchHideExcluded(plugins), r.count);
    };

    // With "show hidden items" on and none of the plugin's own filters left, every filter is the user's.
    let checkedManual = "";
    const checkManualEntries = async (r: SyncResult) => {
      if ((r.kind !== "written" && r.kind !== "unchanged") || r.count > 0) return;
      const hidden = await readNnList();
      const filters = parseFilters(getFilters());
      if (hidden === null || filters === "invalid" || !parseNnShowHiddenItems(loadUxPreferences())) return;
      // Scan the vault only when one of the lists changed, not on every tick.
      const key = JSON.stringify([hidden, filters]);
      if (key === checkedManual) return;
      checkedManual = key;
      if (isBlockedByUser(vault.getFiles().map((f) => f.path), hidden, filters)) notifier.manualEntry();
    };

    const tick = async () => {
      const r = await runner.sync();
      notifier.report(r, "tick");
      checkOmnisearch(r);
      await checkManualEntries(r).catch((err) => console.error("ct-search-sync:", err));
    };

    this.addCommand({
      id: "sync-now",
      name: "Sync now",
      callback: async () => {
        const r = await runner.resume();
        notifier.report(r, "command");
        checkOmnisearch(r);
      },
    });
    this.addCommand({
      id: "remove-synced-filters",
      name: "Remove synced filters",
      callback: async () => {
        notifier.report(await runner.remove(), "command");
      },
    });

    this.app.workspace.onLayoutReady(() => {
      // registerInterval on an unloaded component would leak the timer.
      if (this.unloaded) return;
      void tick();
      this.registerInterval(window.setInterval(() => void tick(), TICK_MS));
    });
  }

  onunload(): void {
    // Never touch filters here: unload is not a request to remove them.
    this.unloaded = true;
  }
}
