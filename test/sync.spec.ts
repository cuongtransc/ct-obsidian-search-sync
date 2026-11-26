import { createSyncRunner, type SyncDeps } from "../src/sync";
import type { PluginData } from "../src/sources";

function fake(hidden: string[] | null, filters: unknown, data: unknown = null) {
  const s = {
    hidden, filters, data: data as unknown, writes: 0, warned: [] as string[], errors: 0,
    failWrite: 0, failSaveAt: 0, saveCalls: 0, hangSave: false,
    flushes: 0, failFlush: 0, log: [] as string[],
    released: [] as string[][],
  };
  const deps: SyncDeps = {
    readHidden: async () => s.hidden,
    getFilters: () => s.filters,
    setFilters: (f) => { if (s.failWrite > 0) { s.failWrite--; throw new Error("CANARY-write"); } s.filters = f; s.writes++; s.log.push("setFilters"); },
    loadData: async () => s.data,
    saveData: (d: PluginData) => {
      if (s.hangSave) return new Promise<void>(() => {});
      s.saveCalls++;
      if (s.saveCalls === s.failSaveAt) return Promise.reject(new Error("CANARY-save"));
      s.data = structuredClone(d); s.log.push(`save(${d.managed.length},${d.paused})`); return Promise.resolve();
    },
    flushFilters: () => {
      if (s.failFlush > 0) { s.failFlush--; return Promise.reject(new Error("CANARY-flush")); }
      s.flushes++; s.log.push("flush"); return Promise.resolve();
    },
    onReleased: (r) => s.released.push(r),
    warn: (e) => s.warned.push(e),
    logError: () => { s.errors++; },
  };
  return { s, run: createSyncRunner(deps) };
}

const A = "/(^|\\/)archive\\//";
const P = "/^Projects\\/2024\\//";
const T = "/(^|\\/)tmp[^/]*\\//";

describe("sync", () => {
  test("writes converted filters next to user filters", async () => {
    const { s, run } = fake(["archive", "/Projects/2024"], ["Templates/"]);
    expect(await run.sync()).toEqual({ kind: "written", count: 2 });
    expect(s.filters).toEqual(["Templates/", A, P]);
    expect(s.data).toEqual({ managed: [A, P], paused: false });
  });

  test("second run is unchanged and does not write", async () => {
    const { s, run } = fake(["archive"], undefined);
    await run.sync();
    expect(await run.sync()).toEqual({ kind: "unchanged", count: 1 });
    expect(s.writes).toBe(1);
  });

  test("replaces managed set when hidden folders change", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync();
    s.hidden = ["tmp*"];
    await run.sync();
    expect(s.filters).toEqual(["u/", T]);
  });

  test("restores a managed filter the user deleted", async () => {
    const { s, run } = fake(["archive"], []);
    await run.sync();
    s.filters = ["mine/"];
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    expect(s.filters).toEqual(["mine/", A]);
  });

  test("warns once per invalid entry and syncs the rest", async () => {
    const { s, run } = fake(["/x/*y", "archive"], []);
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    await run.sync();
    expect(s.warned).toEqual(["/x/*y"]);
  });

  test("no source → no write", async () => {
    const { s, run } = fake(null, ["u/"]);
    expect(await run.sync()).toEqual({ kind: "no-source" });
    expect(s.writes).toBe(0);
  });

  test.each([["x"], [[1]]])("unreadable userIgnoreFilters %j → refuse", async (bad) => {
    const { s, run } = fake(["archive"], bad);
    expect(await run.sync()).toEqual({ kind: "unreadable", what: "app-config" });
    expect(s.filters).toEqual(bad);
  });

  test("malformed plugin data → refuse", async () => {
    const { s, run } = fake(["archive"], [], { managed: "oops" });
    expect(await run.sync()).toEqual({ kind: "unreadable", what: "plugin-data" });
    expect(s.writes).toBe(0);
  });

  test("returns busy while a run is in flight", async () => {
    const { s, run } = fake(["archive"], []);
    s.hangSave = true;
    void run.sync();
    await Promise.resolve();
    expect(await run.sync()).toEqual({ kind: "busy" });
    expect(await run.remove()).toEqual({ kind: "busy" });
    expect(s.writes).toBe(0);
  });

  test("write failure: pending state saved, next run converges", async () => {
    const { s, run } = fake(["archive"], []);
    s.failWrite = 1;
    expect(await run.sync()).toEqual({ kind: "error" });
    expect(s.data).toEqual({ managed: [A], paused: false });
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    expect(s.filters).toEqual([A]);
    expect(s.data).toEqual({ managed: [A], paused: false });
  });

  test("final save failure (or crash after app.json write): next run converges, remove still works", async () => {
    const { s, run } = fake(["tmp*"], [A], { managed: [A], paused: false });
    s.failSaveAt = 2; // pending-union save succeeds, final save rejects
    expect(await run.sync()).toEqual({ kind: "error" });
    expect(s.filters).toEqual([T]);
    expect(s.data).toEqual({ managed: [A, T], paused: false });
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    expect(s.data).toEqual({ managed: [T], paused: false });
    expect(await run.remove()).toEqual({ kind: "removed", count: 1 });
    expect(s.filters).toEqual([]);
  });

  test("flushes Excluded files after setFilters and before the final save", async () => {
    const { s, run } = fake(["tmp*"], [A], { managed: [A], paused: false });
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    expect(s.log).toEqual(["save(2,false)", "setFilters", "flush", "save(1,false)"]);
    expect(s.flushes).toBe(1);
  });

  test("flush failure: error, managed stays at pending union, next run converges", async () => {
    const { s, run } = fake(["tmp*"], [A], { managed: [A], paused: false });
    s.failFlush = 1;
    const r = await run.sync();
    expect(r).toEqual({ kind: "error" });
    expect(JSON.stringify(r)).not.toContain("CANARY");
    expect(s.errors).toBe(1);
    expect(s.data).toEqual({ managed: [A, T], paused: false });
    expect(await run.sync()).toEqual({ kind: "written", count: 1 });
    expect(s.filters).toEqual([T]);
    expect(s.data).toEqual({ managed: [T], paused: false });
  });

  test("errors are logged, never returned as text", async () => {
    const { s, run } = fake(["archive"], []);
    s.failWrite = 1;
    const r = await run.sync();
    expect(JSON.stringify(r)).not.toContain("CANARY");
    expect(s.errors).toBe(1);
  });
});

describe("remove / resume", () => {
  test("remove pauses until resume", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync();
    expect(await run.remove()).toEqual({ kind: "removed", count: 1 });
    expect(s.filters).toEqual(["u/"]);
    expect(s.data).toEqual({ managed: [], paused: true });
    expect(await run.sync()).toEqual({ kind: "paused" });
    expect(s.filters).toEqual(["u/"]);
    expect(await run.resume()).toEqual({ kind: "written", count: 1 });
    expect(s.filters).toEqual(["u/", A]);
    expect(s.data).toEqual({ managed: [A], paused: false });
  });

  test("remove persists pause before removing filters, then flushes", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync();
    s.log = [];
    expect(await run.remove()).toEqual({ kind: "removed", count: 1 });
    expect(s.log).toEqual(["save(1,true)", "setFilters", "flush", "save(0,true)"]);
  });

  test("remove: final save fails → error, filters removed, next sync stays paused", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync(); // saves 1 (pending) and 2 (final)
    s.failSaveAt = 4; // pause save (3) succeeds, final save (4) rejects
    expect(await run.remove()).toEqual({ kind: "error" });
    expect(s.filters).toEqual(["u/"]);
    expect(s.data).toEqual({ managed: [A], paused: true });
    expect(await run.sync()).toEqual({ kind: "paused" });
    expect(s.filters).toEqual(["u/"]);
  });

  test("remove: pause save fails → error, filters untouched", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync();
    s.failSaveAt = 3; // pause save rejects
    const writes = s.writes;
    expect(await run.remove()).toEqual({ kind: "error" });
    expect(s.filters).toEqual(["u/", A]);
    expect(s.writes).toBe(writes);
    expect(s.data).toEqual({ managed: [A], paused: false });
  });

  test("paused state survives a restart", async () => {
    const { run } = fake(["archive"], [], { managed: [], paused: true });
    expect(await run.sync()).toEqual({ kind: "paused" });
  });
});

describe("onReleased", () => {
  test("reports regexes dropped from a shrunk set, once, after saving", async () => {
    const { s, run } = fake(["archive", "tmp*"], []);
    await run.sync();
    expect(s.released).toEqual([]);
    s.hidden = ["tmp*"];
    await run.sync();
    expect(s.released).toEqual([[A]]);
    await run.sync();
    expect(s.released).toEqual([[A]]);
  });

  test("remove releases every managed regex", async () => {
    const { s, run } = fake(["archive"], ["u/"]);
    await run.sync();
    await run.remove();
    expect(s.released).toEqual([[A]]);
  });

  test("not called when the final save fails; the converging run reports it", async () => {
    const { s, run } = fake(["tmp*"], [A], { managed: [A], paused: false });
    s.failSaveAt = 2;
    expect(await run.sync()).toEqual({ kind: "error" });
    expect(s.released).toEqual([]);
    await run.sync();
    expect(s.released).toEqual([[A]]);
  });

  test("a user-owned regex is never released", async () => {
    const { s, run } = fake(["archive"], [A]);
    await run.sync();
    s.hidden = [];
    await run.sync();
    expect(s.released).toEqual([]);
  });
});
