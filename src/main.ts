import { Notice, Plugin } from "obsidian";
import { createSyncRunner, type SyncResult } from "./sync";
import { createNotifier } from "./notices";
import { createNnReader } from "./nn-reader";
import { parseOmnisearchHideExcluded } from "./sources";

const TICK_MS = 2000;

export default class SearchSyncPlugin extends Plugin {
  private unloaded = false;

  async onload(): Promise<void> {
    const { vault } = this.app;
    const configDir = vault.configDir;
    const nnPath = `${configDir}/plugins/notebook-navigator/data.json`;

    const notifier = createNotifier((msg) => new Notice(msg), configDir);
    const runner = createSyncRunner({
      readHidden: createNnReader(vault.adapter, nnPath),
      // Internal Obsidian API: no typings.
      getFilters: () => (vault as any).getConfig("userIgnoreFilters"),
      setFilters: (filters) => (vault as any).setConfig("userIgnoreFilters", filters),
      // Obsidian 1.15.1: saveConfig() is async and writes app.json immediately.
      flushFilters: () => (vault as any).saveConfig(),
      loadData: () => this.loadData(),
      saveData: (data) => this.saveData(data),
      warn: (entry) => console.warn("ct-search-sync: skipped NN hidden folder entry", entry),
      logError: (err) => console.error("ct-search-sync:", err),
    });

    const checkOmnisearch = (r: SyncResult) => {
      if (r.kind !== "written" && r.kind !== "unchanged") return;
      const plugins = (this.app as any).plugins?.plugins;
      notifier.omnisearch(parseOmnisearchHideExcluded(plugins), r.count);
    };

    const tick = async () => {
      const r = await runner.sync();
      notifier.report(r, "tick");
      checkOmnisearch(r);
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
