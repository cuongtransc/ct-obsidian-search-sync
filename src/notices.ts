import type { SyncResult } from "./sync";

const P = "CT Search Sync:";

export function createNotifier(show: (msg: string) => void, configDir: string) {
  const shownTick = new Set<string>();
  let omnisearchShown = false;
  let manualShown = false;

  function message(result: SyncResult): string {
    switch (result.kind) {
      case "no-source":
        return `${P} Notebook Navigator settings not found — nothing synced.`;
      case "unreadable":
        return result.what === "app-config"
          ? `${P} ${configDir}/app.json has an unexpected userIgnoreFilters value — nothing changed.`
          : `${P} ${configDir}/plugins/ct-search-sync/data.json is malformed — nothing changed.`;
      case "error":
        return `${P} could not update Excluded files — see the developer console.`;
      case "written":
      case "unchanged":
        return `${P} ${result.count} folder filter(s) synced.`;
      case "removed":
        return `${P} removed ${result.count} synced filter(s). Run "Sync now" to resume.`;
      case "paused":
        return `${P} paused — run "Sync now" to resume.`;
      case "busy":
        return `${P} a sync is already running.`;
    }
  }

  return {
    report(result: SyncResult, origin: "tick" | "command"): void {
      if (origin === "tick") {
        if (result.kind !== "no-source" && result.kind !== "unreadable" && result.kind !== "error") return;
        const msg = message(result);
        if (shownTick.has(msg)) return;
        shownTick.add(msg);
      }
      show(message(result));
    },
    omnisearch(hideExcluded: boolean | null, count: number): void {
      if (omnisearchShown || hideExcluded !== false || count <= 0) return;
      omnisearchShown = true;
      show(`${P} turn on the Omnisearch setting Respect Obsidian's "Excluded Files" to hide synced folders.`);
    },
    manualEntry(): void {
      if (manualShown) return;
      manualShown = true;
      show(`${P} some hidden notes stay out of search because of an entry you added to Excluded files. Remove it in Settings → Files and links, then restart Obsidian.`);
    },
  };
}
