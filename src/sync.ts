import { toIgnoreRegex } from "./lib/pattern";
import { mergeFilters } from "./lib/merge";
import { parseFilters, parsePluginData, type PluginData } from "./sources";

export interface SyncDeps {
  readHidden(): Promise<string[] | null>;
  getFilters(): unknown;
  setFilters(filters: string[]): void;
  /** Writes Excluded files to disk now (setFilters only schedules a debounced save). */
  flushFilters(): Promise<void>;
  loadData(): Promise<unknown>;
  saveData(data: PluginData): Promise<void>;
  /** Regexes this plugin stopped ignoring; called once, only after the final save. */
  onReleased(regexes: string[]): void;
  warn(entry: string): void;
  logError(err: unknown): void;
}

export type SyncResult =
  | { kind: "no-source" }
  | { kind: "unreadable"; what: "app-config" | "plugin-data" }
  | { kind: "paused" }
  | { kind: "busy" }
  | { kind: "unchanged"; count: number }
  | { kind: "written"; count: number }
  | { kind: "removed"; count: number }
  | { kind: "error" };

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function createSyncRunner(deps: SyncDeps) {
  let inFlight = false;
  let cache: PluginData | null = null;
  const warned = new Set<string>();

  async function load(): Promise<PluginData | "invalid"> {
    if (cache) return cache;
    const parsed = parsePluginData(await deps.loadData());
    if (parsed !== "invalid") cache = parsed;
    return parsed;
  }

  async function save(data: PluginData): Promise<void> {
    await deps.saveData(data);
    cache = data;
  }

  async function syncBody(data: PluginData): Promise<SyncResult> {
    if (data.paused) return { kind: "paused" };
    const hidden = await deps.readHidden();
    if (hidden === null) return { kind: "no-source" };
    const current = parseFilters(deps.getFilters());
    if (current === "invalid") return { kind: "unreadable", what: "app-config" };

    const regexes: string[] = [];
    for (const entry of hidden) {
      const r = toIgnoreRegex(entry);
      if (r === null) {
        if (!warned.has(entry)) {
          warned.add(entry);
          deps.warn(entry);
        }
      } else {
        regexes.push(r);
      }
    }

    const { filters, managed } = mergeFilters(current, data.managed, regexes);
    if (sameList(filters, current) && sameList(managed, data.managed)) {
      return { kind: "unchanged", count: managed.length };
    }
    const pending = [...new Set([...data.managed, ...managed])];
    if (!sameList(pending, data.managed)) await save({ managed: pending, paused: false });
    deps.setFilters(filters);
    await deps.flushFilters();
    await save({ managed, paused: false });
    const released = data.managed.filter((r) => !managed.includes(r) && !filters.includes(r));
    if (released.length > 0) deps.onReleased(released);
    return { kind: "written", count: managed.length };
  }

  async function run(body: (data: PluginData) => Promise<SyncResult>): Promise<SyncResult> {
    if (inFlight) return { kind: "busy" };
    inFlight = true;
    try {
      const data = await load();
      if (data === "invalid") return { kind: "unreadable", what: "plugin-data" };
      return await body(data);
    } catch (err) {
      deps.logError(err);
      return { kind: "error" };
    } finally {
      inFlight = false;
    }
  }

  return {
    sync: () => run(syncBody),
    remove: () =>
      run(async (data) => {
        const current = parseFilters(deps.getFilters());
        if (current === "invalid") return { kind: "unreadable", what: "app-config" };
        const { filters } = mergeFilters(current, data.managed, []);
        const count = data.managed.filter((m) => current.includes(m)).length;
        // Persist the pause first: if a later step fails, the next tick must not re-add filters.
        await save({ managed: data.managed, paused: true });
        deps.setFilters(filters);
        await deps.flushFilters();
        await save({ managed: [], paused: true });
        const released = data.managed.filter((r) => !filters.includes(r));
        if (released.length > 0) deps.onReleased(released);
        return { kind: "removed", count };
      }),
    resume: () =>
      run(async (data) => {
        const resumed = { ...data, paused: false };
        await save(resumed);
        return syncBody(resumed);
      }),
  };
}
