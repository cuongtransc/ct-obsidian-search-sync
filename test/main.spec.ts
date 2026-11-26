import { vi } from "vitest";

vi.mock("obsidian", () => ({
  Notice: class {},
  Plugin: class {
    app: unknown;
    intervals: number[] = [];
    constructor(app: unknown) { this.app = app; }
    addCommand() {}
    onunload() {}
    registerInterval(id: number) { this.intervals.push(id); return id; }
    loadData() { return Promise.resolve(null); }
    saveData() { return Promise.resolve(); }
  },
}));

import SearchSyncPlugin from "../src/main";

test("unload before layout-ready: no interval is registered, filters untouched", async () => {
  let layoutReady: (() => void) | null = null;
  const setConfig = vi.fn();
  const app = {
    vault: {
      configDir: ".obsidian",
      adapter: { stat: async () => null, read: async () => "" },
      getConfig: () => [],
      setConfig,
      saveConfig: async () => {},
    },
    workspace: { onLayoutReady: (cb: () => void) => { layoutReady = cb; } },
  };
  const setInterval = vi.fn(() => 1);
  vi.stubGlobal("window", { setInterval });
  const plugin = new (SearchSyncPlugin as any)(app);
  await plugin.onload();
  plugin.onunload();
  layoutReady!();
  expect(setInterval).not.toHaveBeenCalled();
  expect(plugin.intervals).toEqual([]);
  expect(setConfig).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

test("layout-ready while loaded registers the 2 s interval", async () => {
  let layoutReady: (() => void) | null = null;
  const app = {
    vault: {
      configDir: ".obsidian",
      adapter: { stat: async () => null, read: async () => "" },
      getConfig: () => [], setConfig: vi.fn(), saveConfig: async () => {},
    },
    workspace: { onLayoutReady: (cb: () => void) => { layoutReady = cb; } },
  };
  const setInterval = vi.fn(() => 7);
  vi.stubGlobal("window", { setInterval });
  const plugin = new (SearchSyncPlugin as any)(app);
  await plugin.onload();
  layoutReady!();
  expect(setInterval).toHaveBeenCalledTimes(1);
  expect(setInterval).toHaveBeenCalledWith(expect.any(Function), 2000);
  expect(plugin.intervals).toEqual([7]);
  vi.unstubAllGlobals();
});
